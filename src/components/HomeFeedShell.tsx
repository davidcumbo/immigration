import React from 'react';
import { ChevronRight, FileText, MonitorPlay } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';
import { FeedListSkeleton, RailRowsSkeleton } from './ui/Skeleton';
import { UiSectionLabel } from './ui/Surface';
import './ui/coverflowGallery.css';

/**
 * The Home Feed's shape before any of its data exists — and the single source of the layout
 * the loaded feed draws into.
 *
 * Opening Home used to pass through three unrelated skeletons in a row (the app's session
 * check, the route's code-split fallback, then the feed's own loading layout), and the last
 * of them still differed from the loaded feed: the column sat 48px lower and the stories
 * gallery was mounted twice. Everything here is shared instead:
 *
 *   - Feed.tsx builds its columns from HOME_FEED_LAYOUT and fills the same list container
 *     with FeedListSkeleton while its first page is on the way;
 *   - StoriesCoverflow draws inside StoriesStripFrame, with StoriesStripSkeletonCards until
 *     its stories are known;
 *   - HomeFeedShell assembles exactly those pieces with no data and no queries, for whatever
 *     has to stand in for Home before Feed.tsx itself is running (App.tsx's session check and
 *     route fallback). It is deliberately light: no Supabase, no React Query, no Feed chunk.
 *
 * Change a class here and both sides change together; that is the point.
 */

/** Feed.tsx's grid, column and list containers. */
export const HOME_FEED_LAYOUT = Object.freeze({
  // Destinos country peek: stories behind, feed sheet overlapping with a 22px top radius.
  stage: 'home-feed-stage',
  sheet: 'home-feed-sheet',
  // In-flow host for the mode bar (transparent — the bar itself is the delimitation).
  // Not sticky: a stuck bar would cover posts while scrolling.
  sheetTop: 'home-feed-sheet-top',
  // On a computer the page is the platform's column (`.platform-column`, index.css) with its 16px gutters.
  // pt-0 + home-feed-page: feed starts flush under the mode bar (owner: junte a barra ao feed).
  page: 'home-feed-page max-w-6xl mx-auto px-1 sm:px-4 pb-4 pt-0 relative min-h-screen',
  grid: 'grid grid-cols-1 lg:grid-cols-12 gap-6 relative min-h-screen',
  // Sheet already overlaps the carousel — no extra negative margin on the column.
  column: 'lg:col-span-8 space-y-6 w-full relative z-10',
  // At least a screen tall: switching Texto/Vídeos never shortens the page under the bar
  // (the new mode may be loading, or short).
  columnInner: 'relative z-10 min-h-[100dvh]',
  // Same liquid-glass bar as before — flush at sheet top with 22px corners (the delimitation).
  // No sticky/fixed: posts stay below in flow, never under the chrome. Joined to the feed (no gap).
  modeBar: 'home-feed-mode-bar ui-card ui-card--flush ui-glass-float ui-glass-float--liquid w-full overflow-hidden',
  modeBarRow: 'p-2 flex items-center gap-1.5',
  list: '-mx-1 flex min-w-0 flex-col gap-[14px] relative overflow-hidden sm:mx-0 lg:max-w-[480px] lg:mx-auto',
  listInner: 'relative z-10 flex flex-col gap-[14px]',
  rail: 'ui-rail lg:col-span-4 w-full max-w-[340px] ml-auto space-y-4 hidden lg:flex flex-col self-start sticky top-4 z-20 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain custom-scrollbar',
  railCard: 'ui-card ui-card--padded ui-card--flush',
});

/** @deprecated Mode bar is in-flow sheet delimitation; sticky offsets unused. */
export const MODE_BAR_TOP_WITHOUT_HEADER = 'top-[env(safe-area-inset-top)]';
/** @deprecated Mode bar is in-flow sheet delimitation; sticky offsets unused. */
export const MODE_BAR_TOP_DESKTOP = 'md:top-[calc(2rem+env(safe-area-inset-top))]';
/** @deprecated Phone Home no longer shows a site header. */
export const MODE_BAR_TOP_WITH_HEADER = 'top-[calc(2rem+env(safe-area-inset-top))]';

