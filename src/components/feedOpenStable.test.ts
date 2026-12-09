import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * Home feed open must not chain observer remounts or keep inserting rails above
 * the fold after the opening window settles (owner, 2026-12-09).
 */
describe('Home feed opens stably', () => {
  const feed = readSource('src/components/Feed.tsx');

  it('freezes the open rails window so late rails land below', () => {
    expect(feed).toContain('openRailsFrozen');
    expect(feed).toContain('railsPendingForCompose');
    expect(feed).toContain('setTimeout(() => setOpenRailsFrozen(true), 600)');
  });

  it('keeps the load-more observer on the tab, not on every loadMore identity', () => {
    expect(feed).toContain('activeLoadMoreRef');
    expect(feed).toMatch(/\}, \[feedMode, feed\.status\]/);
    expect(feed).not.toMatch(/\}, \[activeLoadMore, feed\.status\]/);
  });

  it('releases the boot splash only after the open rails window freezes, once', () => {
    expect(feed).toContain('bootSplashLatched');
    expect(feed).toContain('openRailsFrozen');
    expect(feed).toMatch(/reportHomeFeedBootReady\(feedPostCount\)/);
    expect(feed).toMatch(
      /\}, \[session, feed\.status, feedPostCount, openRailsFrozen\]/,
    );
    expect(feed).not.toMatch(
      /\}, \[session, feed\.status, feed\.items\]/,
    );
  });
});
