import React, { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { FEED_FRESHNESS } from '../../lib/feedQuery';
import { INFINITE_QUERY_MAX_PAGES } from '../../lib/queryPolicy';
import { queryKeys } from '../../lib/queryKeys';
import { SHORTS_PLAYBACK } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortPlaybackToken } from '../../lib/shortsClient';
import { fetchBrowseFeed, fetchPlaybackTokens, isPlaybackTokenUsable } from '../../lib/shortsClient';
import { ShortsGrid } from './ShortsGrid';
import { useAuth } from '../../lib/AuthContext';
import { useExploreAds } from '../../lib/exploreAds';
import { ExploreAdTile } from '../ads/ExploreAdTile';
// Lazy on purpose, exactly as on Home: pulling the player (ShortsFeed -> ShortCard ->
// playback) in eagerly puts ~25KB of video code into the route chunk for something only a
// tile tap needs.
const ShortViewerModal = lazy(() => import('./ShortViewerModal'));

/**
 * How many Shorts one page of the grid fetches. Larger than the vertical player's own page
 * size (SHORTS_PLAYBACK.feedPageSize) because a 3-column grid needs several rows' worth of
 * items to be worth a round trip.
 */
const SHORTS_GRID_PAGE_SIZE = 24;

interface ShortsBrowseGridProps {
  /** Off while the viewer has no session — every Shorts RPC is authenticated-only. */
  enabled?: boolean;
  emptyMessage: string;
  /** Shown once the stream is exhausted, matching the feed's own end-of-list note. */
  endMessage?: string;
  className?: string;
  /**
   * Interleave sponsored tiles (HIMMIH Ads, placement EXPLORE) — Search's Explore state only;
   * /videos mounts this grid without them.
   */
  sponsored?: boolean;
}

/**
 * The Shorts discovery surface: an infinite browse grid of posters that hands the tapped
 * Short to the existing full-screen player.
 *
 * This is the Home feed's old "Vídeos" tab, moved out whole — query, poster tokens,
 * paging and viewer — so the two video surfaces could trade places (Home now shows the
 * external videos this page used to list). Nothing about playback changed in the move: the
 * grid still owns no <video> of its own and still opens the same ShortViewerModal every
 * other surface opens, which is where views, likes, comments and shares are recorded.
 *
 * Recency-ordered with a before-cursor, mirroring ShortViewerModal's own paging for the
 * same shorts_browse_feed. Not exclusion-based like the swipe feed: a browse grid is
 * expected to keep showing something already watched.
 */
