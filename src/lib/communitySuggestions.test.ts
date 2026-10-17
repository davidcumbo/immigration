// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markCommunitySuggestionsSeen, normalizeCommunitySuggestions, readCommunitySuggestionsSeen } from './communitySuggestions';
beforeEach(() => { sessionStorage.clear(); vi.useFakeTimers(); vi.setSystemTime(new Date(2026, 9, 2, 0)); });
afterEach(() => vi.useRealTimers());

describe('community suggestions', () => {
  it('records when each viewer was last shown the rail, independently (the discovery mix reads it)', () => {
    expect(readCommunitySuggestionsSeen(undefined)).toBe(0);
    expect(readCommunitySuggestionsSeen('alice')).toBe(0);
    markCommunitySuggestionsSeen('alice');
    expect(readCommunitySuggestionsSeen('alice')).toBe(Date.now());
    expect(readCommunitySuggestionsSeen('bob')).toBe(0);
  });
  it('preserves algorithm order without boosting groups by size or client scores', () => {
    const items = [
      { id: 'relevant', score: 1, reason: 'country' as const, display: { name: 'Relevant', members: 2 } },
      { id: 'large', score: 999, reason: 'popular' as const, display: { name: 'Large', members: 100000 } },
    ];
    expect(normalizeCommunitySuggestions(items).map((g) => g.id)).toEqual(['relevant', 'large']);
  });
  it('preserves group flags as bounded text from the recommendation payload', () => {
    const groups = normalizeCommunitySuggestions([{ id: 'angola', score: 1, reason: 'country', display: { name: 'Angola', flag: '\u{1f1e6}\u{1f1f4}‮' } }]);
    expect(groups[0].flag).toBe('\u{1f1e6}\u{1f1f4}');
  });
  it('deduplicates, bounds text and rejects unsafe URLs and invalid counts', () => {
    const row = { id: 'one', score: 1, reason: 'discovery' as const,
      display: { name: 'Group‮', description: 'x'.repeat(300), bannerUrl: 'javascript:alert(1)', members: -4 } };
    const groups = normalizeCommunitySuggestions([row, row, { ...row, id: 'empty', display: {} }]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ name: 'Group', bannerUrl: undefined, members: null });
    expect(groups[0].description).toHaveLength(160);
  });
});
