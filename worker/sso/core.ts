/**
 * Shared single sign-on primitives for HIMMIH's product surfaces (Ads, Business).
 *
 * ONE identity: every product signs in with the same auth.users account through a one-time PKCE
 * handoff from the signed-in immitrip.com tab, and then holds its OWN Supabase session (a
 * separate auth.sessions row, revocable on its own) in its OWN host-only cookie. Nothing here
 * ever widens a cookie to `Domain=.immitrip.com`: a compromise of one product's origin must
 * never become a session on another.
 *
 * Each product gets a codec from `createSessionCodec` with its own cookie name, HKDF salt and
 * AES-GCM additional data, so a cookie minted for one product can never be opened by another,
 * even though all of them derive their keys from the Worker's single SIGNING_SECRET.
 *
 * The Ads parameters are frozen (see worker/ads/session.ts): changing any of them would sign out
 * every advertiser. worker/sso/core.test.ts pins a cookie sealed by the original Ads code.
 */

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

/** base64url → text, refusing invalid UTF-8 (throws, like an invalid base64url input). */
export function base64UrlToText(value: string): string {
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: false }).decode(base64UrlToBytes(value));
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

/** Constant-time comparison of two strings of equal length. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ── Sealed session cookie ────────────────────────────────────────────────────────────────

export interface ProductSession {
  v: number;
  /** Random session id; the CSRF token is derived from it. */
  sid: string;
  uid: string;
  /** Supabase access token for this product's session (never the social one). */
  at: string;
  /** Supabase refresh token for this product's session. */
  rt: string;
  /** Access token expiry, epoch seconds. */
  exp: number;
  /** Absolute session expiry, epoch seconds. Refreshing never extends it. */
  abs: number;
}

export interface SessionCodecOptions {
  /** Must start with `__Host-`: host-only, Path=/, Secure — no sibling subdomain can set or read it. */
  cookieName: string;
  /** HKDF salt; distinct per product. */
  salt: string;
  /** AES-GCM additional data; distinct per product. */
  aad: string;
  maxAgeSeconds: number;
}

export interface SessionCodec {
  readonly cookieName: string;
  readonly maxAgeSeconds: number;
  seal(session: ProductSession, secret: string): Promise<string>;
  /** Returns null for anything tampered, truncated, expired or sealed for another product. */
  open(value: string | null | undefined, secret: string, nowSeconds?: number): Promise<ProductSession | null>;
  create(uid: string, accessToken: string, refreshToken: string, expiresAt: number, nowSeconds?: number): ProductSession;
  cookie(value: string, maxAgeSeconds: number): string;
  clearCookie(): string;
  csrfTokenFor(session: ProductSession, secret: string): Promise<string>;
  csrfTokenValid(session: ProductSession, token: string | null, secret: string): Promise<boolean>;
}

const COOKIE_VERSION = 1;
const COOKIE_ATTRIBUTES = "Path=/; Max-Age=%MAX%; HttpOnly; Secure; SameSite=Strict";

