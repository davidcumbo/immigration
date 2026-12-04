/**
 * Sponsored slides in the Stories viewer (HIMMIH Ads delivery v2, placement STORIES), as a pure
 * function of what the viewer was opened with — no React, no network.
 *
 * One sponsored slide after every `stories_after_groups` people (2 by default), BETWEEN people and
 * also after the last person (the end-of-tray prompt, when present, follows the ad). Short trays
 * that never reach the cadence still get one ad after the last author — otherwise a single-author
 * viewer (feed story card, DM open) would never show Stories ads at all.
 *
 * The viewer computes this ONCE per opening and freezes it with its story list: a slide that
 * appeared, moved or vanished under the reader would shift every scroll position after it.
 */

import { detectAdContexts } from './contexts';
import { chooseAdForSlot, deliverySession } from './delivery';
import { readAdDayCounts, readHiddenAds } from './readerState';
import type { AdInventory, AdSlotChoice, AdViewer } from './types';

export type StorySlide<S> =
  | { kind: 'story'; key: string; story: S }
  | { kind: 'ad'; key: string; choice: AdSlotChoice };

interface StoryLike {
  id: string;
  user_id: string;
  description?: string | null;
}

export function buildStorySlides<S extends StoryLike>(
  stories: readonly S[],
  inventory: AdInventory | null,
  viewer: AdViewer | null,
  now: number,
  options: {
    /**
     * Only place sponsored slides after the story at this index or later. Used when the ad data
     * arrives after the viewer opened: nothing may be inserted before the slide being read, or
     * every scroll position after it would shift.
     */
    onlyAfterStoryIndex?: number;
  } = {},
): StorySlide<S>[] {
  const plain = stories.map((story): StorySlide<S> => ({ kind: 'story', key: story.id, story }));
  if (!inventory || !viewer || inventory.units.length === 0 || stories.length === 0) return plain;

  const every = Math.max(1, inventory.config.storiesAfterGroups);
  const allowedContexts = inventory.config.contexts.length > 0 ? new Set(inventory.config.contexts.map((c) => c.code)) : undefined;
  const session = deliverySession(viewer.userId, now);
  const hidden = readHiddenAds(viewer.userId);
  const counts = readAdDayCounts(viewer.userId, now);

  const firstAllowed = Math.max(0, options.onlyAfterStoryIndex ?? 0);
  const slides: StorySlide<S>[] = [];
  let groupsSinceAd = 0;
  let captions: string[] = [];
  // The k-th place an ad may go in this tray is always slot k, whether or not an earlier one was
  // filled or skipped — so the same tray asks the delivery session the same questions every time.
  let boundary = 0;
  let filled = 0;
  for (let i = 0; i < stories.length; i++) {
    const story = stories[i];
    slides.push({ kind: 'story', key: story.id, story });
    if (story.description) captions.push(story.description.slice(0, 500));
    const next = stories[i + 1];
    const groupEnds = !next || next.user_id !== story.user_id;
    if (!groupEnds) continue;
    groupsSinceAd += 1;
    const isLast = !next;
    // Cadence between (and after) people, plus one guaranteed chance on short trays that never
    // reached `every` authors — single-author feed cards included.
    const dueByCadence = groupsSinceAd >= every;
    // `filled` counts ads actually placed — a skipped chooseAdForSlot must not kill the
    // short-tray guarantee (dueAsOnlyChance needs "no ad yet", not "no attempt yet").
    const dueAsOnlyChance = isLast && filled === 0 && groupsSinceAd > 0;
    if (!dueByCadence && !dueAsOnlyChance) continue;
    const slotIndex = boundary;
    boundary += 1;
    const context = detectAdContexts(captions.join(' '), allowedContexts);
    groupsSinceAd = 0;
    captions = [];
    if (i < firstAllowed) continue;
    const choice = chooseAdForSlot(session, {
      inventory,
      viewer,
      placement: 'STORIES',
      surfaceKey: 'STORIES',
      slotIndex,
      surface: { contexts: context },
      hidden,
      counts,
      now,
    });
    if (!choice) continue;
    slides.push({ kind: 'ad', key: `ad:${choice.slotKey}`, choice });
    filled += 1;
  }
  return slides;
}

/**
 * Places a strip-tapped STORIES unit into the viewer tray so the reader lands on that same
 * creative as a StoryAdSlide preview (CTA still opens `/publicidade`). Dedupes any auction
 * slide that already uses the same unit id.
 */
export function seedStoryAdSlide<S extends StoryLike>(
  slides: readonly StorySlide<S>[],
  seed: AdSlotChoice,
  afterStoryId: string | null,
): StorySlide<S>[] {
  const seeded: StorySlide<S> = { kind: 'ad', key: `ad:seed:${seed.unit.id}`, choice: seed };
  const withoutDup = slides.filter(
    (slide) => !(slide.kind === 'ad' && slide.choice.unit.id === seed.unit.id),
  );
  if (!afterStoryId) return [seeded, ...withoutDup];
  const out: StorySlide<S>[] = [];
  let inserted = false;
  for (const slide of withoutDup) {
    out.push(slide);
    if (!inserted && slide.kind === 'story' && slide.story.id === afterStoryId) {
      out.push(seeded);
      inserted = true;
    }
  }
  if (!inserted) out.unshift(seeded);
  return out;
}

/**
 * Ads-only Home strip: the viewer tray is every strip STORIES unit (coverflow order), so the
 * reader can page to the next ad — not a single-slide dead end after the tap.
 */
export function buildAdsOnlySeedTray<S>(seeds: readonly AdSlotChoice[]): StorySlide<S>[] {
  const seen = new Set<string>();
  const out: StorySlide<S>[] = [];
  for (const seed of seeds) {
    if (seen.has(seed.unit.id)) continue;
    seen.add(seed.unit.id);
    out.push({ kind: 'ad', key: `ad:seed:${seed.unit.id}`, choice: seed });
  }
  return out;
}

/**
 * Home coverflow → lightbox tray in the SAME order (organic stories + strip ads).
 * Paging then uses the same scroll-snap / activeId / offSlide system as Turismo stories.
 */
export function buildCoverflowStoryTray<S extends StoryLike>(
  cards: readonly { id: string; choice?: AdSlotChoice | null }[],
  storiesById: ReadonlyMap<string, S>,
): StorySlide<S>[] {
  const seenAds = new Set<string>();
  const out: StorySlide<S>[] = [];
  for (const card of cards) {
    if (card.choice) {
      if (seenAds.has(card.choice.unit.id)) continue;
      seenAds.add(card.choice.unit.id);
      out.push({ kind: 'ad', key: `ad:seed:${card.choice.unit.id}`, choice: card.choice });
      continue;
    }
    const story = storiesById.get(card.id);
    if (story) out.push({ kind: 'story', key: story.id, story });
  }
  return out;
}

/** Index of the strip-seeded ad, or -1. Accepts trays that also hold suggestion slides. */
export function seedStoryAdIndex(
  slides: readonly { kind: string; key: string }[],
  unitId: string,
): number {
  return slides.findIndex(
    (slide) => slide.kind === 'ad' && slide.key === `ad:seed:${unitId}`,
  );
}
