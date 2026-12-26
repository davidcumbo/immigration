/**
 * Feed auth — local ES256 verification, extracted from worker/index.ts.
 *
 * Production runs AUTH_REMOTE_CHECK=local, and this Worker reproduces exactly
 * that mode — nothing else:
 *
 *   1. Verify the access token's ES256 signature against the Supabase JWKS
 *      (pinned algorithm, never taken from the token — the classic
 *      algorithm-confusion bug), plus expiry.
 *   2. Check the KV denylist (ban / account-delete / explicit revoke) via
 *      worker/auth/denylist.ts.
 *   3. Return the `sub` (user id), or null.
 *
 * What this deliberately does NOT do (see ADR 0001 §5):
 * - No GET /auth/v1/user per request. The monolith's own comments record that
 *   this turned the Worker into an amplifier pointed at Auth during load
 *   testing — and the feed is the hottest route on the platform.
 * - No "shared" / "always" remote-check modes, no in-flight joining, no
 *   getUserIdFresh. Those stay in `immigration` for the money/storage/AI routes
 *   that need them. If AUTH_REMOTE_CHECK is ever changed away from "local" in
 *   immigration, this Worker still verifies locally (the production default).
 *
 * Source: worker/index.ts, "Local access-token verification (ES256)" section
 * (verifyAccessTokenLocally, loadJwks, fetchJwks, readJwksFromKv,
 * importEs256Jwks, base64UrlToBytes) + the local branch of getUserId().
 * Adapted only in: the Env type is this Worker's own (no 1 700-line Env),
 * FETCH_TIMEOUT.AUTH_MS is inlined (10 000), and the denylist comes from
 * worker/auth/denylist.ts instead of the monolith's re-export.
 */

import { isAuthDenied } from '../worker/auth/denylist';

export interface FeedAuthEnv {
  SUPABASE_URL: string;
  SUPABASE_ANON_KEY: string;
  CACHE_KV?: KVNamespace;
}

const FETCH_TIMEOUT_AUTH_MS = 10_000;
const JWKS_MIN_REFETCH_MS = 60_000; // floor between JWKS fetches, so an unknown kid cannot be used to hammer the JWKS endpoint
const JWKS_MAX_AGE_MS = 10 * 60_000;
const JWKS_KV_KEY = 'auth:jwks:es256:v1';
const JWKS_KV_TTL_SECONDS = 6 * 60 * 60; // shared across isolates — cold starts must not depend on Auth/JWKS HTTP

