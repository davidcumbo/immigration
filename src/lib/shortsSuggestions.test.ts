import { describe, expect, it } from 'vitest';
import { buildShortsTimeline, planShortSuggestions, planShortCommunitySuggestions, shortKeys } from './shortsSuggestions';
import type { ShortFeedItem } from './shortsClient';
import { discoveryBudget, neutralDiscoveryBudget } from './discovery/budget';
import { EMPTY_DISCOVERY_INVENTORY, EMPTY_DISCOVERY_SESSION, UNKNOWN_DISCOVERY_PROFILE } from './discovery/types';

/** The cadence the rails are planned with: the shipped budget, not a hand-made one. */
const wide = () => discoveryBudget({
  profile: { ...UNKNOWN_DISCOVERY_PROFILE, accompanying: 0, communities: 0, resolved: true },
  inventory: { ...EMPTY_DISCOVERY_INVENTORY, discovery: 20, exhausted: true },
  session: { ...EMPTY_DISCOVERY_SESSION, depth: 50 },
  personalized: true,
});
const narrow = () => neutralDiscoveryBudget();
const videos = (count: number) => Array.from({ length: count }, (_, i) => ({ id: 'video-' + i } as ShortFeedItem));
const people = Array.from({ length: 50 }, (_, i) => ({
  id: 'person-' + i,
  name: 'Person ' + i,
  avatarUrl: '',
  reason: 'recent' as const,
  proofCount: 0,
  proofAvatars: [] as string[],
}));
describe('algorithmic people suggestions between Shorts', () => {
  it('uses the discovery budget, ranked order and caps without repeating profiles', () => {
    const items = videos(100), slots = planShortSuggestions([], items, people, 0, wide());
    // Aggressive people push: minGap 2 → first rail after video-2, then every 2×gap Shorts.
    expect(slots).toHaveLength(5);
    expect(slots[0].afterKey).toBe('short:video-2:0');
    expect(slots[1].afterKey).toBe('short:video-8:0');
    expect(slots.flatMap(s => s.ids)).toEqual(people.map(p => p.id));
    expect(planShortSuggestions([], items, people, 0, narrow())).toHaveLength(5);
  });
  it('alternates ranked groups and people a gap apart, with independent caps', () => {
    const items = videos(100);
    const groups = people.map(person => ({ ...person, flag: '', description: '', bannerUrl: undefined, members: 5 }));
    const slots = planShortCommunitySuggestions(planShortSuggestions([], items, people, 0, wide()), items, groups, 0, wide());
    const panels = buildShortsTimeline(items, slots).filter(entry => entry.kind !== 'short');
    expect(panels.slice(0, 4).map(entry => entry.kind)).toEqual(['people', 'communities', 'people', 'communities']);
    expect(slots.filter(slot => slot.kind === 'communities')).toHaveLength(2);
    for (let index = 1; index < panels.length; index++) expect(panels[index].shortIndex - panels[index - 1].shortIndex).toBeGreaterThanOrEqual(3);
  });
  it('never inserts an empty panel or a panel after the last available video', () => {
    expect(planShortSuggestions([], videos(20), [], 0, wide())).toEqual([]);
    // Need at least one Short after the rail: three Shorts leave no room past the lead gap.
    expect(planShortSuggestions([], videos(3), people, 0, wide())).toEqual([]);
    expect(planShortSuggestions([], videos(4), people, 0, wide())).toHaveLength(1);
    expect(planShortSuggestions([], videos(4), people, 0, wide())[0].afterKey).toBe('short:video-2:0');
  });
  it('keeps existing slots fixed on follow/dismiss and appends only ahead when results arrive late', () => {
    const items = videos(40), slots = planShortSuggestions([], items, people, 15, wide());
    expect(slots.map(s => s.afterKey)).toEqual([
      'short:video-17:0', 'short:video-23:0', 'short:video-29:0', 'short:video-35:0',
    ]);
    expect(planShortSuggestions(slots, items, people.slice(10), 15, narrow())).toBe(slots);
    const before = buildShortsTimeline(items, slots).findIndex(e => e.kind === 'short' && e.short.id === 'video-15');
    expect(before).toBe(15);
  });
  it('maps tokens and advertising to raw video indexes and uses unique keys for loops', () => {
    const items = [...videos(4), ...videos(4)];
    const timeline = buildShortsTimeline(items, planShortSuggestions([], items, people, 0, wide()));
    expect(timeline[3]).toMatchObject({ kind: 'people', shortIndex: 2 });
    expect(timeline[4]).toMatchObject({ kind: 'short', shortIndex: 3, short: { id: 'video-3' } });
    expect(new Set(timeline.map(e => e.key)).size).toBe(timeline.length);
  });
});

describe('sponsored Shorts in the timeline', () => {
  const items = Array.from({ length: 12 }, (_, i) => ({ id: 'v' + i } as ShortFeedItem));
  const choice = (id: string) => ({ unit: { id }, placement: 'SHORTS', reasons: [], slotKey: id, preview: false }) as never;
  it('follows the Short it was placed after, and gives way to a suggestion rail on the same Short', () => {
    const keys = shortKeys(items);
    const timeline = buildShortsTimeline(items, [{ kind: 'people', afterKey: keys[3], ids: ['p'] }], [
      { afterKey: keys[3], choice: choice('a') }, { afterKey: keys[7], choice: choice('b') },
    ]);
    expect(timeline.map((entry) => entry.kind).slice(0, 10)).toEqual(['short', 'short', 'short', 'short', 'people', 'short', 'short', 'short', 'short', 'ad']);
  });
});
