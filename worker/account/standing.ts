/**
 * GET /api/account/standing — what the platform holds against the signed-in member's account
 * (Settings › Estado da conta; src/components/settings/AccountStatus.tsx is the screen).
 *
 * Today: how many of the member's own posts moderation refused. Read AS THE MEMBER through
 * PostgREST (RLS: an author always sees their own posts, whatever their status), so the route
 * can never show one member another's record. Never cached; the count is capped, a screen says
 * "500 or more" rather than paging through a history nobody reads.
 */

export const ACCOUNT_STANDING_ROUTE = '/api/account/standing';
export const REMOVED_POSTS_CAP = 500;
const PER_ACCOUNT_PER_MINUTE = 30;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface AccountStanding {
  removed_posts: number;
  /** True when the count hit the cap: there are at least that many. */
  removed_posts_capped: boolean;
}

export interface AccountStandingDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string): Promise<string | null>;
  allowRateLimit(key: string, kind: string, windowSeconds: number, max: number): Promise<boolean>;
  /** A PostgREST read as the member (worker/supabaseRpc.ts callUserSelect). */
  callUserSelect(query: string, token: string): Promise<{ ok: boolean; status: number; data: unknown }>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
}

/** The member's own posts that moderation refused; the id only, up to the cap. */
export function removedPostsQuery(userId: string): string {
  return `posts?select=id&author_id=eq.${userId}&status=eq.rejected&limit=${REMOVED_POSTS_CAP}`;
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
  const standing: AccountStanding = { removed_posts: result.data.length, removed_posts_capped: result.data.length >= REMOVED_POSTS_CAP };
  return deps.json({ ok: true, standing }, 200, { 'Cache-Control': 'no-store' });
}
