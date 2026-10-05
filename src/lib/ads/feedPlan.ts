/**
 * The Feed's ad plan (placement FEED), as a pure function of what is loaded — no React, no network —
 * so the rules are tested directly (feedPlan.test.ts). feedAds.ts wraps it in the hook the Feed uses.
 *
 * Feed-specific rules: a slot every `feed_spacing_min`–`feed_spacing_max` items (never first), and
 * a slot's CONTEXT is the text of the posts right around it — the three before and the one after —
 * so an ad set aimed at "study abroad" appears next to a post about studying abroad. The mechanics
 * are shared with the Explore grid (listPlan.ts).
 */

import { feedItemText } from './contexts';
import { buildListAdPlan, EMPTY_LIST_AD_PLAN, type ListAdPlan } from './listPlan';
import type { AdInventory, AdViewer } from './types';

export type FeedAdPlan = ListAdPlan;
export const EMPTY_FEED_AD_PLAN: FeedAdPlan = EMPTY_LIST_AD_PLAN;

export function buildFeedAdPlan(
  inventory: AdInventory | null,
  viewer: AdViewer | null,
  items: readonly unknown[],
  now: number,
): FeedAdPlan {
  return buildListAdPlan({
    inventory,
    viewer,
    items,
    now,
    placement: 'FEED',
    surfaceKey: 'FEED',
    spacingMin: inventory?.config.feedSpacingMin ?? 8,
    spacingMax: inventory?.config.feedSpacingMax ?? 12,
    // The Feed keeps the session's own positions (seed unchanged), as before.
    seedSalt: 0,
    textOf: (item) => feedItemText(item),
  });
}
