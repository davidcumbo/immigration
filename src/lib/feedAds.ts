/**
 * Feed ads — the sponsored cards between posts on Home (HIMMIH Ads delivery v2, placement FEED).
 *
 * Built on the shared engine in src/lib/ads/: the one edge-cached inventory, the reader's signals,
 * the targeting rules, the delivery session (spacing, caps, rotation). Where the slots fall and what
 * a slot's context is are the Feed's own rules, in ads/feedPlan.ts.
 *
 * Only ever called from a signed-in Feed render (`enabled: !isAnonymous`): a logged-out visitor
 * gets a static landing view with no queries at all, and never an ad.
 */

import { useEffect, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { releaseUnseenSlots } from './ads/delivery';
import { useAdInventory } from './ads/inventory';
import { useAdViewer } from './ads/viewer';
import { buildFeedAdPlan, EMPTY_FEED_AD_PLAN, type FeedAdPlan } from './ads/feedPlan';
import type { AdSlotChoice } from './ads/types';

export type FeedAd = AdSlotChoice;
export type { FeedAdPlan };

/**
 * The Feed's ad plan for the items currently loaded. A new plan is built when the items, the
 * inventory or the reader change; the delivery session underneath keeps every slot already decided
 * on the same ad, so nothing shifts under the reader's thumb.
 */
export function useFeedAds(options: { enabled?: boolean; items: readonly unknown[] }): FeedAdPlan {
  const { enabled = true, items } = options;
  const { session } = useAuth();
  const active = enabled && !!session;
  const { inventory } = useAdInventory(active);
  const viewer = useAdViewer(active);
  // Leaving the Feed lets go of the slots the reader never scrolled to (delivery.ts): left
  // counted, they would keep the next surface from showing those ads.
  useEffect(() => (active ? () => releaseUnseenSlots('FEED') : undefined), [active]);

  return useMemo(
    () => (active ? buildFeedAdPlan(inventory, viewer, items, Date.now()) : EMPTY_FEED_AD_PLAN),
    [active, inventory, viewer, items],
  );
}

/** The ad that follows the `realCount`-th feed item, if any (Feed.tsx calls this per item). */
export function adForFeedSlot(plan: FeedAdPlan, realCount: number): FeedAd | undefined {
  return plan.adAt(realCount);
}
