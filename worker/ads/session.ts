/**
 * HIMMIH Ads session: an encrypted, host-only cookie that the browser cannot read.
 *
 * WHY NOT A SHARED COOKIE. The social app keeps its Supabase session in its own origin's
 * storage. Widening anything to `Domain=.immitrip.com` would let every current and future
 * subdomain read or overwrite it, so a compromise of any one of them would become a compromise
 * of all. Instead Ads gets its OWN Supabase session (a separate auth.sessions row, revocable on
 * its own), minted through a one-time PKCE handoff, and keeps it here:
 *
 *   __Host-himmih_ads   host-only (the __Host- prefix forbids Domain and requires Path=/ and
 *                       Secure, so no sibling subdomain can set, overwrite or read it),
 *                       HttpOnly (no script access), SameSite=Strict, 12h absolute lifetime.
 *
 * The cookie value is AES-256-GCM ciphertext of the session (Supabase access + refresh token,
 * user id, expiries). Tokens never reach Ads JavaScript. The key is derived with HKDF from the
 * Worker's existing SIGNING_SECRET under an Ads-specific label, so no new secret is needed and
 * the derived key cannot collide with any other use of that secret.
 *
 * CSRF: the cookie is SameSite=Strict, every state-changing Ads request must carry the exact
 * Ads Origin, and must also echo a CSRF token that is an HMAC of this session's random id —
 * obtainable only by a same-origin read of /api/ads/session (no CORS is ever granted).
 */

export const ADS_SESSION_COOKIE = "__Host-himmih_ads";
export const ADS_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;
const COOKIE_VERSION = 1;
const AAD = new TextEncoder().encode("himmih-ads-session-v1");

export interface AdsSession {
  v: number;
  /** Random session id; the CSRF token is derived from it. */
  sid: string;
  uid: string;
  /** Supabase access token for this Ads session (never the social one). */
  at: string;
  /** Supabase refresh token for this Ads session. */
  rt: string;
  /** Access token expiry, epoch seconds. */
  exp: number;
  /** Absolute session expiry, epoch seconds. Refreshing never extends it. */
  abs: number;
}

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) binary += String.fromCharCode(bytes[i]);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlToBytes(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - (normalized.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export function randomToken(byteLength = 32): string {
  return bytesToBase64Url(crypto.getRandomValues(new Uint8Array(byteLength)));
}

export async function sha256Bytes(value: string | Uint8Array): Promise<Uint8Array> {
  const data = typeof value === "string" ? new TextEncoder().encode(value) : value;
  return new Uint8Array(await crypto.subtle.digest("SHA-256", data));
}

export async function sha256Hex(value: string | Uint8Array): Promise<string> {
  return Array.from(await sha256Bytes(value), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** PKCE S256 challenge for a verifier (RFC 7636). */
export async function pkceChallenge(verifier: string): Promise<string> {
  return bytesToBase64Url(await sha256Bytes(verifier));
}

export const PKCE_VERIFIER_RE = /^[A-Za-z0-9_-]{43,128}$/;
export const PKCE_CHALLENGE_RE = /^[A-Za-z0-9_-]{43}$/;
export const HANDOFF_CODE_RE = /^[A-Za-z0-9_-]{43}$/;

async function deriveKey(secret: string, info: string, usage: "encrypt" | "sign"): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "HKDF", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode("himmih-ads"), info: new TextEncoder().encode(info) },
    base,
    usage === "encrypt" ? { name: "AES-GCM", length: 256 } : { name: "HMAC", hash: "SHA-256", length: 256 },
    false,
    usage === "encrypt" ? ["encrypt", "decrypt"] : ["sign", "verify"],
  );
}

const keyCache = new Map<string, Promise<CryptoKey>>();
function cachedKey(secret: string, info: string, usage: "encrypt" | "sign"): Promise<CryptoKey> {
  const cacheKey = `${info}:${usage}:${secret.length}:${secret.slice(0, 4)}`;
  let key = keyCache.get(cacheKey);
  if (!key) {
    key = deriveKey(secret, info, usage);
    if (keyCache.size > 8) keyCache.clear();
    keyCache.set(cacheKey, key);
  }
  return key;
}

export async function sealSession(session: AdsSession, secret: string): Promise<string> {
  const key = await cachedKey(secret, "session-v1", "encrypt");
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(session));
  const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: AAD }, key, plaintext));
  const out = new Uint8Array(iv.length + ciphertext.length);
  out.set(iv, 0);
  out.set(ciphertext, iv.length);
  return bytesToBase64Url(out);
}

/** Returns null for anything tampered, truncated, expired or from another key. */
export async function openSession(value: string | null | undefined, secret: string, nowSeconds = Math.floor(Date.now() / 1000)): Promise<AdsSession | null> {
  if (!value || value.length > 6000 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
  try {
    const bytes = base64UrlToBytes(value);
    if (bytes.length < 12 + 16) return null;
    const key = await cachedKey(secret, "session-v1", "encrypt");
    const plaintext = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: AAD }, key, bytes.slice(12),
    );
    const session = JSON.parse(new TextDecoder().decode(plaintext)) as AdsSession;
    if (
      session?.v !== COOKIE_VERSION
      || typeof session.sid !== "string" || typeof session.uid !== "string"
      || typeof session.at !== "string" || typeof session.rt !== "string"
      || typeof session.exp !== "number" || typeof session.abs !== "number"
    ) return null;
    if (session.abs <= nowSeconds) return null;
    return session;
  } catch {
    return null;
  }
}

export function newSession(uid: string, accessToken: string, refreshToken: string, expiresAt: number, nowSeconds = Math.floor(Date.now() / 1000)): AdsSession {
  return {
    v: COOKIE_VERSION,
    sid: randomToken(18),
    uid,
    at: accessToken,
    rt: refreshToken,
    exp: expiresAt,
    abs: nowSeconds + ADS_SESSION_MAX_AGE_SECONDS,
  };
}

export function sessionCookie(value: string, maxAgeSeconds: number): string {
  return `${ADS_SESSION_COOKIE}=${value}; Path=/; Max-Age=${Math.max(0, Math.floor(maxAgeSeconds))}; HttpOnly; Secure; SameSite=Strict`;
}

export function clearSessionCookie(): string {
  return `${ADS_SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`;
}

/** Reads one cookie by exact name; duplicate names (cookie tossing) are treated as absent. */
export function readCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  let found: string | null = null;
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index < 0) continue;
    if (part.slice(0, index).trim() !== name) continue;
    if (found !== null) return null;
    found = part.slice(index + 1).trim();
  }
  return found;
}

export async function csrfTokenFor(session: AdsSession, secret: string): Promise<string> {
  const key = await cachedKey(secret, "csrf-v1", "sign");
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${session.uid}.${session.sid}`)));
  return bytesToBase64Url(mac);
}

export async function csrfTokenValid(session: AdsSession, token: string | null, secret: string): Promise<boolean> {
  if (!token || token.length > 100) return false;
  const expected = await csrfTokenFor(session, secret);
  if (expected.length !== token.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i += 1) diff |= expected.charCodeAt(i) ^ token.charCodeAt(i);
  return diff === 0;
}
