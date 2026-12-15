import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';

/**
 * What the Home Feed shows, asserted on its source (no component harness exists here).
 * Each one is an owner's rule or a defect that was found and must not come back.
 */

const FEED = readSource('src/components/Feed.tsx');
const VIRAL_ROW = readSource('src/components/shorts/ViralShortsRow.tsx');
const HOME_FEED = readSource('src/hooks/useHomeFeed.ts');

describe('the Shorts strip in the feed (owner, 2026-12-06)', () => {
  it('shows at most ten Shorts, then Ver mais', () => {
    expect(VIRAL_ROW).toContain('export const VIRAL_ROW_LIMIT = 10;');
    expect(VIRAL_ROW).toContain('loadViralShortsRow(VIRAL_ROW_LIMIT, openedRef.current)');
    expect(VIRAL_ROW).toContain('orderViralShortsRail');
  });

  it('backfills a thin viral seed so the rail can still reach ten', () => {
    expect(VIRAL_ROW).toContain("from '../../lib/viralShortsRowFill'");
    expect(VIRAL_ROW).toContain('THIN_VIRAL_SEED_MAX');
    expect(VIRAL_ROW).toContain('held.length > THIN_VIRAL_SEED_MAX');
    expect(readSource('src/lib/viralShortsRowFill.ts')).toContain('fetchBrowseFeed');
    expect(readSource('src/lib/viralShortsRowFill.ts')).toContain('fetchViralShorts');
    expect(readSource('src/lib/viralShortsRowFill.ts')).toContain('preferFullerViralShortsSeed');
    expect(readSource('src/lib/viralShortsRowFill.ts')).toContain('THIN_VIRAL_SEED_MAX = 3');
    expect(HOME_FEED).toContain('preferFullerViralShortsSeed');
  });

  it('keeps a fuller Shorts strip when a thin aggregator seed arrives', () => {
    expect(HOME_FEED).toContain('preferFullerViralShortsSeed');
    expect(readSource('src/lib/shortsFeedOrder.ts')).toContain('never collapse to a thin');
    expect(readSource('src/lib/homeShortsRailFreeze.ts')).toContain('resetHomeShortsRailFreeze');
  });


  it('ends with a dashed "Ver mais" card that opens the Shorts page', () => {
    expect(VIRAL_ROW).toMatch(/<Link\s+to="\/shorts"/);
    expect(VIRAL_ROW).toContain("t('seeMore')");
    expect(VIRAL_ROW).toContain('border-dashed');
    expect(VIRAL_ROW).toContain('data-testid="shorts-feed-see-more"');
  });

  it('draws each Short with the Creator Explorer featured face (w-40 · rounded-2xl)', () => {
    const explorer = readSource('src/pages/CreatorExplorerPage.tsx');
    const face = readSource('src/components/CreatorExplorerFeaturedCard.tsx');
    expect(VIRAL_ROW).toContain('CreatorExplorerFeaturedCard');
    expect(VIRAL_ROW).toContain('shortFeedItemAsExplorerContent');
    expect(VIRAL_ROW).toContain("TILE_CLASS = 'w-40 flex-shrink-0'");
    expect(VIRAL_ROW).toContain('rounded-2xl border border-border bg-surface-2');
    expect(explorer).toContain('w-40 shrink-0');
    expect(explorer).toContain('rounded-2xl border border-border bg-surface-2');
    expect(face).toContain('aspect-[3/4]');
    expect(face).toContain('bg-black/55');
    expect(face).toContain("isShort || isVideo ? Play");
    expect(face).toContain('viewsCount');
    expect(VIRAL_ROW).not.toContain('border-2 border-accent');
    expect(VIRAL_ROW).not.toContain('fill-white');
  });
});

describe('no invented content in the sidebar', () => {
  it('has no placeholder specialists or listings', () => {
    for (const fabricated of ['Dra. Sandra Ramos', 'Global Relocation Services', 'Estúdio Moderno', 'unsplash', 'SIDEBAR_SPECIALISTS_FALLBACK', 'SIDEBAR_ACCOMMODATIONS_FALLBACK']) {
      expect(FEED, fabricated).not.toContain(fabricated);
    }
  });
});

