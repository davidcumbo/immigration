/**
 * Sponsored Shorts — a full-screen ad among the Shorts (HIMMIH Ads delivery v2, placement SHORTS).
 * Same engine as the Feed and Explore (ads/listPlan.ts): slots every
 * `shorts_spacing_min`–`shorts_spacing_max` Shorts (never first), a slot's context taken from the
 * captions of the Shorts around it, the auction choosing between the eligible ads — video clips or
 * still images (an IMAGE unit fills the reel like a paused Short). A unit with neither a clip nor
 * an image is refused here rather than drawn as a black screen.
 *
 * Not on a business's own Shorts tab ('page'): a page's videos are not where a competitor's ad
 * belongs.
 */

import { useEffect, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { releaseUnseenSlots } from './ads/delivery';
import { useAdInventory } from './ads/inventory';
import { buildListAdPlan, EMPTY_LIST_AD_PLAN, type ListAdPlan } from './ads/listPlan';
import { useAdViewer } from './ads/viewer';
import type { ShortsSurface } from './shortsConfig';
import type { ShortFeedItem } from './shortsClient';
import { shortKeys, type ShortAdPlacement, type ShortSuggestionPlacement } from './shortsSuggestions';

/** Mixed into the delivery session's seed, so the Shorts' slots do not mirror the Feed's. */
const SHORTS_SEED_SALT = 0x53484f52;

export const SPONSORED_SHORTS_SURFACES: ReadonlySet<ShortsSurface> = new Set<ShortsSurface>(['for_you', 'following', 'direct']);

export function sponsoredShortsSurfaceKey(surface: ShortsSurface): string {
  return `SHORTS:${surface}`;
}

export function useSponsoredShorts(options: {
  enabled: boolean;
  surface: ShortsSurface;
  items: ReadonlyArray<{ caption?: string | null }>;
}): ListAdPlan {
  const { enabled, surface, items } = options;
  const { session } = useAuth();
  const active = enabled && !!session && SPONSORED_SHORTS_SURFACES.has(surface);
  const { inventory } = useAdInventory(active);
  const viewer = useAdViewer(active);
  const surfaceKey = sponsoredShortsSurfaceKey(surface);
  // Leaving the Shorts lets go of the slots the viewer never reached (delivery.ts).
  useEffect(() => (active ? () => releaseUnseenSlots(surfaceKey) : undefined), [active, surfaceKey]);

  return useMemo(
    () => (active
      ? buildListAdPlan({
        inventory,
        viewer,
        items,
        now: Date.now(),
        placement: 'SHORTS',
        surfaceKey,
        spacingMin: inventory?.config.shortsSpacingMin ?? 6,
        spacingMax: inventory?.config.shortsSpacingMax ?? 10,
        seedSalt: SHORTS_SEED_SALT,
        textOf: (item) => item.caption ?? '',
        relevance: (unit, reasons) => (unit.video || unit.image ? reasons : null),
      })
      : EMPTY_LIST_AD_PLAN),
    [active, inventory, viewer, items, surfaceKey],
  );
}

/**
 * Where sponsored Shorts go in the Shorts timeline (lib/shortsSuggestions.ts) — the same rule as
 * the suggestion rails beside them: a card is only ever ADDED ahead of the viewer (after the Short
 * they are on, or a later one), and once placed it stays, so nothing moves under the video being
 * watched. A slot that falls where a suggestion rail already is goes unused: one card at a time.
 * Pure, so the rule is tested without a feed.
 */
export function planSponsoredShorts(
  previous: readonly ShortAdPlacement[],
  items: readonly ShortFeedItem[],
  plan: ListAdPlan,
  earliestShortIndex: number,
  suggestions: readonly ShortSuggestionPlacement[],
): readonly ShortAdPlacement[] {
  if (items.length === 0) return previous;
  const keys = shortKeys(items);
  const placed = new Set(previous.map((ad) => ad.afterKey));
  const rails = new Set(suggestions.map((slot) => slot.afterKey));
  const next = [...previous];
  for (let index = Math.max(0, earliestShortIndex); index < items.length; index++) {
    const key = keys[index];
    if (placed.has(key) || rails.has(key)) continue;
    // `adAt` counts Shorts from 1: the slot after the (index + 1)-th Short.
    const choice = plan.adAt(index + 1);
    if (!choice) continue;
    next.push({ afterKey: key, choice });
    placed.add(key);
  }
  return next.length === previous.length ? previous : next;
}
