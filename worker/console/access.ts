/**
 * Cloudflare Access in front of the staff console — the Worker's own check of the token Access
 * attaches to every request it lets through (the Cf-Access-Jwt-Assertion header).
 *
 * Access already turned away everyone outside the policy at Cloudflare's edge. This check makes
 * the Worker refuse too, so a request that reaches it any other way — a route or hostname added
 * by mistake, an Access application deleted, a policy edited to "everyone" — still gets nothing:
 * no page, no asset, no API call. It fails CLOSED: missing configuration, keys that cannot be
 * fetched, or any doubt about the token all mean 403.
 *
 * What is checked, in this order:
 *   - the algorithm is PINNED to RS256 (what Access signs with) and never chosen by the token;
 *   - the signature, with the key named by `kid` from <team domain>/cdn-cgi/access/certs;
 *   - iss = the team domain, aud contains this application's AUD tag, type = "app";
 *   - exp in the future, iat and nbf not in the future (60 s of clock skew either way);
 *   - a PERSON: non-empty sub and e-mail. A service token has neither, and is refused.
 */
import { base64UrlToBytes, base64UrlToText } from '../sso/core';

export interface AccessConfig {
  /** https://<team>.cloudflareaccess.com — no trailing slash. */
  teamDomain: string;
  /** The Access application's AUD tag. */
  audience: string;
}

export interface AccessIdentity {
  email: string;
  sub: string;
  exp: number;
}

/** Signing keys by `kid`. `refresh` re-reads the certs endpoint (an unknown kid after a rotation). */
export interface AccessKeySource {
  keys(refresh: boolean): Promise<Map<string, CryptoKey>>;
}

export const ACCESS_JWT_HEADER = 'Cf-Access-Jwt-Assertion';
const CLOCK_SKEW_SECONDS = 60;
const KEYS_MAX_AGE_MS = 60 * 60 * 1000;
const KEYS_MIN_REFETCH_MS = 60 * 1000;
const RS256 = { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' } as const;
const TEAM_DOMAIN_RE = /^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/;

export function validAccessConfig(teamDomain: string | undefined, audience: string | undefined): AccessConfig | null {
  if (!teamDomain || !TEAM_DOMAIN_RE.test(teamDomain)) return null;
  if (!audience || !/^[a-f0-9]{64}$/.test(audience)) return null;
  return { teamDomain, audience };
}

/**
 * Keys from the team's certs endpoint, cached for an hour per isolate. An unknown kid may force
 * one re-read, at most once a minute, so a stream of forged tokens cannot hammer the endpoint.
 * A failed read keeps whatever was already loaded; with nothing loaded, every token is refused.
 */
export function createAccessKeySource(teamDomain: string, fetcher: typeof fetch = fetch, now: () => number = Date.now): AccessKeySource {
  let keys = new Map<string, CryptoKey>();
  let loadedAt = 0;
  let attemptedAt = 0;
  let inFlight: Promise<Map<string, CryptoKey>> | null = null;

  const load = async (): Promise<Map<string, CryptoKey>> => {
    try {
      const response = await fetcher(`${teamDomain}/cdn-cgi/access/certs`, { signal: AbortSignal.timeout(5_000) });
      if (!response.ok) return keys;
      const body = (await response.json()) as { keys?: Array<JsonWebKey & { kid?: unknown; alg?: unknown }> };
      const next = new Map<string, CryptoKey>();
      for (const jwk of body.keys ?? []) {
        if (jwk.kty !== 'RSA' || typeof jwk.kid !== 'string' || (jwk.alg !== undefined && jwk.alg !== 'RS256')) continue;
        try {
          next.set(jwk.kid, await crypto.subtle.importKey('jwk', { kty: 'RSA', n: jwk.n, e: jwk.e }, RS256, false, ['verify']));
        } catch {
          // One unusable key never discards the others.
        }
      }
      if (next.size > 0) {
        keys = next;
        loadedAt = now();
      }
      return keys;
    } catch {
      return keys;
    }
  };

  return {
    async keys(refresh) {
      const fresh = keys.size > 0 && now() - loadedAt < KEYS_MAX_AGE_MS;
      if (fresh && (!refresh || now() - attemptedAt < KEYS_MIN_REFETCH_MS)) return keys;
      if (!inFlight) {
        attemptedAt = now();
        inFlight = load().finally(() => { inFlight = null; });
      }
      return inFlight;
    },
  };
}

function decodeJson(part: string): Record<string, unknown> | null {
  try {
    const value = JSON.parse(base64UrlToText(part));
    return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** The person this request belongs to, or null. Never throws. */
export async function verifyAccessJwt(
  token: string | null,
  config: AccessConfig,
  source: AccessKeySource,
  nowSeconds: number,
): Promise<AccessIdentity | null> {
  if (!token || token.length > 8192) return null;
  const parts = token.split('.');
  if (parts.length !== 3 || parts.some((part) => !/^[A-Za-z0-9_-]+$/.test(part))) return null;
  const header = decodeJson(parts[0]);
  const payload = decodeJson(parts[1]);
  if (!header || !payload || header.alg !== 'RS256' || typeof header.kid !== 'string') return null;

  let key = (await source.keys(false)).get(header.kid);
  if (!key) key = (await source.keys(true)).get(header.kid);
  if (!key) return null;
  let signatureOk = false;
  try {
    signatureOk = await crypto.subtle.verify(RS256, key, base64UrlToBytes(parts[2]), new TextEncoder().encode(`${parts[0]}.${parts[1]}`));
  } catch {
    return null;
  }
  if (!signatureOk) return null;

  const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
  if (payload.iss !== config.teamDomain || !audiences.includes(config.audience) || payload.type !== 'app') return null;
  const exp = payload.exp;
  if (typeof exp !== 'number' || exp + CLOCK_SKEW_SECONDS <= nowSeconds) return null;
  for (const claim of ['iat', 'nbf'] as const) {
    const value = payload[claim];
    if (value !== undefined && (typeof value !== 'number' || value - CLOCK_SKEW_SECONDS > nowSeconds)) return null;
  }
  const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
  const sub = typeof payload.sub === 'string' ? payload.sub : '';
  if (!email || !sub || email.length > 254 || !/^[^\s@]+@[^\s@]+$/.test(email)) return null;
  return { email, sub, exp };
}
