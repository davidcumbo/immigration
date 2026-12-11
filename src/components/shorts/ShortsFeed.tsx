import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Loader2, Video, WifiOff } from 'lucide-react';
import { SHORTS_PLAYBACK } from '../../lib/shortsConfig';
import type { ShortsSurface } from '../../lib/shortsConfig';
import type { ShortFeedItem, ShortPlaybackToken, ShortPlaybackTokenBatch } from '../../lib/shortsClient';
import { ShortsPlaybackTokenError, fetchPlaybackTokenBatch, invalidatePlaybackToken, isPlaybackTokenUsable, mintTellsVerdictsApart } from '../../lib/shortsClient';
import { subscribeToNetworkState } from '../../lib/networkStatus';
import { ShortCard } from './ShortCard';
import { useAuth } from '../../lib/AuthContext';
import { usePeopleSuggestions } from '../../hooks/usePeopleSuggestions';
import { usePeopleSuggestionFrequency } from '../../hooks/usePeopleSuggestionFrequency';
import { buildShortsTimeline, planShortSuggestions, planShortCommunitySuggestions, type ShortAdPlacement, type ShortSuggestionPlacement } from '../../lib/shortsSuggestions';
import { planShortOverlays, planSponsoredShorts, useShortsAdOverlays, useSponsoredShorts, type ShortOverlayPlacement } from '../../lib/sponsoredShorts';
import { ShortAdSlide } from '../ads/ShortAdSlide';
import { ShortPeopleSuggestions, ShortCommunitySuggestions } from './ShortSuggestions';
import { useCommunitySuggestionFrequency } from '../../hooks/useCommunitySuggestionFrequency';
import { useCommunitySuggestions } from '../../hooks/useCommunitySuggestions';
import { shortsAutoAdvance, shortsStartWithSound, subscribePlayback, usePlaybackMuted } from '../../lib/playbackPrefs';

interface ShortsFeedProps {
  surface: ShortsSurface;
  /** Loads the next page. Returns [] when the feed is exhausted. */
  loadPage: (cursor: { excludeIds: string[]; before: string | null }) => Promise<ShortFeedItem[]>;
  emptyMessage: string;
  /** Optional short to open first (deep link). */
  initialShort?: ShortFeedItem | null;
  /**
   * Full opening queue (e.g. Home viral rail with selected first). When set, seeds the
   * swipe list so the player is not stuck on a single `initialShort` until loadMore.
   */
  initialItems?: ShortFeedItem[] | null;
  /** Reuses a token already fetched for a profile poster, avoiding a round trip on open. */
  initialToken?: ShortPlaybackToken;
  /** Reset key: changing it (e.g. switching tab) starts a fresh stream. */
  resetKey: string;
  /**
   * When true (default), an empty page clears seenIds and re-asks (For You tab loop).
   * Home / profile global queue sets false so the chained loader can hand off sources
   * without looping the same five carousel ids.
   */
  recycleWhenEmpty?: boolean;
}

/**
 * Where one Short's playback authorization stands, from this feed's point of view. An id
 * with no entry either holds a usable token in `tokens` or has simply not been asked about.
 *
 *   asking     a mint request is in flight (`at` is when it left; `retries` how many
 *              automatic re-asks preceded it)
 *   refused    the server positively said no; not asked again before `until`
 *   undecided  the server could not decide (a timed-out check, a restarting database);
 *              asked again at `nextAt`, the n-th automatic retry
 *   stalled    the feed gave up re-asking on its own: the button, a reconnect or the page
 *              coming back to the foreground are the only ways out
 *   failed     the request itself was refused (an expired session, a bad request): same ways
 *              out. A request that got no answer at all (network, timeout) or a server error
 *              is `undecided` instead, on the automatic backoff.
 *
 * One machine per id and ONE scheduler below that owns every automatic re-mint. Before
 * this, three independent flags (a feed-wide "request failed", a set of refused ids and a
 * set of "already asked" ids) let a card fall between them with no token, no verdict and
 * nothing that would ever ask again — the black card with a spinner.
 */
type TokenState =
  | { kind: 'asking'; at: number; retries: number }
  | { kind: 'refused'; until: number }
  | { kind: 'undecided'; n: number; nextAt: number }
  | { kind: 'stalled' }
  | { kind: 'failed' };

/** A feed page that has not answered by `ms` rejects, so the catch below can offer a retry. */
function withPageTimeout<T>(page: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('shorts page timed out')), ms);
    page.then(
      (value) => { window.clearTimeout(timer); resolve(value); },
      (error: unknown) => { window.clearTimeout(timer); reject(error); },
    );
  });
}

