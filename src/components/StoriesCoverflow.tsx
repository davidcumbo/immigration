import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { getReelsFromCache } from '../lib/reelsCache';
import { FEED_FRESHNESS } from '../lib/feedQuery';
import { filterActiveStories } from '../lib/storyExpiry';
import { StoriesStripFrame, StoriesStripSkeletonCards } from './HomeFeedShell';
import { CoverflowGallery, type CoverflowLabels, type CoverflowSlide } from './ui/CoverflowGallery';
import { StoryLightbox, type LightboxStory } from './StoryLightbox';
import { StoryComposer } from './StoryComposer';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { fetchRecommendations } from '../lib/recommendations/client';
import { answerAskedAt, datedAnswer, fetchBlockedAmong, noteBlocked } from '../lib/recommendations/blocking';
import { HOME_STRIP_LIMIT, LAST_CLEARANCE_MAX_AGE_MS, homeStripAuthorIds } from '../lib/homeStrips';
import { isStoryRemovedFromStrip } from '../lib/publishStoryStrip';
import { useKnownStoryBlocks } from '../hooks/useKnownStoryBlocks';
import { storiesStripDraw, type StoryClearance } from '../lib/storiesStrip';
import { useReadyGate } from '../hooks/useReadyGate';
import { useBefore } from '../hooks/useBefore';
import { useHomeStripsGate } from '../hooks/useHomeStripsGate';
import { useSessionBlocks } from '../hooks/useSessionBlocks';
import { pickHomeStory, seenStoryIds } from '../lib/storySeen';
import { useStoriesIdleCollapse } from '../hooks/useStoriesIdleCollapse';
import { useAdInventory } from '../lib/ads/inventory';
import { useAdViewer } from '../lib/ads/viewer';
import type { AdSlotChoice } from '../lib/ads/types';
import { buildCoverflowStoryTray, type StorySlide } from '../lib/ads/storiesPlan';
import { interleaveStoriesStripAds, isStripAdId } from '../lib/ads/storiesStripAds';
import { STORIES_AD_PREVIEW_ID } from './StoryLightbox';

/** Row shape of `get_paginated_turismo_posts` — the platform's story feed. */
type TurismoStoryRow = LightboxStory;

/**
 * Enough to fill the coverflow several swipes deep without paging it. Shared with the Home
 * aggregator, which seeds this strip's queries (hooks/useHomeFeed.ts seedHomeStrips).
 */
const STRIP_LIMIT = HOME_STRIP_LIMIT;

/**
 * The longest the strip holds its skeleton waiting for the ranking and a fresh copy of the
 * stories, counted from the moment it may ask for them (not while it waits for the Home
 * aggregator's answer). It never lifts the block check: see `blockAnswered` below.
 */
const STRIP_READY_DEADLINE_MS = 1200;

/** The oldest ranking that still vouches for a story without a block answer: its staleTime (sensitiveQueryOptions). */
const RANKING_FRESH_MS = QUERY_TIMING.frequentlyChangingStaleTime;

const NO_ACCOUNTS: ReadonlySet<string> = new Set();

/**
 * The stories gallery docked into the feed: the newest platform stories shown as a coverflow
 * (the owner's reference video, 2026-10-08) of photo cards that carry the author's name (and interleaved Stories ads), flush under the header and spanning the full content width.
 *
 * It reads the same `turismo_posts` story system as /turismo — no separate
 * feed-only story concept — and opens a tapped story in place, growing the
 * lightbox out of the card that was tapped rather than leaving the feed.
 *
 * The strip keeps its height while loading and while empty on purpose: the band's height is
 * part of the Home layout (HomeFeedShell), so a strip that collapsed to nothing would drag
 * the whole feed up under the header. Once stories are on screen, a few quiet seconds shrink
 * it to that same empty height (soft CSS only); any pointer, finger, key or scroll opens it.
 */
