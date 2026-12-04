import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../lib/supabase';
import { FEED_QUERY_KEY, INITIAL_FEED_PAGE_PARAM, normalizeFeedPageParam, type FeedPageParam } from '../lib/feedQuery';
import { INFINITE_QUERY_MAX_PAGES, QUERY_TIMING } from '../lib/queryPolicy';
import { WORKER_READ_ROUTES_ENABLED } from '../lib/workerReadRoutes';
import { freshAccessToken } from '../lib/freshAccessToken';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { queryKeys } from '../lib/queryKeys';
import { fetchFeedSessionPage, fetchRecConfig, openFeedSession } from '../lib/recommendations/client';
import { mergeFeedInteractions } from '../lib/feedInteractionMutations';
import { filterActiveStories } from '../lib/storyExpiry';
import { groupStoriesByAuthor } from '../lib/storyFeedGroups';
import { mapSlideRows, POST_SLIDES_SELECT } from '../lib/postSlides';
import { mapPollRow, POLL_SELECT } from '../lib/pollDraft';
import { mapReferencedArticle, POST_REFERENCE_SELECT } from '../lib/postReference';
import { pendingModerationNote, POST_MODERATION_SELECT } from '../lib/postModeration';
import { fetchFeedOverlay } from '../lib/feedOverlayClient';
import { mergeFeedOverlay, rankingForGeneration, uncoveredFeedIds, type FeedOverlay } from '../lib/feedOverlay';
import {
  beginHomeFirstPage,
  HOME_PAGE_MAX_AGE_MS,
  fetchHomePage,
  homeAggregatorState,
  homeFirstPageSent,
  isLatestHomeFirstPage,
  journeyAnswerOf,
  overlayAnswerOf,
  settleHomeFirstPage,
  type HomePagePayload,
} from '../lib/homeAggregatorClient';
import {
  applyJourneyState,
  fetchJourneyViewerState,
  journeyIdsForState,
  uncoveredJourneyIds,
  withJourneyAnswer,
} from '../lib/journeyViewerState';
import { primePlaybackTokens } from '../lib/shortsClient';
import { datedAnswer, knownBlockedAt, knownBlocks, noteBlocked, sessionBlocks } from '../lib/recommendations/blocking';
import { HOME_STRIP_LIMIT, homeStripAuthorIds } from '../lib/homeStrips';
import {
  keepViewerStoriesInStrip,
  keepViewerStoryIdsInRanking,
} from '../lib/publishStoryStrip';
import type { LightboxStory } from '../components/StoryLightbox';
import {
  EMPTY_FEED_VIEW,
  MAX_SHOWN_PAGES,
  adoptPendingFeed,
  composeHomeFeed,
  reconcileFeedView,
  samePageItems,
  type FeedViewState,
  type HomeFeedItem,
  type HomeFeedPage,
} from '../lib/homeFeed';
import { useReconnectEffect } from '../lib/networkStatus';
import { platformUrl } from '../lib/platform';

/**
 * The Home Feed's data: one hook, so Feed.tsx only draws.
 *
 * WHAT A PAGE COSTS
 * ------------------
 *   - the shared page: one request to the Worker, answered from its edge cache (KV) for every
 *     viewer alike — `/api/feed/page`, with the direct Supabase reads below as the fallback;
 *   - the personal layer: one request, `feed_viewer_overlay()` (lib/feedOverlayClient.ts) —
 *     the viewer's likes, reposts and saves on the page, blocked authors, and on the first page
 *     the post and story rankings. It replaced six requests that each repainted the feed.
 *   - the journey cards' state (stamped / reposted / saved): carried by the aggregator's answer,
 *     or ONE `journey_viewer_state()` request for the page's journeys (lib/journeyViewerState.ts).
 *     Each card used to make three requests of its own.
 *
 * The page waits for its personal layer (briefly — OVERLAY_TIMEOUT_MS) so it is drawn ONCE,
 * complete. What is drawn, and when it may change, is decided in lib/homeFeed.ts.
 *
 * FRESHNESS
 * ----------
 * The query never refetches on its own (mount, focus, reconnect): refetching an infinite query
 * re-requests every page it holds, one after another, and replaces them all under the reader.
 * Instead the HEAD is checked — the first page only, one edge-cached request — when the feed
 * is opened on a stale copy, when the device comes back online, and when the reader returns
 * after a while. If nothing changed, the counters refresh in place. If the top changed, it is
 * shown at once to a reader at the top, and offered ("Novas publicações") to anyone further
 * down. Pull to refresh asks for it directly.
 */

/** When this page lifetime began. A feed generation older than this came from the persisted snapshot. */
const FEED_LIFETIME_STARTED_AT = Date.now();
/** How long the skeleton waits for a fresh first page before drawing a snapshot from the last visit instead. */
const SNAPSHOT_DEADLINE_MS = 1500;
/** How long a page waits for its personal layer before it is drawn without it. */
const OVERLAY_TIMEOUT_MS = 2500;
/** Scrolled less than this and the reader is "at the top": a newer feed may replace what is shown. */
const READER_AT_TOP_PX = 160;
/** A tab hidden at least this long checks the head of the feed when it is looked at again. */
const HEAD_CHECK_AFTER_HIDDEN_MS = 10 * 60_000;
const PAGE_SIZE_POSTS = 20;

const NO_BLOCKS: ReadonlySet<string> = new Set();

let lastFetchStamp = 0;
/** Monotonic within this page lifetime, so two fetches in the same millisecond still differ. */
function nextFetchStamp(): number {
  lastFetchStamp = Math.max(Date.now(), lastFetchStamp + 1);
  return lastFetchStamp;
}

