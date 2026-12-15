import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const ROOT = join(__dirname, '../..');

function read(rel: string): string {
  return readFileSync(join(ROOT, rel), 'utf8');
}

describe('feed carousel + shorts queue locks', () => {
  it('pins Shorts strip with createShortsPin and wires it through Feed', () => {
    const compose = read('src/lib/discovery/compose.ts');
    expect(compose).toContain('createShortsPin');
    expect(compose).toContain('shortsPin');
    expect(compose).toContain('insertShortsAfterStreamIndex');
    expect(compose).toContain("shorts_carousel:home");

    const mix = read('src/hooks/useDiscoveryMix.ts');
    expect(mix).toContain('shortsPin: createShortsPin()');

    const feed = read('src/components/Feed.tsx');
    expect(feed).toContain('shortsPin: mix.shortsPin');
    expect(feed).toContain("retain={item.type === 'ad' || item.type === 'viral_shorts'}");
    expect(feed).toContain('lapKey(`${item.type}:${item.id}`, lap)');
  });

  it('ViralShortsRow freezes posters after first paint and is memoized', () => {
    const row = read('src/components/shorts/ViralShortsRow.tsx');
    expect(row).toContain('frozenRailRef');
    expect(row).toContain('freezeViralShortsRail');
    expect(row).toContain('writeHomeShortsRailFreeze');
    expect(row).toContain('paintedRef');
    expect(row).toContain('React.memo');
    expect(row).toContain('onSelect(short, tokens[short.id], shorts)');

    const feed = read('src/components/Feed.tsx');
    const viralAt = feed.indexOf("item.type === 'viral_shorts'");
    const viralBlock = feed.slice(viralAt, feed.indexOf("item.type === 'turismo_group'", viralAt));
    expect(viralBlock).not.toMatch(/className="[^"]*empty:hidden/);
    expect(viralBlock).toContain('generation={feed.generation}');
    expect(read('src/hooks/useHomeFeed.ts')).toContain('resetHomeShortsRailFreeze');

    const order = read('src/lib/shortsFeedOrder.ts');
    expect(order).toContain('export function freezeViralShortsRail');
  });

  it('Feed modal uses useShortsQueue, not viral-only loadPage', () => {
    const feed = read('src/components/Feed.tsx');
    expect(feed).toContain('useShortsQueue');
    expect(feed).toContain('shortsQueue.loadPage');
    expect(feed).toContain('shortsQueue.initialItems');
    expect(feed).not.toMatch(/loadPage=\{loadViralPage\}/);
  });

  it('Profile and Search browse grid open into the same chained loader', () => {
    const profile = read('src/pages/ProfilePage.tsx');
    expect(profile).toContain('useShortsQueue');
    expect(profile).toContain('profileShortsQueue.loadPage');
    expect(profile).toContain('profileShortsQueue.initialItems');
    expect(profile).not.toContain('noFurtherShorts');
    // Never a module-level loader — exhausted flags must not leak across opens.
    expect(profile).not.toMatch(/const\s+\w+\s*=\s*createChainedShortsLoader\s*\(\s*\)/);

    const browse = read('src/components/shorts/ShortsBrowseGrid.tsx');
    expect(browse).toContain('useShortsQueue');
    expect(browse).toContain('shortsQueue.loadPage');

    const shortsPage = read('src/pages/ShortsPage.tsx');
    expect(shortsPage).toContain('createChainedShortsLoader');
    expect(shortsPage).toContain('deepLinkId ? deepLinkLoadPage : loadForYou');
    expect(shortsPage).toContain('recycleWhenEmpty={!deepLinkId}');
  });

  it('ShortsFeed prefetches at ≤3 from end and only removes on dismiss (not seen/dwell)', () => {
    const shorts = read('src/components/shorts/ShortsFeed.tsx');
    expect(shorts).toMatch(/activeShortIndex >= items\.length - 3/);
    expect(shorts).toContain('handleDismiss');
    // seenIds drive paging exclude only — append path never filters them out of `items`.
    expect(shorts).toContain('setItems((current) => [...current, ...fresh])');
  });

  it('ShortsFeed supports initialItems and optional no-recycle', () => {
    const shorts = read('src/components/shorts/ShortsFeed.tsx');
    expect(shorts).toContain('initialItems');
    expect(shorts).toContain('recycleWhenEmpty');
    expect(shorts).toContain('seedItems');
  });

  it('preload is asymmetric ±2/1 (1 behind, 2 ahead) — never symmetric ±2', () => {
    const config = read('src/lib/shortsConfig.ts');
    expect(config).toMatch(/mountBehind:\s*1/);
    expect(config).toMatch(/mountAhead:\s*2/);
    expect(config).toMatch(/preloadAhead:\s*2/);
    const shorts = read('src/components/shorts/ShortsFeed.tsx');
    expect(shorts).toContain('activeIndex - behind');
    expect(shorts).toContain('activeIndex + ahead');
  });
});
