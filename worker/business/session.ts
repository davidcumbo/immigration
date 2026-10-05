/**
 * HIMMIH Business session: the same design as the Ads session (worker/ads/session.ts) with its
 * OWN cookie, HKDF salt and AES-GCM additional data:
 *
 *   __Host-himmih_business   host-only on business.immitrip.com, HttpOnly, Secure,
 *                            SameSite=Strict, 12h absolute lifetime.
 *
 * Its own Supabase session (separate auth.sessions row), minted through the one-time PKCE
 * handoff from immitrip.com. An Ads cookie cannot be opened here and vice versa
 * (worker/sso/core.test.ts), so signing in to one product never signs anyone in to the other.
 */
import { createSessionCodec, type ProductSession } from "../sso/core";

export const BUSINESS_SESSION_COOKIE = "__Host-himmih_business";
export const BUSINESS_SESSION_MAX_AGE_SECONDS = 12 * 60 * 60;

export type BusinessSession = ProductSession;

export const businessSessionCodec = createSessionCodec({
  cookieName: BUSINESS_SESSION_COOKIE,
  salt: "himmih-business",
  aad: "himmih-business-session-v1",
  maxAgeSeconds: BUSINESS_SESSION_MAX_AGE_SECONDS,
});
