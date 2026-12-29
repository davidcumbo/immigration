/**
 * GET /api/shorts/viral — the Shorts viral feed, ranked at the edge instead of in Postgres.
 *
 * WHY. Measured on production on 2026-10-09 over 36 days of pg_stat_statements, `shorts_viral_feed`
 * is 10 873 calls at 17.5 ms, 190 198 ms of database time, and it goes browser → PostgREST →
 * Postgres with no cache anywhere. Every viewer re-runs the same ranking for themselves. The
 * ranking is identical for everyone; only the ordering weights differ, and those come from the
 * viewer's own cached vector.
 *
 * WHAT THIS REUSES, AND WHY NOTHING NEW WAS BUILT. The Home aggregator already does this exact job
 * for its Home Shorts rail (up to ten posters), so this route is composition, not new machinery:
 *
 *   loadShortPool        `feed_pool_shorts_viral` under cacheKeys.feedPool('shorts_viral'), TTL
 *                        FEED_POOL (10 min), refreshed by the Worker's cron every 5 min. ZERO
 *                        `auth.uid()`, so it is safe to share — and verified on production to carry
 *                        the WHOLE card: every field `shorts_get_one` returns except the three
 *                        viewer booleans. Nothing had to be hydrated.
 *   loadViewerVector     `feed_viewer_vector` under cacheKeys.feedViewer(userId), TTL 10 min. Holds
 *                        likedShorts / savedShorts / followedBusinesses, which is where
 *                        `rankViralShorts` gets viewer_liked / viewer_saved / viewer_following —
 *                        invalidated on the toggles the Worker handles itself, so a like the viewer
 *                        just made is not stale. It also holds `excludedUsers` (blocks AND mutes),
 *                        which the ranker applies — parity with the SQL feeds' rec_excluded_user_ids.
 *   loadRankerSettings   the shared ranking knobs, TTL 5 min.
 *   rankViralShorts      the same ranker the Home row uses, so the two surfaces cannot drift.
 *   rec_blocked_among    the per-viewer block check, once for the whole page.
 *
 * So on a warm path this answers with ONE database call (the block check) instead of one ranking
 * query per request, and the ranking itself stops touching Postgres entirely.
 *
 * WHAT IS NOT CACHED, DELIBERATELY. Nothing per-viewer is ever written to a shared key. The pool is
 * shared because it has no viewer state in it; the vector is keyed by user id; the block check is
 * never cached at all. `shorts_viral_feed` and `shorts_get_one` could NOT simply be cached, which is
 * the whole reason this route exists: both return `viewer_liked`, `viewer_saved` and
 * `viewer_following` computed from `auth.uid()`, and a shared entry holding those would show one
 * member's likes and saves to everyone else.
 *
 * WHAT WAS TRIED AND WITHDRAWN THE SAME DAY. Routes for the Search grid (shorts_browse_feed) and
 * one Short by id (shorts_get_one) were written on 2026-10-09 and reverted before shipping, on an
 * adversarial review that measured rather than argued: neither reduces database calls (1 → 1 on
 * the hot path, 1 → 2 for per-viewer cases), browse is the cheapest feed there is (6.97 ms, no
 * ranking to save; its real scaling defect is a missing index on published_at), and both carried
 * real regressions — muted authors reappearing, the author and a moderator losing their own view,
 * an existence oracle, a page that comes up short, and `[]` being truthy in the client so the
 * fallback never fired. The shared SQL they relied on also leaked followers-only rows to any member
 * while it was granted to `authenticated`; see migration 20261009180000. The viral route survived
 * the same review: the vector path applies `excludedUsers` and an empty page is a true answer here.
 *
 * 404 SHORTS_EDGE_OFF while the switch excludes the caller, so the client falls back to today's
 * direct RPC with no error surface — the same shape the aggregator uses (404 AGGREGATOR_OFF).
 */
import { inRollout, parseRolloutPercent } from './platform/rollout';
import { callUserRpc } from './supabaseRpc';
import {
  loadRankerSettings, loadShortPool, loadViewerVector, type LeavesEnv,
} from './feed/leaves';
import { rankViralShorts, type RankedShort } from './feed/ranker';
import { dropLimitedReach } from './trust/reachFilter';

export const SHORTS_VIRAL_ROUTE = '/api/shorts/viral';

/** Matches the client's own ceiling in src/lib/shortsClient.ts; the ranker clamps to 30 as well. */
const MAX_LIMIT = 30;
const DEFAULT_LIMIT = 10;
/** A page cannot be deduplicated against an unbounded list of ids. */
const MAX_EXCLUDE = 200;

const ROLLOUT_FEATURE = 'shorts_edge';

