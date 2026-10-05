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
 *
 * The mechanics are shared with HIMMIH Business (worker/sso/core.ts). The parameters below are
 * FROZEN: they are what every Ads cookie in the wild was sealed with, and worker/sso/core.test.ts
 * opens a cookie sealed by the original Ads implementation to prove it.
 */
import { createSessionCodec, type ProductSession } from "../sso/core";

export {
  HANDOFF_CODE_RE,
  PKCE_CHALLENGE_RE,
  PKCE_VERIFIER_RE,
  base64UrlToBytes,
  bytesToBase64Url,
  pkceChallenge,
  randomToken,
  readCookie,
  sha256Bytes,
  sha256Hex,
} from "../sso/core";

export const ADS_SESSION_COOKIE = "__Host-himmih_ads";
export const ADS_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

export type AdsSession = ProductSession;

export const adsSessionCodec = createSessionCodec({
  cookieName: ADS_SESSION_COOKIE,
  salt: "himmih-ads",
  aad: "himmih-ads-session-v1",
  maxAgeSeconds: ADS_SESSION_MAX_AGE_SECONDS,
});

export const sealSession = (session: AdsSession, secret: string) => adsSessionCodec.seal(session, secret);
export const openSession = (value: string | null | undefined, secret: string, nowSeconds?: number) =>
  adsSessionCodec.open(value, secret, nowSeconds);
export const newSession = (uid: string, accessToken: string, refreshToken: string, expiresAt: number, nowSeconds?: number) =>
  adsSessionCodec.create(uid, accessToken, refreshToken, expiresAt, nowSeconds);
export const sessionCookie = (value: string, maxAgeSeconds: number) => adsSessionCodec.cookie(value, maxAgeSeconds);
export const clearSessionCookie = () => adsSessionCodec.clearCookie();
export const csrfTokenFor = (session: AdsSession, secret: string) => adsSessionCodec.csrfTokenFor(session, secret);
export const csrfTokenValid = (session: AdsSession, token: string | null, secret: string) =>
  adsSessionCodec.csrfTokenValid(session, token, secret);
