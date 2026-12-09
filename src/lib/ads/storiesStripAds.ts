/**
 * Sponsored cards in the Home Stories coverflow strip (placement STORIES).
 *
 * The lightbox already inserts StoryAdSlide between authors while reading. The strip itself
 * used to be organic-only, so a member who only browses the carousel never saw Stories ads.
 * This interleaves Coverflow-ready sponsored cards among organic story cards.
 *
 * When the platform has no live organic stories (empty `turismo_posts`), the strip still
 * fills with sponsored cards so STORIES campaigns can deliver and members see them.
 */

import { chooseAdForSlot, deliverySession } from "./delivery";
import { readAdDayCounts, readHiddenAds } from "./readerState";
import type { AdInventory, AdSlotChoice, AdViewer } from "./types";

export interface StripStoryCard {
  id: string;
  src: string;
  alt?: string;
  title: string;
  /** Author id for the Instagram story ring (organic cards). */
  userId?: string;
  sponsored?: boolean;
}

export interface StripAdCard extends StripStoryCard {
  sponsored: true;
  choice: AdSlotChoice;
}

export type StripCard = StripStoryCard | StripAdCard;

/** How many sponsored cards to show when there are no organic stories. */
const ADS_ONLY_STRIP_MAX = 6;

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
 * one sponsored card at the end when inventory can fill it. An empty organic strip still
 * gets up to {@link ADS_ONLY_STRIP_MAX} sponsored cards when inventory can fill them.
 */
export function interleaveStoriesStripAds(
  organic: readonly StripStoryCard[],
  inventory: AdInventory | null,
  viewer: AdViewer | null,
  now: number,
  sponsoredLabel: string,
): StripCard[] {
  if (!inventory || !viewer || inventory.units.length === 0) {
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
    // displayOnly: keep live STORIES creatives on the strip while the campaign is active —
    // do not let Feed/lightbox session or daily frequency caps blank the Home strip.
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
      displayOnly: true,
    });
    slotIndex += 1;
    if (!choice) return null;
    return toAdCard(choice, sponsoredLabel);
  };

  if (organic.length === 0) {
    for (let i = 0; i < ADS_ONLY_STRIP_MAX; i++) {
      const ad = trySlot();
      if (!ad) break;
      out.push(ad);
    }
    return out;
  }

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
