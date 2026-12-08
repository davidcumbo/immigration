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
  // On a computer the page is the platform's column (`.platform-column`, index.css) with its 16px gutters.
  page: 'max-w-6xl mx-auto px-1 sm:px-4 py-4 relative min-h-screen',
  grid: 'grid grid-cols-1 lg:grid-cols-12 gap-6 relative min-h-screen',
  // -mt-16: the column is pulled 64 px up — the band's 48 px kept free of cards (StoriesStripFrame's pb-12)
  // plus the page's own 16 px top padding (`page` py-4) — so the mode bar's top edge is the band's visible
  // bottom: 6 px under the circles, as the header is 6 px above them (the owner, 2026-11-06: "muito próximo
  // do círculo como está o cabeçalho").
  column: 'lg:col-span-8 space-y-6 w-full relative z-10 -mt-16',
  // At least a screen tall: switching Texto/Vídeos on a stuck mode bar never shortens the page
  // under it (the new mode may be loading, or short).
  columnInner: 'relative z-10 min-h-[100dvh]',
  // Phone: same limited floating contour as BottomNav (`px-3` pill) — inset + capsule, not edge-flush.
  // Desktop keeps the 480px reading column. Do not widen/flatten this without the owner's ask.
  modeBar: 'ui-card ui-glass-float ui-glass-float--liquid sticky z-20 mx-2 rounded-full sm:mx-0 lg:max-w-[480px] lg:mx-auto overflow-hidden transition-[top] duration-300',
  modeBarRow: 'p-2 flex items-center gap-1.5',
  list: '-mx-1 flex min-w-0 flex-col gap-[14px] relative overflow-hidden sm:mx-0 lg:max-w-[480px] lg:mx-auto',
  listInner: 'relative z-10 flex flex-col gap-[14px]',
  // -mt-[172px]: exactly the gallery's own height at `lg` (StoriesStripFrame: sm:h-[172px]).
  rail: 'ui-rail lg:col-span-4 w-full max-w-[340px] ml-auto space-y-4 hidden lg:flex flex-col self-start sticky top-4 -mt-[172px] z-20 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain custom-scrollbar',
  railCard: 'ui-card ui-card--padded ui-card--flush',
});

/** Phone Home has no site Navbar — stick under the safe area only. */
export const MODE_BAR_TOP_WITHOUT_HEADER = 'top-[env(safe-area-inset-top)]';
/** Desktop still clears the slim logo Navbar above the feed. */
export const MODE_BAR_TOP_DESKTOP = 'md:top-[calc(2rem+env(safe-area-inset-top))]';
/** @deprecated Phone Home no longer shows a site header; prefer MODE_BAR_TOP_WITHOUT_HEADER. */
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
 * The stories gallery's frame: the full-width black band, and the column the cards sit in.
 *
 * The band keeps its height while loading and while empty on purpose: it is part of the
 * Home layout (the rail's negative top margin is this height), so a band that collapsed
 * would drag the whole feed under the header.
 *
 * Height = the centre circle (coverflowGallery.css `--cf-h`, 80 px on a phone, 112 px from `sm`) with only
 * 6 px above and below it — the carousel sits under the status bar (Home has no mobile site header)
 * and right over the mode bar (the owner, 2026-11-06: "muitíssimo próximo") — plus the 48 px at the
 * bottom that the feed column is pulled over (its mode bar sits on the band's lower edge):
 * 140 / 172, plus `env(safe-area-inset-top)` on a phone. Keep HOME_FEED_LAYOUT.rail's -mt
 * in step with the `sm` height.
 *
 * Idle collapse (StoriesCoverflow): only while the feed is at the top, after a few quiet seconds
 * the populated strip takes the same heights as `empty` and fades the cards (`.home-stories-frame`);
 * pointer/touch/key opens it again. Scrolling the feed never collapses it. From `sm` the height
 * stays 172 px so the side rail does not jump.
 */
export function StoriesStripFrame({ children, empty = false, collapsed = false }: {
  children: React.ReactNode;
  /**
   * No stories to show: on a phone the band keeps only the 48 px the mode bar is pulled up over, plus 6 px
   * so the bar sits 6 px under the header as it does under the circles (54 px), so Home opens on the bar and
   * the posts (the owner, 2026-10-24); from `sm` it keeps its height,
   * which the side rail's negative margin is measured against.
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
        className="home-stories-band absolute inset-y-0 right-0 left-0 md:-left-[100vw] md:-right-[100vw] bg-black border-b border-border"
      />
      {/* Contents sit in the very same box as the feed column below (HOME_FEED_LAYOUT), so the
          cards line up with the Texto/Vídeos bar rather than with the viewport's centre. */}
      <div className="relative max-w-6xl mx-auto px-1 sm:px-4 h-full">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-full">
          {/* `cf-column` (coverflowGallery.css): the cards are clipped at this column's edges,
              never under the side rail or past the screen. `pb-12` keeps the band's bottom 48 px
              free for the feed's mode bar, pulled up over it (HOME_FEED_LAYOUT.column); the cards
              sit centred above. */}
          <div className="cf-column lg:col-span-8 w-full h-full relative pb-12">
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
    <nav
      aria-hidden="true"
      className={cn(HOME_FEED_LAYOUT.modeBar, MODE_BAR_TOP_WITHOUT_HEADER, MODE_BAR_TOP_DESKTOP)}
    >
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
    <div data-static-shell="home-feed" aria-busy="true">
      <StoriesStripFrame>
        <StoriesStripSkeletonCards />
      </StoriesStripFrame>
      <div className={HOME_FEED_LAYOUT.page}>
        <div className={HOME_FEED_LAYOUT.grid}>
          <div className={HOME_FEED_LAYOUT.column}>
            <div className={HOME_FEED_LAYOUT.columnInner}>
              <StaticModeBar />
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
  );
}
