/**
 * Sponsored cards in the Home Stories coverflow strip (placement STORIES).
 *
 * The lightbox already inserts StoryAdSlide between authors while reading. The strip itself
 * used to be organic-only, so a member who only browses the carousel never saw Stories ads.
 * This interleaves Coverflow-ready sponsored cards among organic story cards.
 */

import { chooseAdForSlot, deliverySession } from "./delivery";
import { readAdDayCounts, readHiddenAds } from "./readerState";
import type { AdInventory, AdSlotChoice, AdViewer } from "./types";

export interface StripStoryCard {
  id: string;
  src: string;
  alt?: string;
  title: string;
  sponsored?: boolean;
}

export interface StripAdCard extends StripStoryCard {
  sponsored: true;
  choice: AdSlotChoice;
}

export type StripCard = StripStoryCard | StripAdCard;

function adImage(choice: AdSlotChoice): string | null {
  return choice.unit.image?.url || choice.unit.video?.poster || null;
}

function toAdCard(choice: AdSlotChoice, sponsoredLabel: string): StripAdCard | null {
  const src = adImage(choice);
  if (!src) return null;
  return {
    id: `ad:${choice.slotKey}`,
    src,
    alt: choice.unit.headline,
    title: `${sponsoredLabel} · ${choice.unit.advertiser.name}`,
    sponsored: true,
    choice,
  };
}

/**
 * Organic story cards with STORIES ads inserted after every `storiesAfterGroups` cards
 * (same cadence setting as the lightbox). Short strips that never hit the cadence still get
 * one sponsored card at the end when inventory can fill it.
 */
export function interleaveStoriesStripAds(
  organic: readonly StripStoryCard[],
  inventory: AdInventory | null,
  viewer: AdViewer | null,
  now: number,
  sponsoredLabel: string,
): StripCard[] {
  if (!inventory || !viewer || inventory.units.length === 0 || organic.length === 0) {
    return [...organic];
  }

  const every = Math.max(1, inventory.config.storiesAfterGroups);
  const session = deliverySession(viewer.userId, now);
  const hidden = readHiddenAds(viewer.userId);
  const counts = readAdDayCounts(viewer.userId, now);
  const out: StripCard[] = [];
  let since = 0;
  let filled = 0;
  let slotIndex = 0;

  const trySlot = (): StripAdCard | null => {
    const choice = chooseAdForSlot(session, {
      inventory,
      viewer,
      placement: "STORIES",
      surfaceKey: "STORIES_STRIP",
      slotIndex,
      surface: { contexts: [] },
      hidden,
      counts,
      now,
    });
    slotIndex += 1;
    if (!choice) return null;
    return toAdCard(choice, sponsoredLabel);
  };

  for (let i = 0; i < organic.length; i++) {
    out.push(organic[i]);
    since += 1;
    if (since < every) continue;
    since = 0;
    const ad = trySlot();
    if (!ad) continue;
    out.push(ad);
    filled += 1;
  }

  if (filled === 0) {
    const ad = trySlot();
    if (ad) out.push(ad);
  }

  return out;
}

export function isStripAdId(id: string): boolean {
  return id.startsWith("ad:");
}
