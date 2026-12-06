import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Clapperboard, Heart } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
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
  fetchViralShorts,
  isPlaybackTokenUsable,
  shortMediaUrl,
} from '../../lib/shortsClient';
import { Avatar } from '../Avatar';
import { cn } from '../../lib/utils';
import { formatCount } from '../../lib/formatCount';
import { mediaSrc } from '../../lib/platform';
import { FEED_SIDE_INSET_X } from '../../lib/feedSideInset';
import { orderViralShortsRail } from '../../lib/shortsFeedOrder';

interface ViralShortsRowProps {
  /** Off while the viewer has no session — every Shorts RPC is authenticated-only. */
  enabled: boolean;
  /** Hands the tapped Short, and the poster token already minted for it, to the viewer. */
  onSelect: (short: ShortFeedItem, token: ShortPlaybackToken | undefined) => void;
  className?: string;
  priority?: boolean;
}

/**
 * At most ten Shorts in the feed (owner, 2026-12-06), then a "Ver mais" card that opens
 * the Shorts page. Order rotates by time bucket so the same posters are not always first /
 * middle / last. The feed is a sampler, not a second Shorts player.
 */
export const VIRAL_ROW_LIMIT = 10;

/** The tile's size, shared by the posters, their skeleton and the "Ver mais" card, so nothing moves when they swap. */
const TILE_CLASS = 'h-[166px] w-[108px] flex-shrink-0 sm:h-[236px] sm:w-[154px]';

