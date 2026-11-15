import { beforeEach, describe, expect, it } from 'vitest';
import {
  buildAdsOnlySeedTray,
  buildCoverflowStoryTray,
  buildStorySlides,
  seedStoryAdIndex,
  seedStoryAdSlide,
} from './storiesPlan';
import { deliverySession, resetDeliverySession } from './delivery';
import { testInventory, testUnit, testViewer } from './testFixtures';
import type { AdSlotChoice } from './types';

const NOW = Date.parse('2026-10-05T12:00:00Z');

/** `people` authors, each with `perPerson` stories, in reading order. */
function tray(people: number, perPerson = 2, caption = 'Um dia normal') {
  return Array.from({ length: people }, (_, p) =>
    Array.from({ length: perPerson }, (_, s) => ({ id: `p${p}s${s}`, user_id: `user-${p}`, description: caption })),
  ).flat();
}

const kinds = (slides: ReturnType<typeof buildStorySlides>) => slides.map((slide) => (slide.kind === 'ad' ? 'AD' : slide.story.user_id));

beforeEach(() => {
  resetDeliverySession();
  deliverySession('viewer-1', NOW, 7);
});

describe('buildStorySlides', () => {
  const storiesUnit = () => testUnit({ placements: ['STORIES'], frequencyCapPerDay: null });

  it('puts one sponsored slide after every 4 people, including after the last cadence hit', () => {
    const slides = buildStorySlides(tray(9), testInventory([storiesUnit(), storiesUnit()], { maxAdsPerSession: 100, storiesAfterGroups: 4 }), testViewer(), NOW);
    const sequence = kinds(slides);
    // 9 people → ads after the 4th and the 8th; the 9th alone is not a new cadence (already had ads).
    expect(sequence.filter((k) => k === 'AD')).toHaveLength(2);
    expect(sequence.indexOf('AD')).toBe(8); // after 4 people × 2 stories
    expect(sequence.at(-1)).toBe('user-8');
    // Never inside one person's stories (an ad may sit after the last person with no next author).
    sequence.forEach((k, i) => {
      if (k === 'AD' && sequence[i + 1] !== undefined) expect(sequence[i - 1]).not.toBe(sequence[i + 1]);
    });
  });

  it('gives a single-author tray one sponsored slide after their stories', () => {
    const slides = buildStorySlides(tray(1, 3), testInventory([storiesUnit()], { storiesAfterGroups: 4, maxAdsPerSession: 100 }), testViewer(), NOW);
    const sequence = kinds(slides);
    expect(sequence.filter((k) => k === 'AD')).toHaveLength(1);
    expect(sequence.at(-1)).toBe('AD');
    expect(sequence.slice(0, 3)).toEqual(['user-0', 'user-0', 'user-0']);
  });

  it('gives a short multi-author tray one ad when cadence never fires', () => {
    const slides = buildStorySlides(tray(3, 1), testInventory([storiesUnit()], { storiesAfterGroups: 4, maxAdsPerSession: 100 }), testViewer(), NOW);
    expect(kinds(slides)).toEqual(['user-0', 'user-1', 'user-2', 'AD']);
  });

  it('keeps every story, in order, around the ads', () => {
    const stories = tray(6, 3);
    const slides = buildStorySlides(stories, testInventory([storiesUnit()]), testViewer(), NOW);
    expect(slides.flatMap((s) => (s.kind === 'story' ? [s.story.id] : []))).toEqual(stories.map((s) => s.id));
  });

  it('is the plain story list without an inventory, a reader, or Stories ads', () => {
    const stories = tray(9);
    expect(kinds(buildStorySlides(stories, null, testViewer(), NOW))).not.toContain('AD');
    expect(kinds(buildStorySlides(stories, testInventory([storiesUnit()]), null, NOW))).not.toContain('AD');
    expect(kinds(buildStorySlides(stories, testInventory([testUnit({ placements: ['FEED'] })]), testViewer(), NOW))).not.toContain('AD');
  });

  it('follows the delivery setting for how many people come between ads', () => {
    const slides = buildStorySlides(tray(7, 1), testInventory([storiesUnit()], { storiesAfterGroups: 2, maxAdsPerSession: 100 }), testViewer(), NOW);
    expect(kinds(slides)).toEqual(['user-0', 'user-1', 'AD', 'user-2', 'user-3', 'AD', 'user-4', 'user-5', 'AD', 'user-6']);
  });

  it('can place ads only after the slide being read, so nothing shifts under the reader', () => {
    const cfg = { maxAdsPerSession: 100, storiesAfterGroups: 4 } as const;
    const all = buildStorySlides(tray(9), testInventory([storiesUnit()], cfg), testViewer(), NOW);
    const late = buildStorySlides(tray(9), testInventory([storiesUnit()], cfg), testViewer(), NOW, { onlyAfterStoryIndex: 10 });
    // The first ad (after story index 7) is behind the reader at story 10: left out; the second stays.
    expect(kinds(all).filter((k) => k === 'AD')).toHaveLength(2);
    expect(kinds(late).filter((k) => k === 'AD')).toHaveLength(1);
    expect(kinds(late).indexOf('AD')).toBe(16);
    // Everything up to the reader is plain stories, in the same places as before.
    expect(kinds(late).slice(0, 11)).toEqual(tray(9).slice(0, 11).map((s) => s.user_id));
  });

  it('gives a slot its context from the captions before it', () => {
    const flights = testUnit({ placements: ['STORIES'], targeting: { destinations: [], viewerCountries: [], languages: [], contexts: ['FLIGHTS'] } });
    const quiet = buildStorySlides(tray(5), testInventory([flights]), testViewer(), NOW);
    expect(kinds(quiet)).not.toContain('AD');

    resetDeliverySession();
    deliverySession('viewer-1', NOW, 7);
    const about = buildStorySlides(tray(5, 2, 'Comprei os voos para Luanda'), testInventory([flights]), testViewer(), NOW);
    const ad = about.find((s) => s.kind === 'ad');
    expect(ad && ad.kind === 'ad' ? ad.choice.reasons : null).toEqual([{ kind: 'context', context: 'FLIGHTS' }]);
    expect(ad && ad.kind === 'ad' ? ad.choice.placement : null).toBe('STORIES');
  });
});