describe('the feed is one tree from the first frame', () => {
  it('has no separate loading layout to swap out (the gallery used to remount on load)', () => {
    expect(FEED).not.toContain('if (isLoading) {');
    // The stories gallery is rendered once, in the one returned tree.
    expect(FEED.match(/<StoriesCoverflow \/>/g)).toHaveLength(1);
    // The skeleton fills the same list container the cards do.
    expect(FEED).toMatch(/showFeedSkeleton \? \(\s*<FeedListSkeleton \/>/);
  });

  it('imports the stories gallery directly, not the publicity manager around it', () => {
    expect(FEED).toContain("import { StoriesCoverflow } from './StoriesCoverflow';");
    expect(FEED).not.toMatch(/import \{ Stories \} from '\.\/Stories'/);
  });

  it('prefetches the next page well before the reader reaches the end', () => {
    expect(FEED).toContain("const PREFETCH_MARGIN = '0px 0px 800px 0px';");
    expect(FEED).toContain('{ rootMargin: PREFETCH_MARGIN }');
  });
});

describe('one Home shape before and after the data', () => {
  const SHELL = readSource('src/components/HomeFeedShell.tsx');
  const COVERFLOW = readSource('src/components/StoriesCoverflow.tsx');
  const CSS = readSource('src/components/ui/coverflowGallery.css');
  const IDLE = readSource('src/hooks/useScrollIdleVisibility.ts');

  it('the feed builds its columns from the same layout the shell draws', () => {
    for (const part of ['stage', 'sheet', 'sheetTop', 'page', 'grid', 'column', 'columnInner', 'modeBar', 'modeBarRow', 'list', 'listInner', 'rail', 'railCard']) {
      expect(FEED, part).toContain(`HOME_FEED_LAYOUT.${part}`);
      expect(SHELL, part).toMatch(new RegExp(`\\b${part}: '`));
    }
  });

  it('keeps stories behind a country-style sheet; black top mates the mode bar curve', () => {
    expect(FEED.indexOf('<StoriesCoverflow />')).toBeLessThan(FEED.indexOf('HOME_FEED_LAYOUT.sheet'));
    expect(FEED.indexOf('HOME_FEED_LAYOUT.sheetTop')).toBeLessThan(FEED.indexOf('HOME_FEED_LAYOUT.modeBar'));
    expect(FEED.indexOf('HOME_FEED_LAYOUT.modeBar')).toBeLessThan(FEED.indexOf('HOME_FEED_LAYOUT.page'));
    expect(SHELL).toContain("stage: 'home-feed-stage'");
    expect(SHELL).toContain("sheet: 'home-feed-sheet'");
    expect(SHELL).toContain("sheetTop: 'home-feed-sheet-top'");
    // No grabber handle — keeps the bar thin (owner).
    expect(SHELL).not.toContain('home-feed-sheet-handle');
    expect(FEED).not.toContain('home-feed-sheet-handle');
    expect(CSS).not.toContain('home-feed-sheet-handle');
    expect(SHELL).toMatch(/modeBar: '[^']*home-feed-mode-bar/);
    expect(SHELL).not.toMatch(/modeBar: '[^']*ui-glass-float/);
    expect(SHELL).not.toMatch(/modeBar: '[^']*rounded-full/);
    expect(SHELL).not.toMatch(/modeBar: '[^']*\bsticky\b/);
    // Post-card radius; bar full width of the black top (no side inset).
    expect(CSS).toMatch(/--home-sheet-radius:\s*var\(--ui-radius,\s*14px\)/);
    expect(CSS).not.toMatch(/--home-bar-inset:/);
    expect(CSS).toMatch(/\.home-feed-sheet-top\s*\{[^}]*position:\s*sticky/);
    expect(CSS).toMatch(/\.home-feed-sheet-top[\s\S]*?background:\s*var\(--color-background/);
    expect(CSS).toMatch(/\.home-feed-sheet-top[\s\S]*?padding:\s*0\s*;/);
    // Black sticky bar: radius on every corner (top + bottom contours).
    expect(CSS).toMatch(/\.home-feed-sheet-top[\s\S]*?border-radius:\s*var\(--home-sheet-radius\)\s*;/);
    // Mode bar is not a surface card under the pills.
    expect(CSS).toMatch(/\.home-feed-mode-bar[\s\S]*?border-radius:\s*0\s*;/);
    expect(CSS).toMatch(/\.home-feed-mode-bar[\s\S]*?background:\s*transparent\s*;/);
    // Black fundo (.home-feed-sheet) keeps its top curve.
    expect(CSS).toMatch(/\.home-feed-sheet\s*\{[^}]*border-radius:\s*var\(--home-sheet-radius\)\s+var\(--home-sheet-radius\)\s+0\s+0/);
    expect(CSS).toMatch(/\.home-feed-sheet\s*\{[^}]*background:\s*var\(--color-background/);
    expect(CSS).toMatch(/\.home-feed-sheet\s*\{[^}]*margin-top:\s*-3\.75rem/);
    expect(CSS).toMatch(/\.home-feed-sheet\s*\{[^}]*box-shadow:\s*0\s+-8px\s+28px/);
    expect(CSS).toMatch(/\.home-feed-sheet\s*\{[^}]*overflow:\s*visible/);
    expect(CSS).toContain('home-feed-sheet-top--away');
    expect(CSS).toMatch(/\.home-feed-sheet-top\.home-feed-sheet-top--away[\s\S]*?top:\s*-8rem\s*!important/);
    expect(CSS).toMatch(/\.home-feed-sheet-top\.home-feed-sheet-top--away[\s\S]*?opacity:\s*0\s*!important/);
    // Reappear matches FeedToTopButton (surface.css `feed-to-top-in`).
    expect(CSS).toMatch(/\.home-feed-sheet-top\s*\{[^}]*animation:\s*feed-to-top-in\s+180ms\s+ease-out\s+both/);
    expect(CSS).toMatch(/\.home-feed-sheet-top\.home-feed-sheet-top--away[\s\S]*?animation:\s*none\s*!important/);
    const surface = readSource('src/components/ui/surface.css');
    expect(surface).toContain('@keyframes feed-to-top-in { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: none; } }');
    expect(surface).toContain('animation: feed-to-top-in 180ms ease-out both;');
    expect(FEED).toContain('useScrollIdleVisibility');
    expect(FEED).toContain('home-feed-sheet-top--away');
    // Scroll-motion only — same idle model as FeedToTopButton (not finger-on-screen).
    expect(IDLE).toContain("addEventListener('scroll'");
    expect(IDLE).not.toContain('touchstart');
    expect(IDLE).not.toContain('touching');
    expect(IDLE).toContain('SCROLL_IDLE_MS = 700');
    // Continuous black under the bar (no nest overlay).
    expect(CSS).toMatch(/\.home-feed-page[\s\S]*?margin-top:\s*0/);
    expect(CSS).not.toMatch(/\.home-feed-page[\s\S]*?margin-top:\s*calc\(-1 \* var\(--home-sheet-radius\)\)/);
    expect(CSS).toMatch(/\.home-feed-sheet-top \+ \.home-feed-page[\s\S]*?background:\s*var\(--color-background/);
    expect(SHELL).toMatch(/page: '[^']*home-feed-page[^']*\bpt-0\b/);
    expect(SHELL).not.toMatch(/page: '[^']*\bpt-3\b/);
  });

  it('paints a mode-adaptive stories band that stays distinct from the feed bar', () => {
    expect(SHELL).toMatch(/home-stories-band absolute/);
    expect(SHELL).not.toMatch(/home-stories-band[^"]*bg-black/);
    expect(SHELL).not.toMatch(/home-stories-band[^"]*bg-white/);
    const INDEX = readSource('src/index.css');
    // Escuro = loaded blue, Claro = white-gray, Rosa = pink (owner).
    expect(INDEX).toMatch(/\.home-stories-band\s*\{[\s\S]*?--home-stories-band-bg:\s*#0B2F6B/);
    expect(INDEX).toMatch(/\[data-theme="light"\] \.home-stories-band\s*\{[\s\S]*?--home-stories-band-bg:\s*#E9E9E6/);
    expect(INDEX).toMatch(/\[data-mode="pink"\] \.home-stories-band\s*\{[\s\S]*?--home-stories-band-bg:\s*#F5A8C8/);
    expect(INDEX).toMatch(/\.home-stories-band\s*\{[\s\S]*?inset 0 -1px 0/);
  });

  it('the stories gallery draws inside the shared frame, with the shared skeleton cards', () => {
    expect(COVERFLOW).toMatch(/<StoriesStripFrame\s+empty=\{ready && slides\.length === 0 && blockAnswer !== undefined\}\s+collapsed=\{idleCollapsed\}\s*>/);
    expect(COVERFLOW).toContain('<StoriesStripSkeletonCards />');
    // No stories (the owner, 2026-10-24): on a phone the band keeps only the mode bar's 48px, and
    // its "no stories" message shows from `sm` up only.
    // Empty or idle-collapsed both shrink to the mode-bar height on a phone.
    expect(SHELL).toContain("const shrink = empty || collapsed;");
    expect(SHELL).toContain("shrink");
    expect(SHELL).toContain('h-[calc(54px+env(safe-area-inset-top))] sm:h-[172px]');
    expect(SHELL).toContain('h-[calc(140px+env(safe-area-inset-top))] sm:h-[172px]');
    expect(SHELL).toContain('pt-[env(safe-area-inset-top)] sm:pt-0');
    expect(COVERFLOW).toContain('className="home-stories-empty w-full h-full hidden sm:flex flex-col items-center justify-center gap-2 sm:gap-3"');
    expect(SHELL).toMatch(/<StoriesStripFrame>\s*<StoriesStripSkeletonCards \/>/);
  });

  it('the stories gallery never says "no stories yet" while its stories are still on the way', () => {
    // The ready gate's deadline only stops the wait for the ranking and the block check. A held
    // answer that is empty counts only while the aggregator answers for the strip and nothing is
    // on its way (`seeded`): then it is all that will come until the next first page.
    expect(COVERFLOW).toContain("const storiesHeld = stories.length > 0 || storiesFetchedNow || (seeded && storiesStatus === 'success');");
    expect(COVERFLOW).toContain('const seeded = !mayFetch && !waiting;');
    expect(COVERFLOW).toMatch(/useReadyGate\([^)]*\)\s*&& storiesHeld;/);
  });

  it('the shell fetches nothing', () => {
    for (const data of ['supabase', 'useQuery', '@tanstack/react-query', "from './Feed'", 'useAuth']) {
      expect(SHELL, data).not.toContain(data);
    }
  });
});

describe('the feed never refetches every page it holds on its own', () => {
  it('turns off the automatic refetches of the infinite query', () => {
    const start = HOME_FEED.indexOf('const query = useInfiniteQuery({');
    const block = HOME_FEED.slice(start, HOME_FEED.indexOf('\n  });', start));
    expect(block).toContain('refetchOnMount: false');
    expect(block).toContain('refetchOnWindowFocus: false');
    expect(block).toContain('refetchOnReconnect: false');
  });

  it('checks the head instead — one first page — on reconnect, return and stale open', () => {
    expect(HOME_FEED).toContain('useReconnectEffect(() => { void checkHeadRef.current(); });');
    expect(HOME_FEED).toContain('HEAD_CHECK_AFTER_HIDDEN_MS');
    expect(HOME_FEED).toContain("loadFeedPage(INITIAL_FEED_PAGE_PARAM, { withOverlay: startedEmpty })");
  });

  it('trims a snapshot from the last visit when it is first held, not at mount (the cache may still be restoring)', () => {
    expect(HOME_FEED).toContain('if (restored) trimRestoredSnapshot();');
    expect(HOME_FEED).not.toMatch(/useState\(\(\) => \{\s*const state = queryClient\.getQueryState/);
  });

  it('draws no more pages than the cache keeps, so a remount redraws everything the reader had', () => {
    expect(readSource('src/lib/homeFeed.ts')).toContain('export const MAX_SHOWN_PAGES = INFINITE_QUERY_MAX_PAGES.feed;');
    expect(HOME_FEED).toContain('maxPages: INFINITE_QUERY_MAX_PAGES.feed,');
  });

  it('asks for a page\'s personal layer in one call, not one per kind of state', () => {
    expect(HOME_FEED).toContain('fetchFeedOverlay(');
    for (const removed of ["from('stamps')", "from('reposts')", "from('saved_items')", 'fetchBlockedAmong', 'fetchRecommendedOrder']) {
      expect(HOME_FEED, removed).not.toContain(removed);
      expect(FEED, removed).not.toContain(removed);
    }
  });
});