/**
 * The sidebar's sections, in order, with the shape of their rows. Feed.tsx draws the loaded
 * rows; the skeleton draws these.
 */
export const HOME_RAIL_SECTIONS = Object.freeze([
  { labelKey: 'breakingNews', linkKey: 'viewAllFem', variant: 'media' },
  { labelKey: 'recentJobs', linkKey: 'viewAllPlural', variant: 'text' },
  { labelKey: 'recommendedAccommodations', linkKey: 'viewAllPlural', variant: 'media' },
  { labelKey: 'blogArticles', linkKey: 'viewAllPlural', variant: 'media' },
  { labelKey: 'recommendedSpecialists', linkKey: 'viewAllPlural', variant: 'person' },
] as const);

/**
 * The stories gallery's frame: the full-width white band behind the feed sheet (Destinos
 * country peek — carousel like the map, sheet overlapping with a 22px top radius).
 *
 * The band keeps its height while loading and while empty on purpose: it is part of the
 * Home layout, so a band that collapsed would drag the whole feed under the status bar.
 *
 * Height = the centre circle (coverflowGallery.css `--cf-h`, 80 px on a phone, 112 px from `sm`)
 * with room above/below, plus `env(safe-area-inset-top)` on a phone: 140 / 172. The feed sheet
 * overlaps the lower ~3.75rem so circles peek above the rounded sheet edge.
 *
 * Idle collapse (StoriesCoverflow): only while the feed is at the top, after a few quiet seconds
 * the populated strip takes the same heights as `empty` and fades the cards (`.home-stories-frame`);
 * pointer/touch/key opens it again. Scrolling the feed never collapses it. From `sm` the height
 * stays 172 px so the side rail does not jump.
 */