describe('seedStoryAdSlide', () => {
  const seed = (): AdSlotChoice => ({
    unit: testUnit({ placements: ['STORIES'], id: 'seed-unit' }),
    placement: 'STORIES',
    slotKey: 'STORIES:seed',
    reasons: [{ kind: 'broad' }],
    preview: false,
  });

  it('opens an ads-only tray on the seeded creative', () => {
    const slides = seedStoryAdSlide([], seed(), null);
    expect(slides).toHaveLength(1);
    expect(seedStoryAdIndex(slides, 'seed-unit')).toBe(0);
  });

  it('builds an ads-only tray from the whole strip so the reader can page', () => {
    const a = seed();
    const b: AdSlotChoice = {
      ...seed(),
      unit: testUnit({ placements: ['STORIES'], id: 'seed-unit-b' }),
      slotKey: 'STORIES:seed-b',
    };
    const slides = buildAdsOnlySeedTray([b, a, a]);
    expect(slides.map((s) => (s.kind === 'ad' ? s.choice.unit.id : ''))).toEqual([
      'seed-unit-b',
      'seed-unit',
    ]);
    expect(seedStoryAdIndex(slides, 'seed-unit')).toBe(1);
  });

  it('builds a coverflow tray in strip order (story, ad, story) like Turismo paging', () => {
    const stories = tray(2, 1);
    const byId = new Map(stories.map((s) => [s.id, s]));
    const slides = buildCoverflowStoryTray(
      [
        { id: 'p0s0' },
        { id: 'ad:x', choice: seed() },
        { id: 'p1s0' },
      ],
      byId,
    );
    expect(slides.map((s) => s.key)).toEqual(['p0s0', 'ad:seed:seed-unit', 'p1s0']);
    expect(seedStoryAdIndex(slides, 'seed-unit')).toBe(1);
  });

  it('inserts the seeded creative after the tapped story', () => {
    const base = buildStorySlides(
      tray(2, 1),
      testInventory([testUnit({ placements: ['STORIES'], frequencyCapPerDay: null })], {
        storiesAfterGroups: 2,
        maxAdsPerSession: 100,
      }),
      testViewer(),
      NOW,
    );
    const slides = seedStoryAdSlide(base, seed(), 'p0s0');
    expect(seedStoryAdIndex(slides, 'seed-unit')).toBe(1);
  });
});
