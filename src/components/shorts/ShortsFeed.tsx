import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Video } from 'lucide-react';
import { SHORTS_PLAYBACK } from '../../lib/shortsConfig';
import type { ShortsSurface } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortPlaybackToken } from '../../lib/shortsClient';
import { fetchPlaybackTokens, isPlaybackTokenUsable } from '../../lib/shortsClient';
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
  // A handed-over token is only worth seeding if it will still be accepted; an expired one
  // would suppress the mint below and leave the card permanently black.
  const [tokens, setTokens] = useState<Record<string, ShortPlaybackToken>>(() =>
    initialShort && isPlaybackTokenUsable(initialToken) ? { [initialShort.id]: initialToken } : {}
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  // Set when the mint REQUEST failed (network, session, a route that never reached the
  // Worker) — as opposed to the server deliberately minting nothing for an id.
  const [tokenRequestFailed, setTokenRequestFailed] = useState(false);
  // Ids the server answered about and declined to mint for. That is an authorization
  // answer about one short, not a failure, and it is what lets the card say "this Short is
  // no longer available" instead of spinning forever.
  const [refusedTokenIds, setRefusedTokenIds] = useState<Set<string>>(() => new Set());
  const [tokenRetryNonce, setTokenRetryNonce] = useState(0);
  // Muted by default: every mobile browser refuses to autoplay audio, and starting a feed
  // with sound is hostile anyway. The choice is remembered for the session.
  const [muted, setMuted] = useState(true);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const loadingRef = useRef(false);
  const seenIdsRef = useRef<Set<string>>(new Set(initialShort ? [initialShort.id] : []));
  // Ids already asked about. Without this, an id the server legitimately refuses to mint
  // for (removed, unpublished, not visible to this viewer) would be re-requested on every
  // render, because "no token" is exactly the condition that triggers a mint.
  const mintedIdsRef = useRef<Set<string>>(new Set());
  // Ids already given a second token after a playback failure — see handlePlaybackError.
  const refreshedAfterErrorRef = useRef<Set<string>>(new Set());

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
        // Tokens are NOT minted here. Minting is the token effect's job, so a failing
        // mint can never be mistaken for "the feed has no more pages" and end the stream.
        setItems((current) => [...current, ...fresh]);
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
    mintedIdsRef.current = new Set();
    refreshedAfterErrorRef.current = new Set();
    setItems(initialShort ? [initialShort] : []);
    setTokens(
      initialShort && isPlaybackTokenUsable(initialToken) ? { [initialShort.id]: initialToken } : {}
    );
    setActiveIndex(0);
    setExhausted(false);
    setTokenRequestFailed(false);
    setRefusedTokenIds(new Set());
    loadingRef.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [resetKey]);

  useEffect(() => {
    if (items.length === 0 && !exhausted) void loadMore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length, exhausted, resetKey]);

  // --- Playback tokens -----------------------------------------------------------------
  /**
   * Keeps the cards around the active one holding a token that is still valid.
   *
   * This is deliberately driven by "which visible card lacks a usable token" rather than
   * by "which page was just loaded". It therefore covers every way a card can end up
   * without one: a deep link, a poster token handed over from a profile grid, a mint that
   * failed while the connection was down, and — the case that made a working feed stop
   * working after a while — a token that simply expired underneath a tab left open past
   * its two-hour lifetime.
   */
  const pendingTokenIds = useMemo(() => {
    const reach = SHORTS_PLAYBACK.tokenWindow;
    return items
      .filter((item, index) =>
        Math.abs(index - activeIndex) <= reach &&
        !isPlaybackTokenUsable(tokens[item.id]) &&
        !mintedIdsRef.current.has(item.id))
      .map((item) => item.id);
    // `tokenRetryNonce` re-evaluates this after mintedIdsRef is cleared by a manual retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, activeIndex, tokens, tokenRetryNonce]);

  // Joined into a string so an unchanged set of ids does not re-run the effect purely
  // because `useMemo` produced a new array identity.
  const pendingTokenKey = pendingTokenIds.join(',');

  useEffect(() => {
    if (!pendingTokenKey) return;
    const ids = pendingTokenKey.split(',');
    // Marked before the request, not after: two renders must not both fire it.
    for (const id of ids) mintedIdsRef.current.add(id);

    let cancelled = false;
    void fetchPlaybackTokens(ids)
      .then((minted) => {
        if (cancelled) return;
        setTokenRequestFailed(false);
        // An id that came back with a token is unmarked, so that when this token expires
        // in two hours the same effect mints a replacement instead of giving up.
        for (const id of Object.keys(minted)) mintedIdsRef.current.delete(id);
        const refused = ids.filter((id) => !minted[id]);
        if (Object.keys(minted).length > 0) setTokens((current) => ({ ...current, ...minted }));
        if (refused.length > 0) {
          setRefusedTokenIds((current) => new Set([...current, ...refused]));
        }
      })
      .catch(() => {
        if (cancelled) return;
        // The request itself failed, so nothing was decided about these ids — let them be
        // asked again once the viewer retries.
        for (const id of ids) mintedIdsRef.current.delete(id);
        setTokenRequestFailed(true);
      });
    return () => { cancelled = true; };
  }, [pendingTokenKey]);

  const retryTokens = useCallback(() => {
    mintedIdsRef.current = new Set();
    refreshedAfterErrorRef.current = new Set();
    setTokenRequestFailed(false);
    setRefusedTokenIds(new Set());
    setTokenRetryNonce((value) => value + 1);
  }, []);

  /**
   * Renews on a timer as well as on render.
   *
   * The effect above only re-evaluates when items, the active card or the token map
   * change. A viewer parked on one Short — watching a long clip, or leaving the tab open —
   * produces none of those, so without this the token would quietly cross its expiry and
   * the next range request the <video> makes would come back 403. This wakes up just as
   * the soonest-expiring visible token becomes unusable and lets the mint effect run.
   */
  useEffect(() => {
    const reach = SHORTS_PLAYBACK.tokenWindow;
    const expiries = items
      .filter((_, index) => Math.abs(index - activeIndex) <= reach)
      .map((item) => tokens[item.id]?.exp)
      .filter((exp): exp is number => typeof exp === 'number');
    if (expiries.length === 0) return;

    const renewAtMs =
      (Math.min(...expiries) - SHORTS_PLAYBACK.tokenSafetyMarginSeconds) * 1000;
    // Never zero: a timeout that fires immediately every render would be a busy loop.
    const delay = Math.max(1000, renewAtMs - Date.now());
    const timer = window.setTimeout(() => setTokenRetryNonce((value) => value + 1), delay);
    return () => window.clearTimeout(timer);
  }, [items, activeIndex, tokens]);

  /**
   * The <video> refused the media. By far the most likely cause is a token that expired
   * between minting and playback, which the Worker answers with a 403 — so the token is
   * discarded and re-minted ONCE rather than leaving the viewer on a dead card.
   *
   * Exactly once: a second failure means the media itself is unplayable, and refreshing
   * again would be an endless mint/fail loop against both the Worker and the rate limiter.
   */
  const handlePlaybackError = useCallback((shortId: string) => {
    if (refreshedAfterErrorRef.current.has(shortId)) return;
    refreshedAfterErrorRef.current.add(shortId);
    mintedIdsRef.current.delete(shortId);
    setTokens((current) => {
      if (!current[shortId]) return current;
      const next = { ...current };
      delete next[shortId];
      return next;
    });
  }, []);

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
              // A card with no token is either still waiting for one, has been refused
              // one, or belongs to a mint request that failed outright. The player needs
              // to tell those apart to say something honest instead of showing black.
              tokenFailed={tokenRequestFailed}
              tokenRefused={refusedTokenIds.has(short.id)}
              onRetryToken={retryTokens}
              onPlaybackError={handlePlaybackError}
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
