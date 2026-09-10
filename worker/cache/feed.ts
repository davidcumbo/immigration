/**
 * Shared feed page cache. A miss performs exactly one authenticated PostgREST RPC.
 * The SQL RPC is SECURITY INVOKER and independently forces approved/published content,
 * so an owner or admin cannot warm the global cache with privileged rows.
 */
import { cacheGetOrSet } from './cache';
import { cacheKeys } from './keys';
import { callJsonRpc, type RpcEnv } from './rpc';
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

export function isFeedPagePayload(value: unknown): value is FeedPagePayload {
  if (typeof value !== 'object' || value === null) return false;
  const payload = value as Record<string, unknown>;
  return isRecordArray(payload.posts)
    && isRecordArray(payload.turismo)
    && isRecordArray(payload.journeys)
    && isRecordArray(payload.events)
    && isRecordArray(payload.help);
}

export function loadFeedPage(
  env: RpcEnv,
  token: string,
  page: number,
  turismoCursor: string | null,
): Promise<FeedPagePayload> {
  return cacheGetOrSet<FeedPagePayload>(env, {
    key: cacheKeys.feedPage(page, turismoCursor),
    ttlSeconds: TTL.FEED_PAGE,
    resource: 'feed_page',
    validate: isFeedPagePayload,
    load: async () => {
      const payload = await callJsonRpc(env, token, 'get_cached_feed_page', {
        p_page: page,
        p_turismo_cursor: turismoCursor,
      }, 'feed_page');
      if (!isFeedPagePayload(payload)) throw new Error('feed_page_rpc_shape');
      return payload;
    },
  });
}
