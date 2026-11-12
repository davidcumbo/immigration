/**
 * Auth denylist — Instagram-style edge revocation without hitting GoTrue on every request.
 *
 * Hot path (AUTH_REMOTE_CHECK=local): ES256 signature + expiry, then a KV lookup for ban /
 * account-delete / explicit revoke. Money/storage/AI still use getUserIdFresh → Auth.
 *
 * Keys never hold the JWT. TTL ≥ access-token lifetime so a ban outlives every outstanding token.
 */

export const AUTH_DENY_USER_PREFIX = 'auth:deny:u:';
export const AUTH_DENY_SESSION_PREFIX = 'auth:deny:s:';
/** 24h — covers raised jwt_exp soak windows and normal 1h tokens with margin. */
export const AUTH_DENY_TTL_SECONDS = 86_400;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type AuthDenyKv = Pick<KVNamespace, 'get' | 'put' | 'delete'>;

export function authDenyUserKey(userId: string): string {
  return `${AUTH_DENY_USER_PREFIX}${userId.toLowerCase()}`;
}

export function authDenySessionKey(sessionId: string): string {
  return `${AUTH_DENY_SESSION_PREFIX}${sessionId.toLowerCase()}`;
}

export async function isAuthDenied(
  env: { CACHE_KV?: AuthDenyKv },
  userId: string,
  sessionId?: string | null,
): Promise<boolean> {
  if (!env.CACHE_KV) return false;
  if (!UUID_RE.test(userId)) return false;
  try {
    const userHit = await env.CACHE_KV.get(authDenyUserKey(userId));
    if (userHit != null) return true;
    if (sessionId && UUID_RE.test(sessionId)) {
      const sessionHit = await env.CACHE_KV.get(authDenySessionKey(sessionId));
      if (sessionHit != null) return true;
    }
  } catch {
    // Fail open on KV outage for reads that already passed ES256: Auth Fresh still gates money.
    return false;
  }
  return false;
}

export async function denyAuthUser(
  env: { CACHE_KV?: AuthDenyKv },
  userId: string,
  reason: 'ban' | 'delete' | 'revoke' = 'ban',
): Promise<boolean> {
  if (!env.CACHE_KV || !UUID_RE.test(userId)) return false;
  try {
    await env.CACHE_KV.put(authDenyUserKey(userId), JSON.stringify({ r: reason, at: Date.now() }), {
      expirationTtl: AUTH_DENY_TTL_SECONDS,
    });
    return true;
  } catch {
    return false;
  }
}

export async function clearAuthDenyUser(env: { CACHE_KV?: AuthDenyKv }, userId: string): Promise<void> {
  if (!env.CACHE_KV || !UUID_RE.test(userId)) return;
  try {
    await env.CACHE_KV.delete(authDenyUserKey(userId));
  } catch {
    /* ignore */
  }
}
