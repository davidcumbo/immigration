/**
 * GET /api/account/standing — what the platform holds against the signed-in member's account
 * (Settings › Estado da conta; src/components/settings/AccountStatus.tsx is the screen).
 *
 * Removed posts (moderation refused) + trust snapshot (level, strikes, restrictions).
 * Read AS THE MEMBER. Never cached.
 */

export const ACCOUNT_STANDING_ROUTE = '/api/account/standing';
export const REMOVED_POSTS_CAP = 500;
const PER_ACCOUNT_PER_MINUTE = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TrustStanding {
  level: number;
  points: number;
  strikes: number;
  last_violation_at: string | null;
  restricted_dm: boolean;
  restrictions: Array<{ feature: string; until: string; reason: string }>;
}

export interface AccountStanding {
  removed_posts: number;
  /** True when the count hit the cap: there are at least that many. */
  removed_posts_capped: boolean;
  trust?: TrustStanding | null;
  /** True when this account already sent its one appeal. */
  appeal_used: boolean;
}

export interface AccountStandingDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string): Promise<string | null>;
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number): Promise<boolean>;
  /** A PostgREST read as the member (worker/supabaseRpc.ts callUserSelect). */
  callUserSelect(query: string, token: string): Promise<{ ok: boolean; status: number; data: unknown }>;
  /** Optional: trust_my_snapshot as the member. */
  callUserRpc?(fn: string, args: Record<string, unknown>, token: string): Promise<{ ok: boolean; status: number; data: unknown }>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
}

/** The member's own posts that moderation refused; the id only, up to the cap. */
export function removedPostsQuery(userId: string): string {
  return `posts?select=id&author_id=eq.${userId}&status=eq.rejected&limit=${REMOVED_POSTS_CAP}`;
}

/** The member's own appeal row, if the one appeal was already used. */
export function appealUsedQuery(userId: string): string {
  return `trust_appeals?select=status&user_id=eq.${userId}&limit=1`;
}

export function parseTrustStanding(data: unknown): TrustStanding | null {
  if (!data || typeof data !== 'object') return null;
  const row = data as Record<string, unknown>;
  const level = typeof row.level === 'number' && Number.isInteger(row.level) ? row.level : null;
  const points = typeof row.points === 'number' && Number.isInteger(row.points) ? row.points : null;
  const strikes = typeof row.strikes === 'number' && Number.isInteger(row.strikes) ? row.strikes : null;
  if (level === null || points === null || strikes === null) return null;
  const restrictionsRaw = Array.isArray(row.restrictions) ? row.restrictions : [];
  const restrictions: TrustStanding['restrictions'] = [];
  for (const item of restrictionsRaw) {
    if (!item || typeof item !== 'object') continue;
    const r = item as Record<string, unknown>;
    if (typeof r.feature !== 'string' || typeof r.until !== 'string' || typeof r.reason !== 'string') continue;
    restrictions.push({ feature: r.feature, until: r.until, reason: r.reason });
  }
  return {
    level,
    points,
    strikes,
    last_violation_at: typeof row.last_violation_at === 'string' ? row.last_violation_at : null,
    restricted_dm: row.restricted_dm === true,
    restrictions,
  };
}

export async function handleAccountStanding(request: Request, deps: AccountStandingDeps): Promise<Response> {
  if (request.method !== 'GET') return deps.json({ error: 'Method not allowed.' }, 405, { Allow: 'GET' });
  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await deps.getUserId(token);
  if (!userId || !UUID.test(userId)) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  if (!(await deps.allowRateLimit(userId, 'account_standing', 60, PER_ACCOUNT_PER_MINUTE))) {
    return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED' }, 429, { 'Retry-After': '60' });
  }
  const result = await deps.callUserSelect(removedPostsQuery(userId), token);
  if (!result.ok || !Array.isArray(result.data)) {
    return deps.json({ error: 'Standing unavailable.', code: 'ACCOUNT_STANDING_UNAVAILABLE' }, 503, { 'Retry-After': '60' });
  }
  let trust: TrustStanding | null = null;
  if (deps.callUserRpc) {
    const snap = await deps.callUserRpc('trust_my_snapshot', {}, token).catch(() => null);
    if (snap?.ok) trust = parseTrustStanding(snap.data);
  }
  const appeal = await deps.callUserSelect(appealUsedQuery(userId), token).catch(() => null);
  const standing: AccountStanding = {
    removed_posts: result.data.length,
    removed_posts_capped: result.data.length >= REMOVED_POSTS_CAP,
    trust,
    // A failed read leaves the form open. The submit path still refuses a second appeal.
    appeal_used: Boolean(appeal?.ok && Array.isArray(appeal.data) && appeal.data.length > 0),
  };
  return deps.json({ ok: true, standing }, 200, { 'Cache-Control': 'no-store' });
}