export function createSessionCodec(options: SessionCodecOptions): SessionCodec {
  if (!/^__Host-[a-z_]{3,40}$/.test(options.cookieName)) throw new Error(`invalid session cookie name: ${options.cookieName}`);
  const aad = new TextEncoder().encode(options.aad);
  const keyCache = new Map<string, Promise<CryptoKey>>();

  const deriveKey = async (secret: string, info: string, usage: "encrypt" | "sign"): Promise<CryptoKey> => {
    const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), "HKDF", false, ["deriveKey"]);
    return crypto.subtle.deriveKey(
      { name: "HKDF", hash: "SHA-256", salt: new TextEncoder().encode(options.salt), info: new TextEncoder().encode(info) },
      base,
      usage === "encrypt" ? { name: "AES-GCM", length: 256 } : { name: "HMAC", hash: "SHA-256", length: 256 },
      false,
      usage === "encrypt" ? ["encrypt", "decrypt"] : ["sign", "verify"],
    );
  };
  const cachedKey = (secret: string, info: string, usage: "encrypt" | "sign"): Promise<CryptoKey> => {
    const cacheKey = `${info}:${usage}:${secret.length}:${secret.slice(0, 4)}`;
    let key = keyCache.get(cacheKey);
    if (!key) {
      key = deriveKey(secret, info, usage);
      if (keyCache.size > 8) keyCache.clear();
      keyCache.set(cacheKey, key);
    }
    return key;
  };
  const attributes = (maxAge: number) => COOKIE_ATTRIBUTES.replace("%MAX%", String(Math.max(0, Math.floor(maxAge))));

  const codec: SessionCodec = {
    cookieName: options.cookieName,
    maxAgeSeconds: options.maxAgeSeconds,

    async seal(session, secret) {
      const key = await cachedKey(secret, "session-v1", "encrypt");
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const plaintext = new TextEncoder().encode(JSON.stringify(session));
      const ciphertext = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv, additionalData: aad }, key, plaintext));
      const out = new Uint8Array(iv.length + ciphertext.length);
      out.set(iv, 0);
      out.set(ciphertext, iv.length);
      return bytesToBase64Url(out);
    },

    async open(value, secret, nowSeconds = Math.floor(Date.now() / 1000)) {
      if (!value || value.length > 6000 || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
      try {
        const bytes = base64UrlToBytes(value);
        if (bytes.length < 12 + 16) return null;
        const key = await cachedKey(secret, "session-v1", "encrypt");
        const plaintext = await crypto.subtle.decrypt(
          { name: "AES-GCM", iv: bytes.slice(0, 12), additionalData: aad }, key, bytes.slice(12),
        );
        const session = JSON.parse(new TextDecoder().decode(plaintext)) as ProductSession;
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
    },

    create(uid, accessToken, refreshToken, expiresAt, nowSeconds = Math.floor(Date.now() / 1000)) {
      return {
        v: COOKIE_VERSION,
        sid: randomToken(18),
        uid,
        at: accessToken,
        rt: refreshToken,
        exp: expiresAt,
        abs: nowSeconds + options.maxAgeSeconds,
      };
    },

    cookie(value, maxAgeSeconds) {
      return `${options.cookieName}=${value}; ${attributes(maxAgeSeconds)}`;
    },

    clearCookie() {
      return `${options.cookieName}=; ${attributes(0)}`;
    },

    async csrfTokenFor(session, secret) {
      const key = await cachedKey(secret, "csrf-v1", "sign");
      const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${session.uid}.${session.sid}`)));
      return bytesToBase64Url(mac);
    },

    async csrfTokenValid(session, token, secret) {
      if (!token || token.length > 100) return false;
      return timingSafeEqual(await codec.csrfTokenFor(session, secret), token);
    },
  };
  return codec;
}

// ── Supabase session minting and refresh ─────────────────────────────────────────────────

export interface AuthEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export interface MintedTokens {
  at: string;
  rt: string;
  exp: number;
}

const AUTH_TIMEOUT_MS = 10_000;

/**
 * Mints a SEPARATE Supabase session for `userId`: a one-time admin magic-link token, verified at
 * once by the Worker (it is never e-mailed or shown to anyone). Returns null on any mismatch —
 * including a link or session that names a different user than the redeemed grant.
 *
 * Only call with a user id and e-mail that came from a redeemed SSO grant; the grant redeem
 * functions only return confirmed addresses, because a magic-link verification would otherwise
 * mark an unconfirmed address as confirmed as a side effect.
 */
export async function mintSeparateSession(
  env: AuthEnv,
  userId: string,
  email: string,
  log: (stage: string, status: number) => void,
): Promise<MintedTokens | null> {
  const service = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!service) return null;
  const linkResponse = await fetch(`${env.SUPABASE_URL}/auth/v1/admin/generate_link`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: service, Authorization: `Bearer ${service}` },
    body: JSON.stringify({ type: "magiclink", email }),
    signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
  });
  const link = await linkResponse.json().catch(() => null) as any;
  const tokenHash: string | undefined = link?.hashed_token ?? link?.properties?.hashed_token;
  const linkUserId: string | undefined = link?.id ?? link?.user?.id;
  if (!linkResponse.ok || !tokenHash || linkUserId !== userId) {
    log("generate_link", linkResponse.status);
    return null;
  }
  // GoTrue has named this verification type both "magiclink" and "email" across versions; a
  // verify with the wrong type is refused without consuming the token, so one retry is safe.
  const verify = (type: string) => fetch(`${env.SUPABASE_URL}/auth/v1/verify`, {
    method: "POST",
    headers: { "Content-Type": "application/json", apikey: env.SUPABASE_ANON_KEY },
    body: JSON.stringify({ type, token_hash: tokenHash }),
    signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
  });
  const firstType: string = link?.verification_type ?? link?.properties?.verification_type ?? "magiclink";
  let verifyResponse = await verify(firstType);
  if (!verifyResponse.ok && firstType !== "email" && (verifyResponse.status === 400 || verifyResponse.status === 403)) {
    verifyResponse = await verify("email");
  }
  const minted = await verifyResponse.json().catch(() => null) as any;
  if (!verifyResponse.ok || !minted?.access_token || !minted?.refresh_token || minted?.user?.id !== userId) {
    log("verify", verifyResponse.status);
    return null;
  }
  const now = Math.floor(Date.now() / 1000);
  const exp = typeof minted.expires_at === "number" ? minted.expires_at : now + (minted.expires_in ?? 3600);
  return { at: minted.access_token, rt: minted.refresh_token, exp };
}

export async function refreshTokens(env: AuthEnv, refreshToken: string): Promise<MintedTokens | null> {
  try {
    const response = await fetch(`${env.SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: "POST",
      headers: { "Content-Type": "application/json", apikey: env.SUPABASE_ANON_KEY },
      body: JSON.stringify({ refresh_token: refreshToken }),
      signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const data = await response.json() as { access_token?: string; refresh_token?: string; expires_at?: number; expires_in?: number };
    if (!data.access_token || !data.refresh_token) return null;
    const exp = typeof data.expires_at === "number" ? data.expires_at : Math.floor(Date.now() / 1000) + (data.expires_in ?? 3600);
    return { at: data.access_token, rt: data.refresh_token, exp };
  } catch {
    return null;
  }
}

/** Revokes only this product's session (scope=local); the HIMMIH session is untouched. */
export async function revokeSession(env: AuthEnv, accessToken: string): Promise<void> {
  await fetch(`${env.SUPABASE_URL}/auth/v1/logout?scope=local`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}`, apikey: env.SUPABASE_ANON_KEY },
    signal: AbortSignal.timeout(AUTH_TIMEOUT_MS),
  }).catch(() => undefined);
}