export function StoriesStripFrame({ children, empty = false, collapsed = false }: {
  children: React.ReactNode;
  /**
   * No stories to show: on a phone the band keeps a short peek strip the sheet overlaps
   * (54 px + safe-area); from `sm` it keeps the full strip height.
   */
  empty?: boolean;
  /**
   * Populated strip at rest: same height as `empty`, cards faded out. Soft height/opacity live in
   * `.home-stories-frame` (coverflowGallery.css) — no Motion on the feed for this.
   */
  collapsed?: boolean;
}) {
  const shrink = empty || collapsed;
  return (
    <div
      className={cn(
        // Phone: clear the notch — Home no longer mounts the site Navbar above this band.
        'home-stories-frame relative w-full overflow-hidden pt-[env(safe-area-inset-top)] sm:pt-0',
        shrink
          ? 'h-[calc(54px+env(safe-area-inset-top))] sm:h-[172px]'
          : 'h-[calc(140px+env(safe-area-inset-top))] sm:h-[172px]',
        collapsed && !empty && 'home-stories-frame--idle',
      )}
    >
      {/* The band, painted as its own layer so it can reach past this component on both sides: on a
          computer the page sits in the platform's column (`.platform-column`, index.css), narrower than
          the screen, and the band still runs from edge to edge. Layout's root clips the overflow
          (`overflow-x-clip`, App.tsx): no horizontal scrollbar. */}
      <div
        aria-hidden
        className="home-stories-band absolute inset-y-0 right-0 left-0 md:-left-[100vw] md:-right-[100vw] bg-white"
      />
      {/* Contents sit in the very same box as the feed column below (HOME_FEED_LAYOUT), so the
          cards line up with the Texto/Vídeos bar rather than with the viewport's centre. */}
      <div className="relative max-w-6xl mx-auto px-1 sm:px-4 h-full">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-full">
          {/* `cf-column` (coverflowGallery.css): cards clipped at column edges. No bottom pad —
              the feed sheet overlaps the lower circles (country peek). */}
          <div className="cf-column lg:col-span-8 w-full h-full relative">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The gallery's shape while its stories are on the way: the cards at their rest positions,
 * drawn with the carousel's own classes and card size (coverflowGallery.css `--cf-w` /
 * `--cf-h`), so the loaded strip lands exactly on top of them.
 */
export function StoriesStripSkeletonCards() {
  return (
    <div aria-hidden="true" className="cf cf-skeleton">
      <div className="cf-stage">
        <div className="cf-card cf-card--s3l" />
        <div className="cf-card cf-card--s2l" />
        <div className="cf-card cf-card--s1l" />
        <div className="cf-card cf-card--s0" />
        <div className="cf-card cf-card--s1r" />
        <div className="cf-card cf-card--s2r" />
        <div className="cf-card cf-card--s3r" />
      </div>
    </div>
  );
}

/** The mode bar as it looks before anything is interactive: same box, same controls, disabled. */
function StaticModeBar() {
  const { t } = useLanguage();
  return (
    <div className={HOME_FEED_LAYOUT.sheetTop} aria-hidden="true">
      <div className="home-feed-sheet-handle" />
      <nav className={HOME_FEED_LAYOUT.modeBar}>
        <div className={HOME_FEED_LAYOUT.modeBarRow}>
          <span className="ui-pill ui-pill--liquid ui-pill--primary flex-1">
            <FileText size={14} className="shrink-0" />
            <span className="ui-pill-label">{t('feedTabText') || 'Texto'}</span>
          </span>
          {Array.from({ length: 5 }, (_, i) => (
            <span key={i} className="ui-control ui-control--liquid" />
          ))}
          <span className="ui-pill ui-pill--liquid flex-1">
            <MonitorPlay size={14} className="shrink-0" />
            <span className="ui-pill-label">{t('feedTabVideos') || 'Vídeos'}</span>
          </span>
        </div>
      </nav>
    </div>
  );
}

/** The sidebar while its data is on the way: every section's label, card and row shapes. */
export function HomeRailSkeleton() {
  const { t } = useLanguage();
  return (
    <div aria-hidden="true" className={HOME_FEED_LAYOUT.rail}>
      {HOME_RAIL_SECTIONS.map((section) => (
        <div key={section.labelKey}>
          <div className="flex items-start justify-between gap-3">
            <UiSectionLabel>{t(section.labelKey)}</UiSectionLabel>
            <span className="shrink-0 self-center flex items-center gap-0.5 text-sm font-semibold text-accent">
              {t(section.linkKey)} <ChevronRight size={10} />
            </span>
          </div>
          <div className={HOME_FEED_LAYOUT.railCard}>
            <RailRowsSkeleton variant={section.variant} />
          </div>
        </div>
      ))}
    </div>
  );
}

/**
 * Home, before anything about it is known: the gallery band with its skeleton cards, the
 * mode bar, three post cards and the sidebar — each exactly where the loaded feed puts it.
 */
export function HomeFeedShell() {
  return (
    <div data-static-shell="home-feed" aria-busy="true" className={HOME_FEED_LAYOUT.stage}>
      <StoriesStripFrame>
        <StoriesStripSkeletonCards />
      </StoriesStripFrame>
      <div className={HOME_FEED_LAYOUT.sheet}>
        <StaticModeBar />
        <div className={HOME_FEED_LAYOUT.page}>
          <div className={HOME_FEED_LAYOUT.grid}>
            <div className={HOME_FEED_LAYOUT.column}>
              <div className={HOME_FEED_LAYOUT.columnInner}>
                <div className={HOME_FEED_LAYOUT.list}>
                  <div className={HOME_FEED_LAYOUT.listInner}>
                    <FeedListSkeleton />
                  </div>
                </div>
              </div>
            </div>
            <HomeRailSkeleton />
          </div>
        </div>
      </div>
    </div>
  );
}
