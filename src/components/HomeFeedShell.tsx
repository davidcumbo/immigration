import React from 'react';
import { ChevronRight, FileText, Youtube } from 'lucide-react';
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
  page: 'max-w-6xl mx-auto px-1 sm:px-4 lg:px-8 py-4 relative min-h-screen',
  grid: 'grid grid-cols-1 lg:grid-cols-12 gap-6 relative min-h-screen',
  // The column starts below the stories band (it used to be pulled up over the band's bottom
  // edge; the band now ends in the carousel's control pill, which nothing may cover).
  column: 'lg:col-span-8 space-y-6 w-full relative z-10',
  columnInner: 'relative z-10',
  modeBar: 'ui-card ui-glass-float ui-glass-float--liquid sticky z-20 lg:max-w-[480px] lg:mx-auto overflow-hidden transition-[top] duration-300',
  modeBarRow: 'p-2 flex items-center gap-1.5',
  list: '-mx-1 flex min-w-0 flex-col gap-[14px] relative overflow-hidden sm:mx-0 lg:max-w-[480px] lg:mx-auto',
  listInner: 'relative z-10 flex flex-col gap-[14px]',
  // -mt-[360px]: exactly the gallery's own height at `lg` (StoriesStripFrame: sm:h-[360px]).
  rail: 'ui-rail lg:col-span-4 w-full max-w-[340px] ml-auto space-y-4 hidden lg:flex flex-col self-start sticky top-4 -mt-[360px] z-20 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain custom-scrollbar',
  railCard: 'ui-card ui-card--padded ui-card--flush',
});

/** The mode bar's sticky offset while the site header is showing (it hides on mobile scroll-down). */
export const MODE_BAR_TOP_WITH_HEADER = 'top-[calc(2rem+env(safe-area-inset-top))]';
export const MODE_BAR_TOP_WITHOUT_HEADER = 'top-[env(safe-area-inset-top)]';
export const MODE_BAR_TOP_DESKTOP = 'md:top-[calc(2rem+env(safe-area-inset-top))]';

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
 * Height = the carousel at rest: a 258 px card (184 px wide, the reference video's own size),
 * 30 px, the 32 px control pill, and the band's padding — 10/12 on a phone (342), 24/16 from
 * `sm` (360). On a phone narrower than ~390 px the card measures itself smaller and sits
 * centred in the same band. Keep HOME_FEED_LAYOUT.rail's -mt in step with the `sm` height.
 */
export function StoriesStripFrame({ children }: { children: React.ReactNode }) {
  return (
    <div className="relative w-full h-[342px] sm:h-[360px]">
      {/* The band, painted as its own layer so it can reach further left than this component
          sits: <main> pads its content clear of the fixed left rail (md:pl-[296px]
          lg:pl-[392px], see Layout in App.tsx). It overflows leftwards only — in a
          left-to-right document that adds no horizontal scrollbar. */}
      <div
        aria-hidden
        className="absolute inset-y-0 right-0 left-0 md:-left-[296px] lg:-left-[392px] bg-black border-b border-border"
      />
      {/* Contents sit in the very same box as the feed column below (HOME_FEED_LAYOUT), so the
          cards line up with the Texto/Vídeos bar rather than with the viewport's centre. */}
      <div className="relative max-w-6xl mx-auto px-1 sm:px-4 lg:px-8 h-full">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 h-full">
          {/* `cf-column` (coverflowGallery.css): the cards are clipped at this column's edges,
              never under the side rail or past the screen, and the skeleton measures its card
              width from it. */}
          <div className="cf-column lg:col-span-8 w-full h-full relative pt-[10px] pb-[12px] sm:pt-6 sm:pb-4">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * The gallery's shape while its stories are on the way: the cards at their rest positions and
 * the control pill, drawn with the carousel's own classes (coverflowGallery.css) so the loaded
 * strip lands exactly on top of them. The card width is the gallery's own rule — 47 % of the
 * strip's column (`cqw`, the column is the size container), 150 to 184 px.
 */
export function StoriesStripSkeletonCards() {
  return (
    <div
      aria-hidden="true"
      className="cf cf-skeleton"
      style={{
        '--cf-w': 'clamp(150px, 47cqw, 184px)',
        '--cf-h': 'calc(clamp(150px, 47cqw, 184px) / 0.7132)',
        '--cf-r': '14px',
      } as React.CSSProperties}
    >
      <div className="cf-stage">
        <div className="cf-card cf-card--s3l" />
        <div className="cf-card cf-card--s2l" />
        <div className="cf-card cf-card--s1l" />
        <div className="cf-card cf-card--s0" />
        <div className="cf-card cf-card--s1r" />
        <div className="cf-card cf-card--s2r" />
        <div className="cf-card cf-card--s3r" />
      </div>
      <div className="cf-bar" />
    </div>
  );
}

/** The mode bar as it looks before anything is interactive: same box, same controls, disabled. */
function StaticModeBar() {
  const { t } = useLanguage();
  return (
    <nav
      aria-hidden="true"
      className={cn(HOME_FEED_LAYOUT.modeBar, MODE_BAR_TOP_WITH_HEADER, MODE_BAR_TOP_DESKTOP)}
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
          <Youtube size={14} className="shrink-0" />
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
