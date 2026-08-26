import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Video } from 'lucide-react';
import { SHORTS_PLAYBACK } from '../../lib/shortsConfig';
import type { ShortsSurface } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortPlaybackToken } from '../../lib/shortsClient';
import { fetchPlaybackTokens } from '../../lib/shortsClient';
import { ShortCard } from './ShortCard';

interface ShortsFeedProps {
  surface: ShortsSurface;
  /** Loads the next page. Returns [] when the feed is exhausted. */
  loadPage: (cursor: { excludeIds: string[]; before: string | null }) => Promise<ShortFeedItem[]>;
  emptyMessage: string;
  /** Optional short to open first (deep link). */
  initialShort?: ShortFeedItem | null;
  /** Reuses a token already fetched for a profile poster, avoiding a round trip on open. */
  initialToken?: ShortPlaybackToken;
  /** Reset key: changing it (e.g. switching tab) starts a fresh stream. */
  resetKey: string;
}

/**
 * The vertical feed.
 *
 * Scrolling is native CSS scroll-snap rather than a JS-driven transform: it gets the
 * platform's own momentum, rubber-banding and accessibility for free, and it does not jank
 * when the main thread is busy decoding video.
 *
 * Only a window of cards around the active one keeps a live <video>; the rest render as an
 * empty snap slot of the right height. That keeps the DOM and the number of live decoders
 * flat no matter how long the session runs.
 */
