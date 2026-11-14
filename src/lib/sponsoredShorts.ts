/**
 * Sponsored Shorts — HIMMIH Ads delivery v2, placement SHORTS.
 *
 * Two shapes from the same inventory:
 *   1. Full-screen cards among the reel (ShortAdSlide) — video or still, intercalated by
 *      planSponsoredShorts / useSponsoredShorts.
 *   2. In-stream banners over an organic Short (ShortAdOverlay) — IMAGE (or any unit with a
 *      still), planned by useShortsAdOverlays / planShortOverlays onto the Short itself so the
 *      clip keeps playing underneath. Separate surface key + seed so the auction does not
 *      mirror the full-screen slots.
 *
 * Not on a business's own Shorts tab ('page').
 */

import { useEffect, useMemo } from 'react';
import { useAuth } from './AuthContext';
import { releaseUnseenSlots } from './ads/delivery';
import { useAdInventory } from './ads/inventory';
import { buildListAdPlan, EMPTY_LIST_AD_PLAN, type ListAdPlan } from './ads/listPlan';
import { useAdViewer } from './ads/viewer';
import type { AdSlotChoice } from './ads/types';
import type { ShortsSurface } from './shortsConfig';
import type { ShortFeedItem } from './shortsClient';
import { shortKeys, type ShortAdPlacement, type ShortSuggestionPlacement } from './shortsSuggestions';

const SHORTS_SEED_SALT = 0x53484f52;
/** Distinct from the full-screen salt so overlay slots do not land on the same Shorts. */
const SHORTS_OVERLAY_SEED_SALT = 0x4f564c59;

export const SPONSORED_SHORTS_SURFACES: ReadonlySet<ShortsSurface> = new Set<ShortsSurface>(['for_you', 'following', 'direct']);

export function sponsoredShortsSurfaceKey(surface: ShortsSurface): string {
  return `SHORTS:${surface}`;
}

export function shortsOverlaySurfaceKey(surface: ShortsSurface): string {
  return `SHORTS_OVERLAY:${surface}`;
}

/** An IMAGE (still) banner attached to one organic Short — shown by ShortAdOverlay. */
export interface ShortOverlayPlacement {
  shortKey: string;
  choice: AdSlotChoice;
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
 * IMAGE (still) overlays on organic Shorts — same spacing engine, own seed and surface key.
 * Only units with a still are eligible (VIDEO full-screen cards stay on useSponsoredShorts).
 */
export function useShortsAdOverlays(options: {
  enabled: boolean;
  surface: ShortsSurface;
  items: ReadonlyArray<{ caption?: string | null }>;
}): ListAdPlan {
  const { enabled, surface, items } = options;
  const { session } = useAuth();
  const active = enabled && !!session && SPONSORED_SHORTS_SURFACES.has(surface);
  const { inventory } = useAdInventory(active);
  const viewer = useAdViewer(active);
  const surfaceKey = shortsOverlaySurfaceKey(surface);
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
        seedSalt: SHORTS_OVERLAY_SEED_SALT,
        textOf: (item) => item.caption ?? '',
        relevance: (unit, reasons) => (unit.image && unit.format === 'IMAGE' ? reasons : null),
      })
      : EMPTY_LIST_AD_PLAN),
    [active, inventory, viewer, items, surfaceKey],
  );
}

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
    const choice = plan.adAt(index + 1);
    if (!choice) continue;
    next.push({ afterKey: key, choice });
    placed.add(key);
  }
  return next.length === previous.length ? previous : next;
}

/**
 * Attach an IMAGE overlay to organic Shorts at the delivery engine's slot positions. The overlay
 * sits ON that Short (shortKey), not after it — never moves once placed. Skips Shorts that already
 * have a full-screen ad or a suggestion rail after them (one sponsored signal at a time).
 */
export function planShortOverlays(
  previous: readonly ShortOverlayPlacement[],
  items: readonly ShortFeedItem[],
  plan: ListAdPlan,
  earliestShortIndex: number,
  fullScreenAds: readonly ShortAdPlacement[],
  suggestions: readonly ShortSuggestionPlacement[],
): readonly ShortOverlayPlacement[] {
  if (items.length === 0) return previous;
  const keys = shortKeys(items);
  const placed = new Set(previous.map((ad) => ad.shortKey));
  const busy = new Set([
    ...fullScreenAds.map((ad) => ad.afterKey),
    ...suggestions.map((slot) => slot.afterKey),
  ]);
  const next = [...previous];
  for (let index = Math.max(0, earliestShortIndex); index < items.length; index++) {
    const key = keys[index];
    if (placed.has(key) || busy.has(key)) continue;
    // Overlay on the Short at this 1-based position (same counting as listPlan slots).
    const choice = plan.adAt(index + 1);
    if (!choice) continue;
    next.push({ shortKey: key, choice });
    placed.add(key);
  }
  return next.length === previous.length ? previous : next;
}