/** "Bearer <token>" → token, anything else → null. Same as worker/index.ts. */
export function getBearerToken(request: Request): string | null {
  const auth = request.headers.get('Authorization') || '';
  return auth.startsWith('Bearer ') ? auth.slice(7) : null;
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded = value.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function importEs256Jwks(keys: unknown): Promise<Map<string, CryptoKey>> {
  const imported = new Map<string, CryptoKey>();
  if (!Array.isArray(keys)) return imported;
  for (const jwk of keys) {
    if (!jwk || typeof jwk !== 'object' || Array.isArray(jwk)) continue;
    const row = jwk as Record<string, unknown>;
    if (row.kty !== 'EC' || row.alg !== 'ES256' || typeof row.kid !== 'string') continue;
    try {
      imported.set(
        row.kid,
        await crypto.subtle.importKey('jwk', row as unknown as JsonWebKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify']),
      );
    } catch {
      // A single unusable key must not discard the rest of the set.
    }
  }
  return imported;
}

let jwksKeys: Map<string, CryptoKey> | null = null;
let jwksFetchedAt = 0;
let jwksLoadedAt = 0;
let jwksLoadInFlight: Promise<Map<string, CryptoKey> | null> | null = null;

async function readJwksFromKv(env: FeedAuthEnv): Promise<Map<string, CryptoKey> | null> {
  if (!env.CACHE_KV) return null;
  try {
    const body = await env.CACHE_KV.get<{ keys?: unknown }>(JWKS_KV_KEY, { type: 'json' });
    if (!body?.keys) return null;
    const imported = await importEs256Jwks(body.keys);
    if (imported.size === 0) return null;
    jwksKeys = imported;
    jwksLoadedAt = Date.now();
    return jwksKeys;
  } catch {
    return null;
  }
}

/** Fetches and imports the project's ES256 public keys. Returns null if they cannot be loaded. */
async function fetchJwks(env: FeedAuthEnv): Promise<Map<string, CryptoKey> | null> {
  try {
    const response = await fetch(`${env.SUPABASE_URL}/auth/v1/.well-known/jwks.json`, {
      headers: { apikey: env.SUPABASE_ANON_KEY },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_AUTH_MS),
    });
    if (!response.ok) return (await readJwksFromKv(env)) ?? jwksKeys;
    const body = (await response.json()) as { keys?: Array<Record<string, unknown>> };
    const imported = await importEs256Jwks(body.keys ?? []);
    if (imported.size === 0) return (await readJwksFromKv(env)) ?? jwksKeys;
    jwksKeys = imported;
    jwksLoadedAt = Date.now();
    if (env.CACHE_KV) {
      try {
        await env.CACHE_KV.put(JWKS_KV_KEY, JSON.stringify({ keys: body.keys ?? [] }), {
          expirationTtl: JWKS_KV_TTL_SECONDS,
        });
      } catch {
        // Isolate memory still holds the keys; the next isolate will refetch or read KV later.
      }
    }
    return jwksKeys;
  } catch {
    return (await readJwksFromKv(env)) ?? jwksKeys;
  }
}

async function loadJwks(env: FeedAuthEnv, force = false): Promise<Map<string, CryptoKey> | null> {
  if (jwksLoadInFlight) return jwksLoadInFlight;
  const now = Date.now();
  const stale = Boolean(jwksKeys && now - jwksLoadedAt >= JWKS_MAX_AGE_MS);
  // Keep the last good set while refreshing — never null it first. Under OOM/load a failed
  // JWKS refetch used to leave keys=null → "unknown" → Auth storm (401s) in local mode.
  if (!force && jwksKeys && !stale) return jwksKeys;
  if (jwksKeys && now - jwksFetchedAt < JWKS_MIN_REFETCH_MS) return jwksKeys;
  jwksFetchedAt = now;
  // KV read + HTTP refresh share one in-flight promise so concurrent page opens do not interleave
  // unverified gaps.
  jwksLoadInFlight = (async () => {
    if (!force) {
      const fromKv = await readJwksFromKv(env);
      if (fromKv) return fromKv;
    }
    return (await fetchJwks(env)) ?? jwksKeys;
  })();
  try {
    return await jwksLoadInFlight;
  } finally {
    jwksLoadInFlight = null;
  }
}

export type LocalVerifyResult =
  | { state: 'valid'; sub: string; sessionId: string | null }
  | { state: 'invalid' | 'unknown' };

/**
 * Verifies the signature and expiry locally.
 *   "valid"    — genuine, unexpired token; `sub` is trustworthy
 *   "invalid"  — provably not ours (bad signature/expired/malformed): reject with no network call
 *   "unknown"  — cannot decide here (unrecognised alg, JWKS unavailable): reject here too —
 *                unlike the monolith, this Worker has no remote-check fallback (ADR 0001 §5),
 *                so "unknown" is treated as "invalid" by getFeedUserId below.
 */
export async function verifyAccessTokenLocally(
  token: string,
  env: FeedAuthEnv,
): Promise<LocalVerifyResult> {
  const parts = token.split('.');
  if (parts.length !== 3) return { state: 'invalid' };

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[0])));
    payload = JSON.parse(new TextDecoder().decode(base64UrlToBytes(parts[1])));
  } catch {
    return { state: 'invalid' };
  }

  if (!header || typeof header !== 'object' || Array.isArray(header)
    || !payload || typeof payload !== 'object' || Array.isArray(payload)) return { state: 'invalid' };
  const nowSeconds = Math.floor(Date.now() / 1000);
  if (typeof payload.exp !== 'number' || !Number.isFinite(payload.exp) || payload.exp <= nowSeconds) return { state: 'invalid' };
  if (payload.nbf !== undefined && (typeof payload.nbf !== 'number' || !Number.isFinite(payload.nbf) || payload.nbf > nowSeconds)) return { state: 'invalid' };

  // Pinned algorithm — never taken from the token to select a verifier.
  if (header.alg !== 'ES256' || typeof header.kid !== 'string') return { state: 'invalid' };

  let keys = await loadJwks(env);
  if (!keys) return { state: 'unknown' };
  let key = keys?.get(header.kid);
  if (!key) {
    // Unknown kid: the signing key may have rotated. Re-fetch once (rate-floored above).
    keys = await loadJwks(env, true);
    if (!keys) return { state: 'unknown' };
    key = keys?.get(header.kid);
  }
  if (!key) return { state: 'invalid' };

  let signatureOk = false;
  try {
    signatureOk = await crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' },
      key,
      base64UrlToBytes(parts[2]),
      new TextEncoder().encode(`${parts[0]}.${parts[1]}`),
    );
  } catch {
    return { state: 'invalid' };
  }
  if (!signatureOk) return { state: 'invalid' };

  if (typeof payload.sub !== 'string' || payload.sub.length === 0) return { state: 'invalid' };
  const sessionId = typeof payload.session_id === 'string'
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(payload.session_id)
    ? payload.session_id
    : null;

  return { state: 'valid', sub: payload.sub, sessionId };
}

/**
 * The feed's getUserId — the local branch of the monolith's getUserId() only.
 * ES256 signature + expiry, then the KV denylist. No Auth call on the hot path.
 * "unknown" (JWKS unavailable) is a rejection here: there is no remote fallback
 * in this Worker, and serving a feed page to an unverified caller would be worse
 * than a 401 the client already handles by falling back to the direct RPC.
 */
export async function getFeedUserId(token: string | null, env: FeedAuthEnv): Promise<string | null> {
  if (!token) return null;
  let local = await verifyAccessTokenLocally(token, env);
  if (local.state === 'invalid') return null;
  // Cold isolate: JWKS may land a moment after the first verify. Re-check once so a genuine
  // token is not stuck as "unknown".
  if (local.state === 'unknown') {
    await loadJwks(env, true);
    local = await verifyAccessTokenLocally(token, env);
  }
  // Explicit re-check after the retry: only the 'valid' variant carries sub/sessionId.
  if (local.state !== 'valid') return null;
  if (await isAuthDenied(env, local.sub, local.sessionId)) return null;
  return local.sub;
}