export interface ShortsFeedEnv extends LeavesEnv {
  /** "off" (default) | "on" — serve the Shorts viral feed from the edge. */
  SHORTS_EDGE?: string;
  /** 0–100, share of accounts served while "on" (default 100). */
  SHORTS_EDGE_PERCENT?: string;
}

export interface ShortsFeedDeps {
  getBearerToken: (request: Request) => string | null;
  getUserId: (token: string) => Promise<string | null>;
  json: (body: unknown, status?: number) => Response;
}

/** True only for the exact string "on", and only for accounts inside the rollout share. */
export function shortsEdgeServes(env: ShortsFeedEnv, userId: string): boolean {
  if ((env.SHORTS_EDGE ?? 'off').trim().toLowerCase() !== 'on') return false;
  return inRollout(ROLLOUT_FEATURE, userId, parseRolloutPercent(env.SHORTS_EDGE_PERCENT, 100));
}

function parseLimit(raw: string | null): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_LIMIT;
  return Math.max(1, Math.min(MAX_LIMIT, Math.trunc(n)));
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Session dedup ids from the query string: uuids only, bounded, de-duplicated. */
function parseExclude(raw: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  for (const part of raw.split(',')) {
    const id = part.trim();
    if (UUID.test(id)) seen.add(id);
    if (seen.size >= MAX_EXCLUDE) break;
  }
  return [...seen];
}

/**
 * The viewer's blocked authors among this page's. One call, never cached.
 *
 * Returns null when the answer is UNKNOWN, and the caller turns that into a 404 so the client falls
 * back to the direct RPC, which applies the block filter in SQL. Failing this check open would show
 * a blocked author's video; failing it closed would hand back an empty feed. Sending the viewer to a
 * path that still filters correctly is better than either.
 *
 * `!result.ok` is part of "unknown" on purpose: `callUserRpc` resolves rather than throwing on a
 * non-2xx, so a 500 from PostgREST arrives here as a value, not as an exception. Treating only the
 * thrown case as a failure is what made an earlier version of this function fail OPEN. And
 * `callUserRpc` turns an unparseable 2xx body into `{}`, so the answer must positively be an array.
 */
async function blockedAmong(env: ShortsFeedEnv, token: string, authorIds: readonly string[]): Promise<Set<string> | null> {
  if (authorIds.length === 0) return new Set();
  try {
    const result = await callUserRpc('rec_blocked_among', { p_ids: authorIds }, token, env);
    if (!result.ok || !Array.isArray(result.data)) return null;
    return new Set(result.data.filter((id): id is string => typeof id === 'string'));
  } catch {
    return null;
  }
}

export async function handleShortsViral(
  request: Request,
  env: ShortsFeedEnv,
  deps: ShortsFeedDeps,
): Promise<Response> {
  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await deps.getUserId(token);
  if (!userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);

  if (!shortsEdgeServes(env, userId)) {
    return deps.json({ error: 'Not found.', code: 'SHORTS_EDGE_OFF' }, 404);
  }

  const url = new URL(request.url);
  const limit = parseLimit(url.searchParams.get('limit'));
  const exclude = parseExclude(url.searchParams.get('exclude'));

  let shorts: RankedShort[];
  try {
    const [pool, vector, settings] = await Promise.all([
      loadShortPool(env, token),
      loadViewerVector(env, token, userId),
      loadRankerSettings(env, token),
    ]);
    shorts = rankViralShorts(pool, vector, settings, { nowMs: Date.now(), exclude, limit });
  } catch (error) {
    // A leaf that cannot be read is not an error the viewer should see: answering 404 sends the
    // client back to its direct RPC, which still works, instead of showing an empty feed.
    console.log(JSON.stringify({ msg: 'shorts_edge_unavailable', reason: (error as Error)?.name ?? 'unknown' }));
    return deps.json({ error: 'Not found.', code: 'SHORTS_EDGE_OFF' }, 404);
  }

  const authorIds = [...new Set(shorts.map((s) => s.author_user_id).filter((id): id is string => typeof id === 'string'))];
  const blocked = await blockedAmong(env, token, authorIds);
  if (!blocked) {
    // Unknown block state: send the client to its direct RPC, which filters in SQL. Never guess.
    console.log(JSON.stringify({ msg: 'shorts_edge_block_check_unknown' }));
    return deps.json({ error: 'Not found.', code: 'SHORTS_EDGE_OFF' }, 404);
  }
  const unblocked = shorts.filter((short) => !short.author_user_id || !blocked.has(short.author_user_id));
  // The shared pool lives for ten minutes. A Short limited after the pool was stored drops here.
  const visible = await dropLimitedReach(
    unblocked,
    userId,
    (short) => short.author_user_id ?? null,
    env,
  );

  return deps.json(visible);
}