function readerIsAtTop(): boolean {
  return typeof window === 'undefined' || window.scrollY < READER_AT_TOP_PX;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** The ids on a page the personal layer answers for: its posts, its journeys, and every account behind its content. */
function overlayIdsOf(page: HomeFeedPage): { postIds: string[]; authorIds: string[]; journeyIds: string[] } {
  const postIds: string[] = [];
  const journeyIds: string[] = [];
  const authors = new Set<string>();
  for (const item of page.items) {
    if (item.type === 'post') {
      postIds.push(item.id);
      if (item.authorUserId) authors.add(item.authorUserId);
    } else if (item.type === 'turismo_journey') {
      journeyIds.push(item.id);
      if (item.author?.id) authors.add(item.author.id);
    } else if (item.type === 'turismo_group') {
      (item.posts ?? []).forEach((story: { user_id?: string }) => { if (story.user_id) authors.add(story.user_id); });
    }
  }
  return { postIds, authorIds: [...authors], journeyIds: journeyIdsForState(journeyIds) };
}

type FeedData = InfiniteData<HomeFeedPage, FeedPageParam>;

/**
 * Hands the strips around the feed what the aggregator already answered for them: the stories
 * strip (its rows, its order, its block check) and the Shorts row (its rows and their playback
 * tokens). Each query is written under the exact key its component reads, so the component
 * finds its data and asks for nothing (hooks/useHomeStripsGate.ts gates their own fetches).
 *
 * Only the latest first page's answer gets here (lib/homeAggregatorClient.ts
 * isLatestHomeFirstPage) — which may still be older than an answer the strip holds: see the block
 * answer below.
 */
function seedHomeStrips(
  queryClient: ReturnType<typeof useQueryClient>,
  viewerId: string,
  payload: HomePagePayload,
): void {
  // The strips may have asked for their own rows while this page was on its way — when nothing was
  // known about the aggregator, they wait for it only so long (hooks/useHomeStripsGate.ts). The
  // page's answer wins: a late answer of theirs would replace these stories with authors no block
  // answer covers (and the Shorts with rows whose tokens are not minted), and the stories strip,
  // fed by the aggregator from here on, would be left without an answer for what it holds. So what
  // they still have in flight is cancelled first — put back as it was before it was asked; the
  // request has left, only its answer is dropped — and the seed is written over it. (A late block
  // check needs no cancelling: its answer is about exactly the authors in its key, as true as the
  // page's.)
  for (const queryKey of [
    ['turismo-stories-strip'],
    queryKeys.recommendations.surface(viewerId, 'stories', HOME_STRIP_LIMIT),
    ['shorts-viral-row'],
  ]) {
    void queryClient.cancelQueries({ queryKey, exact: true });
  }
  // A page can arrive assembled up to HOME_PAGE_MAX_AGE_MS before (the Worker's and the browser's
  // caches), so it may not know of a block this device has been told of since — by a check the strip
  // made itself, about whichever authors it held then, while the page before this one failed or was
  // late. Over everything the device knows it only ADDS who is blocked: those authors' stories, their
  // place in the order and their Shorts are left out of the seed. What still counts over an answer
  // given now (lib/recommendations/blocking.ts knownBlockedAt: whoever was named in the last
  // LAST_CLEARANCE_MAX_AGE_MS) — the strip's draw and the Shorts row hide the same accounts, so the
  // seed and the draw never disagree.
  //
  // The block answer written here says only what THIS page says (and what this session blocked), and
  // only that is noted as named now: dating an older answer's names as of now would re-date them on
  // every seed, and an account unblocked since — by either side — would stay hidden for as long as the
  // pages kept coming less than LAST_CLEARANCE_MAX_AGE_MS apart. The older names keep their own dates
  // in the record, so they stop counting once they are that old.
  const now = Date.now();
  const pageBlocked = new Set([...payload.overlay.blocked, ...sessionBlocks()]);
  noteBlocked(viewerId, pageBlocked, now);
  const blocked = new Set([
    ...pageBlocked,
    ...knownBlockedAt(knownBlocks(viewerId), Number.POSITIVE_INFINITY, now).blocked,
  ]);
  const stories = payload.stories.filter((story) => !blocked.has(story.user_id));
  const leftOut = new Set(payload.stories.filter((story) => blocked.has(story.user_id)).map((story) => story.id));
  // A cached first page can be older than a story this member just posted. Keep theirs on the
  // carousel (with the ads) instead of wiping the strip back to that stale page.
  const previousStrip = queryClient.getQueryData<LightboxStory[]>(['turismo-stories-strip']);
  const strip = keepViewerStoriesInStrip(stories as unknown as LightboxStory[], previousStrip, viewerId, HOME_STRIP_LIMIT);
  const ownIds = strip.filter((row) => row.user_id === viewerId).map((row) => row.id);
  queryClient.setQueryData(['turismo-stories-strip'], strip);
  // Dated as old as the page may be, not as the moment it landed: the order vouches for a story only
  // while it is fresh (lib/storiesStrip.ts), and a page the Worker's cache served was decided on the
  // server up to HOME_PAGE_MAX_AGE_MS earlier — its vouch must not outlive that decision.
  const rankingKey = queryKeys.recommendations.surface(viewerId, 'stories', HOME_STRIP_LIMIT);
  queryClient.setQueryData(rankingKey, keepViewerStoryIdsInRanking(
    {
      surface: 'stories',
      personalized: payload.personalized,
      items: payload.overlay.story_order.filter((id) => !leftOut.has(id)).map((id) => ({ id, score: 0, reason: 'popular' })),
    },
    ownIds,
    HOME_STRIP_LIMIT,
  ), { updatedAt: now - HOME_PAGE_MAX_AGE_MS });
  // The block answer and the Shorts are dated as asked when the page may have been assembled (the
  // oldest it can be, lib/recommendations/blocking.ts datedAnswer): they know nothing named since.
  const askedAt = now - HOME_PAGE_MAX_AGE_MS;
  queryClient.setQueryData<ReadonlySet<string>>(
    queryKeys.recommendations.blockedAmong(viewerId, 'stories', homeStripAuthorIds(stories)),
    datedAnswer(pageBlocked, askedAt),
    { updatedAt: now },
  );
  // A Short whose author cannot be named is one no block answer can cover: left out (fail closed).
  const shorts = payload.shorts.rows.filter((row) =>
    typeof row.author_user_id === 'string' && row.author_user_id.length > 0 && !blocked.has(row.author_user_id));
  queryClient.setQueryData(['shorts-viral-row'], datedAnswer(shorts, askedAt));
  const seededShorts = new Set(shorts.map((row) => row.id));
  // Stamped now, with the payload's own lifetimes: this runs inside the page loader, so "now"
  // is when the answer arrived — the only clock a token's usability may be judged by.
  primePlaybackTokens(
    Object.fromEntries(Object.entries(payload.shorts.tokens).filter(([id]) => seededShorts.has(id))),
    { ttl: payload.shorts.ttl, posterTtl: payload.shorts.poster_ttl },
  );
}

export type HomeFeedStatus = 'anonymous' | 'loading' | 'error' | 'ready';

export interface HomeFeed {
  status: HomeFeedStatus;
  /** What the reader sees, personal layer applied (likes, blocks, ranking). */
  items: HomeFeedItem[];
  hasMore: boolean;
  isFetchingMore: boolean;
  loadMore: () => void;
  /** The view has drawn MAX_SHOWN_PAGES: the reader has caught up with this feed. */
  caughtUp: boolean;
  /** A newer top of the feed is waiting for the reader. */
  newPostsAvailable: boolean;
  showNewPosts: () => void;
  /** Pull to refresh: the newest feed, drawn once it is complete. */
  refresh: () => Promise<void>;
  retry: () => void;
  /**
   * The identity of the feed on screen: the first page's fetch stamp (lib/homeFeed.ts). It changes
   * on a refresh or an adopted newer feed, and on nothing else — not when a page is appended, and
   * not when the first item is removed (a block) — which is what anything that must survive the
   * reader scrolling, like the discovery planners, should be keyed on.
   */
  generation: number | null;
}

export function useHomeFeed({
  session,
  t,
  enabled = true,
}: {
  session: Session | null;
  t: (key: string) => string;
  /** Keep the current feed in memory while another mode is open, without starting more work. */
  enabled?: boolean;
}): HomeFeed {
  const queryClient = useQueryClient();
  const isAnonymous = !session;
  const canFetch = enabled && !isAnonymous;
  const viewerId = session?.user?.id;
  const overlayKey = queryKeys.feedInteractions.overlay(viewerId);

  /**
   * Per-viewer resolved config — read for exactly one field, `homeFeedSessions`, which decides
   * whether this feed pages posts through a frozen backend session (rec_feed_open_session /
   * rec_feed_session_page) or ranks each first page on the device. Staged rollout, resolved
   * server-side — the client never computes its own bucket. It changes on an operator's
   * schedule, not a reader's, so it is asked for at most every few minutes.
   */
  const { data: recConfig } = useQuery({
    ...sensitiveQueryOptions(),
    staleTime: QUERY_TIMING.standardStaleTime,
    queryKey: queryKeys.recommendations.config(viewerId),
    queryFn: fetchRecConfig,
    enabled: canFetch,
  });
  const homeFeedSessionsEnabled = recConfig?.homeFeedSessions === true;

  /**
   * The open Home Feed session, if this viewer is in the rollout. A ref, not query state: it
   * must reset on an actual remount/reload and must never reach the persisted cache.
   */
  const feedSessionRef = useRef<{ id: string } | null>(null);

  /**
   * A snapshot restored from the last visit holds as many pages as the reader scrolled then.
   * It is only a fallback for a slow network now, and only its first page is ever drawn
   * first — so the rest is dropped before anything can ask for it again. `updatedAt` is kept,
   * so the snapshot still reads as old as it is.
   */
  const trimRestoredSnapshot = () => {
    const state = queryClient.getQueryState<FeedData>(FEED_QUERY_KEY);
    const data = state?.data;
    if (!data || data.pages.length <= 1) return;
    queryClient.setQueryData<FeedData>(
      FEED_QUERY_KEY,
      { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) },
      { updatedAt: state?.dataUpdatedAt },
    );
  };

  /**
   * Adds a page's personal layer to the overlay entry. Waits for it — briefly — so the page can
   * be drawn complete; a late answer still lands (likes light up then) but a ranking that
   * arrives after its page was drawn is never applied to it (see homeFeed.ts, rule 2).
   */
  /**
   * The viewer's state on a page's journey cards: ONE request for all of them
   * (lib/journeyViewerState.ts), folded into the personal layer once `after` — the page's own
   * post answer, which is what creates the layer — has settled. Started at once all the same.
   */
  const attachJourneyState = useCallback(async (
    journeyIds: readonly string[],
    authoritative: boolean,
    after: Promise<unknown> = Promise.resolve(),
  ) => {
    if (!viewerId || journeyIds.length === 0) return;
    const asked = [...journeyIds];
    try {
      const [answer] = await Promise.all([fetchJourneyViewerState(viewerId, asked), after]);
      queryClient.setQueryData<FeedOverlay>(overlayKey, (current) => withJourneyAnswer(current, answer, asked, authoritative));
    } catch {
      // The cards draw without it, as unstamped; the next page or the recovery below asks again.
    }
  }, [overlayKey, queryClient, viewerId]);

  const attachOverlay = useCallback(async (
    page: HomeFeedPage,
    { authoritative, rank, storyRank }: { authoritative: boolean; rank: boolean; storyRank: boolean },
  ) => {
    if (!viewerId) return;
    const ids = overlayIdsOf(page);
    const previous = queryClient.getQueryData<FeedOverlay>(overlayKey);
    const ask = authoritative ? ids : uncoveredFeedIds(previous, ids.postIds, ids.authorIds);
    const journeyAsk = authoritative ? ids.journeyIds : uncoveredJourneyIds(previous?.journeys, ids.journeyIds);
    const askPosts = ask.postIds.length > 0 || ask.authorIds.length > 0 || rank || storyRank;
    if (!askPosts && journeyAsk.length === 0) return;
    const request = askPosts
      ? fetchFeedOverlay({ viewerId, postIds: ask.postIds, authorIds: ask.authorIds, rank, storyRank })
        .then((answer) => {
          queryClient.setQueryData<FeedOverlay>(overlayKey, (current) =>
            mergeFeedOverlay(current, answer, { ...ask, generation: page.generation, authoritative }));
        })
        .catch(() => undefined)
      : Promise.resolve();
    const journeys = attachJourneyState(journeyAsk, authoritative, request);
    await Promise.race([Promise.all([request, journeys]), delay(OVERLAY_TIMEOUT_MS)]);
  }, [attachJourneyState, overlayKey, queryClient, viewerId]);

  /**
   * One feed page: the shared part (the Worker's edge-cached route, or the direct reads below
   * as its fallback), formatted, with its personal layer attached unless `withOverlay` is off.
   */
  const loadFeedPage = async (rawParam: unknown, options: { withOverlay: boolean }): Promise<HomeFeedPage> => {
    // A first page tells the strips around the feed (lib/homeAggregatorClient.ts) that an answer
    // for them may be on its way, and then what it was — so they wait for it instead of asking
    // for their own data in parallel. Settled on every path: whatever was not settled as served,
    // off or unavailable by the time the page is done (or failed) releases them as "skipped".
    const stripsEpoch = normalizeFeedPageParam(rawParam).page === 0 && !isAnonymous ? beginHomeFirstPage() : null;
    try {
      return await loadFeedPageFor(rawParam, options, stripsEpoch);
    } finally {
      if (stripsEpoch !== null) settleHomeFirstPage(stripsEpoch, 'skipped');
    }
  };

  const loadFeedPageFor = async (
    rawParam: unknown,
    { withOverlay }: { withOverlay: boolean },
    stripsEpoch: number | null,
  ): Promise<HomeFeedPage> => {
    // Normalised rather than destructured directly: a page param can come back from the
    // persisted cache in an older shape. See normalizeFeedPageParam.
    const { page, turismoCursor, generation: continuedGeneration, aggregatorCursor } = normalizeFeedPageParam(rawParam);
    const fetchedAt = nextFetchStamp();
    const generation = page === 0 ? fetchedAt : (continuedGeneration ?? fetchedAt);

    let postsData: any[] | null = null;
    let turismoData: any[] | null = null;
    let journeysData: any[] | null = null;
    let eventsData: any[] | null = null;
    let helpData: any[] | null = null;

    // Backend-ranked session for posts. Only POSTS come from it; turismo/journeys/events keep
    // using the worker-cache or direct-fetch paths below.
    let postsFromSession = false;
    const postsProjection = `
          id, title, content, image_url, background_id, youtube_url, created_at, author_id,
          text_align, vertical_align, likes_count, comments_count, reposts_count,
          status, ${POST_MODERATION_SELECT},
          author:profiles(name:full_name, avatar:avatar_url, role),
          ${POST_SLIDES_SELECT}, ${POLL_SELECT}, ${POST_REFERENCE_SELECT}
        `;
    // Full rows come back from `.in(...)` in an arbitrary order — the session's whole point is
    // the ORDER, so every fetch here re-sorts by the id list the ranker returned.
    const fetchPostsInOrder = async (ids: string[]): Promise<any[] | null> => {
      if (ids.length === 0) return [];
      const { data, error } = await supabase.from('posts').select(postsProjection).in('id', ids);
      if (error || !data) return null;
      const byId = new Map(data.map((row: any) => [row.id, row]));
      return ids.map((id) => byId.get(id)).filter(Boolean);
    };

    if (homeFeedSessionsEnabled && !isAnonymous) {
      if (page === 0) {
        // A fresh session every time page 0 is (re)requested.
        const opened = await openFeedSession(200, PAGE_SIZE_POSTS);
        if (opened.sessionId) {
          feedSessionRef.current = { id: opened.sessionId };
          const rows = await fetchPostsInOrder(opened.ids);
          if (rows) {
            postsData = rows;
            postsFromSession = true;
          }
        } else {
          feedSessionRef.current = null;
        }
      } else if (feedSessionRef.current) {
        const ids = await fetchFeedSessionPage(
          feedSessionRef.current.id, page * PAGE_SIZE_POSTS, PAGE_SIZE_POSTS,
        );
        // An empty page is ambiguous — end of feed, or a session that expired. The SAFE
        // reading is "not from a session": the ordinary fetch below runs for this page.
        if (ids.length > 0) {
          const rows = await fetchPostsInOrder(ids);
          if (rows) {
            postsData = rows;
            postsFromSession = true;
          }
        }
      }
      // else: homeFeedSessionsEnabled but no open session ref for a page>0 request in
      // THIS mount — falls through below, same as a disabled rollout would.
    }

    // Both Worker read routes below sit behind the same measured kill switch
    // (lib/workerReadRoutes.ts): with it off, this page loads from the direct Supabase reads
    // further down, exactly as before either route existed. The token is the one supabase-js
    // holds now (lib/freshAccessToken.ts), never React state's copy, which is expired after a
    // resume and turned both routes into 401s and this page into the direct reads.
    let aggregated: HomePagePayload | null = null;
    const workerToken = WORKER_READ_ROUTES_ENABLED && viewerId ? await freshAccessToken(viewerId) : null;
    if (workerToken) {
      // The Home aggregator (lib/homeAggregatorClient.ts, worker/feed/): one request answers the
      // whole page — the posts already in this viewer's order, hydrated, with the personal layer,
      // plus the stories strip and the Shorts row the surfaces around the feed are seeded with.
      // The server decides who it serves; a 404 means today's requests below, for this load and
      // the next ten minutes. A later page is only asked of it with the cursor the previous page
      // returned; a page of a feed it did not start loads the old way.
      if (!isAnonymous && !postsFromSession && homeAggregatorState() !== 'off'
          && (page === 0 || typeof aggregatorCursor === 'string')) {
        // The strips holding for this page count its timeout from here, as the request does.
        if (stripsEpoch !== null) homeFirstPageSent(stripsEpoch);
        const outcome = await fetchHomePage(
          workerToken,
          page === 0 ? null : aggregatorCursor ?? null,
          [],
          { fetch: (...args: Parameters<typeof fetch>) => fetch(...args), now: Date.now },
        );
        if (outcome.kind === 'served') {
          aggregated = outcome.payload;
          postsData = aggregated.page.posts;
          turismoData = aggregated.page.turismo;
          journeysData = aggregated.page.journeys;
          eventsData = aggregated.page.events;
          helpData = aggregated.page.help;
          // A first page a newer one has replaced seeds nothing: it was assembled earlier.
          if (stripsEpoch !== null && viewerId && isLatestHomeFirstPage(stripsEpoch)) {
            seedHomeStrips(queryClient, viewerId, aggregated);
          }
        }
        // After the seed, so a strip released by "served" finds its data already in place.
        if (stripsEpoch !== null) {
          settleHomeFirstPage(stripsEpoch, outcome.kind === 'served' ? (viewerId ? 'served' : 'skipped') : outcome.kind);
        }
      }

      if (!aggregated) {
        try {
          const params = new URLSearchParams({ page: String(page) });
          if (turismoCursor) params.set('turismoCursor', turismoCursor);
          const response = await fetch(platformUrl(`/api/feed/page?${params.toString()}`), {
            headers: { Authorization: `Bearer ${workerToken}` },
          });
          if (response.ok) {
            const cached = await response.json();
            // Session-derived posts already carry the ranked order; the worker cache's posts
            // are plain chronological and must not overwrite them.
            if (!postsFromSession) postsData = cached.posts;
            turismoData = cached.turismo;
            journeysData = cached.journeys;
            eventsData = cached.events;
            helpData = cached.help;
          }
        } catch {
          // Falls through to the direct Supabase reads below.
        }
      }
    }
    // The aggregator was not asked for this first page (feed sessions, the read routes off, or it
    // is remembered "off"): nothing is coming for the strips, so they fetch their own now rather
    // than at their deadline. A no-op when it was asked and has already been settled above.
    if (stripsEpoch !== null) settleHomeFirstPage(stripsEpoch, 'skipped');

    // Keyed on turismoData rather than postsData: session mode can leave postsData already
    // filled while turismo/journeys/events still need their normal fetch.
    if (turismoData === null) {
      // posts.youtube_url stays excluded from this feed: a post carrying a pasted external video link
      // belongs to the Vídeos tab, which lists exactly those rows.
      const postsQuery = supabase
        .from('posts')
        .select(postsProjection)
        .is('youtube_url', null)
        .order('created_at', { ascending: false })
        .range(page * PAGE_SIZE_POSTS, (page + 1) * PAGE_SIZE_POSTS - 1);

      const [postsRes, turismoRes, journeysRes, eventsRes, helpRes] = await Promise.all([
        // Already have session-ranked posts for this page: skip the redundant chronological fetch.
        postsFromSession ? Promise.resolve({ data: null, error: null }) : postsQuery,
        supabase.rpc('get_paginated_turismo_posts', {
          p_limit: 10,
          p_cursor: turismoCursor,
        }),
        supabase
          .from('turismo_journeys')
          .select(`
            *,
            profiles:user_id (
              full_name,
              avatar_url,
              role
            )
          `)
          .or('status.eq.published,status.is.null')
          .order('created_at', { ascending: false })
          .range(page * 5, (page + 1) * 5 - 1),
        supabase
          .from('events')
          .select('id, title, description, category, city, event_date, start_time, max_participants, participant_count, created_at, countries(name)')
          .order('created_at', { ascending: false })
          .range(page * 5, (page + 1) * 5 - 1),
        // This RPC has no offset of its own, so every page repeats the same requests — which is
        // why lib/homeFeed.ts never shows a help request twice.
        supabase.rpc('community_help_public_list', { p_limit: 5, p_offset: 0 }),
      ]);

      if (!postsFromSession) {
        const { data: postsD, error: postsError } = postsRes;
        if (postsError) throw postsError;
        postsData = postsD;
      }
      turismoData = turismoRes.data;
      journeysData = journeysRes.data;
      eventsData = eventsRes.data;
      helpData = helpRes.data;
    }

    // Oldest story this page returned — the next page's turismoCursor.
    const nextTurismoCursor =
      turismoData && turismoData.length > 0 ? turismoData[turismoData.length - 1].created_at : turismoCursor;

    // Blocks, likes and ranking are applied when the page is drawn (lib/homeFeed.ts,
    // lib/feedOverlay.ts), never here. What the page itself holds may still be about this viewer:
    // see `shared` below, which decides whether it may be written to the device.
    const formattedPosts = (postsData || []).map((post: any) => {
      const authorName = post.author?.name || t('anonymous');
      return {
        id: post.id,
        type: 'post',
        // The account behind the post, for the block filter. Every post is the person's — a
        // specialist's page is their profile (2026-10-23) — so it is also `author.id` below.
        authorUserId: post.author_id,
        author: {
          id: post.author_id,
          name: authorName,
          handle: `@${(authorName || 'anonymous').toLowerCase().replace(/\s+/g, '')}`,
          avatar: post.author?.avatar || '',
          isVerified: post.author?.role === 'admin',
        },
        content: post.content,
        title: post.title,
        image: post.image_url,
        backgroundId: post.background_id,
        youtube_url: post.youtube_url,
        text_align: post.text_align,
        vertical_align: post.vertical_align,
        slides: mapSlideRows(post.slides),
        poll: mapPollRow(post.poll),
        referencedArticle: mapReferencedArticle(post.referenced_article),
        // RLS only ever hands a non-approved post back to its own author (or staff): this is
        // what lets PostCard show "aguarda aprovação, visível só para si". Its note comes with it,
        // from the moderation record only that author (or an admin) can read — and only for
        // a post still pending or rejected (lib/postModeration.ts).
        status: post.status,
        moderation_note: pendingModerationNote(post),
        likes: post.likes_count || 0,
        comments: post.comments_count || 0,
        reposts: post.reposts_count || 0,
        timestamp: post.created_at,
        // Safe public placeholders, corrected from the personal layer when the page is drawn.
        isStamped: false,
        isReposted: false,
        isSaved: false,
      };
    });

    const formattedJourneys = (journeysData || []).map((j: any) => {
      const authorName = j.profiles?.full_name || t('anonymous') || t('userSingular');
      return {
        id: j.id,
        type: 'turismo_journey',
        author: {
          id: j.user_id,
          name: authorName,
          handle: `@${(authorName || 'anonymous').toLowerCase().replace(/\s+/g, '')}`,
          avatar: j.profiles?.avatar_url || '',
          isVerified: j.profiles?.role === 'admin',
        },
        title: j.title,
        description: j.description,
        objective: j.objective,
        image: j.media_url,
        likes: j.likes_count || 0,
        comments: j.comments_count || 0,
        reposts: j.reposts_count || 0,
        timestamp: j.created_at,
      };
    });

    const formattedEvents = (eventsData || []).map((e: any) => ({
      id: e.id,
      type: 'event',
      title: e.title,
      description: e.description,
      category: e.category,
      city: e.city,
      country_name: e.countries?.name,
      event_date: e.event_date,
      start_time: e.start_time,
      participant_count: e.participant_count,
      max_participants: e.max_participants,
      timestamp: e.created_at,
    }));

    // Events collapse into a single carousel per page. Its id comes from its content, so a
    // refreshed page with the same events is recognised as the same card.
    const eventGroup = formattedEvents.length > 0
      ? { id: `event-group-${formattedEvents[0].id}`, type: 'event_group', events: formattedEvents, timestamp: formattedEvents[0].timestamp }
      : null;

    // Approved Community Help requests (community_help_public_list() returns only active or
    // goal_reached ones), as one carousel.
    const formattedHelp = (helpData || []).map((h: any) => ({
      id: h.id,
      title: h.title,
      // What the request is for; the feed's cached page carries it from 20261030090000.
      description: typeof h.description === 'string' ? h.description : null,
      city: h.city,
      country_name: h.country_name,
      currency: h.currency,
      target_amount: h.target_amount,
      confirmed_gross: h.confirmed_gross,
      progress_pct: h.progress_pct,
      timestamp: h.reviewed_at || h.created_at,
    }));
    const helpGroup = formattedHelp.length > 0
      ? { id: `help-group-${formattedHelp[0].id}`, type: 'help_request_group', requests: formattedHelp, timestamp: formattedHelp[0].timestamp }
      : null;

    // Stories: one row per author on this page. An author whose stories continue on a later
    // page keeps this one row (lib/homeFeed.ts merges them), so the id is the author's.
    const storyItems = groupStoriesByAuthor(filterActiveStories(turismoData || [])).map((group) => ({
      id: `turismo-group-${group.userId}`,
      type: 'turismo_group',
      authorId: group.userId,
      posts: group.stories,
      timestamp: group.timestamp,
    }));

    const items: HomeFeedItem[] = [
      ...formattedPosts,
      ...formattedJourneys,
      ...(eventGroup ? [eventGroup] : []),
      ...(helpGroup ? [helpGroup] : []),
      ...storyItems,
    ];
    // Newest first. The personal ranking is applied when the page is drawn, never here.
    items.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    const feedPage: HomeFeedPage = {
      items,
      nextPage: aggregated
        ? (aggregated.cursor ? page + 1 : undefined)
        : (postsData?.length || 0) === PAGE_SIZE_POSTS ? page + 1 : undefined,
      nextTurismoCursor,
      fetchedAt,
      generation,
      ranked: postsFromSession,
      // The aggregator's and a feed session's posts are a selection made for this viewer; RLS
      // hands the direct reads this viewer's own posts under review. Neither leaves the device's
      // memory (lib/feedQuery.ts holdsOnlySharedFeedPages).
      shared: !aggregated && !postsFromSession && formattedPosts.every((post) => post.status === 'approved'),
      nextAggregatorCursor: aggregated ? aggregated.cursor : undefined,
    };

    if (aggregated && viewerId) {
      // The personal layer came with the page: no second request. The post order is kept
      // cumulative across the generation's pages, so composeHomeFeed ranks each page within
      // its own slots exactly as it does for a ranking fetched the old way.
      const ids = overlayIdsOf(feedPage);
      const answer = overlayAnswerOf(aggregated);
      // The journey cards' state rides the same answer (worker/feed/aggregator.ts) — or not.
      const journeyAnswer = journeyAnswerOf(aggregated, ids.journeyIds);
      const previous = rankingForGeneration(queryClient.getQueryData<FeedOverlay>(overlayKey), generation);
      const order = page === 0 ? answer.order : [...(previous?.order ?? []), ...(answer.order ?? [])];
      const storyOrder = page === 0 ? answer.storyOrder : previous?.storyOrder ?? null;
      queryClient.setQueryData<FeedOverlay>(overlayKey, (current) => {
        const merged = mergeFeedOverlay(current, { ...answer, order, storyOrder }, { ...ids, generation, authoritative: page === 0 });
        return journeyAnswer ? withJourneyAnswer(merged, journeyAnswer, ids.journeyIds, page === 0) : merged;
      });
      // Not carried (an older Worker, or migration 20261009271000 not applied yet): ONE request
      // for the page's journey cards, never one per card.
      if (!journeyAnswer && withOverlay && ids.journeyIds.length > 0) {
        const journeyAsk = page === 0
          ? ids.journeyIds
          : uncoveredJourneyIds(queryClient.getQueryData<FeedOverlay>(overlayKey)?.journeys, ids.journeyIds);
        await Promise.race([attachJourneyState(journeyAsk, page === 0), delay(OVERLAY_TIMEOUT_MS)]);
      }
    } else if (withOverlay) {
      // A first page asks again about everything on it (and for the rankings); a later page
      // only about what is new. Session-ranked posts are never re-ranked on the device.
      await attachOverlay(feedPage, { authoritative: page === 0, rank: page === 0 && !postsFromSession, storyRank: page === 0 });
    }
    return feedPage;
  };

  // The latest loader, for callbacks that outlive the render that made them (a pull to refresh
  // started before a token refresh must still send the current token).
  const loadFeedPageRef = useRef(loadFeedPage);
  loadFeedPageRef.current = loadFeedPage;

  const query = useInfiniteQuery({
    // Still rooted at FEED_QUERY_KEY, so the prefix invalidation of ['feed'] elsewhere reaches it.
    queryKey: FEED_QUERY_KEY,
    queryFn: async ({ pageParam }: { pageParam: FeedPageParam }) => loadFeedPage(pageParam, { withOverlay: true }),
    initialPageParam: INITIAL_FEED_PAGE_PARAM,
    getNextPageParam: (lastPage: HomeFeedPage): FeedPageParam | undefined =>
      lastPage.nextPage === undefined
        ? undefined
        : {
          page: lastPage.nextPage,
          turismoCursor: lastPage.nextTurismoCursor,
          generation: lastPage.generation,
          ...(lastPage.nextAggregatorCursor ? { aggregatorCursor: lastPage.nextAggregatorCursor } : {}),
        },
    // Bounds what the cache retains (and persists): the same ceiling as the view's
    // MAX_SHOWN_PAGES, so the cache never lets go of a page the reader can still see.
    maxPages: INFINITE_QUERY_MAX_PAGES.feed,
    staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
    // Never refetch every held page on its own: freshness is the head check below.
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    // The feed is not part of the public surface: no session, no query.
    enabled: canFetch,
  });

  // The personal layer. Written by the page loader, never fetched on its own; this observer is
  // what makes a like toggled anywhere (feedInteractionMutations.ts) repaint the card.
  const { data: overlay } = useQuery<FeedOverlay | null>({
    queryKey: queryKeys.feedInteractions.overlay(viewerId),
    queryFn: () => queryClient.getQueryData<FeedOverlay>(overlayKey) ?? null,
    enabled: false,
    staleTime: Infinity,
    gcTime: QUERY_TIMING.defaultGcTime,
  });

  // ── The view ─────────────────────────────────────────────────────────────────────────────
  const pages = query.data?.pages;
  const [snapshotAllowed, setSnapshotAllowed] = useState(false);
  /** The generation the reader asked for (pill, pull to refresh): adopted wherever they are. */
  const forceGenerationRef = useRef<number | null>(null);

  const rankingFor = useCallback(
    (generation: number) => rankingForGeneration(queryClient.getQueryData<FeedOverlay>(overlayKey) ?? undefined, generation),
    [overlayKey, queryClient],
  );
  const reconcileContext = (generation: number | undefined) => ({
    canAdoptGeneration: (gen: number) => gen >= FEED_LIFETIME_STARTED_AT || snapshotAllowed,
    readerAtTop: readerIsAtTop(),
    forceAdopt: generation !== undefined && forceGenerationRef.current === generation,
    rankingFor,
  });

  const [view, setView] = useState<FeedViewState>(() =>
    reconcileFeedView(EMPTY_FEED_VIEW, pages, reconcileContext(pages?.[0]?.generation)));
  const viewRef = useRef(view);
  viewRef.current = view;

  // Before paint, so an intermediate frame is never shown.
  useLayoutEffect(() => {
    setView((current) => {
      const next = reconcileFeedView(current, pages, reconcileContext(pages?.[0]?.generation));
      if (next.generation !== null && next.generation === forceGenerationRef.current) forceGenerationRef.current = null;
      return next;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pages, snapshotAllowed]);

  // ── Freshness: the head check ────────────────────────────────────────────────────────────
  const [pendingHead, setPendingHead] = useState<HomeFeedPage | null>(null);
  const headCheckInFlight = useRef(false);

  const adoptFreshHead = useCallback(async (fresh: HomeFeedPage) => {
    // A next page of the OLD feed may be loading right now; left to land, it would write the
    // old feed back over this one. Cancelling restores the cache to before that fetch began.
    await queryClient.cancelQueries({ queryKey: FEED_QUERY_KEY, exact: true });
    forceGenerationRef.current = fresh.generation;
    queryClient.setQueryData<FeedData>(FEED_QUERY_KEY, { pages: [fresh], pageParams: [INITIAL_FEED_PAGE_PARAM] });
    setPendingHead(null);
  }, [queryClient]);

  const checkHead = async () => {
    if (!canFetch || headCheckInFlight.current) return;
    headCheckInFlight.current = true;
    try {
      // Nothing drawn yet (a snapshot is waiting behind the skeleton): the fresh first page is
      // what the reader should see first, so it comes complete with its personal layer.
      const startedEmpty = viewRef.current.shown.length === 0;
      const head = await loadFeedPage(INITIAL_FEED_PAGE_PARAM, { withOverlay: startedEmpty });
      // Decided on the view as it is NOW: the snapshot may have been drawn in the meantime.
      const shownFirst = viewRef.current.shown[0];
      if (!shownFirst) {
        await adoptFreshHead(head);
        return;
      }
      if (samePageItems(head, shownFirst)) {
        // Nothing new at the top. Its counters are refreshed in place, as the same page.
        queryClient.setQueryData<FeedData>(FEED_QUERY_KEY, (data) => {
          if (!data || data.pages.length === 0 || data.pages[0].fetchedAt !== shownFirst.fetchedAt) return data;
          const sameFirst: HomeFeedPage = { ...head, fetchedAt: shownFirst.fetchedAt, generation: shownFirst.generation, ranked: shownFirst.ranked };
          return { ...data, pages: [sameFirst, ...data.pages.slice(1)] };
        });
        return;
      }
      // The top changed. Its personal layer comes first, so whenever it is shown it is complete.
      if (!startedEmpty) await attachOverlay(head, { authoritative: true, rank: !head.ranked, storyRank: true });
      if (readerIsAtTop()) await adoptFreshHead(head);
      else setPendingHead(head);
    } catch {
      // Best effort: the feed on screen stays as it is.
    } finally {
      headCheckInFlight.current = false;
    }
  };
  const checkHeadRef = useRef(checkHead);
  checkHeadRef.current = checkHead;

  // A first page that is old — restored from the last visit, or left stale in memory — is
  // checked once, when it is first held.
  const checkedGenerationRef = useRef<number | null>(null);
  const snapshotTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const firstGeneration = pages?.[0]?.generation;
  useEffect(() => {
    if (!canFetch || firstGeneration === undefined || checkedGenerationRef.current === firstGeneration) return;
    checkedGenerationRef.current = firstGeneration;
    const restored = firstGeneration < FEED_LIFETIME_STARTED_AT;
    // Here, when the snapshot is first held — not at mount, when the persisted cache may still
    // be restoring. The view cannot have drawn it yet: a restored generation waits for
    // SNAPSHOT_DEADLINE_MS (see canAdoptGeneration in reconcileContext).
    if (restored) trimRestoredSnapshot();
    const stale = Date.now() - query.dataUpdatedAt > QUERY_TIMING.frequentlyChangingStaleTime;
    if (restored || stale) void checkHeadRef.current();
    if (restored && !snapshotTimerRef.current) {
      snapshotTimerRef.current = setTimeout(() => setSnapshotAllowed(true), SNAPSHOT_DEADLINE_MS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstGeneration, canFetch]);
  useEffect(() => () => { if (snapshotTimerRef.current) clearTimeout(snapshotTimerRef.current); }, []);

  // Back online: whatever happened at the top while this device was away.
  useReconnectEffect(() => { void checkHeadRef.current(); });

  // Back after a long while in another tab or app.
  useEffect(() => {
    if (!canFetch || typeof document === 'undefined') return;
    let hiddenAt = 0;
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt >= HEAD_CHECK_AFTER_HIDDEN_MS) void checkHeadRef.current();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [canFetch]);

  // A remount after the personal layer was let go of (a long time elsewhere in the app): the
  // pages still on screen get theirs back — likes and blocks, not a new ranking.
  const overlayRecoveredRef = useRef(false);
  useEffect(() => {
    if (!canFetch || overlay || overlayRecoveredRef.current || view.shown.length === 0) return;
    overlayRecoveredRef.current = true;
    const everything: HomeFeedPage = { ...view.shown[0], items: view.shown.flatMap((page) => page.items) };
    void attachOverlay(everything, { authoritative: true, rank: false, storyRank: false });
  }, [attachOverlay, canFetch, overlay, view.shown]);

  // ── What the reader sees ─────────────────────────────────────────────────────────────────
  const composed = useMemo(
    () => composeHomeFeed(view.shown, { ranking: view.ranking, blocked: overlay?.blocked ?? NO_BLOCKS }),
    [view.shown, view.ranking, overlay?.blocked],
  );
  const items = useMemo(
    () => applyJourneyState(mergeFeedInteractions(composed, overlay ?? undefined), overlay?.journeys),
    [composed, overlay],
  );

  const caughtUp = view.shown.length >= MAX_SHOWN_PAGES;
  const hasMore = !caughtUp && Boolean(query.hasNextPage);
  const { fetchNextPage, isFetchingNextPage, refetch } = query;
  const loadMore = useCallback(() => {
    // Multiple observer notifications can arrive before React commits the fetching state.
    // Reuse that request rather than cancel/restart the same cursor on each notification.
    if (canFetch && hasMore && !isFetchingNextPage) void fetchNextPage({ cancelRefetch: false });
  }, [canFetch, fetchNextPage, hasMore, isFetchingNextPage]);

  const showNewPosts = useCallback(() => {
    if (typeof window !== 'undefined') window.scrollTo({ top: 0 });
    if (pendingHead) {
      void adoptFreshHead(pendingHead);
      return;
    }
    setView((current) => adoptPendingFeed(current, rankingFor));
  }, [adoptFreshHead, pendingHead, rankingFor]);

  const refresh = useCallback(async () => {
    if (!canFetch) return;
    const fresh = await loadFeedPageRef.current(INITIAL_FEED_PAGE_PARAM, { withOverlay: true });
    await adoptFreshHead(fresh);
  }, [adoptFreshHead, canFetch]);

  const status: HomeFeedStatus = isAnonymous
    ? 'anonymous'
    : view.shown.length > 0
      ? 'ready'
      : query.isError ? 'error' : 'loading';

  return {
    status,
    items,
    hasMore,
    isFetchingMore: isFetchingNextPage,
    loadMore,
    caughtUp,
    newPostsAvailable: pendingHead !== null || view.pending !== null,
    showNewPosts,
    refresh,
    retry: () => { if (canFetch) void refetch({ cancelRefetch: false }); },
    generation: view.generation,
  };
}
