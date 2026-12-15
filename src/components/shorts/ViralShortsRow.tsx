import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Clapperboard } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../../lib/LanguageContext';
import { FEED_FRESHNESS } from '../../lib/feedQuery';
import { useHomeStripsGate } from '../../hooks/useHomeStripsGate';
import { useSessionBlocks } from '../../hooks/useSessionBlocks';
import { useKnownStoryBlocks } from '../../hooks/useKnownStoryBlocks';
import { answerAskedAt, datedAnswer } from '../../lib/recommendations/blocking';
import { useAuth } from '../../lib/AuthContext';
import type { ShortFeedItem, ShortPlaybackToken } from '../../lib/shortsClient';
import {
  fetchPlaybackTokens,
  isPlaybackTokenUsable,
} from '../../lib/shortsClient';
import { cn } from '../../lib/utils';
import { FEED_SIDE_INSET_X } from '../../lib/feedSideInset';
import { freezeViralShortsRail, orderViralShortsRail } from '../../lib/shortsFeedOrder';
import {
  readHomeShortsRailFreeze,
  writeHomeShortsRailFreeze,
} from '../../lib/homeShortsRailFreeze';
import { shortFeedItemAsExplorerContent } from '../../lib/shortExplorerTile';
import { loadViralShortsRow, THIN_VIRAL_SEED_MAX } from '../../lib/viralShortsRowFill';
import { CreatorExplorerFeaturedCard } from '../CreatorExplorerFeaturedCard';

interface ViralShortsRowProps {
  /** Off while the viewer has no session — every Shorts RPC is authenticated-only. */
  enabled: boolean;
  /**
   * Hands the tapped Short, its poster token, and the full rail (stable queue seed) to the viewer.
   * The rail list is the posters currently drawn — never remove an on-screen strip mid-scroll.
   */
  onSelect: (short: ShortFeedItem, token: ShortPlaybackToken | undefined, rail: ShortFeedItem[]) => void;
  className?: string;
  priority?: boolean;
  /** Feed generation — session freeze survives remounts within this generation. */
  generation?: number | null;
}

/**
 * At most ten Shorts in the feed (owner, 2026-12-06), then a "Ver mais" card that opens
 * the Shorts page. Order rotates by time bucket so the same posters are not always first /
 * middle / last. The feed is a sampler, not a second Shorts player.
 *
 * Card face is identical to /creator-explorer «Shorts com mais interações»
 * (`CreatorExplorerFeaturedCard`: w-40 · aspect 3/4 · author pill · play · views).
 */
export const VIRAL_ROW_LIMIT = 10;

/** Same footprint as CreatorExplorerPage ContentRail tiles (`w-40`). Aspect 3/4 is on the featured face; skeleton / Ver mais carry it themselves. */
const TILE_CLASS = 'w-40 flex-shrink-0';
const TILE_SHELL = 'aspect-[3/4] w-40 flex-shrink-0';

/**
 * The Home Feed's Shorts discovery strip: high-performing clips as a horizontal row of
 * posters, interleaved between the feed's posts rather than pinned above them.
 *
 * Discovery only. It owns no playback, no engagement and no moderation — tapping a card
 * hands the Short to the same ShortViewerModal every other surface opens, which is where
 * views, likes, comments, shares and follows are already recorded.
 *
 * Nothing here mounts a <video>, and nothing here preloads one. The cards are static
 * posters, so a row costs a row of thumbnails rather than a dozen video streams opening
 * behind the feed — the rule ShortsGrid follows, and the reason the Shorts bandwidth work
 * holds. Posters do need a signed URL (the R2 bucket is never addressable directly, not
 * even for a thumbnail), but they come from the shared token cache in shortsClient, so when
 * the Vídeos tab has already minted for these ids this row costs no request at all.
 *
 * It deliberately records no impression. `impressions_count` is the denominator of every
 * rate in shorts_recompute_score, so counting a card that merely scrolled past would
 * quietly deflate the quality score of exactly the Shorts that earned a place here.
 * Impressions belong to surfaces that actually play something.
 */
