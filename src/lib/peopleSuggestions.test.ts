// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { canShowPeopleSuggestions, markPeopleSuggestionsSeen, normalizePeopleSuggestions, peopleSuggestionSlot, peopleSuggestionDay } from './peopleSuggestions';

beforeEach(() => { sessionStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 8, 28, 0)); });
afterEach(() => vi.useRealTimers());

describe('intelligent people suggestion frequency', () => {
  const slots = (count: number | null) => Array.from({ length: 100 }, (_, i) => i + 1)
    .filter((post) => peopleSuggestionSlot(post, count) !== null);
  it('prioritizes small networks without flooding a long feed', () => {
    expect(slots(0)).toEqual([3, 13, 23, 33, 43, 53]);
    expect(slots(9)).toEqual([3, 13, 23, 33, 43, 53]);
    expect(slots(10)).toEqual([13, 23, 33]);
    expect(slots(500)).toEqual([13, 23, 33]);
    expect(slots(null)).toEqual([13, 23, 33]);
  });
  it('suppresses repeat visits, keeps viewers isolated and expires the cooldown', () => {
    expect(canShowPeopleSuggestions(undefined, 0)).toBe(false);
    expect(canShowPeopleSuggestions('alice', 0)).toBe(true);
    markPeopleSuggestionsSeen('alice');
    const now = Date.now();
    expect(canShowPeopleSuggestions('alice', 0, now)).toBe(false);
    expect(canShowPeopleSuggestions('bob', 0, now)).toBe(true);
    expect(canShowPeopleSuggestions('alice', 0, now + 5 * 60_000)).toBe(true);
    expect(canShowPeopleSuggestions('alice', 50, now + 5 * 60_000)).toBe(false);
    expect(canShowPeopleSuggestions('alice', 50, now + 15 * 60_000)).toBe(true);
  });
});

describe('safe suggestion projection', () => {
  it('removes self, duplicates and incomplete profiles and rejects unsafe avatars', () => {
    const item = { id: 'other', reason: 'discovery' as const, score: 1, display: { fullName: 'Ana\u202e', avatarUrl: 'javascript:alert(1)' } };
    expect(normalizePeopleSuggestions([
      { ...item, id: 'viewer' }, item, item,
      { ...item, id: 'empty', display: {} },
      { ...item, id: 'missing', display: undefined },
    ], 'viewer')).toEqual([{ id: 'other', name: 'Ana', avatarUrl: undefined, reason: 'discovery' }]);
  });
  it('uses a username fallback and preserves safe profile media paths', () => {
    expect(normalizePeopleSuggestions([{ id: 'other', score: 1, reason: 'recent',
      display: { username: 'ana', avatarUrl: '/profile-media/avatar.webp' },
    }], 'viewer')[0]).toMatchObject({ name: 'ana', avatarUrl: '/profile-media/avatar.webp' });
  });
});

describe('daily additions drive discovery frequency', () => {
  const slots = (addedToday: number | null, total = 500) => Array.from({ length: 150 }, (_, i) => i + 1)
    .filter((post) => peopleSuggestionSlot(post, total, addedToday) !== null);
  it('prioritizes few additions today even for a large existing network, with strict caps', () => {
    expect(slots(0)).toEqual([3, 13, 23, 33, 43, 53, 63, 73]);
    expect(slots(1)).toEqual([3, 13, 23, 33, 43, 53]);
    expect(slots(2)).toEqual([3, 13, 23, 33, 43, 53]);
    expect(slots(3)).toEqual([3, 13, 23, 33]);
    expect(slots(4)).toEqual([3, 13, 23, 33]);
    expect(slots(5, 0)).toEqual([13, 23, 33]);
    expect(slots(100)).toEqual([13, 23, 33]);
    expect(slots(null)).toEqual([13, 23, 33]);
  });
  it.each([[0, 2], [1, 5], [2, 5], [3, 10], [4, 10], [5, 20]])('makes suggestions available again at the daily tier boundary (%i additions)', (today, minutes) => {
    const now = Date.now(); markPeopleSuggestionsSeen('alice');
    expect(canShowPeopleSuggestions('alice', 500, now + minutes * 60_000 - 1, today)).toBe(false);
    expect(canShowPeopleSuggestions('alice', 500, now + minutes * 60_000, today)).toBe(true);
    expect(canShowPeopleSuggestions('bob', 500, now, today)).toBe(true);
    const yesterday = new Date(2026, 8, 27, 23, 59).getTime();
    expect(canShowPeopleSuggestions('alice', 500, now, today, yesterday)).toBe(true);
  });
  it('uses calendar boundaries, not a rolling last-24-hours window', () => {
    const { start, end } = peopleSuggestionDay(new Date(2026, 8, 28, 19, 30).getTime());
    expect(new Date(start)).toEqual(new Date(2026, 8, 28, 0));
    expect(new Date(end)).toEqual(new Date(2026, 8, 29, 0));
  });
});
