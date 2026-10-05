// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canShowCommunitySuggestions, communitySuggestionSlot, markCommunitySuggestionsSeen, normalizeCommunitySuggestions } from './communitySuggestions';
import { peopleSuggestionSlot } from './peopleSuggestions';
beforeEach(() => { sessionStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 9, 2, 0)); });
afterEach(() => vi.useRealTimers());

describe('community discovery policy', () => {
  const slots = (joined: number | null) => Array.from({ length: 100 }, (_, i) => i + 1).filter((post) => communitySuggestionSlot(post, joined) !== null);
  it('prioritizes viewers with few communities, caps frequency and spaces out people rails', () => {
    expect(slots(0)).toEqual([8, 18, 28, 38]);
    expect(slots(2)).toEqual([8, 18, 28, 38]);
    expect(slots(3)).toEqual([18, 28, 38]);
    expect(slots(null)).toEqual([18, 28, 38]);
    for (const companions of [0, 30]) for (const addedToday of [null, 0, 1, 3, 5]) {
      const peopleSlots = Array.from({ length: 100 }, (_, i) => i + 1).filter((post) => peopleSuggestionSlot(post, companions, addedToday) !== null);
      for (const post of slots(0)) for (const peoplePost of peopleSlots) expect(Math.abs(post - peoplePost)).toBeGreaterThanOrEqual(5);
    }
  });
  it('limits repeats for each viewer independently', () => {
    expect(canShowCommunitySuggestions(undefined)).toBe(false);
    expect(canShowCommunitySuggestions('alice')).toBe(true);
    markCommunitySuggestionsSeen('alice');
    expect(canShowCommunitySuggestions('alice')).toBe(false);
    expect(canShowCommunitySuggestions('bob')).toBe(true);
    expect(canShowCommunitySuggestions('alice', Date.now() + 15 * 60_000)).toBe(true);
  });
  it('preserves algorithm order without boosting groups by size or client scores', () => {
    const items = [
      { id: 'relevant', score: 1, reason: 'country' as const, display: { name: 'Relevant', members: 2 } },
      { id: 'large', score: 999, reason: 'popular' as const, display: { name: 'Large', members: 100000 } },
    ];
    expect(normalizeCommunitySuggestions(items).map((g) => g.id)).toEqual(['relevant', 'large']);
  });
  it('preserves group flags as bounded text from the recommendation payload', () => {
    const groups = normalizeCommunitySuggestions([{ id: 'angola', score: 1, reason: 'country', display: { name: 'Angola', flag: '\u{1f1e6}\u{1f1f4}\u202e' } }]);
    expect(groups[0].flag).toBe('\u{1f1e6}\u{1f1f4}');
  });
  it('deduplicates, bounds text and rejects unsafe URLs and invalid counts', () => {
    const row = { id: 'one', score: 1, reason: 'discovery' as const,
      display: { name: 'Group\u202e', description: 'x'.repeat(300), bannerUrl: 'javascript:alert(1)', members: -4 } };
    const groups = normalizeCommunitySuggestions([row, row, { ...row, id: 'empty', display: {} }]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ name: 'Group', bannerUrl: undefined, members: null });
    expect(groups[0].description).toHaveLength(160);
  });
});

describe('daily community discovery cadence', () => {
  const slots = (today: number | null, total = 20) => Array.from({ length: 150 }, (_, i) => i + 1)
    .filter(post => communitySuggestionSlot(post, total, today) !== null);
  it('prioritizes no/few joins today even with many existing memberships and caps each visit', () => {
    expect(slots(0)).toEqual([8, 18, 28, 38, 48, 58]);
    expect(slots(1)).toEqual([8, 18, 28, 38]);
    expect(slots(2, 0)).toEqual([18, 28, 38]);
    expect(slots(50)).toEqual([18, 28, 38]);
    expect(slots(null)).toEqual([18, 28, 38]);
    expect(slots(null, 0)).toEqual([8, 18, 28, 38]);
    expect(slots(-1)).toEqual([18, 28, 38]);
  });
  it('keeps at least five posts between people and community rails for every activity tier', () => {
    for (const joined of [null, 0, 1, 2, 50]) for (const added of [null, 0, 1, 3, 5]) {
      const people = Array.from({ length: 150 }, (_, i) => i + 1).filter(post => peopleSuggestionSlot(post, 0, added) !== null);
      for (const post of slots(joined, 0)) for (const personPost of people) {
        expect(Math.abs(post - personPost)).toBeGreaterThanOrEqual(5);
      }
    }
  });
  it.each([[0, 3], [1, 5], [2, 15], [50, 15], [null, 15]])('adapts the revisit cooldown without hiding suggestions for hours (%s joins)', (today, minutes) => {
    const now = Date.now(); markCommunitySuggestionsSeen('alice');
    expect(canShowCommunitySuggestions('alice', now + minutes! * 60_000 - 1, today)).toBe(false);
    expect(canShowCommunitySuggestions('alice', now + minutes! * 60_000, today)).toBe(true);
    expect(canShowCommunitySuggestions('bob', now, today)).toBe(true);
    expect(canShowCommunitySuggestions(undefined, now, today)).toBe(false);
    expect(canShowCommunitySuggestions('alice', now, today, new Date(2026, 9, 1, 23, 59).getTime())).toBe(true);
  });
});
