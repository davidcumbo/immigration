/**
 * Step 1: telling the two inventories apart.
 *
 * "Followed" means this reader asked for it — they accompany the author, they follow the
 * business page, or it is their own. Everything else is discovery, and that is the half the
 * budget governs. The sets come from one cached read (./client.ts) and are capped there, so a
 * reader who accompanies thousands of accounts is classified on the most recent of them rather
 * than on a payload that grows without limit.
 *
 * An UNRESOLVED profile classifies nothing as followed, which is the safe direction: the
 * inventory then reads as all-discovery, the budget's inventory term stays at its base (the
 * sample is treated as what it is), and the mixer has nothing to promote — the feed is served
 * as it arrives, exactly as it was before this engine existed.
 */

import type { DiscoveryProfile } from './types';

export interface FeedItemLike {
  type: string;
  id: string;
  authorUserId?: string | null;
  author?: { id?: string | null; isBusiness?: boolean } | null;
  authorId?: string | null;
  posts?: ReadonlyArray<{ user_id?: string | null }> | null;
}

/** The accounts whose content counts as followed, as a test over feed items. */
export function createFollowedTest(
  profile: DiscoveryProfile,
  viewerId: string | undefined,
): (item: FeedItemLike) => boolean {
  const users = new Set(profile.followedUserIds);
  const businesses = new Set(profile.followedBusinessIds);
  if (viewerId) users.add(viewerId);

  return (item) => {
    if (!item) return false;
    switch (item.type) {
      case 'post': {
        if (item.author?.isBusiness && item.author.id && businesses.has(item.author.id)) return true;
        return Boolean(item.authorUserId && users.has(item.authorUserId));
      }
      case 'turismo_group': {
        const author = item.authorId ?? item.posts?.[0]?.user_id ?? null;
        return Boolean(author && users.has(author));
      }
      case 'turismo_journey':
        return Boolean(item.author?.id && users.has(item.author.id));
      default:
        // Events, help requests and the platform's own rails belong to nobody in particular:
        // they are not discovery and not followed, and the budget ignores them.
        return false;
    }
  };
}

/** The reader's own posts, journeys and story rows. */
export function createOwnTest(viewerId: string | undefined): (item: FeedItemLike) => boolean {
  if (!viewerId) return () => false;
  return (item) => {
    if (!item) return false;
    if (item.type === 'turismo_group') return (item.authorId ?? item.posts?.[0]?.user_id) === viewerId;
    if (item.type === 'turismo_journey') return item.author?.id === viewerId;
    return item.authorUserId === viewerId;
  };
}

/** The item kinds the inventory is measured over — the ones that have an owner. */
export function isOwnedFeedItem(item: FeedItemLike): boolean {
  return item.type === 'post' || item.type === 'turismo_group' || item.type === 'turismo_journey';
}
