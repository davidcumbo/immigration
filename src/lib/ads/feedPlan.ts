/**
 * The Feed's ad plan (placement FEED), as a pure function of what is loaded — no React, no network —
 * so the rules are tested directly (feedAds.test.ts). feedAds.ts wraps it in the hook the Feed uses.
 *
 * Feed-specific rules: a slot every `feed_spacing_min`–`feed_spacing_max` items (never first), and
 * a slot's CONTEXT is the text of the posts right around it — the three before and the one after —
 * so an ad set aimed at "study abroad" appears next to a post about studying abroad.
 */

import { detectAdContexts, feedItemText } from './contexts';
import { chooseAdForSlot, deliverySession, slotPositions } from './delivery';
import { readAdDayCounts, readHiddenAds } from './readerState';
import type { AdInventory, AdSlotChoice, AdViewer } from './types';

export interface FeedAdPlan {
  /** The ad that follows the `realCount`-th item (1-based), if a slot falls there. */
  adAt(realCount: number): AdSlotChoice | undefined;
}

export const EMPTY_FEED_AD_PLAN: FeedAdPlan = Object.freeze({ adAt: () => undefined });

const CONTEXT_BEFORE = 3;
const CONTEXT_AFTER = 1;

export function buildFeedAdPlan(
  inventory: AdInventory | null,
  viewer: AdViewer | null,
  items: readonly unknown[],
  now: number,
): FeedAdPlan {
  if (!inventory || !viewer || inventory.units.length === 0 || items.length === 0) return EMPTY_FEED_AD_PLAN;
  const session = deliverySession(viewer.userId, now);
  const config = inventory.config;
  const positions = slotPositions(config.feedSpacingMin, config.feedSpacingMax, session.seed, items.length);
  const slotByPosition = new Map(positions.map((position, index) => [position, index]));
  const allowedContexts = config.contexts.length > 0 ? new Set(config.contexts.map((c) => c.code)) : undefined;
  const decided = new Map<number, AdSlotChoice | undefined>();

  return {
    adAt(realCount: number) {
      if (decided.has(realCount)) return decided.get(realCount);
      const slotIndex = slotByPosition.get(realCount);
      let choice: AdSlotChoice | undefined;
      if (slotIndex !== undefined) {
        const around = items.slice(Math.max(0, realCount - CONTEXT_BEFORE), realCount + CONTEXT_AFTER);
        const text = around.map((item) => feedItemText(item)).join(' ');
        choice = chooseAdForSlot(session, {
          inventory,
          viewer,
          placement: 'FEED',
          surfaceKey: 'FEED',
          slotIndex,
          surface: { contexts: detectAdContexts(text, allowedContexts) },
          hidden: readHiddenAds(viewer.userId),
          counts: readAdDayCounts(viewer.userId, now),
          now,
        }) ?? undefined;
      }
      decided.set(realCount, choice);
      return choice;
    },
  };
}
