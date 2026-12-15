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

  it('holds the splash until at least two posts are ready (not a short timer)', () => {
    expect(feed).toContain('BOOT_SPLASH_MIN_FEED_ITEMS');
    expect(feed).toMatch(/feedPostCount >= BOOT_SPLASH_MIN_FEED_ITEMS/);
    expect(feed).toMatch(/item\.type === 'post'/);
    const splash = readSource('src/lib/bootSplash.ts');
    expect(splash).toMatch(/BOOT_SPLASH_MIN_FEED_ITEMS = 2/);
    const js = readSource('public/boot-splash.js');
    expect(js).toContain('20000');
    expect(js).not.toMatch(/\}, 1500\);/);
  });
});