export function ShortsFeed({ surface, loadPage, emptyMessage, initialShort, initialToken, resetKey }: ShortsFeedProps) {
  const [items, setItems] = useState<ShortFeedItem[]>(() => (initialShort ? [initialShort] : []));
  const [tokens, setTokens] = useState<Record<string, ShortPlaybackToken>>(() =>
    initialShort && initialToken ? { [initialShort.id]: initialToken } : {}
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  // Muted by default: every mobile browser refuses to autoplay audio, and starting a feed
  // with sound is hostile anyway. The choice is remembered for the session.
  const [muted, setMuted] = useState(true);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const loadingRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set(initialShort ? [initialShort.id] : []));

  // --- Paging --------------------------------------------------------------------------
  const loadMore = useCallback(async () => {
    if (loadingRef.current || exhausted) return;
    loadingRef.current = true;
    setLoading(true);
    try {
      // The exclude list is what stops the ranked For You feed handing back the same rows
      // on every page. It is bounded here and again in Postgres.
      const excludeIds = Array.from(seenIdsRef.current).slice(-SHORTS_PLAYBACK.maxExcludeIds);
      const last = items[items.length - 1];
      const page = await loadPage({ excludeIds, before: last?.published_at ?? null });

      const fresh = page.filter((item) => !seenIdsRef.current.has(item.id));
      for (const item of fresh) seenIdsRef.current.add(item.id);

      if (fresh.length === 0) {
        setExhausted(true);
      } else {
        setItems((current) => [...current, ...fresh]);
        // One token request per page rather than one per media request.
        const minted = await fetchPlaybackTokens(fresh.map((item) => item.id));
        setTokens((current) => ({ ...current, ...minted }));
      }
    } catch {
      setExhausted(true);
    } finally {
      loadingRef.current = false;
      setLoading(false);
    }
  }, [exhausted, items, loadPage]);

  // Fresh stream whenever the tab/surface changes.
  useEffect(() => {
    seenIdsRef.current = new Set(initialShort ? [initialShort.id] : []);
    setItems(initialShort ? [initialShort] : []);
    setTokens(initialShort && initialToken ? { [initialShort.id]: initialToken } : {});
    setActiveIndex(0);
    setExhausted(false);
    loadingRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  useEffect(() => {
    if (items.length === 0 && !exhausted) void loadMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length, exhausted, resetKey]);

  // A deep-linked short arrives already rendered but without a token.
  useEffect(() => {
    if (!initialShort || initialToken) return;
    let cancelled = false;
    void fetchPlaybackTokens([initialShort.id]).then((minted) => {
      if (!cancelled) setTokens((current) => ({ ...current, ...minted }));
    });
    return () => { cancelled = true; };
  }, [initialShort, initialToken]);

  // Prefetch the next page while the viewer still has a few cards left, so a swipe never
  // lands on a spinner.
  useEffect(() => {
    if (items.length > 0 && activeIndex >= items.length - 3) void loadMore();
  }, [activeIndex, items.length, loadMore]);

  // --- Which card is active ------------------------------------------------------------
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.6) continue;
          const index = Number((entry.target as HTMLElement).dataset.index);
          if (Number.isInteger(index)) setActiveIndex(index);
        }
      },
      // 0.6 keeps exactly one card "active" through a snap: two cards can never both be
      // more than 60% visible at the same time.
      { root, threshold: [0.6] }
    );
    for (const node of cardRefs.current) if (node) observer.observe(node);
    return () => observer.disconnect();
  }, [items.length]);

  // --- Desktop keyboard navigation -----------------------------------------------------
  const scrollToIndex = useCallback((index: number) => {
    const node = cardRefs.current[index];
    if (!node) return;
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    node.scrollIntoView({ behavior: prefersReducedMotion ? 'auto' : 'smooth', block: 'start' });
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Never hijack typing — the comment composer lives inside this tree.
      const target = event.target as HTMLElement | null;
      if (target && /^(INPUT|TEXTAREA)$/.test(target.tagName)) return;
      if (target?.isContentEditable) return;

      if (event.key === 'ArrowDown' || event.key === 'PageDown') {
        event.preventDefault();
        scrollToIndex(Math.min(activeIndex + 1, items.length - 1));
      } else if (event.key === 'ArrowUp' || event.key === 'PageUp') {
        event.preventDefault();
        scrollToIndex(Math.max(activeIndex - 1, 0));
      } else if (event.key === 'm' || event.key === 'M') {
        setMuted((value) => !value);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, items.length, scrollToIndex]);

  // --- Local mutations -----------------------------------------------------------------
  const handleCountsChange = useCallback((shortId: string, patch: Partial<ShortFeedItem>) => {
    setItems((current) =>
      current.map((item) => (item.id === shortId ? { ...item, ...patch } : item))
    );
  }, []);

  const handleDismiss = useCallback((shortId: string) => {
    setItems((current) => current.filter((item) => item.id !== shortId));
  }, []);

  const toggleMuted = useCallback(() => setMuted((value) => !value), []);

  const visibility = useMemo(() => {
    const window = SHORTS_PLAYBACK.mountWindow;
    return items.map((_, index) => ({
      isActive: index === activeIndex,
      isNear: Math.abs(index - activeIndex) <= window,
    }));
  }, [items, activeIndex]);

  if (items.length === 0) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-black px-8 text-center">
        {loading ? (
          <Loader2 size={28} className="animate-spin text-white/60" />
        ) : (
          <>
            <Video size={28} className="text-white/50" />
            <p className="text-sm font-semibold text-white/70">{emptyMessage}</p>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="h-full w-full snap-y snap-mandatory overflow-y-auto overscroll-contain bg-black [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      tabIndex={0}
      role="feed"
      aria-label="Shorts"
      aria-busy={loading}
    >
      {items.map((short, index) => (
        <div
          key={short.id}
          ref={(node) => { cardRefs.current[index] = node; }}
          data-index={index}
          className="h-full w-full snap-start snap-always"
          aria-posinset={index + 1}
          aria-setsize={exhausted ? items.length : -1}
        >
          {visibility[index]?.isNear ? (
            <ShortCard
              short={short}
              token={tokens[short.id]}
              isActive={visibility[index].isActive}
              isNear
              muted={muted}
              onToggleMuted={toggleMuted}
              surface={surface}
              onDismiss={handleDismiss}
              onCountsChange={handleCountsChange}
            />
          ) : (
            // Distant cards render as an empty snap slot: no <video>, no decoder, no
            // buffer. Keeping the slot preserves scroll geometry so nothing jumps.
            <div className="h-full w-full bg-black" aria-hidden="true" />
          )}
        </div>
      ))}

      {loading && !exhausted && (
        <div className="flex h-24 w-full items-center justify-center bg-black">
          <Loader2 size={20} className="animate-spin text-white/50" />
        </div>
      )}
    </div>
  );
}

export default ShortsFeed;
