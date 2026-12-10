import { describe, expect, it } from 'vitest';
import { MAX_LOOPED_ITEMS, lapKey, maxExtraLaps, withLaps } from './feedLaps';
import { readSource } from '../test/readSource';
import { INFINITE_QUERY_MAX_PAGES } from './queryPolicy';
import { PERSISTED_FEED_PAGES, holdsOnlySharedFeedPages } from './feedQuery';

describe('the feed goes on with another lap of itself instead of ending', () => {
  it('repeats the feed, tagging each card with its lap, up to what the list may hold', () => {
    const items = ['a', 'b', 'c'];
    expect(withLaps(items, 0).map((entry) => `${entry.item}${entry.lap}`)).toEqual(['a0', 'b0', 'c0']);
    expect(withLaps(items, 2).map((entry) => `${entry.item}${entry.lap}`)).toEqual(['a0', 'b0', 'c0', 'a1', 'b1', 'c1', 'a2', 'b2', 'c2']);
    expect(withLaps(items, 10_000).length).toBeLessThanOrEqual(MAX_LOOPED_ITEMS);
    expect(withLaps(items, 10_000).length).toBe(3 * (maxExtraLaps(3) + 1));
  });

  it('does nothing for an empty feed and never goes below the feed itself', () => {
    expect(withLaps([], 5)).toEqual([]);
    expect(maxExtraLaps(0)).toBe(0);
    expect(withLaps(['a'], -3)).toEqual([{ item: 'a', lap: 0 }]);
    expect(maxExtraLaps(MAX_LOOPED_ITEMS + 50)).toBe(0);
  });

  it('keys the feed itself as before, so nothing already drawn remounts, and each lap apart', () => {
    expect(lapKey('post-1', 0)).toBe('post-1');
    expect(lapKey('post-1', 2)).toBe('post-1~lap2');
  });
});

describe('the Home feed uses the laps, and the back-to-top arrow', () => {
  const FEED = readSource('src/components/Feed.tsx');

  it('loads pages while there are some, then the next lap; ends only when the laps are used up', () => {
    expect(FEED).toContain('if (feed.hasMore) { feed.loadMore(); return; }');
    expect(FEED).toContain("setLaps((current) => (current < extraLapsAllowed ? current + 1 : current));");
    expect(FEED).toContain('lappedItems.map(({ item, lap }) => {');
    expect(FEED).toContain('laps >= extraLapsAllowed');
    expect(FEED).toContain('key={lapKey(`${item.type}:${item.id}`, lap)}');
    expect(FEED).toContain('useEffect(() => { setLaps(0); }, [feed.generation]);');
  });

  it('shows the arrow on the text feed', () => {
    expect(FEED).toContain("{feedMode === 'text' && <FeedToTopButton />}");
  });

  it('holds 20 pages in memory but writes no more than 5 to the device', () => {
    expect(INFINITE_QUERY_MAX_PAGES.feed).toBe(20);
    const shared = (n: number) => ({ pages: Array.from({ length: n }, () => ({ shared: true })) });
    expect(PERSISTED_FEED_PAGES).toBe(5);
    expect(holdsOnlySharedFeedPages(shared(5))).toBe(true);
    expect(holdsOnlySharedFeedPages(shared(6))).toBe(false);
  });
});
