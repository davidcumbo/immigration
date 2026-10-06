import { describe, expect, it } from 'vitest';
import { buildShortsTimeline, planShortSuggestions, planShortCommunitySuggestions, shortKeys } from './shortsSuggestions';
import type { ShortFeedItem } from './shortsClient';
const videos = (count: number) => Array.from({ length: count }, (_, i) => ({ id: 'video-' + i } as ShortFeedItem));
const people = Array.from({ length: 50 }, (_, i) => ({ id: 'person-' + i, name: 'Person ' + i, avatarUrl: undefined, reason: 'recent' as const }));
describe('algorithmic people suggestions between Shorts', () => {
  it('uses the daily cadence, ranked order and caps without repeating profiles', () => {
    const items = videos(100), slots = planShortSuggestions([], items, people, 0, 500, 0);
    expect(slots).toHaveLength(8);
    expect(slots[0].afterKey).toBe('short:video-2:0');
    expect(slots[1].afterKey).toBe('short:video-12:0');
    expect(slots.flatMap(s => s.ids)).toEqual(people.slice(0, 48).map(p => p.id));
    expect(planShortSuggestions([], items, people, 0, 0, 5)).toHaveLength(3);
  });
  it('alternates ranked groups and people five videos apart, with independent caps', () => {
    const items = videos(100);
    const groups = people.map(person => ({ ...person, flag: '', description: '', bannerUrl: undefined, members: 5 }));
    const slots = planShortCommunitySuggestions(planShortSuggestions([], items, people, 0, 0, 0), items, groups, 0, 0, 0);
    const panels = buildShortsTimeline(items, slots).filter(entry => entry.kind !== 'short');
    expect(panels.slice(0, 4).map(entry => entry.kind)).toEqual(['people', 'communities', 'people', 'communities']);
    expect(slots.filter(slot => slot.kind === 'communities')).toHaveLength(6);
    for (let index = 1; index < panels.length; index++) expect(panels[index].shortIndex - panels[index - 1].shortIndex).toBeGreaterThanOrEqual(5);
  });
  it('never inserts an empty panel or a panel after the last available video', () => {
    expect(planShortSuggestions([], videos(20), [], 0, 0, 0)).toEqual([]);
    expect(planShortSuggestions([], videos(3), people, 0, 0, 0)).toEqual([]);
    expect(planShortSuggestions([], videos(4), people, 0, 0, 0)).toHaveLength(1);
  });
  it('keeps existing slots fixed on follow/dismiss and appends only ahead when results arrive late', () => {
    const items = videos(40), slots = planShortSuggestions([], items, people, 15, 0, 0);
    expect(slots.map(s => s.afterKey)).toEqual(['short:video-22:0', 'short:video-32:0']);
    expect(planShortSuggestions(slots, items, people.slice(10), 15, 0, 5)).toBe(slots);
    const before = buildShortsTimeline(items, slots).findIndex(e => e.kind === 'short' && e.short.id === 'video-15');
    expect(before).toBe(15);
  });
  it('maps tokens and advertising to raw video indexes and uses unique keys for loops', () => {
    const items = [...videos(4), ...videos(4)];
    const timeline = buildShortsTimeline(items, planShortSuggestions([], items, people, 0, 0, 0));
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
