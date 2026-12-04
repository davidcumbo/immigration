/**
 * Home-feed eyebrow copy for a group topic — chosen from the same signals the
 * ranking already exposes (membership, sparse viral boost, affinity fallback).
 */

import type { GroupTopicFeedCard } from './groupTopicFeed';

export type GroupTopicFeedLabelKey =
  | 'groupTopicFeedLabelFeatured'
  | 'groupTopicFeedLabelTrending'
  | 'groupTopicFeedLabelSuggested';

/**
 * Pick the eyebrow for a card:
 * - member of the group → featured ("tema em destaque")
 * - sparse / viral platform push → trending ("tema da atualidade")
 * - otherwise → personal suggestion ("tema que pode ser interessante para ti")
 */
export function groupTopicFeedLabelKey(
  topic: Pick<GroupTopicFeedCard, 'is_member' | 'viral'>,
): GroupTopicFeedLabelKey {
  if (topic.is_member) return 'groupTopicFeedLabelFeatured';
  if (topic.viral) return 'groupTopicFeedLabelTrending';
  return 'groupTopicFeedLabelSuggested';
}
