import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Video, WifiOff } from 'lucide-react';
import { SHORTS_PLAYBACK } from '../../lib/shortsConfig';
import type { ShortsSurface } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortPlaybackToken } from '../../lib/shortsClient';
import { fetchPlaybackTokens, invalidatePlaybackToken, isPlaybackTokenUsable } from '../../lib/shortsClient';
import { ShortCard } from './ShortCard';
import { useAuth } from '../../lib/AuthContext';
import { usePeopleSuggestions } from '../../hooks/usePeopleSuggestions';
import { usePeopleSuggestionFrequency } from '../../hooks/usePeopleSuggestionFrequency';
import { buildShortsTimeline, planShortSuggestions, planShortCommunitySuggestions, type ShortAdPlacement, type ShortSuggestionPlacement } from '../../lib/shortsSuggestions';
import { planSponsoredShorts, useSponsoredShorts } from '../../lib/sponsoredShorts';
import { ShortAdSlide } from '../ads/ShortAdSlide';
import { ShortPeopleSuggestions, ShortCommunitySuggestions } from './ShortSuggestions';
import { useCommunitySuggestionFrequency } from '../../hooks/useCommunitySuggestionFrequency';
import { useCommunitySuggestions } from '../../hooks/useCommunitySuggestions';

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
function ShortsFeedStream({ surface, loadPage, emptyMessage, initialShort, initialToken, resetKey }: ShortsFeedProps) {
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
  // The feed REQUEST itself failed (network, session, RPC error) — as opposed to the feed
  // legitimately having nothing to return. See the catch in loadMore.
  const [loadFailed, setLoadFailed] = useState(false);
  // Ids the server answered about and declined to mint for. That is an authorization
  // answer about one short, not a failure, and it is what lets the card say "this Short is
  // no longer available" instead of spinning forever.
  const [refusedTokenIds, setRefusedTokenIds] = useState<Set<string>>(() => new Set());
  const [tokenRetryNonce, setTokenRetryNonce] = useState(0);
  // Muted by default: every mobile browser refuses to autoplay audio, and starting a feed
  // with sound is hostile anyway. The choice is remembered for the session.
  const [muted, setMuted] = useState(true);

  const { session, profile } = useAuth();
  const viewerId = session?.user.id;
  const visit = usePeopleSuggestionFrequency(viewerId, Boolean(viewerId));
  const suggestions = usePeopleSuggestions(Boolean(viewerId) && visit.enabled && items.length >= 3, 'shorts');
  const communityVisit = useCommunitySuggestionFrequency(viewerId, Boolean(viewerId));
  const groups = useCommunitySuggestions(Boolean(viewerId) && communityVisit.enabled && items.length >= 8, 'shorts');
  const [placements, setPlacements] = useState<ShortSuggestionPlacement[]>([]);
  // Sponsored Shorts (HIMMIH Ads, placement SHORTS): the ads engine's slots every few Shorts,
  // placed in this same timeline and by its same rule — only ever ahead of the viewer.
  const sponsored = useSponsoredShorts({ enabled: Boolean(viewerId), surface, items });
  const [adPlacements, setAdPlacements] = useState<readonly ShortAdPlacement[]>([]);
  const timeline = useMemo(() => buildShortsTimeline(items, placements, adPlacements), [items, placements, adPlacements]);
  const activeShortIndex = timeline[activeIndex]?.shortIndex ?? 0;
  const activeKeyRef = useRef<string | null>(null);
  const furthestShortRef = useRef(0);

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
  // Async work belongs to this mounted viewer, not to a transient scroll window.
  const streamGeneration = useRef(0);
  useEffect(() => {
    streamGeneration.current += 1;
    return () => { streamGeneration.current += 1; };
  }, []);

  useLayoutEffect(() => {
    const previous = activeKeyRef.current;
    const found = previous ? timeline.findIndex(entry => entry.key === previous) : -1;
    const next = found >= 0 ? found : Math.min(activeIndex, Math.max(0, timeline.length - 1));
    if (next !== activeIndex) {
      setActiveIndex(next);
      const node = cardRefs.current[next], first = cardRefs.current[0];
      if (containerRef.current && node && first) containerRef.current.scrollTop = node.offsetTop - first.offsetTop;
    }
    activeKeyRef.current = timeline[next]?.key ?? null;
  }, [timeline, activeIndex]);

  useEffect(() => {
    if (!viewerId) return;
    const earliest = Math.max(activeShortIndex, furthestShortRef.current);
    setPlacements(previous => {
      const withPeople = visit.enabled ? planShortSuggestions(previous, items, suggestions.people, earliest, visit.budget) : previous;
      return communityVisit.enabled ? planShortCommunitySuggestions(withPeople, items, groups.communities, earliest, communityVisit.budget) : withPeople;
    });
  }, [items, suggestions.people, visit.enabled, visit.budget, viewerId, activeShortIndex, communityVisit.enabled, communityVisit.budget, groups.communities]);

  useEffect(() => {
    if (!viewerId) return;
    const earliest = Math.max(activeShortIndex, furthestShortRef.current);
    setAdPlacements((previous) => planSponsoredShorts(previous, items, sponsored, earliest, placements));
  }, [items, sponsored, placements, activeShortIndex, viewerId]);

  // --- Paging --------------------------------------------------------------------------
  /**
   * Shorts scrolling is infinite: reaching the end of what the feed has loops back to the
   * start rather than leaving the viewer at a dead end. `items` only ever grows (a repeat
   * pass re-appends earlier shorts rather than replacing them), so the scroll position of
   * whatever is already on screen never jumps — see the render key below for how the
   * resulting duplicate ids stay distinct React nodes.
   */
  const loadMore = useCallback(async () => {
    if (loadingRef.current || exhausted) return;
    const generation = streamGeneration.current;
    loadingRef.current = true;
    setLoading(true);
    try {
      // Two attempts at most: the second is the loop-restart, and if THAT also comes back
      // empty the source has nothing at all (not even a first pass), so looping forever
      // would just hammer the network for no reason.
      for (let attempt = 1; attempt <= 2; attempt++) {
        // The exclude list is what stops the ranked For You feed handing back the same
        // rows on every page; it is bounded here and again in Postgres. On the loop-restart
        // attempt it is empty (see the reset below), which is what makes the earlier shorts
        // eligible to come back around again.
        const excludeIds = Array.from(seenIdsRef.current).slice(-SHORTS_PLAYBACK.maxExcludeIds);
        // Cursor-paginated surfaces (page/following) must also restart from the top on a
        // loop — continuing from the last item's timestamp would just ask for the same
        // "nothing after this" page again.
        const before = attempt === 1 ? (items[items.length - 1]?.published_at ?? null) : null;
        const page = await loadPage({ excludeIds, before });
        if (generation !== streamGeneration.current) return;
        const fresh = page.filter((item) => !seenIdsRef.current.has(item.id));

        if (fresh.length > 0) {
          for (const item of fresh) seenIdsRef.current.add(item.id);
          // Tokens are NOT minted here. Minting is the token effect's job, so a failing
          // mint can never be mistaken for "the feed has no more pages" and end the stream.
          setItems((current) => [...current, ...fresh]);
          return;
        }

        // Nothing new. A feed with zero items ever is genuinely empty, not merely at the
        // end of a pass — looping has nothing to loop.
        if (items.length === 0) break;
        // First attempt exhausted the current pass: reset and let the loop try again with
        // a clean slate. A second attempt failing too means truly nothing is left.
        if (attempt === 1) seenIdsRef.current = new Set();
      }
      setExhausted(true);
    } catch {
      if (generation !== streamGeneration.current) return;
      // A failed REQUEST is not an empty feed, and conflating the two is how a broken
      // network, an expired session or a Postgres error all came out as "Ainda não há
      // Shorts para mostrar" — a sentence that told the viewer the catalogue was empty
      // when it was not. `exhausted` still stops the load effect from spinning on a
      // persistent failure; `loadFailed` is what lets the empty state say what actually
      // happened and offer a retry.
      setLoadFailed(true);
      setExhausted(true);
    } finally {
      if (generation === streamGeneration.current) {
        loadingRef.current = false;
        setLoading(false);
      }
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
    setLoadFailed(false);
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
    const lacksToken = (item: ShortFeedItem) =>
      !isPlaybackTokenUsable(tokens[item.id]) && !mintedIdsRef.current.has(item.id);
    // Nothing is asked for until a card within `reach` of the active one lacks a token —
    // and then everything up to `tokenFillAhead` ahead that lacks one goes in the SAME
    // request, so the swipes that follow need none. Asking only for what had just entered
    // the window was one request per swipe (see SHORTS_PLAYBACK.tokenFillAhead).
    if (!items.some((item, index) => Math.abs(index - activeShortIndex) <= reach && lacksToken(item))) {
      return [];
    }
    // A Set, not a plain map+filter: once the feed loops, the SAME short.id can legitimately
    // sit at two positions inside the window at once (a short catalog repeating within
    // `reach` of itself). Tokens are keyed by id, not by position, so asking for the same
    // id twice in one request would just mint it twice for no benefit.
    const ids = new Set<string>();
    items.forEach((item, index) => {
      if (
        index >= activeShortIndex - reach &&
        index <= activeShortIndex + SHORTS_PLAYBACK.tokenFillAhead &&
        lacksToken(item)
      ) {
        ids.add(item.id);
      }
    });
    return Array.from(ids);
    // `tokenRetryNonce` re-evaluates this after mintedIdsRef is cleared by a manual retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, activeShortIndex, tokens, tokenRetryNonce]);

  // Joined into a string so an unchanged set of ids does not re-run the effect purely
  // because `useMemo` produced a new array identity.
  const pendingTokenKey = pendingTokenIds.join(',');

  useEffect(() => {
    if (!pendingTokenKey) return;
    const ids = pendingTokenKey.split(',');
    // Marked before the request, not after: two renders must not both fire it.
    for (const id of ids) mintedIdsRef.current.add(id);

    const generation = streamGeneration.current;
    void fetchPlaybackTokens(ids)
      .then((minted) => {
        if (generation !== streamGeneration.current) return;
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
        if (generation !== streamGeneration.current) return;
        // The request itself failed, so nothing was decided about these ids — let them be
        // asked again once the viewer retries.
        for (const id of ids) mintedIdsRef.current.delete(id);
        setTokenRequestFailed(true);
      });
    // A swipe can change pendingTokenKey while this batch is in flight. Keep its
    // result: discarding it leaves those ids marked as requested but unplayable.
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
      .filter((_, index) => Math.abs(index - activeShortIndex) <= reach)
      .map((item) => tokens[item.id]?.exp)
      .filter((exp): exp is number => typeof exp === 'number');
    if (expiries.length === 0) return;

    const renewAtMs =
      (Math.min(...expiries) - SHORTS_PLAYBACK.tokenSafetyMarginSeconds) * 1000;
    // Never zero: a timeout that fires immediately every render would be a busy loop.
    const delay = Math.max(1000, renewAtMs - Date.now());
    const timer = window.setTimeout(() => setTokenRetryNonce((value) => value + 1), delay);
    return () => window.clearTimeout(timer);
  }, [items, activeShortIndex, tokens]);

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
    // Also evict the shared module cache, or the re-mint below would be answered from
    // memory with the very token the media just rejected.
    invalidatePlaybackToken(shortId);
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
    if (items.length > 0 && activeShortIndex >= items.length - 3) void loadMore();
  }, [activeShortIndex, items.length, loadMore]);

  // --- Which card is active ------------------------------------------------------------
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting || entry.intersectionRatio < 0.6) continue;
          const index = Number((entry.target as HTMLElement).dataset.index);
          if (Number.isInteger(index) && timeline[index]) {
            activeKeyRef.current = timeline[index].key;
            furthestShortRef.current = Math.max(furthestShortRef.current, timeline[index].shortIndex);
            setActiveIndex(index);
          }
        }
      },
      // 0.6 keeps exactly one card "active" through a snap: two cards can never both be
      // more than 60% visible at the same time.
      { root, threshold: [0.6] }
    );
    for (const node of cardRefs.current) if (node) observer.observe(node);
    return () => observer.disconnect();
  }, [timeline]);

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
        scrollToIndex(Math.min(activeIndex + 1, timeline.length - 1));
      } else if (event.key === 'ArrowUp' || event.key === 'PageUp') {
        event.preventDefault();
        scrollToIndex(Math.max(activeIndex - 1, 0));
      } else if (event.key === 'm' || event.key === 'M') {
        setMuted((value) => !value);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeIndex, timeline.length, scrollToIndex]);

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
    return timeline.map((_, index) => ({
      isActive: index === activeIndex,
      isNear: Math.abs(index - activeIndex) <= window,
      // Forward only, and only one: the card a swipe actually lands on. Being the sole
      // card cleared to touch the network while another is playing is what keeps a swipe
      // instant without paying for neighbours the viewer may never reach.
      isNext: index > activeIndex && index - activeIndex <= SHORTS_PLAYBACK.preloadAhead,
    }));
  }, [timeline, activeIndex]);

  if (items.length === 0) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-black px-8 text-center">
        {loading ? (
          <Loader2 size={28} className="animate-spin text-white/60" />
        ) : loadFailed ? (
          // Told apart from an empty catalogue on purpose: this one is recoverable, and
          // saying "there are no Shorts" to someone whose request simply failed is both
          // wrong and a dead end.
          <>
            <WifiOff size={28} className="text-white/50" />
            <p className="text-sm font-semibold text-white/70">
              Não foi possível carregar os Shorts.
            </p>
            <button
              type="button"
              onClick={() => {
                setLoadFailed(false);
                setExhausted(false);
                seenIdsRef.current = new Set();
              }}
              className="rounded-full bg-white/90 px-4 py-1.5 text-[13px] font-bold text-black transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              Tentar de novo
            </button>
          </>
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
      // No scroll reveal on a Short, wherever the feed is shown (lib/viewportMotion.ts): a
      // card faded in from opacity 0 and slid 22 px for most of a second, so a tap in that
      // window landed beside the button it was aimed at.
      data-motion="off"
      className="h-full w-full snap-y snap-mandatory overflow-y-auto overscroll-contain bg-black [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
      tabIndex={0}
      role="feed"
      aria-label="Shorts"
      aria-busy={loading}
    >
      {timeline.map((entry, index) => (
        <div
          key={entry.key}
          ref={(node) => { cardRefs.current[index] = node; }}
          data-index={index}
          data-kind={entry.kind}
          className="h-full w-full snap-start snap-always"
          aria-posinset={index + 1}
          aria-setsize={exhausted ? timeline.length : -1}
        >
          {visibility[index]?.isNear ? entry.kind === 'people' ? (
            <ShortPeopleSuggestions
              people={entry.ids.flatMap(id => { const person = suggestions.people.find(p => p.id === id); return person ? [person] : []; })}
              viewerId={viewerId!}
              active={visibility[index].isActive}
              onDismiss={suggestions.dismiss}
              dismissingId={suggestions.dismissingId}
              onContinue={() => scrollToIndex(Math.min(index + 1, timeline.length - 1))}
            />
          ) : entry.kind === 'communities' ? (
            <ShortCommunitySuggestions
              communities={entry.ids.flatMap(id => { const group = groups.communities.find(g => g.id === id); return group ? [group] : []; })}
              viewerId={viewerId!} active={visibility[index].isActive}
              onDismiss={groups.dismiss} onJoin={groups.join} busy={groups.busy}
              dismissingId={groups.dismissingId} joiningId={groups.joiningId}
              onContinue={() => scrollToIndex(Math.min(index + 1, timeline.length - 1))}
            />
          ) : entry.kind === 'ad' ? (
            <ShortAdSlide
              choice={entry.choice}
              viewerId={viewerId ?? null}
              isActive={visibility[index].isActive}
              isNear
              isNext={visibility[index].isNext}
              muted={muted}
              onToggleMuted={toggleMuted}
              surface={surface}
              onPlaybackComplete={visibility[index].isActive
                ? () => scrollToIndex(Math.min(index + 1, timeline.length - 1)) : undefined}
            />
          ) : (
            <ShortCard
              short={entry.short}
              token={tokens[entry.short.id]}
              tokenFailed={tokenRequestFailed}
              tokenRefused={refusedTokenIds.has(entry.short.id)}
              onRetryToken={retryTokens}
              onPlaybackError={handlePlaybackError}
              isActive={visibility[index].isActive}
              isNear
              isNext={visibility[index].isNext}
              muted={muted}
              onToggleMuted={toggleMuted}
              surface={surface}
              onDismiss={handleDismiss}
              onCountsChange={handleCountsChange}
              onPlaybackComplete={visibility[index].isActive
                ? () => scrollToIndex(Math.min(index + 1, timeline.length - 1)) : undefined}
            />
          ) : <div className="h-full w-full bg-black" aria-hidden="true" />}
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

// A new viewer or stream cannot inherit suggestion slots or the previous account's playback.
export function ShortsFeed(props: ShortsFeedProps) {
  const { session } = useAuth();
  return <ShortsFeedStream key={props.resetKey + ':' + (session?.user.id ?? 'guest')} {...props} />;
}

export default ShortsFeed;
