import { describe, expect, it } from 'vitest';
import { filterActiveStories, isStoryActive } from './storyExpiry';

const NOW = Date.parse('2026-08-29T12:00:00.000Z');
const iso = (offsetMs: number) => new Date(NOW + offsetMs).toISOString();

const HOUR = 3_600_000;

describe('isStoryActive', () => {
  it('keeps a story whose expiry is in the future', () => {
    expect(isStoryActive({ expires_at: iso(HOUR) }, NOW)).toBe(true);
  });

  it('drops a story whose expiry has passed', () => {
    expect(isStoryActive({ expires_at: iso(-HOUR) }, NOW)).toBe(false);
  });

  it('drops a story exactly at its expiry instant', () => {
    // Boundary matters: `expiresAtMs > now`, so equality is expired. A story
    // set to live "1 hour" should not still be visible at 1 hour + 0ms.
    expect(isStoryActive({ expires_at: iso(0) }, NOW)).toBe(false);
  });

  it('treats a null or missing expiry as never-expiring', () => {
    // The column is nullable, and geoPinsClient's own filter uses the same
    // `expires_at.is.null OR expires_at > now` convention.
    expect(isStoryActive({ expires_at: null }, NOW)).toBe(true);
    expect(isStoryActive({}, NOW)).toBe(true);
  });

  it('keeps a story with an unparseable expiry rather than hiding it', () => {
    // Failing open on malformed metadata: hiding real user content because
    // its own timestamp is corrupt is the worse of the two failures.
    expect(isStoryActive({ expires_at: 'not-a-date' }, NOW)).toBe(true);
  });
});

describe('filterActiveStories', () => {
  it('removes only the expired entries and preserves order', () => {
    const stories = [
      { id: 'a', expires_at: iso(HOUR) },
      { id: 'b', expires_at: iso(-HOUR) },
      { id: 'c', expires_at: null },
      { id: 'd', expires_at: iso(-1) },
      { id: 'e', expires_at: iso(2 * HOUR) },
    ];
    expect(filterActiveStories(stories, NOW).map((s) => s.id)).toEqual(['a', 'c', 'e']);
  });

  it('returns the SAME array reference when nothing is expired', () => {
    // This is what lets callers use it inside a useMemo without generating a
    // fresh identity on every render and re-rendering every story surface.
    const stories = [{ id: 'a', expires_at: iso(HOUR) }, { id: 'b', expires_at: null }];
    expect(filterActiveStories(stories, NOW)).toBe(stories);
  });

  it('returns a new, shorter array when something IS expired', () => {
    const stories = [{ id: 'a', expires_at: iso(HOUR) }, { id: 'b', expires_at: iso(-HOUR) }];
    const result = filterActiveStories(stories, NOW);
    expect(result).not.toBe(stories);
    expect(result).toHaveLength(1);
  });

  it('handles an empty list', () => {
    const empty: { expires_at: string | null }[] = [];
    expect(filterActiveStories(empty, NOW)).toBe(empty);
  });

  it('drops everything when every story has expired', () => {
    const stories = [{ id: 'a', expires_at: iso(-HOUR) }, { id: 'b', expires_at: iso(-1) }];
    expect(filterActiveStories(stories, NOW)).toEqual([]);
  });

  it('re-evaluates against the passed clock, so a restored cache expires on its own', () => {
    // The persisted-cache case: the same snapshot, read an hour later.
    const stories = [{ id: 'a', expires_at: iso(30 * 60_000) }];
    expect(filterActiveStories(stories, NOW)).toHaveLength(1);
    expect(filterActiveStories(stories, NOW + HOUR)).toHaveLength(0);
  });
});
