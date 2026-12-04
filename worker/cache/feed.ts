/**
 * Shared feed page cache. A miss performs exactly one authenticated PostgREST RPC.
 * The SQL RPC is SECURITY INVOKER and independently forces approved/published content,
 * so an owner or admin cannot warm the global cache with privileged rows.
 */
import { cacheGetOrSet } from './cache';
import { cacheKeys } from './keys';
import { callJsonRpc, type RpcEnv } from './rpc';
import { stripEach, withoutStaffFields } from './sharedPostRow';
import { TTL } from './ttl';

export interface FeedPagePayload {
  posts: Record<string, unknown>[];
  turismo: Record<string, unknown>[];
  events: Record<string, unknown>[];
  help: Record<string, unknown>[];
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every((row) => typeof row === 'object' && row !== null);
}

/**
 * The three lists the feed is made of are required; `help` (the Community Help carousel) is a
 * secondary element and may be absent.
 *
 * It used to be required, and between mid-September and 2026-10-06 the SQL function stopped
 * returning it (a migration rebuilt the function from an older body —
 * supabase/migrations/20261007101000_feed_page_help_restored.sql). Every GET /api/feed/page then
 * failed with feed_page_rpc_shape and every Home open fell back to five direct database reads:
 * a missing secondary list took the whole shared cache down with it. A missing `help` now
 * reads as "no help requests on this page"; a missing core list is still refused.
 *
 * Turismo interactive journeys (`journeys` in the RPC) are stripped on load — the Worker no
 * longer serves them; a legacy cache entry may still carry the key until it expires.
 */
export function isFeedPagePayload(value: unknown): value is FeedPagePayload {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  return isRecordArray(payload.posts)
    && isRecordArray(payload.turismo)
    && isRecordArray(payload.events)
    && (payload.help === undefined || isRecordArray(payload.help));
}

/** Drops turismo journey rows the RPC or an old cache entry may still carry. */
export function withoutTurismoJourneys(value: unknown): FeedPagePayload | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  const candidate = 'journeys' in record
    ? (({ journeys: _journeys, ...rest }) => rest)(record)
    : record;
  return isFeedPagePayload(candidate) ? (candidate as FeedPagePayload) : null;
}

/** Fills the optional list so every caller sees the same shape. */
export function normalizeFeedPagePayload(payload: FeedPagePayload): FeedPagePayload {
  return Array.isArray(payload.help) ? payload : { ...payload, help: [] };
}

/**
 * The page with no staff-only field on any of its posts (sharedPostRow.ts); the very page when
 * none had one. Also drops a legacy `journeys` key so old cache entries never leave the Worker.
 */
function withoutStaffPostFields(payload: FeedPagePayload): FeedPagePayload {
  payload = withoutTurismoJourneys(payload) ?? payload;
  const posts = stripEach(payload.posts, withoutStaffFields);
  const cleaned = posts === payload.posts ? payload : { ...payload, posts };
  return normalizeFeedPagePayload(cleaned);
}

export async function loadFeedPage(
  env: RpcEnv,
  token: string,
  page: number,
  turismoCursor: string | null,
): Promise<FeedPagePayload> {
  const payload = await cacheGetOrSet<FeedPagePayload>(env, {
    key: cacheKeys.feedPage(page, turismoCursor),
    ttlSeconds: TTL.FEED_PAGE,
    resource: 'feed_page',
    validate: (value): value is FeedPagePayload => withoutTurismoJourneys(value) !== null,
    strip: withoutStaffPostFields,
    load: async () => {
      const fresh = await callJsonRpc(env, token, 'get_cached_feed_page', {
        p_page: page,
        p_turismo_cursor: turismoCursor,
      }, 'feed_page');
      const stripped = withoutTurismoJourneys(fresh);
      if (!stripped) throw new Error('feed_page_rpc_shape');
      return normalizeFeedPagePayload(stripped);
    },
  });
  return normalizeFeedPagePayload(payload);
}