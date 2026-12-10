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

    const mix = read('src/hooks/useDiscoveryMix.ts');
    expect(mix).toContain('shortsPin: createShortsPin()');

    const feed = read('src/components/Feed.tsx');
    expect(feed).toContain('shortsPin: mix.shortsPin');
  });

  it('ViralShortsRow freezes posters after first paint and is memoized', () => {
    const row = read('src/components/shorts/ViralShortsRow.tsx');
    expect(row).toContain('frozenRailRef');
    expect(row).toContain('React.memo');
    expect(row).toContain('onSelect(short, tokens[short.id], shorts)');

    const feed = read('src/components/Feed.tsx');
    const viralBlock = feed.slice(feed.indexOf("item.type === 'viral_shorts'"), feed.indexOf("item.type === 'turismo_group'"));
    expect(viralBlock).not.toContain('empty:hidden');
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
  });

  it('ShortsFeed supports initialItems and optional no-recycle', () => {
    const shorts = read('src/components/shorts/ShortsFeed.tsx');
    expect(shorts).toContain('initialItems');
    expect(shorts).toContain('recycleWhenEmpty');
    expect(shorts).toContain('seedItems');
  });
});