export const ViralShortsRow = React.memo(function ViralShortsRow({
  enabled, onSelect, className, priority = false, generation = null,
}: ViralShortsRowProps) {
  const { t, language } = useLanguage();
  const scrollRef = useRef<HTMLDivElement>(null);

  // Shorts opened during this page load, so a refetch rotates them out for something the
  // viewer has not just watched. Session-scoped on purpose: it is dedup, not history —
  // the RPC still allows a previously watched Short back in on the next load.
  const openedRef = useRef<string[]>([]);

  // Not fetched while the Home aggregator answers for this row: its page seeds this query and
  // primes the playback tokens (hooks/useHomeFeed.ts seedHomeStrips), so the row costs nothing.
  // While that answer is on its way the row waits for it; it asks on its own only when the
  // aggregator is off or failed, or — nothing known about it yet — did not answer in time.
  const stripsGate = useHomeStripsGate();
  const queryClient = useQueryClient();
  const { data: fetchedShorts, isLoading: fetchingFirst } = useQuery({
    queryKey: ['shorts-viral-row'],
    // Dated by when it was asked (lib/recommendations/blocking.ts datedAnswer): decided no earlier.
    // The date is kept by identity, so the answer is held as it came, never merged into a copy.
    // Viral first, then browse backfill so a thin viral window still reaches VIRAL_ROW_LIMIT.
    queryFn: async () => {
      const askedAt = Date.now();
      return datedAnswer(await loadViralShortsRow(VIRAL_ROW_LIMIT, openedRef.current), askedAt);
    },
    structuralSharing: false,
    enabled: enabled && stripsGate.mayFetch,
    ...FEED_FRESHNESS,
  });

  // Aggregator seed can land a thin viral window (a couple of posters). Fill from browse
  // without waiting for mayFetch (seed turns mayFetch off). Only when the seed is clearly
  // thin — a fuller painted rail is kept by preferFullerViralShortsSeed + freeze, so this
  // does not re-ask after every overlay. Skip while the seed is still unknown.
  const fillAttemptedForRef = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || stripsGate.waiting || stripsGate.mayFetch) return;
    if (fetchedShorts === undefined) return;
    const held = fetchedShorts;
    if (held.length === 0 || held.length > THIN_VIRAL_SEED_MAX) return;
    const key = held.map((short) => short.id).join(',');
    if (fillAttemptedForRef.current === key) return;
    fillAttemptedForRef.current = key;
    let cancelled = false;
    void loadViralShortsRow(VIRAL_ROW_LIMIT, openedRef.current).then((rows) => {
      if (cancelled || rows.length <= held.length) return;
      queryClient.setQueryData(['shorts-viral-row'], datedAnswer(rows, Date.now()));
    }).catch(() => {
      // Keep the seeded (thin) answer — a discovery strip is not worth a toast.
    });
    return () => { cancelled = true; };
  }, [enabled, stripsGate.waiting, stripsGate.mayFetch, fetchedShorts, queryClient]);

  // The skeleton only while it holds no answer at all: an empty row it already holds stays hidden
  // while the next first page is on its way, instead of flashing six tiles on every refresh.
  const isLoading = fetchingFirst || (enabled && stripsGate.waiting && fetchedShorts === undefined);
  // Freeze the held list first (never shrink 10→2 on a thin re-seed). Block/mute filter runs
  // after freeze so a painted rail stays full while still honouring blocks on what is shown.
  const { session } = useAuth();
  const sessionBlocked = useSessionBlocks();
  const knownBlocked = useKnownStoryBlocks(session?.user?.id, fetchedShorts ? answerAskedAt(fetchedShorts) : Number.POSITIVE_INFINITY);
  // Once this generation has painted posters, never collapse/shrink the strip because a
  // late seed emptied or thinned the live list (BUG A + owner 2026-12-14).
  // Session freeze (generation-scoped) survives remounts; skipped while generation is unknown
  // so cold-open tests / boot do not mint tokens from a leaked freeze.
  const frozenRailRef = useRef<ShortFeedItem[] | null>(
    generation != null ? readHomeShortsRailFreeze(generation) : null,
  );
  const paintedRef = useRef(Boolean(frozenRailRef.current?.length));
  const shorts = useMemo(() => {
    const held = fetchedShorts ?? [];
    const capped = held.length > VIRAL_ROW_LIMIT ? held.slice(0, VIRAL_ROW_LIMIT) : held;
    // Rotate which poster leads / sits mid / ends — stable within a short bucket so the
    // rail does not reshuffle under the thumb on every React render.
    const ordered = orderViralShortsRail(capped);
    const prior = frozenRailRef.current
      ?? (generation != null ? readHomeShortsRailFreeze(generation) : null);
    const { rail, nextFrozen } = freezeViralShortsRail(ordered, prior);
    frozenRailRef.current = nextFrozen;
    if (nextFrozen && nextFrozen.length > 0) {
      if (generation != null) writeHomeShortsRailFreeze(generation, nextFrozen);
      paintedRef.current = true;
    }
    if (sessionBlocked.size === 0 && knownBlocked.size === 0) return rail;
    return rail.filter(
      (short) => !sessionBlocked.has(short.author_user_id) && !knownBlocked.has(short.author_user_id),
    );
  }, [fetchedShorts, sessionBlocked, knownBlocked, generation]);

  // Stable identity for the token mint effect — a new array slice of the same ids
  // must not fire a second /playback-token request.
  const shortsIdKey = useMemo(() => shorts.map((short) => short.id).join(','), [shorts]);

  const [tokens, setTokens] = useState<Record<string, ShortPlaybackToken>>({});

  useEffect(() => {
    // `poster_path || video_path`, NOT `poster_path` alone — the same tolerant test
    // BusinessShortsTab already uses. A Short with no poster is still perfectly playable,
    // and gating the MINT on the thumbnail meant it never got a token at all: the tile fell
    // back to the placeholder AND the token handed to the viewer on tap was undefined.
    // A missing thumbnail must degrade to "no thumbnail", never to "cannot play".
    //
    // This is not hypothetical: every Short posted from an iPhone had a null poster_path,
    // because Safari cannot encode WebP and the poster route used to demand it. Both halves
    // are fixed, but the coupling was the part that turned a cosmetic gap into a dead video.
    const ids = shorts
      .filter((short) => (short.poster_path || short.video_path) && !isPlaybackTokenUsable(tokens[short.id]))
      .map((short) => short.id);
    if (ids.length === 0) return;
    let cancelled = false;
    fetchPlaybackTokens(ids)
      .then((minted) => {
        if (!cancelled) setTokens((current) => ({ ...current, ...minted }));
      })
      .catch(() => {
        // A poster that never gets a token falls back to the placeholder tile below. A
        // discovery row is not worth a toast.
      });
    return () => { cancelled = true; };
    // `tokens` deliberately absent; `shortsIdKey` avoids a second mint when freeze
    // returns a new array slice of the same ids.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortsIdKey]);

  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);

  const updateScrollState = useCallback(() => {
    const element = scrollRef.current;
    if (!element) return;
    setCanScrollLeft(element.scrollLeft > 4);
    setCanScrollRight(element.scrollLeft + element.clientWidth < element.scrollWidth - 4);
  }, []);

  useEffect(() => {
    updateScrollState();
    const element = scrollRef.current;
    if (!element || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(element);
    return () => observer.disconnect();
  }, [shorts, updateScrollState]);

  const scroll = (direction: 'left' | 'right') => {
    const element = scrollRef.current;
    if (!element) return;
    const { scrollLeft, clientWidth } = element;
    element.scrollTo({
      left: direction === 'left' ? scrollLeft - clientWidth * 0.85 : scrollLeft + clientWidth * 0.85,
      behavior: 'smooth',
    });
  };

  // Anonymous: hide. After first paint (or session freeze), never return null — that was
  // the skeleton→empty→vanish flicker (BUG A residual). Keep the frozen rail on screen.
  if (!enabled) return null;
  if (!isLoading && shorts.length === 0 && !paintedRef.current) return null;

  return (
    <div className={cn('relative mb-4 overflow-hidden', className)}>
      <div className="relative">
        <button
          type="button"
          aria-label={t('viralShortsScrollBack')}
          disabled={!canScrollLeft}
          onClick={() => scroll('left')}
          className="absolute left-2 top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-foreground shadow-lg transition-all hover:border-accent/40 hover:text-accent disabled:pointer-events-none disabled:opacity-0 md:flex"
        >
          <ChevronLeft size={20} />
        </button>
        <button
          type="button"
          aria-label={t('viralShortsScrollOn')}
          disabled={!canScrollRight}
          onClick={() => scroll('right')}
          className="absolute right-2 top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-foreground shadow-lg transition-all hover:border-accent/40 hover:text-accent disabled:pointer-events-none disabled:opacity-0 md:flex"
        >
          <ChevronRight size={20} />
        </button>

        <div
          ref={scrollRef}
          onScroll={updateScrollState}
          className={`scrollbar-hide flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain ${FEED_SIDE_INSET_X} pb-1`}
          // Both axes, same as TurismoFeedCard: `pan-y` alone leaves a horizontal snap
          // carousel un-swipeable by touch while still allowing the page to scroll.
          style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}
        >
          {isLoading && shorts.length === 0
            ? Array.from({ length: VIRAL_ROW_LIMIT }, (_, i) => (
                <div
                  key={`skeleton-${i}`}
                  aria-hidden="true"
                  className={cn('animate-pulse rounded-2xl border border-border bg-surface-2', TILE_SHELL)}
                />
              ))
            : shorts.map((short) => {
                const item = shortFeedItemAsExplorerContent(short);
                return (
                  <div key={short.id} className={cn('snap-start', TILE_CLASS)}>
                    <Link
                      to={`/shorts/${short.id}`}
                      onClick={(event) => {
                        // Every "open in a new tab" gesture stays with the browser — the href
                        // is real. Only a plain primary click becomes the in-place viewer.
                        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                        if (event.button !== 0) return;
                        event.preventDefault();
                        if (!openedRef.current.includes(short.id)) openedRef.current.push(short.id);
                        onSelect(short, tokens[short.id], shorts);
                      }}
                      aria-label={short.page_name ?? t('viralShortsTitle')}
                      className="relative block overflow-hidden rounded-2xl border border-border bg-surface-2 transition-colors hover:border-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                      data-priority={priority ? 'high' : undefined}
                    >
                      <CreatorExplorerFeaturedCard
                        item={item}
                        shortToken={tokens[short.id]}
                        language={language}
                      />
                    </Link>
                  </div>
                );
              })}

          {/* The last card: Shorts page itself. Dashed contour like the events create invite
              (eventsMeetup.css .events-meetup-create-card), same footprint as a poster. */}
          <Link
            to="/shorts"
            aria-label={`${t('seeMore') || 'Ver mais'} — ${t('viralShortsTitle') || 'Shorts'}`}
            data-testid="shorts-feed-see-more"
            className={cn(
              'relative flex snap-start flex-col items-center justify-center gap-3 rounded-2xl border-[1.5px] border-dashed border-border bg-surface text-foreground transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
              TILE_SHELL,
            )}
          >
            <span className="flex h-11 w-11 items-center justify-center rounded-full bg-accent text-black sm:h-14 sm:w-14">
              <Clapperboard size={20} strokeWidth={2.4} />
            </span>
            <span className="flex items-center gap-0.5 text-sm font-black text-foreground">
              {t('seeMore') || 'Ver mais'}
              <ChevronRight size={14} strokeWidth={2.6} />
            </span>
          </Link>
        </div>
      </div>
    </div>
  );
});