/** ±`tokenBackoffJitter` around a delay, so one incident does not re-mint an audience in lockstep. */
function jittered(ms: number): number {
  return Math.round(ms * (1 + (Math.random() * 2 - 1) * SHORTS_PLAYBACK.tokenBackoffJitter));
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
function seedItems(initialShort: ShortFeedItem | null | undefined, initialItems: ShortFeedItem[] | null | undefined): ShortFeedItem[] {
  if (initialItems && initialItems.length > 0) {
    const seen = new Set<string>();
    const out: ShortFeedItem[] = [];
    for (const item of initialItems) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      out.push(item);
    }
    if (initialShort && !seen.has(initialShort.id)) out.unshift(initialShort);
    return out;
  }
  return initialShort ? [initialShort] : [];
}

function ShortsFeedStream({
  surface,
  loadPage,
  emptyMessage,
  initialShort,
  initialItems,
  initialToken,
  resetKey,
  recycleWhenEmpty = true,
}: ShortsFeedProps) {
  const [items, setItems] = useState<ShortFeedItem[]>(() => seedItems(initialShort, initialItems));
  // A handed-over token is seeded when any part of it still works: a live poster pair paints
  // the still image while a fresh playback token is minted (the mint below is driven by
  // usability, so seeding never suppresses it); a token with nothing live left is noise.
  const [tokens, setTokens] = useState<Record<string, ShortPlaybackToken>>(() =>
    initialShort && isPlaybackTokenUsable(initialToken, 'poster') ? { [initialShort.id]: initialToken } : {}
  );
  const [activeIndex, setActiveIndex] = useState(0);
  const [loading, setLoading] = useState(false);
  const [exhausted, setExhausted] = useState(false);
  // The feed REQUEST itself failed (network, session, RPC error) — as opposed to the feed
  // legitimately having nothing to return. See the catch in loadMore.
  const [loadFailed, setLoadFailed] = useState(false);
  const [tokenRetryNonce, setTokenRetryNonce] = useState(0);
  // The per-id token states live in a ref (the scheduler and the handlers read and write
  // them synchronously); this counter is what re-renders the cards when a verdict changes.
  const tokenStateRef = useRef<Map<string, TokenState>>(new Map());
  const [tokenStateVersion, setTokenStateVersion] = useState(0);
  const touchTokenStates = useCallback(() => setTokenStateVersion((value) => value + 1), []);
  // How many times the player's watchdog has reported the same card starved of a token.
  const stallCallsRef = useRef<Map<string, number>>(new Map());
  // No automatic mint before this moment: the server's own `Retry-After` on a 429/503.
  const mintPausedUntilRef = useRef(0);
  // How many times the page has come back to the foreground or the connection has come
  // back — see the mint effect's catch for why a request from before the last one is not a
  // failure of its own. A count, not a timestamp: a revive and the re-ask it triggers can
  // share a millisecond, and that re-ask is a request of its own.
  const reviveCountRef = useRef(0);
  // Settings › Sons e ecrã decides whether a Short opens with sound. A browser that
  // refuses sound falls back to muted playback inside the player. The speaker button
  // is for this visit; the switch is what the next visit opens with.
  const [muted, setMuted] = usePlaybackMuted(shortsStartWithSound);
  const [advance, setAdvance] = useState(shortsAutoAdvance);
  useEffect(() => subscribePlayback(() => setAdvance(shortsAutoAdvance())), []);

  const { session, profile } = useAuth();
  const viewerId = session?.user.id;
  // People and communities each follow their own cadence — no XOR focus (a topics
  // lock used to blank Shorts entirely because Shorts has no topic placements).
  const visit = usePeopleSuggestionFrequency(viewerId, Boolean(viewerId));
  const suggestions = usePeopleSuggestions(Boolean(viewerId) && visit.enabled && items.length >= 3, 'shorts');
  const communityVisit = useCommunitySuggestionFrequency(viewerId, Boolean(viewerId));
  const groups = useCommunitySuggestions(Boolean(viewerId) && communityVisit.enabled && items.length >= 8, 'shorts');
  const [placements, setPlacements] = useState<ShortSuggestionPlacement[]>([]);
  // Sponsored Shorts (HIMMIH Ads, placement SHORTS): the ads engine's slots every few Shorts,
  // placed in this same timeline and by its same rule — only ever ahead of the viewer.
  const sponsored = useSponsoredShorts({ enabled: Boolean(viewerId), surface, items });
  const overlays = useShortsAdOverlays({ enabled: Boolean(viewerId), surface, items });
  const [adPlacements, setAdPlacements] = useState<readonly ShortAdPlacement[]>([]);
  const [overlayPlacements, setOverlayPlacements] = useState<readonly ShortOverlayPlacement[]>([]);
  const overlayByKey = useMemo(() => new Map(overlayPlacements.map((o) => [o.shortKey, o.choice])), [overlayPlacements]);
  const timeline = useMemo(() => buildShortsTimeline(items, placements, adPlacements), [items, placements, adPlacements]);
  const activeShortIndex = timeline[activeIndex]?.shortIndex ?? 0;
  const activeKeyRef = useRef<string | null>(null);
  const furthestShortRef = useRef(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const loadingRef = useRef(false);
  // How many Shorts are on screen as of this render, for loadMore's catch: after its await,
  // the `items` it closed over may be stale (the viewer can hide the only card meanwhile).
  const itemCountRef = useRef(items.length);
  itemCountRef.current = items.length;
  const seenIdsRef = useRef<Set<string>>(new Set(seedItems(initialShort, initialItems).map((item) => item.id)));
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

  useEffect(() => {
    if (!viewerId) return;
    const earliest = Math.max(activeShortIndex, furthestShortRef.current);
    setOverlayPlacements((previous) => planShortOverlays(previous, items, overlays, earliest, adPlacements, placements));
  }, [items, overlays, adPlacements, placements, activeShortIndex, viewerId]);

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
        // Bounded: a hung Supabase connection has no timeout of its own, and a page that
        // never answers used to be a full-screen spinner only a navigation could leave.
        const page = await withPageTimeout(loadPage({ excludeIds, before }), SHORTS_PLAYBACK.feedPageTimeoutMs);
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
        // For You tab: recycle by clearing seen. Home/profile global queue: stop — the
        // chained loader already tried viral → for_you → browse.
        if (attempt === 1 && recycleWhenEmpty) {
          seenIdsRef.current = new Set();
          continue;
        }
        break;
      }
      setExhausted(true);
    } catch {
      if (generation !== streamGeneration.current) return;
      // A failed REQUEST is not an empty feed, and conflating the two is how a broken
      // network, an expired session or a Postgres error all came out as "Ainda não há
      // Shorts para mostrar" — a sentence that told the viewer the catalogue was empty
      // when it was not. With nothing on screen, `loadFailed` is what lets the empty state
      // say what actually happened and offer a retry, and `exhausted` stops the load effect
      // from spinning on a persistent failure.
      //
      // With Shorts on screen, a failed LATER page (slower than the bound above, or dropped)
      // leaves the stream open: the next swipe near the end asks again. Ending it here left
      // the viewer on the last card for good, where production appended a slow page when it
      // came. This cannot spin: nothing loadMore depends on changes on this path (`exhausted`,
      // `items`, the caller's memoised `loadPage`), so the prefetch effect below runs again
      // only when the viewer moves.
      if (itemCountRef.current === 0) {
        setLoadFailed(true);
        setExhausted(true);
      }
    } finally {
      if (generation === streamGeneration.current) {
        loadingRef.current = false;
        setLoading(false);
      }
    }
  }, [exhausted, items, loadPage, recycleWhenEmpty]);

  // Fresh stream whenever the tab/surface changes.
  useEffect(() => {
    const seeded = seedItems(initialShort, initialItems);
    seenIdsRef.current = new Set(seeded.map((item) => item.id));
    tokenStateRef.current = new Map();
    stallCallsRef.current = new Map();
    mintPausedUntilRef.current = 0;
    reviveCountRef.current = 0;
    refreshedAfterErrorRef.current = new Set();
    setItems(seeded);
    setTokens(
      initialShort && isPlaybackTokenUsable(initialToken, 'poster') ? { [initialShort.id]: initialToken } : {}
    );
    setActiveIndex(0);
    setExhausted(false);
    setLoadFailed(false);
    touchTokenStates();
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
   * This is deliberately driven by "which visible card lacks a usable token, and may be
   * asked for one now" rather than by "which page was just loaded". It therefore covers
   * every way a card can end up without one: a deep link, a poster token handed over from
   * a profile grid, a mint that failed while the connection was down, and — the case that
   * made a working feed stop working after a while — a token that simply expired
   * underneath a tab left open past its lifetime. The per-id state (TokenState) says
   * whether asking is allowed yet: a request in flight, a pending backoff, a refusal that
   * is still fresh and a card the viewer must retry by hand all say no.
   */
  const pendingTokens = useMemo(() => {
    const now = Date.now();
    const reach = SHORTS_PLAYBACK.tokenWindow;
    const nothing = { ids: [] as string[], warm: [] as string[] };
    if (mintPausedUntilRef.current > now) return nothing;
    const askable = (item: ShortFeedItem) => {
      if (isPlaybackTokenUsable(tokens[item.id])) return false;
      const state = tokenStateRef.current.get(item.id);
      if (!state) return true;
      switch (state.kind) {
        // A request that has had no answer of any kind for this long is asked again: the
        // one self-healing rule, so nothing can strand an id for the rest of the session.
        // Each such re-ask is one of the automatic retries; past the budget the scheduler
        // hands the card to the viewer instead.
        case 'asking':
          return now - state.at >= SHORTS_PLAYBACK.tokenStaleAskingMs
            && state.retries < SHORTS_PLAYBACK.tokenMaxAutomaticRetries;
        case 'undecided': return state.nextAt <= now;
        case 'refused': return state.until <= now;
        // Stalled and failed: only the button, a reconnect or the page coming back ask again.
        default: return false;
      }
    };
    // Nothing is asked for until a card within `reach` of the active one lacks a token —
    // and then everything up to `tokenFillAhead` ahead that lacks one goes in the SAME
    // request, so the swipes that follow need none. Asking only for what had just entered
    // the window was one request per swipe (see SHORTS_PLAYBACK.tokenFillAhead).
    if (!items.some((item, index) => Math.abs(index - activeShortIndex) <= reach && askable(item))) {
      return nothing;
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
        askable(item)
      ) {
        ids.add(item.id);
      }
    });
    // The card on screen and the one after it: the Worker pre-warms their first file into
    // this colo's cache while the tokens travel back. Only ids this request carries.
    const warm = new Set<string>();
    for (const item of [items[activeShortIndex], items[activeShortIndex + 1]]) {
      if (item && ids.has(item.id)) warm.add(item.id);
    }
    return { ids: Array.from(ids), warm: Array.from(warm) };
    // `tokenRetryNonce` is the scheduler's and the button's way of re-evaluating this;
    // `tokenStateVersion` every verdict's.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, activeShortIndex, tokens, tokenRetryNonce, tokenStateVersion]);

  // Joined into a string so an unchanged set of ids does not re-run the effect purely
  // because `useMemo` produced a new array identity.
  const pendingTokenKey = pendingTokens.ids.join(',');
  const pendingWarmRef = useRef<string[]>([]);
  pendingWarmRef.current = pendingTokens.warm;

  /** Puts an id the server could not decide about on the backoff, or hands it to the button. */
  const scheduleUndecided = useCallback((shortId: string, now: number, retryAfterMs?: number) => {
    const state = tokenStateRef.current.get(shortId);
    // The watchdog already handed this card to the viewer; a late answer does not take it back.
    if (state?.kind === 'stalled') return;
    const retries = state?.kind === 'asking' ? state.retries : state?.kind === 'undecided' ? state.n : 0;
    if (retries >= SHORTS_PLAYBACK.tokenMaxAutomaticRetries) {
      tokenStateRef.current.set(shortId, { kind: 'stalled' });
      return;
    }
    const n = retries + 1;
    const schedule = SHORTS_PLAYBACK.tokenUndecidedBackoffMs;
    // The same ceiling as the feed-wide pause (pauseMints): an id's own backoff must not
    // outlast it, or the hour a 429 names would still strand every card it covered.
    const waitAtLeast = Math.min(retryAfterMs ?? 0, SHORTS_PLAYBACK.tokenRetryAfterMaxMs);
    const delay = Math.max(jittered(schedule[Math.min(n, schedule.length) - 1]), waitAtLeast);
    tokenStateRef.current.set(shortId, { kind: 'undecided', n, nextAt: now + delay });
  }, []);

  /** Honours the server's `Retry-After` for every automatic mint, up to a ceiling. */
  const pauseMints = useCallback((now: number, retryAfterMs: number | undefined) => {
    if (retryAfterMs === undefined) return;
    const until = now + Math.min(retryAfterMs, SHORTS_PLAYBACK.tokenRetryAfterMaxMs);
    mintPausedUntilRef.current = Math.max(mintPausedUntilRef.current, until);
  }, []);

  useEffect(() => {
    if (!pendingTokenKey) return;
    const ids = pendingTokenKey.split(',');
    const askedAt = Date.now();
    // Marked before the request, not after: two renders must not both fire it. An id on the
    // backoff keeps its count; an id asked again under the stale rule counts that as a retry.
    const asks = new Map<string, TokenState>();
    for (const id of ids) {
      const previous = tokenStateRef.current.get(id);
      const retries = previous?.kind === 'undecided' ? previous.n : previous?.kind === 'asking' ? previous.retries + 1 : 0;
      const ask: TokenState = { kind: 'asking', at: askedAt, retries };
      tokenStateRef.current.set(id, ask);
      asks.set(id, ask);
    }
    // Only the newest ask about an id may spend its retries. A re-ask can join the request
    // already in flight — fetchPlaybackTokenBatch shares one per id, and the watchdog's re-mint
    // at 6 s nearly always does — and then two runs of this effect read the same answer: one
    // "could not decide" spent two of the three automatic retries, and a failure that reached
    // an older ask handed the button to a card whose newer ask was still out. A token, or a
    // refusal, is the server's answer about the Short whichever ask it came back to.
    const ownsVerdict = (id: string) => tokenStateRef.current.get(id) === asks.get(id);

    const generation = streamGeneration.current;
    const revivesAtAsk = reviveCountRef.current;
    void fetchPlaybackTokenBatch(ids, pendingWarmRef.current)
      .then((batch: ShortPlaybackTokenBatch) => {
        if (generation !== streamGeneration.current) return;
        const now = Date.now();
        const refused = new Set(batch.refused);
        for (const id of ids) {
          if (isPlaybackTokenUsable(batch.tokens[id])) {
            // Holding a usable token IS the state: when it expires the scheduler below
            // wakes the memo and the same effect mints a replacement instead of giving up.
            tokenStateRef.current.delete(id);
            stallCallsRef.current.delete(id);
          } else if (!batch.tokens[id] && refused.has(id)) {
            tokenStateRef.current.set(id, { kind: 'refused', until: now + SHORTS_PLAYBACK.tokenRefusedForMs });
          } else if (ownsVerdict(id)) {
            // Undecided — or minted, yet already unusable on arrival (a ttl no longer than the
            // safety margin), which is as good as no answer: on the backoff, rather than
            // asked again at network speed until the rate limiter answers.
            scheduleUndecided(id, now, batch.retryAfterMs);
          }
        }
        pauseMints(now, batch.retryAfterMs);
        if (Object.keys(batch.tokens).length > 0) setTokens((current) => ({ ...current, ...batch.tokens }));
        touchTokenStates();
      })
      .catch((error: unknown) => {
        if (generation !== streamGeneration.current) return;
        const now = Date.now();
        const status = error instanceof ShortsPlaybackTokenError ? error.status : 0;
        const retryAfterMs = error instanceof ShortsPlaybackTokenError ? error.retryAfterMs : undefined;
        if (status === 429 || status === 503) {
          // The Worker answered and asked for patience (nothing could be decided, or this
          // account is over its mint quota): the ids go on the backoff, and no automatic
          // mint leaves before the `Retry-After` it named.
          for (const id of ids) if (ownsVerdict(id)) scheduleUndecided(id, now, retryAfterMs);
          pauseMints(now, retryAfterMs);
        } else {
          // The request itself failed: nothing was decided about these ids. Never feed-wide —
          // a later answer about OTHER ids must not clear this card's overlay while it still
          // has no token.
          //
          // No answer at all (status 0: offline, a dead socket after a 4G handover, the
          // timeout) or a server error is transient, and goes on the same bounded backoff as
          // an undecided id: 1/3/8 s, three automatic asks, then the button. As a terminal
          // `failed` it stranded the whole batch — up to 18 cards, each wearing the error and
          // the button — until a tap, while production asked again on the very next swipe
          // (measured against the production Worker, 2026-10-16: one "Load failed", then six
          // swipes on a working network, six error cards and no second mint).
          //
          // The same goes for a request that left BEFORE the page last came back (or the
          // connection did) and failed only after, whatever its status: iOS suspends a
          // backgrounded fetch and its timeout fires on resume, after `visibilitychange` has
          // already released everything there was to release.
          //
          // A 401 is transient too: the production Worker answers 401 whenever its own check of
          // the session against Supabase Auth times out or errors (AUTH_REMOTE_CHECK), and a
          // session that really expired is refreshed by the client before the next ask. The
          // backoff is bounded, so a session that stays refused reaches the button after three.
          //
          // What stays a failure of its own is a refusal of the request itself (400, 403):
          // asking again at once would get the same answer. A reconnect, the page coming back
          // or the button ask again.
          //
          // A request that THIS tab gave up on (its own deadline) is not asked again before the
          // same deadline has passed: the server is slow, the query it started may still be
          // running, and asking at 1 s would only add a second one (the rule that a fallback
          // never adds load when the database is slow).
          const suspended = revivesAtAsk < reviveCountRef.current;
          const transient = status === 0 || status === 401 || status >= 500;
          const timedOut = error instanceof ShortsPlaybackTokenError && error.timedOut;
          for (const id of ids) {
            // A card already handed to the viewer (stalled), or asked about again since, is
            // not this request's to decide.
            if (!ownsVerdict(id)) continue;
            if (suspended || transient) scheduleUndecided(id, now, timedOut ? SHORTS_PLAYBACK.tokenRequestTimeoutMs : undefined);
            else tokenStateRef.current.set(id, { kind: 'failed' });
          }
        }
        touchTokenStates();
      });
    // A swipe can change pendingTokenKey while this batch is in flight. Keep its
    // result: discarding it leaves those ids marked as requested but unplayable.
    //
    // Keyed on the scheduler's wake and on the verdicts as well as on the ids: the memo
    // only ever names ids that may be asked NOW, so an unchanged key after a wake is the
    // same set due again (a backoff over, a request gone stale) — not a render that merely
    // kept its array. Keyed on the ids alone, a batch re-asked with nothing rendered in
    // between would never leave.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingTokenKey, tokenRetryNonce, tokenStateVersion]);

  /**
   * THE scheduler: the one timer behind every automatic re-mint. It wakes the memo above
   * at the soonest moment anything in the window becomes askable — a token about to cross
   * its stamp (a viewer parked on one Short produces no render that would notice), a
   * backoff ending, a request that has gone stale, a refusal old enough to ask again, the
   * end of a server-imposed pause. Declared after the mint effect on purpose: it must see
   * the ids that effect has just marked as asking, or a request that never settled would
   * have no deadline to be re-asked at.
   */
  useEffect(() => {
    const now = Date.now();
    const reach = SHORTS_PLAYBACK.tokenWindow;
    // A request re-asked under the stale rule as often as the budget allows and still
    // without an answer ends like an exhausted backoff: the button takes over.
    let exhausted = false;
    for (const [id, state] of tokenStateRef.current) {
      if (
        state.kind === 'asking'
        && now - state.at >= SHORTS_PLAYBACK.tokenStaleAskingMs
        && state.retries >= SHORTS_PLAYBACK.tokenMaxAutomaticRetries
      ) {
        tokenStateRef.current.set(id, { kind: 'stalled' });
        exhausted = true;
      }
    }
    if (exhausted) {
      touchTokenStates();
      return;
    }
    let wakeAt = Infinity;
    const consider = (at: number | undefined) => {
      if (typeof at === 'number' && at > now && at < wakeAt) wakeAt = at;
    };
    consider(mintPausedUntilRef.current);
    items.forEach((item, index) => {
      if (index < activeShortIndex - reach || index > activeShortIndex + SHORTS_PLAYBACK.tokenFillAhead) return;
      const token = tokens[item.id];
      if (Math.abs(index - activeShortIndex) <= reach && isPlaybackTokenUsable(token)) consider(token.usableUntilMs);
      const state = tokenStateRef.current.get(item.id);
      if (state?.kind === 'asking') consider(state.at + SHORTS_PLAYBACK.tokenStaleAskingMs);
      else if (state?.kind === 'undecided') consider(state.nextAt);
      else if (state?.kind === 'refused') consider(state.until);
    });
    if (!Number.isFinite(wakeAt)) return;
    // Never zero: a timeout that fires immediately every render would be a busy loop.
    const timer = window.setTimeout(() => setTokenRetryNonce((value) => value + 1), Math.max(1000, wakeAt - now));
    return () => window.clearTimeout(timer);
  }, [items, activeShortIndex, tokens, tokenRetryNonce, tokenStateVersion, touchTokenStates]);

  /**
   * The two moments worth asking again without being asked to: the page coming back to the
   * foreground (iOS suspends a backgrounded fetch, so a mint started before the lock screen
   * may have failed there) and the connection coming back. Both release every card the
   * feed had given up on; a refusal is the server's answer and stays, and a backoff keeps
   * its own clock.
   */
  useEffect(() => {
    const revive = () => {
      reviveCountRef.current += 1;
      let changed = false;
      for (const [id, state] of tokenStateRef.current) {
        if (state.kind === 'failed' || state.kind === 'stalled') {
          tokenStateRef.current.delete(id);
          stallCallsRef.current.delete(id);
          changed = true;
        }
      }
      if (changed) touchTokenStates();
    };
    const onVisibility = () => {
      if (document.visibilityState === 'visible') revive();
    };
    document.addEventListener('visibilitychange', onVisibility);
    const unsubscribe = subscribeToNetworkState((state) => {
      if (state !== 'offline') revive();
    });
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      unsubscribe();
    };
  }, [touchTokenStates]);

  /**
   * The player's token watchdog: the active card has had neither a token nor a verdict for
   * `tokenStallMs`. The first report buys the card ONE re-mint — unless the scheduler
   * already owes it one (a backoff pending, a server-wide pause), in which case asking
   * again would only double it. A request still in flight is joined, not doubled
   * (fetchPlaybackTokenBatch shares one request per id), and the ask counts as one of the
   * automatic retries. The second report gives up on automatic recovery and hands the card
   * to the viewer: the stalled overlay, with the button.
   */
  const handleTokenStall = useCallback((shortId: string) => {
    const calls = (stallCallsRef.current.get(shortId) ?? 0) + 1;
    stallCallsRef.current.set(shortId, calls);
    const now = Date.now();
    const state = tokenStateRef.current.get(shortId);
    if (calls === 1) {
      const owed = mintPausedUntilRef.current > now || (state?.kind === 'undecided' && state.nextAt > now);
      if (owed) return;
      const retries = state?.kind === 'asking' ? state.retries : state?.kind === 'undecided' ? state.n : 0;
      // Due now, as the n-th retry: the memo asks at once and the budget still applies.
      tokenStateRef.current.set(shortId, {
        kind: 'undecided', n: Math.min(retries + 1, SHORTS_PLAYBACK.tokenMaxAutomaticRetries), nextAt: now,
      });
      // The token the card holds, if any, is not making a URL: evict it here and in the
      // shared cache, or the re-mint would be answered from memory with the same one.
      invalidatePlaybackToken(shortId);
      setTokens((current) => {
        if (!current[shortId]) return current;
        const next = { ...current };
        delete next[shortId];
        return next;
      });
      touchTokenStates();
      return;
    }
    if (state?.kind === 'refused') return;
    tokenStateRef.current.set(shortId, { kind: 'stalled' });
    touchTokenStates();
  }, [touchTokenStates]);

  /**
   * The button. Every card the feed had given up on — failed, stalled, on a backoff — is
   * asked again at once, and a server-imposed pause is lifted: the viewer asked. A refusal
   * is the server's answer about that Short and is not re-asked by a tap on another card —
   * once the Worker tells refusals apart. The one before it (in production on 2026-10-16)
   * answers a check that merely failed with the same silence as a "no", so there the tap
   * asks again about refused Shorts too, as it always did.
   */
  const retryTokens = useCallback(() => {
    const refusalsAreFinal = mintTellsVerdictsApart();
    for (const [id, state] of tokenStateRef.current) {
      if (state.kind !== 'refused' || !refusalsAreFinal) tokenStateRef.current.delete(id);
    }
    stallCallsRef.current = new Map();
    mintPausedUntilRef.current = 0;
    refreshedAfterErrorRef.current = new Set();
    setTokenRetryNonce((value) => value + 1);
    touchTokenStates();
  }, [touchTokenStates]);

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
    tokenStateRef.current.delete(shortId);
    // Also evict the shared module cache, or the re-mint below would be answered from
    // memory with the very token the media just rejected.
    invalidatePlaybackToken(shortId);
    setTokens((current) => {
      if (!current[shortId]) return current;
      const next = { ...current };
      delete next[shortId];
      return next;
    });
    touchTokenStates();
  }, [touchTokenStates]);

  // Prefetch the next page while the viewer still has a few cards left, so a swipe never
  // lands on a spinner.
  useEffect(() => {
    if (items.length > 0 && activeShortIndex >= items.length - 3) void loadMore();
  }, [activeShortIndex, items.length, loadMore]);

  // --- Which card is active ------------------------------------------------------------
  // One observer for the stream lifetime — tearing it down on every timeline append
  // re-armed activeIndex mid-swipe (open/scroll thrash). New cards are observed as they appear.
  const timelineRef = useRef(timeline);
  timelineRef.current = timeline;
  const activeCardObserverRef = useRef<IntersectionObserver | null>(null);
  useEffect(() => {
    const root = containerRef.current;
    if (!root || typeof IntersectionObserver === 'undefined') return;
    let observer = activeCardObserverRef.current;
    if (!observer) {
      observer = new IntersectionObserver(
        (entries) => {
          const list = timelineRef.current;
          for (const entry of entries) {
            if (!entry.isIntersecting || entry.intersectionRatio < 0.6) continue;
            const index = Number((entry.target as HTMLElement).dataset.index);
            if (Number.isInteger(index) && list[index]) {
              activeKeyRef.current = list[index].key;
              furthestShortRef.current = Math.max(furthestShortRef.current, list[index].shortIndex);
              setActiveIndex(index);
            }
          }
        },
        // 0.6 keeps exactly one card "active" through a snap: two cards can never both be
        // more than 60% visible at the same time.
        { root, threshold: [0.6] },
      );
      activeCardObserverRef.current = observer;
    }
    for (const node of cardRefs.current) if (node) observer.observe(node);
  }, [timeline]);
  useEffect(() => () => {
    activeCardObserverRef.current?.disconnect();
    activeCardObserverRef.current = null;
  }, []);

  // --- Desktop keyboard navigation -----------------------------------------------------
  // One scroll authority with the layout effect above: write scrollTop (instant).
  // Never smooth — that fought the layout restore and jumped mid-gesture.
  const scrollToIndex = useCallback((index: number) => {
    const node = cardRefs.current[index];
    const root = containerRef.current;
    const first = cardRefs.current[0];
    if (!node || !root || !first) return;
    // One scroll authority — never also scrollIntoView (two writers mid-gesture).
    root.scrollTop = node.offsetTop - first.offsetTop;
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
    const behind = SHORTS_PLAYBACK.mountBehind;
    const ahead = SHORTS_PLAYBACK.mountAhead;
    return timeline.map((_, index) => ({
      isActive: index === activeIndex,
      // ±2/1: one card behind, two ahead (never symmetric ±2 — that was five decoders).
      isNear: index >= activeIndex - behind && index <= activeIndex + ahead,
      // Forward metadata warm for the next swipe landings (matches mountAhead).
      isNext: index > activeIndex && index - activeIndex <= SHORTS_PLAYBACK.preloadAhead,
    }));
  }, [timeline, activeIndex]);

  if (items.length === 0) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-black px-8 text-center">
        {loading ? (
          // Same black canvas as the player — skeleton plate, never a spinner ring.
          <div className="flex h-full w-full flex-col justify-end gap-3 p-6" aria-busy="true">
            <div className="h-10 w-10 animate-pulse rounded-full bg-white/10" />
            <div className="h-3 w-2/5 animate-pulse rounded-full bg-white/10" />
            <div className="h-3 w-3/5 animate-pulse rounded-full bg-white/10" />
            <div className="mt-2 h-10 w-10 self-end animate-pulse rounded-full bg-white/10" />
            <div className="h-10 w-10 self-end animate-pulse rounded-full bg-white/10" />
            <div className="h-10 w-10 self-end animate-pulse rounded-full bg-white/10" />
          </div>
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
              className="rounded-full bg-white/90 px-4 py-1.5 fs-12 font-bold text-black transition-colors hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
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
              onPlaybackComplete={visibility[index].isActive && advance
                ? () => scrollToIndex(Math.min(index + 1, timeline.length - 1)) : undefined}
            />
          ) : (
            <ShortCard
              short={entry.short}
              overlayAd={overlayByKey.get(entry.key) ?? null}
              viewerId={viewerId ?? null}
              token={tokens[entry.short.id]}
              tokenFailed={tokenStateRef.current.get(entry.short.id)?.kind === 'failed'}
              tokenRefused={tokenStateRef.current.get(entry.short.id)?.kind === 'refused'}
              tokenStalled={tokenStateRef.current.get(entry.short.id)?.kind === 'stalled'}
              tokenUndecided={tokenStateRef.current.get(entry.short.id)?.kind === 'undecided'}
              onRetryToken={retryTokens}
              onPlaybackError={handlePlaybackError}
              onTokenStall={handleTokenStall}
              isActive={visibility[index].isActive}
              isNear
              isNext={visibility[index].isNext}
              muted={muted}
              onToggleMuted={toggleMuted}
              surface={surface}
              onDismiss={handleDismiss}
              onCountsChange={handleCountsChange}
              onPlaybackComplete={visibility[index].isActive && advance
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
