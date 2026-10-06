import { supabase } from './supabase';
import { isMissingRpc } from './rpcFallback';
import { fetchBlockedAmong } from './recommendations/blocking';
import { fetchRecommendedOrder } from './recommendations/client';
import { EMPTY_FEED_OVERLAY_ANSWER, parseFeedOverlay, type FeedOverlayAnswer } from './feedOverlay';

/** See lib/sessionPulseFetch.ts: do not re-ask for a function known to be absent. */
let rpcMissing = false;

/** How many ranked ids a first page asks for — the engine limits the feed always used. */
export const FEED_RANK_LIMIT = 100;
export const FEED_STORY_RANK_LIMIT = 100;

export interface FeedOverlayRequest {
  viewerId: string;
  postIds: readonly string[];
  authorIds: readonly string[];
  /** Ask for the home-feed post ranking (a first page, unless its posts came pre-ranked). */
  rank: boolean;
  /** Ask for the story-author ranking (a first page). */
  storyRank: boolean;
}

/**
 * The viewer's overlay for the given ids: one RPC, or — until the function is deployed — the
 * six requests it replaces, in parallel. Throws when nothing could be read; the feed then
 * draws the page without it and asks again with the next page.
 */
export async function fetchFeedOverlay(request: FeedOverlayRequest): Promise<FeedOverlayAnswer> {
  const { viewerId, postIds, authorIds, rank, storyRank } = request;
  if (postIds.length === 0 && authorIds.length === 0 && !rank && !storyRank) return EMPTY_FEED_OVERLAY_ANSWER;

  if (!rpcMissing) {
    const { data, error } = await supabase.rpc('feed_viewer_overlay', {
      p_post_ids: [...postIds],
      p_author_ids: [...authorIds],
      p_rank_limit: rank ? FEED_RANK_LIMIT : 0,
      p_story_rank_limit: storyRank ? FEED_STORY_RANK_LIMIT : 0,
    });
    if (!error) return parseFeedOverlay(data);
    if (!isMissingRpc(error)) throw new Error(error.message || 'feed_viewer_overlay failed');
    rpcMissing = true;
  }

  // The previous shape: three interaction reads, the block check and the two rankings.
  const ids = [...postIds];
  const none = Promise.resolve({ data: [] as Array<{ post_id: string | null }>, error: null });
  const [stamps, reposts, saves, blocked, order, storyOrder] = await Promise.all([
    ids.length > 0 ? supabase.from('stamps').select('post_id').eq('author_id', viewerId).in('post_id', ids) : none,
    ids.length > 0 ? supabase.from('reposts').select('post_id').eq('author_id', viewerId).in('post_id', ids) : none,
    ids.length > 0
      ? supabase.from('saved_items').select('post_id').eq('user_id', viewerId).eq('item_type', 'post').in('post_id', ids)
      : none,
    authorIds.length > 0 ? fetchBlockedAmong([...authorIds]) : Promise.resolve(new Set<string>()),
    rank ? fetchRecommendedOrder('home_feed', FEED_RANK_LIMIT) : Promise.resolve([] as string[]),
    storyRank ? fetchRecommendedOrder('stories', FEED_STORY_RANK_LIMIT) : Promise.resolve([] as string[]),
  ]);
  for (const result of [stamps, reposts, saves]) {
    if (result.error) throw new Error(result.error.message);
  }
  const postIdsOf = (rows: Array<{ post_id: string | null }> | null) =>
    (rows || []).map((row) => row.post_id).filter((id): id is string => typeof id === 'string');
  return {
    stamped: postIdsOf(stamps.data),
    reposted: postIdsOf(reposts.data),
    saved: postIdsOf(saves.data),
    blocked: [...blocked],
    // An empty ranking from the fallback means "no ranking" (fetchRecommendedOrder returns []
    // on any failure), which is what null says.
    order: rank && order.length > 0 ? order : null,
    storyOrder: storyRank && storyOrder.length > 0 ? storyOrder : null,
  };
}