export function ShortsBrowseGrid({
  enabled = true, emptyMessage, endMessage, className, sponsored = false,
}: ShortsBrowseGridProps) {
  const loaderRef = useRef<HTMLDivElement>(null);
  const { session } = useAuth();
  const viewerId = session?.user?.id ?? null;

  const {
    data, fetchNextPage, hasNextPage, isFetchingNextPage, isLoading,
  } = useInfiniteQuery({
    // Viewer-scoped and never persisted: the rows leave out this viewer's blocked and muted
    // authors and carry their viewer_liked/viewer_saved/viewer_following. Still rooted at
    // 'feed', so a new post's invalidation of ['feed'] reaches it. The poster tokens live in
    // component state, never in the cache.
    queryKey: queryKeys.feed.shortsGrid(viewerId),
    queryFn: async ({ pageParam }: { pageParam: string | null }) => {
      const items = await fetchBrowseFeed(SHORTS_GRID_PAGE_SIZE, pageParam);
      return { items, nextBefore: items.at(-1)?.published_at ?? null };
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => (lastPage.items.length > 0 ? lastPage.nextBefore : undefined),
    maxPages: INFINITE_QUERY_MAX_PAGES.shorts,
    ...FEED_FRESHNESS,
    // Unlike the vertical player, the grid does not loop — it stops once it has shown
    // everything rather than repeating.
    enabled,
  });

  const items = useMemo(() => data?.pages.flatMap((page) => page.items) ?? [], [data]);
  const exploreAds = useExploreAds({ enabled: sponsored && enabled, items });

  const [tokens, setTokens] = useState<Record<string, ShortPlaybackToken>>({});

  // Posters are served through the same tokenized media route as full playback — the
  // bucket is never addressable directly, not even for a grid thumbnail.
  useEffect(() => {
    // `poster_path || video_path`, matching BusinessShortsTab and ViralShortsRow. The token
    // minted here is also the one handed to the viewer when a tile is opened, so gating it
    // on the thumbnail alone left a poster-less Short unplayable rather than merely
    // unillustrated — which is exactly what happened to every Short posted from an iPhone,
    // back when the poster route demanded a WebP that Safari cannot encode.
    const ids = items
      .filter((item) => (item.poster_path || item.video_path) && !isPlaybackTokenUsable(tokens[item.id]))
      .map((item) => item.id);
    if (ids.length === 0) return;
    let cancelled = false;
    fetchPlaybackTokens(ids)
      .then((minted) => {
        if (!cancelled) setTokens((current) => ({ ...current, ...minted }));
      })
      .catch(() => {
        // A thumbnail that never gets a token falls back to the placeholder icon already
        // rendered by ShortsGrid — not worth a toast for a grid the viewer is just browsing.
      });
    return () => { cancelled = true; };
    // `tokens` is deliberately absent — see BusinessShortsTab's identical guard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);

  // Same scroll-triggered paging the grid had inside the feed, now owned here because the
  // feed's shared loader belongs to the feed's own tabs. Durable on hasNextPage — rebinding
  // on isFetchingNextPage chained pages while the sentinel stayed on screen.
  const fetchNextPageRef = useRef(fetchNextPage);
  fetchNextPageRef.current = fetchNextPage;
  const fetchingNextRef = useRef(isFetchingNextPage);
  fetchingNextRef.current = isFetchingNextPage;
  useEffect(() => {
    const sentinel = loaderRef.current;
    if (!sentinel || !hasNextPage || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !fetchingNextRef.current) {
          void fetchNextPageRef.current();
        }
      },
      { threshold: 0.1 },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasNextPage]);

  // Tapping a tile opens the player over this grid — no route change, so closing lands
  // back on the same grid at the same scroll position instead of on /shorts with its own
  // tab bar.
  const [selectedShort, setSelectedShort] = useState<ShortFeedItem | null>(null);
  // The poster token this grid already holds, so the viewer paints the first frame without
  // re-minting.
  const [selectedToken, setSelectedToken] = useState<ShortPlaybackToken | undefined>();

  // Swiping on inside the viewer continues through the same browse feed the grid shows,
  // picking up right after the Short that was opened (ShortsFeed passes the last item's
  // published_at as `before`).
  const loadBrowsePage = useCallback(
    ({ before }: { excludeIds: string[]; before: string | null }) =>
      fetchBrowseFeed(SHORTS_PLAYBACK.feedPageSize, before),
    []
  );

  return (
    <div className={className}>
      <ShortsGrid
        items={items}
        tokens={tokens}
        loading={isLoading}
        emptyMessage={emptyMessage}
        onSelect={(short) => {
          setSelectedToken(tokens[short.id]);
          setSelectedShort(short);
        }}
        renderAfter={sponsored ? (index) => {
          const ad = exploreAds.adAt(index + 1);
          return ad ? <ExploreAdTile key={ad.slotKey} choice={ad} viewerId={viewerId} /> : null;
        } : undefined}
      />

      <div ref={loaderRef} className="flex w-full justify-center py-8">
        {isFetchingNextPage && <Loader2 className="animate-spin text-accent" size={24} />}
        {!hasNextPage && items.length > 0 && endMessage && (
          <p className="text-sm text-muted-foreground">{endMessage}</p>
        )}
      </div>

      {selectedShort && (
        // No fallback: the modal paints its own full-screen black surface, and a spinner
        // behind it would flash the grid for one frame on a chunk that is already cached
        // after the first open.
        <Suspense fallback={null}>
          <ShortViewerModal
            shortId={selectedShort.id}
            // Not "for_you": this stream is shorts_browse_feed, which is deliberately
            // unranked and unpersonalized, so bucketing its views with the ranked feed's
            // would quietly distort that feed's own numbers. `direct` is the existing
            // surface for "the viewer picked this exact Short".
            // The DB CHECK on short_view_events.surface allows only these four values.
            surface="direct"
            loadPage={loadBrowsePage}
            resetKey={`browse-${selectedShort.id}`}
            initialShort={selectedShort}
            initialToken={selectedToken}
            emptyMessage={emptyMessage}
            onClose={() => setSelectedShort(null)}
          />
        </Suspense>
      )}
    </div>
  );
}

export default ShortsBrowseGrid;