/**
 * The Home Feed's Shorts discovery strip: high-performing clips as a horizontal row of
 * posters, interleaved between the feed's posts rather than pinned above them.
 *
 * Dressed as a sibling of TurismoFeedCard, deliberately and down to the numbers — the same
 * 142/154px card, the same border and hover, the same black/35→black/90 scrim, the same
 * accent-ringed avatar in the top corner and the same bold white name over a count along
 * the bottom. The feed already has one horizontal strip of media cards; a second one that
 * looked merely similar would read as a mistake. It carries no heading and no surface of
 * its own for the same reason: the cards ARE the row.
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
export function ViralShortsRow({ enabled, onSelect, className, priority = false }: ViralShortsRowProps) {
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
  const { data: fetchedShorts, isLoading: fetchingFirst } = useQuery({
    queryKey: ['shorts-viral-row'],
    // Dated by when it was asked (lib/recommendations/blocking.ts datedAnswer): decided no earlier.
    // The date is kept by identity, so the answer is held as it came, never merged into a copy.
    queryFn: async () => {
      const askedAt = Date.now();
      return datedAnswer(await fetchViralShorts(VIRAL_ROW_LIMIT, openedRef.current), askedAt);
    },
    structuralSharing: false,
    enabled: enabled && stripsGate.mayFetch,
    ...FEED_FRESHNESS,
  });
  // The skeleton only while it holds no answer at all: an empty row it already holds stays hidden
  // while the next first page is on its way, instead of flashing six tiles on every refresh.
  const isLoading = fetchingFirst || (enabled && stripsGate.waiting && fetchedShorts === undefined);
  // Capped here too: a cached answer from before the cap may hold more. And never a Short by an
  // account blocked with the viewer since that answer was given (the server leaves them out of every
  // answer after it): one the viewer blocked or muted on this device, or one a block answer of the
  // stories strip named — in the last few minutes, or after this row's answer was asked (the same accounts the
  // strip hides, hooks/useKnownStoryBlocks.ts). Either way it leaves the row at once.
  const { session } = useAuth();
  const sessionBlocked = useSessionBlocks();
  const knownBlocked = useKnownStoryBlocks(session?.user?.id, fetchedShorts ? answerAskedAt(fetchedShorts) : Number.POSITIVE_INFINITY);
  const shorts = useMemo(() => {
    const held = fetchedShorts ?? [];
    const allowed = sessionBlocked.size > 0 || knownBlocked.size > 0
      ? held.filter((short) => !sessionBlocked.has(short.author_user_id) && !knownBlocked.has(short.author_user_id))
      : held;
    const capped = allowed.length > VIRAL_ROW_LIMIT ? allowed.slice(0, VIRAL_ROW_LIMIT) : allowed;
    // Rotate which poster leads / sits mid / ends — stable within a short bucket so the
    // rail does not reshuffle under the thumb on every React render.
    return orderViralShortsRail(capped);
  }, [fetchedShorts, sessionBlocked, knownBlocked]);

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
    // `tokens` is deliberately absent — including it re-runs this on its own result.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shorts]);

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

  // An empty discovery strip is not an error state and has nothing to say — it simply is
  // not there, and the feed closes over the gap.
  if (!enabled || (!isLoading && shorts.length === 0)) return null;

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
                  className={cn('ui-card ui-card--flush animate-pulse bg-surface-2', TILE_CLASS)}
                />
              ))
            : shorts.map((short, index) => {
                const posterUrl = shortMediaUrl(short.id, short.poster_path, tokens[short.id]);
                return (
                  <Link
                    key={short.id}
                    to={`/shorts/${short.id}`}
                    onClick={(event) => {
                      // Every "open in a new tab" gesture stays with the browser — the href
                      // is real. Only a plain primary click becomes the in-place viewer.
                      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                      if (event.button !== 0) return;
                      event.preventDefault();
                      if (!openedRef.current.includes(short.id)) openedRef.current.push(short.id);
                      onSelect(short, tokens[short.id]);
                    }}
                    aria-label={short.page_name ?? t('viralShortsTitle')}
                    // Mobile is large enough to read while still showing roughly three
                    // discoveries per row. The sm: desktop dimensions stay untouched.
                    className={cn(
                      'ui-card ui-card--flush group/item relative block cursor-pointer snap-start transition-colors hover:border-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
                      TILE_CLASS,
                    )}
                  >
                    {posterUrl ? (
                      <img
                        src={mediaSrc(posterUrl)}
                        alt=""
                        loading={priority && index < 3 ? 'eager' : 'lazy'}
                        fetchPriority={priority && index < 3 ? 'high' : 'auto'}
                        decoding="async"
                        referrerPolicy="no-referrer"
                        className="h-full w-full object-cover transition-transform duration-500 group-hover/item:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center text-muted-foreground">
                        <Clapperboard size={22} />
                      </div>
                    )}

                    <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/90" />

                    <div className="absolute inset-0 flex flex-col justify-between p-2 sm:p-3.5">
                      <div className="flex justify-start">
                        <div className="h-5 w-5 overflow-hidden rounded-full border-2 border-accent bg-border shadow-md sm:h-8 sm:w-8">
                          <Avatar src={short.page_logo_url} className="h-full w-full" />
                        </div>
                      </div>

                      <div>
                        {/* The page's name only. A caption here would be a second block of
                            text competing with the poster it sits on. */}
                        <p className="m-0 line-clamp-2 text-xs font-bold leading-snug text-white sm:text-sm">
                          {short.page_name}
                        </p>
                        <div className="mt-1 flex items-center gap-1 text-xs font-normal text-white/90 sm:mt-2 sm:gap-1.5">
                          <Heart size={9} className="fill-white sm:hidden" />
                          <Heart size={11} className="hidden fill-white sm:block" />
                          {formatCount(short.likes_count, language)}
                        </div>
                      </div>
                    </div>
                  </Link>
                );
              })}

          {/* The last card: Shorts page itself. Dashed contour like the events create invite
              (eventsMeetup.css .events-meetup-create-card), same footprint as a poster. */}
          <Link
            to="/shorts"
            aria-label={`${t('seeMore') || 'Ver mais'} — ${t('viralShortsTitle') || 'Shorts'}`}
            data-testid="shorts-feed-see-more"
            className={cn(
              'relative flex snap-start flex-col items-center justify-center gap-3 rounded-[var(--ui-radius)] border-[1.5px] border-dashed border-border bg-surface text-foreground transition-colors hover:border-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent',
              TILE_CLASS,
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
}