export function StoriesCoverflow() {
  const { t } = useLanguage();
  const { session } = useAuth();
  // Prefetch Stories ads for the strip and the lightbox (same shared inventory as Feed).
  const { inventory: stripAdInventory } = useAdInventory(!!session);
  const stripAdViewer = useAdViewer(!!session);
  const [openId, setOpenId] = useState<string | null>(null);
  /** Strip-tapped STORIES unit — opens as StoryAdSlide preview; CTA opens details. */
  const [seedAd, setSeedAd] = useState<AdSlotChoice | null>(null);
  /** Coverflow order frozen as the lightbox tray (stories + ads) — same paging as Turismo. */
  const [seedStripTray, setSeedStripTray] = useState<StorySlide<LightboxStory>[] | null>(null);
  const [originRect, setOriginRect] = useState<DOMRect | null>(null);
  // Its own composer rather than the feed's: this button only ever appears when
  // the strip is empty, and reaching the feed's state from here would mean
  // threading a callback through Stories.tsx for a mutually exclusive case.
  const [composing, setComposing] = useState(false);

  // Painted from the same localStorage cache /turismo warms, so the strip has
  // content on first frame; `initialDataUpdatedAt: 0` marks it stale straight
  // away, so a fresh page is fetched in the background regardless.
  const cached = getReelsFromCache() as TurismoStoryRow[] | null;

  // None of the three queries below asks for anything while the Home aggregator answers for this
  // strip: its first page seeds all three (hooks/useHomeFeed.ts seedHomeStrips), for as long as the
  // stories they cover are held. While that answer is on its way the strip waits for it; it fetches
  // on its own only when the aggregator is off or failed, or — nothing known about it yet — did not
  // answer in time (hooks/useHomeStripsGate.ts). Never because something is missing while seeded
  // (on the Vídeos tab the feed asks for no first page): it keeps its skeleton, draws nothing
  // unchecked, and the next first page seeds it — before the aggregator, it asked nothing there
  // either.
  const { mayFetch, waiting } = useHomeStripsGate();
  // The aggregator answers for the strip and no answer of its is on the way: the strip asks for
  // nothing, and what it holds is all it will get until the next first page.
  const seeded = !mayFetch && !waiting;
  const viewerId = session?.user?.id ?? null;

  const {
    data: stories = [],
    status: storiesStatus,
    isFetchedAfterMount: storiesFetchedNow,
    isStale: storiesStale,
  } = useQuery<TurismoStoryRow[]>({
    queryKey: ['turismo-stories-strip'],
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_paginated_turismo_posts', {
        p_cursor: null,
        p_limit: STRIP_LIMIT,
      });
      if (error) throw error;
      return (data ?? []) as TurismoStoryRow[];
    },
    initialData: cached && cached.length > 0 ? cached : undefined,
    initialDataUpdatedAt: 0,
    // Stories are not part of the public surface (anon holds no grant on turismo_posts, and
    // this RPC is one of the ones 20260827104942 explicitly revoked PUBLIC's default grant
    // from). Only fetch once there is a session to fetch it with — and not at all while the
    // Home aggregator answers for this strip (its page seeds this very query).
    enabled: Boolean(session) && mayFetch,
    // Same overrides, for the same reason, as the feed's own query — see the
    // header comment in feedQuery.ts. The global defaults switch every automatic
    // refetch off, so without these the strip would render one snapshot per
    // visit: the held (or initialData) snapshot satisfies the observer on mount
    // and refetchOnMount: false declines to revalidate it, so a snapshot that
    // predates a story could never show that story. It is held in memory only:
    // not on the persistence allowlist (queryPolicy.ts), because the Home
    // aggregator seeds it with this viewer's block-filtered list.
    ...FEED_FRESHNESS,
    // No refetchInterval here, deliberately. A one-minute poll meant every tab
    // left open on the home screen issued get_paginated_turismo_posts once a
    // minute forever: production edge logs for 2026-08-26/27 show 479 calls
    // across 424 distinct minutes from anonymous sessions alone, which is a
    // sustained background cost that buys nothing on an instance this size.
    // The event-driven refetches in FEED_FRESHNESS (mount, focus, reconnect)
    // already bring a newly posted story into the strip the next time the user
    // actually looks at the page, which is the only moment it can be seen.
  });

  // Expired stories are dropped at render, not at fetch: this query is held across
  // visits AND the RPC behind it has no expiry predicate of its own (see
  // storyExpiry.ts), so both a held snapshot and a fresh response can contain
  // stories that are past `expires_at`. Session-deleted ids are dropped here too
  // so a stale RPC / Home seed cannot revive a card the member just removed.
  const expiredFiltered = useMemo(
    () => filterActiveStories(stories).filter((row) => !isStoryRemovedFromStrip(row.id)),
    [stories],
  );

  // What the aggregator seeded of this viewer's — this order, and the block answer below — is kept
  // as long as the stories it covers (their gcTime), not the five minutes the strip's own answers
  // get: gone while those stories are still held (back on the Home after a while away, the feed
  // looking fresh), it would leave the strip unable to show any of them, asking nothing until the
  // next first page. TanStack keeps the longest gcTime a query was observed with. While the Home
  // stays mounted a seeded answer has no age limit either: it stands until the next first page —
  // though past five minutes not while that page is on its way (`blockAnswerStands` below).
  const perViewerOptions = seeded
    ? { ...sensitiveQueryOptions(), gcTime: QUERY_TIMING.defaultGcTime }
    : sensitiveQueryOptions();

  /**
   * Personalized Story ORDERING, and the block filter.
   *
   * Two queries on purpose, exactly as the specialists rail does it: the strip's own query
   * above is shared (one key for every viewer of this device), so a per-viewer ranking must
   * not go in it. This one is viewer-scoped and never persisted.
   *
   * rec_surface_stories weights social proximity far above topic relevance (w_social 6.0
   * vs w_interest 1.5) so people the viewer actually knows are not displaced by
   * well-matched strangers, and it excludes blocked and muted accounts server-side.
   *
   * An empty result — engine off, viewer opted out, request failed — leaves the strip in
   * its existing newest-first order, which is what it has always shown.
   */
  const {
    data: storyRanking,
    dataUpdatedAt: rankingAnsweredAt,
    isPending: rankingPending,
    isStale: rankingStale,
  } = useQuery({
    ...perViewerOptions,
    queryKey: queryKeys.recommendations.surface(session?.user?.id, 'stories', STRIP_LIMIT),
    queryFn: () => fetchRecommendations('stories', STRIP_LIMIT),
    enabled: Boolean(session?.user?.id) && mayFetch,
  });
  // Fresh enough to vouch for a story (lib/storiesStrip.ts): by its own age too, not by `isStale`
  // alone — TanStack never calls a query that may not fetch stale (seeded, or waiting for the
  // page), however old its answer — nor renders the strip when that answer grows old: useBefore does.
  const rankingYoung = useBefore(rankingAnsweredAt + RANKING_FRESH_MS);
  const rankingFresh = !rankingStale && rankingYoung;

  // Independent of the ranking query above ON PURPOSE. The ranker (rec_surface_stories)
  // already excludes blocked authors, but the stories themselves come from a shared list
  // (get_paginated_turismo_posts does no block filtering), perhaps held from the last visit.
  // This query is what makes that list safe to draw: cheap, batched, and scoped to exactly the
  // authors of the stories held (lib/homeStrips.ts homeStripAuthorIds, the key the aggregator's
  // page seeds too). No story is drawn without an answer that stands for its author, unless the
  // ranker vouched for it (lib/storiesStrip.ts) — it fails CLOSED.
  const storyAuthorIds = useMemo(() => homeStripAuthorIds(stories), [stories]);

  // With nothing held that has not expired, there is nothing to draw, and nothing to check.
  const checkNeeded = expiredFiltered.length > 0;

  // Asked like the two queries above: only when the strip may fetch. While the aggregator answers
  // for the strip, its page seeds this answer for the stories it brings, and the strip asks
  // nothing (a held copy waits for that answer, it is never checked in parallel with it). A block
  // the viewer makes needs no new answer: this session hides that account at once
  // (lib/recommendations/blocking.ts).
  const {
    data: blockedAuthorIds,
    dataUpdatedAt: blockAnsweredAt,
    isPending: blockedPending,
    isError: blockCheckFailed,
    fetchStatus: blockFetchStatus,
  } = useQuery({
    ...perViewerOptions,
    queryKey: queryKeys.recommendations.blockedAmong(session?.user?.id, 'stories', storyAuthorIds),
    // An error, a malformed answer or an author it cannot ask about is a failure here, never
    // "nobody is blocked". Whoever it names is noted in the record of known blocks
    // (lib/recommendations/blocking.ts knownBlocks), which outlives this answer's key and cache entry
    // — for this account only: noteBlocked drops the answer if another has been adopted meanwhile.
    // The answer is dated by when it was ASKED: decided no earlier, it knows nothing named since.
    queryFn: async () => {
      const askedAt = Date.now();
      const blocked = await fetchBlockedAmong(storyAuthorIds, { failClosed: true });
      if (viewerId) noteBlocked(viewerId, blocked, Date.now());
      return datedAnswer(blocked, askedAt);
    },
    enabled: Boolean(viewerId) && checkNeeded && mayFetch,
  });
  // An answer older than LAST_CLEARANCE_MAX_AGE_MS — a seed kept from before a while away — stands
  // only when nothing fresher is coming: not while a first page is on its way (back on the Home
  // without a like, the head check's page) or the check itself is asked again, each bringing an
  // answer of its own, and not before this mount's effects have run, since until then the feed (this
  // strip's parent) has not started the first page it may be about to. Nothing more is asked for
  // it: the strip waits for what is coming. With nothing coming (a like made the feed look fresh) the
  // old answer is drawn, as if the reader had stayed on the Home.
  const blockAnswerYoung = useBefore(blockAnsweredAt + LAST_CLEARANCE_MAX_AGE_MS);
  const [mountSettled, setMountSettled] = useState(false);
  useEffect(() => setMountSettled(true), []);
  const blockAnswerStands = blockAnswerYoung || (mountSettled && !waiting && blockFetchStatus !== 'fetching');
  // The answer that stands for exactly the authors held: the key carries them, and nothing stands
  // in for it (no placeholder data), so an answer about another set never passes for this one. And
  // none after the check FAILED: TanStack keeps the last data through a failed refetch, but that
  // data says nothing about a block made since, by either side.
  const blockAnswer = !checkNeeded ? NO_ACCOUNTS : blockCheckFailed || !blockAnswerStands ? undefined : blockedAuthorIds;
  // No answer yet for the authors held, and no check of them has failed: it is on its way — or will
  // be asked for (or seeded) soon.
  const blockPending = blockAnswer === undefined && !blockCheckFailed;
  // … or it is asked again after a failure (a reconnect): the strip still waits for it.
  const blockChecking = blockPending || (blockAnswer === undefined && blockFetchStatus === 'fetching');
  const sessionBlocked = useSessionBlocks();

  // When the question behind the standing answer left (lib/recommendations/blocking.ts answerAskedAt):
  // not when it landed — a slow check decided before a block can land after an answer naming it.
  const blockAskedAt = blockAnswer === undefined ? Number.POSITIVE_INFINITY : answerAskedAt(blockAnswer);

  // Whoever any block answer named, or this session blocked (lib/recommendations/blocking.ts
  // knownBlocks), that still counts against the answer that stands now: named in the last
  // LAST_CLEARANCE_MAX_AGE_MS, or after that answer was asked. The answer for the authors held now can
  // be older than one about other authors (the rows went back to an older set, or on to a new one
  // still being checked or whose check failed); neither it, nor a ranking or a clearance from before,
  // may draw an author that newer answer named. The strip is drawn again the moment such an answer
  // lands, and the moment an entry stops counting (hooks/useKnownStoryBlocks.ts, shared with the
  // Shorts row); reading it asks for nothing.
  const knownBlocked = useKnownStoryBlocks(viewerId, blockAskedAt);

  // What the last standing answer let the strip draw (lib/storiesStrip.ts StoryClearance: by story
  // when a ranking applied to it), and when that answer was asked: while a NEW author set is being checked
  // (a refetch brought a new story), those stay on the strip — only the unchecked ones wait — so a
  // refresh neither flashes the skeleton nor draws an unchecked story. Only while that check is in
  // flight and none has failed (once one fails, they wait like the rest, through every later attempt
  // until one answers), and only for an answer at most LAST_CLEARANCE_MAX_AGE_MS old. Written after
  // commit (from `draw` below), read on the next render.
  const lastCheckRef = useRef<{ viewerId: string | null; clearance: StoryClearance; at: number } | null>(null);

  /**
   * The strip is drawn once, in its final order. It used to paint the snapshot from the last
   * visit, then the fresh stories, then reorder them when the ranking arrived and drop a
   * blocked author's when that check did — four versions of the strip in the first second.
   * It now holds its skeleton until the stories are current (fetched now, or still fresh in
   * memory), the ranking has answered and the block check has; a slow answer releases it at
   * the deadline rather than keep it hidden — except the block check, which no deadline
   * lifts: a story is drawn only once its author has been checked, or something has vouched
   * for it (`draw` below).
   */
  const storiesCurrent = storiesStatus === 'success' && (storiesFetchedNow || !storiesStale);
  const rankingSettled = !session?.user?.id || !rankingPending;
  const blockedSettled = !checkNeeded || !blockedPending;
  // The deadline stops the wait for the ranking, the block check and a fresh copy of stories
  // already held — never for stories not held at all: an empty strip would say "no stories
  // yet" while they are still on the way. (Not `status !== 'pending'`: with `initialData`
  // in the options the query is typed as never pending, though it is when there is no copy.)
  // Stopping the wait for the block check only draws what is safe without it (`draw`).
  // While seeded, a held answer — even an empty one — is all that will come until the next first
  // page: nothing else is on its way, so an empty one is held too (it says "no stories yet").
  const storiesHeld = stories.length > 0 || storiesFetchedNow || (seeded && storiesStatus === 'success');
  // The deadline's clock starts only once the strip stops waiting for the feed's first answer
  // (useHomeStripsGate, the third argument) — never from mount: until then the strip may not ask
  // for its block check, and a deadline that ran out first would release a held copy nothing has
  // checked. Once open it stays open, so a later first page (a refresh) leaves the strip drawn.
  const ready = useReadyGate(storiesCurrent && rankingSettled && blockedSettled, STRIP_READY_DEADLINE_MS, !waiting)
    && storiesHeld;

  // What may be drawn, and in which order: lib/storiesStrip.ts. The last answer's clearance counts
  // only while the check for the authors held now is in flight, and only if that answer is recent
  // enough (`lastCheckRef` above) — the strip is rendered again the moment it no longer is.
  const lastCheck = lastCheckRef.current;
  const clearanceYoung = useBefore(lastCheck === null ? 0 : lastCheck.at + LAST_CLEARANCE_MAX_AGE_MS);
  const clearedWhileChecking = blockPending && blockFetchStatus === 'fetching'
    && lastCheck !== null && lastCheck.viewerId === viewerId && clearanceYoung
    ? lastCheck.clearance
    : undefined;
  const draw = useMemo(() => storiesStripDraw({
    stories: expiredFiltered,
    answer: blockAnswer,
    sessionBlocks: sessionBlocked,
    knownBlocked,
    ranking: (storyRanking?.items ?? []).map((item) => item.id),
    rankingFresh,
    cleared: clearedWhileChecking,
    viewerId,
  }), [expiredFiltered, blockAnswer, sessionBlocked, knownBlocked, storyRanking, rankingFresh, clearedWhileChecking, viewerId]);
  useEffect(() => {
    if (draw.clearance === undefined || !checkNeeded) return;
    lastCheckRef.current = { viewerId, clearance: draw.clearance, at: blockAskedAt };
  }, [draw.clearance, blockAskedAt, checkNeeded, viewerId]);
  const activeStories = draw.shown;

  // Strip preview: author avatar only — story bytes load in StoryLightbox when opened.
  // STORIES ads sit among the cards so the carousel itself shows sponsored units (not only the lightbox).
  const slides: CoverflowSlide[] = useMemo(() => {
    const organic = activeStories
      .filter((story) => !!story.media_url)
      .map((story) => ({
        id: story.id,
        src: story.avatar_url ?? '',
        alt: t('storyAlt'),
        title: story.full_name || t('user'),
        userId: story.user_id,
      }));
    return interleaveStoriesStripAds(
      organic,
      stripAdInventory,
      stripAdViewer,
      Date.now(),
      t('sponsored'),
    );
  }, [activeStories, t, stripAdInventory, stripAdViewer]);

  // Once the strip has been drawn, a re-check for a new author set that leaves nothing to show
  // empties the band for as long as it takes — it never puts the skeleton back over it.
  // (A gate never armed: only drawing opens it.)
  const drawnOnce = useReadyGate(ready && slides.length > 0, STRIP_READY_DEADLINE_MS, false);

  const byId = useMemo(
    () => new Map(activeStories.map((story) => [story.id, story])),
    [activeStories]
  );

  const labels = useMemo<CoverflowLabels>(() => ({
    previous: t('previous'),
    next: t('next'),
    counter: (current, total) =>
      t('storiesCounter').replace('{current}', String(current)).replace('{total}', String(total)),
  }), [t]);

  // The story the strip opens on: the newest one this member has NOT seen yet (the owner,
  // 2026-10-08), or simply the newest once every one has been seen. The others sit on both
  // sides of it (the gallery loops). Whenever that changes — a newer story arrives — the strip
  // swings to it instead of leaving the reader parked where they happened to stop.
  const homeId = useMemo(
    () => pickHomeStory(
      slides.flatMap((slide) => {
        const story = byId.get(slide.id);
        return story ? [story] : [];
      }),
      seenStoryIds(),
    ),
    [slides, byId],
  );
  const homeIndex = Math.max(0, slides.findIndex((slide) => slide.id === homeId));

  // null until the reader (or the viewer) moves the strip: it then shows `homeIndex`, from
  // its very first frame — no swing from card 0 to the newest on load.
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const lastHomeId = useRef<string | undefined>(undefined);
  useEffect(() => {
    // Not while someone is reading: swinging the strip underneath an open
    // lightbox would leave the close animation shrinking onto a different photo.
    if (openId || !homeId || lastHomeId.current === homeId) return;
    const first = lastHomeId.current === undefined;
    lastHomeId.current = homeId;
    if (!first) setActiveIndex(homeIndex);
  }, [homeId, homeIndex, openId]);

  // Turning a page inside the lightbox turns the strip with it. The centre card
  // never moves on screen, so the captured origin stays correct and closing
  // always shrinks back onto the photo that was being read.
  const showStory = (id: string) => {
    // story_open is emitted by StoryLightbox itself now, on every story it shows —
    // both this initial tap AND subsequent in-viewer navigation (go()/swipe/wheel), which
    // this function never sees. One place emitting it covers both paths; emitting it here
    // too would double-count the very first story of each viewing session.
    setOpenId(id);
    const i = slides.findIndex((slide) => slide.id === id);
    if (i >= 0) setActiveIndex(i);
  };

  // Swiping the centre circle UP tips it onto its back; the next story in the queue takes that
  // centre spot (owner 2026-10-09 / 2026-11-18). Skipped cards are remembered for this visit
  // only — skipping is not seeing.
  const skippedRef = useRef<Set<string>>(new Set());
  const nextUnseen = useCallback((slide: CoverflowSlide) => {
    skippedRef.current.add(slide.id);
    const seen = new Set([...seenStoryIds(), ...skippedRef.current]);
    const rest = activeStories.filter((story) => story.id !== slide.id && slides.some((s) => s.id === story.id));
    let nextId = pickHomeStory(rest.filter((story) => !seen.has(story.id)), new Set());
    if (!nextId) {
      // Everything seen or skipped: start the queue again, newest first.
      skippedRef.current = new Set([slide.id]);
      nextId = pickHomeStory(rest, new Set());
    }
    const i = slides.findIndex((s) => s.id === nextId);
    if (i >= 0) setActiveIndex(i);
  }, [activeStories, slides]);

  // Stable handlers: the gallery's cards are memoised, and a new function on every render
  // would re-render all of them on every midpoint the strip crosses.
  const openSlide = useCallback((slide: CoverflowSlide, index: number, rect: DOMRect | null) => {
    if (isStripAdId(slide.id) && 'choice' in slide && slide.choice) {
      // Open the same StoryLightbox tray Turismo uses — coverflow order — and land on the ad.
      // Details only when the reader taps the preview CTA (`openAd` → `/publicidade`).
      let anchor: string | null = null;
      for (let i = index - 1; i >= 0; i--) {
        if (!isStripAdId(slides[i].id)) {
          anchor = slides[i].id;
          break;
        }
      }
      if (!anchor) {
        for (let i = index + 1; i < slides.length; i++) {
          if (!isStripAdId(slides[i].id)) {
            anchor = slides[i].id;
            break;
          }
        }
      }
      setSeedAd(slide.choice);
      setSeedStripTray(buildCoverflowStoryTray(slides, byId));
      setOriginRect(rect);
      setOpenId(anchor ?? STORIES_AD_PREVIEW_ID);
      return;
    }
    setSeedAd(null);
    setSeedStripTray(null);
    setOriginRect(rect);
    setOpenId(slide.id);
  }, [slides, byId]);

  // Owner, 2026-11-10: only at the top of the feed, after a few quiet seconds, the strip
  // shrinks like the empty band; cursor/finger/key wakes it. Scrolling the feed never collapses
  // it. Off while a story or the composer is open.
  const idleCollapsed = useStoriesIdleCollapse(
    ready && slides.length > 0 && openId === null && !composing,
  );

  return (
    <>
      {/* The frame — the full-width band and the column the cards sit in — is shared with
          HomeFeedShell, which draws this same gallery before Home has any data. Posting a story
          is normally the `+` in the feed's mode bar; the band's own composer button only
          appears inline in its empty state. */}
      <StoriesStripFrame
        empty={ready && slides.length === 0 && blockAnswer !== undefined}
        collapsed={idleCollapsed}
      >
        {!ready || (blockChecking && slides.length === 0 && !drawnOnce) ? (
          // Still on the way — including the block check for the stories held, when nothing
          // among them can be shown before it answers.
          <StoriesStripSkeletonCards />
        ) : slides.length === 0 && blockAnswer === undefined ? (
          // Stories are held but none can be shown safely (the block check failed, or is asked
          // again after the strip was drawn, and nothing vouched for any of them). Not "no
          // stories yet" — that would be untrue.
          null
        ) : slides.length === 0 ? (
          // Stories expire two days after they are posted, so an empty strip is a
          // normal state rather than an error — it asks for the next one instead
          // of just reporting that there is nothing.
          <div className="home-stories-empty w-full h-full hidden sm:flex flex-col items-center justify-center gap-2 sm:gap-3">
            <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-sm bg-surface-2 border border-border flex items-center justify-center text-foreground">
              <Camera size={24} />
            </div>
            <p className="text-sm text-muted-foreground font-semibold">{t('noStoriesYet')}</p>
            <button
              onClick={() => setComposing(true)}
              className="ui-pill ui-pill--primary ui-pill--keep-label"
            >
              <Plus size={14} /> {t('newPostBtn')}
            </button>
          </div>
        ) : (
          <div inert={idleCollapsed || undefined} aria-hidden={idleCollapsed || undefined}>
            <CoverflowGallery
              ariaLabel={t('storiesTab')}
              slides={slides}
              labels={labels}
              activeIndex={activeIndex ?? homeIndex}
              onIndexChange={setActiveIndex}
              onSelect={openSlide}
              onSwipeUp={nextUnseen}
              preloadOpening={false}
            />
          </div>
        )}
      </StoriesStripFrame>

      <StoryLightbox
        // Filtered, not raw: the lightbox pages between stories, so passing
        // the unfiltered list would let a swipe reach an expired one that the
        // strip itself correctly refuses to show.
        stories={activeStories}
        // And what the block rule lets be shown now, by the same rule the strip is drawn by: the
        // lightbox leaves out even of the list it froze when it opened every story that is not
        // covered — its author found blocked since, its re-check failed or still on its way past
        // the last clearance, or no longer held at all (a fresh page left it out) and vouched for
        // by nothing.
        allowance={draw.allowance}
        activeId={openId}
        originRect={originRect}
        onActiveIdChange={showStory}
        endPrompt
        seedAd={seedAd}
        seedStripTray={seedStripTray}
        onClose={() => {
          setOpenId(null);
          setSeedAd(null);
          setSeedStripTray(null);
        }}
      />

      <StoryComposer open={composing} onClose={() => setComposing(false)} />
    </>
  );
}
