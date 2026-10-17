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
  journeys: Record<string, unknown>[];
  events: Record<string, unknown>[];
  help: Record<string, unknown>[];
}

function isRecordArray(value: unknown): value is Record<string, unknown>[] {
  return Array.isArray(value) && value.every((row) => typeof row === 'object' && row !== null);
}

/**
 * The four lists the feed is made of are required; `help` (the Community Help carousel) is a
 * secondary element and may be absent.
 *
 * It used to be required, and between mid-September and 2026-10-06 the SQL function stopped
 * returning it (a migration rebuilt the function from an older body —
 * supabase/migrations/20261007101000_feed_page_help_restored.sql). Every GET /api/feed/page then
 * failed with feed_page_rpc_shape and every Home open fell back to five direct database reads:
 * a missing secondary list took the whole shared cache down with it. A missing `help` now
 * reads as "no help requests on this page"; a missing core list is still refused.
 */
export function isFeedPagePayload(value: unknown): value is FeedPagePayload {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  return isRecordArray(payload.posts)
    && isRecordArray(payload.turismo)
    && isRecordArray(payload.journeys)
    && isRecordArray(payload.events)
    && (payload.help === undefined || isRecordArray(payload.help));
}

/** The page with no staff-only field on any of its posts (sharedPostRow.ts); the very page when none had one. */
function withoutStaffPostFields(payload: FeedPagePayload): FeedPagePayload {
  const posts = stripEach(payload.posts, withoutStaffFields);
  return posts === payload.posts ? payload : { ...payload, posts };
}

/** Fills the optional list so every caller sees the same shape. */
export function normalizeFeedPagePayload(payload: FeedPagePayload): FeedPagePayload {
  return Array.isArray(payload.help) ? payload : { ...payload, help: [] };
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
    validate: isFeedPagePayload,
    strip: withoutStaffPostFields,
    load: async () => {
      const fresh = await callJsonRpc(env, token, 'get_cached_feed_page', {
        p_page: page,
        p_turismo_cursor: turismoCursor,
      }, 'feed_page');
      if (!isFeedPagePayload(fresh)) throw new Error('feed_page_rpc_shape');
      return normalizeFeedPagePayload(fresh);
    },
  });
  return normalizeFeedPagePayload(payload);
}
