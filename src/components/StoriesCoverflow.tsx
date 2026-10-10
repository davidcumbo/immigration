import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Camera, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { getReelsFromCache } from '../lib/reelsCache';
import { FEED_FRESHNESS } from '../lib/feedQuery';
import { filterActiveStories } from '../lib/storyExpiry';
import { Avatar } from './Avatar';
import { StoriesStripFrame, StoriesStripSkeletonCards } from './HomeFeedShell';
import { CoverflowGallery, type CoverflowLabels, type CoverflowSlide } from './ui/CoverflowGallery';
import { StoryLightbox, type LightboxStory } from './StoryLightbox';
import { StoryComposer } from './StoryComposer';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchRecommendations } from '../lib/recommendations/client';
import { fetchBlockedAmong } from '../lib/recommendations/blocking';
import { HOME_STRIP_LIMIT } from '../lib/homeStrips';
import { useReadyGate } from '../hooks/useReadyGate';
import { useHomeStripsGate } from '../hooks/useHomeStripsGate';
import { pickHomeStory, seenStoryIds } from '../lib/storySeen';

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

/**
 * The stories gallery docked into the feed: the newest platform stories shown as a coverflow
 * (the owner's reference video, 2026-10-08) of photo cards that carry only the author's avatar
 * and name, flush under the header and spanning the full content width.
 *
 * It reads the same `turismo_posts` story system as /turismo — no separate
 * feed-only story concept — and opens a tapped story in place, growing the
 * lightbox out of the card that was tapped rather than leaving the feed.
 *
 * The strip keeps its height while loading and while empty on purpose: the band's height is
 * part of the Home layout (HomeFeedShell), so a strip that collapsed to nothing would drag
 * the whole feed up under the header.
 */
export function StoriesCoverflow() {
  const { t } = useLanguage();
  const { session } = useAuth();
  const [openId, setOpenId] = useState<string | null>(null);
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
  // strip: its first page seeds all three (hooks/useHomeFeed.ts seedHomeStrips). While that answer
  // is on its way the strip waits for it, briefly; it fetches on its own only when the aggregator
  // is off or failed, or did not answer in time (hooks/useHomeStripsGate.ts).
  const { mayFetch, waiting } = useHomeStripsGate();

  const {
    data: stories = [],
    status: storiesStatus,
    isFetchedAfterMount: storiesFetchedNow,
    isStale: storiesStale,
  } = useQuery({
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
    // refetch off and the client persists to localStorage, so without these the
    // strip would render one snapshot per device, forever: the restored (or
    // initialData) snapshot satisfies the observer on mount and refetchOnMount:
    // false declines to revalidate it, so a phone whose snapshot predates a
    // story can never show that story, and reloading restores the same snapshot.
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

  // Expired stories are dropped at render, not at fetch: this query is on the
  // persistence allowlist AND the RPC behind it has no expiry predicate of its
  // own (see storyExpiry.ts), so both a restored snapshot and a fresh response
  // can contain stories that are past `expires_at`.
  const expiredFiltered = useMemo(() => filterActiveStories(stories), [stories]);

  /**
   * Personalized Story ORDERING, and the block filter.
   *
   * Two queries on purpose, exactly as the specialists rail does it: the strip's own query
   * above is shared, cached and persisted to localStorage, so a per-viewer ranking must
   * not go in it. This one is viewer-scoped and never persisted.
   *
   * rec_surface_stories weights social proximity far above topic relevance (w_social 6.0
   * vs w_interest 1.5) so people the viewer actually knows are not displaced by
   * well-matched strangers, and it excludes blocked and muted accounts server-side.
   *
   * An empty result — engine off, viewer opted out, request failed — leaves the strip in
   * its existing newest-first order, which is what it has always shown.
   */
  const { data: storyRanking, isPending: rankingPending } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.recommendations.surface(session?.user?.id, 'stories', STRIP_LIMIT),
    queryFn: () => fetchRecommendations('stories', STRIP_LIMIT),
    enabled: Boolean(session?.user?.id) && mayFetch,
  });

  // Independent of the ranking query above ON PURPOSE. The ranker (rec_surface_stories)
  // already excludes blocked authors, but the stories themselves come from a shared,
  // persisted list (get_paginated_turismo_posts does no block filtering), held from the last
  // visit. This query is what makes that list safe to draw: cheap, batched, and scoped to
  // exactly the authors on the currently-loaded strip. No story is drawn until it has
  // answered for those authors (see `blockAnswered` below) — it fails CLOSED.
  const storyAuthorIds = useMemo(
    () => Array.from(new Set(expiredFiltered.map((story) => story.user_id))).sort(),
    [expiredFiltered],
  );

  // Asked like the two queries above: only when the strip may fetch. While the aggregator answers
  // for the strip, its page seeds this answer for the stories it brings, and the strip asks
  // nothing (a held copy waits for that answer, it is never checked in parallel with it).
  const {
    data: blockedAuthorIds,
    isPending: blockedPending,
    isError: blockCheckFailed,
  } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.recommendations.blockedAmong(session?.user?.id, 'stories', storyAuthorIds),
    // An error or a malformed answer is a failure here, never "nobody is blocked".
    queryFn: () => fetchBlockedAmong(storyAuthorIds, { failClosed: true }),
    enabled: Boolean(session?.user?.id) && storyAuthorIds.length > 0 && mayFetch,
  });
  // An answer about exactly the authors on the strip: the key carries them, and nothing stands
  // in for it (no placeholder data), so an answer about another set never passes for this one.
  const blockAnswered = storyAuthorIds.length === 0 || blockedAuthorIds !== undefined;
  // No answer yet and none failed: it is on its way, or will be asked for (or seeded) soon.
  const blockChecking = !blockAnswered && !blockCheckFailed;

  // The last answer this viewer got, and which authors it covered: while a NEW author set is
  // being checked (a refetch brought a new story), the authors that answer already cleared stay
  // on the strip — only the unchecked ones wait — so a refresh neither flashes the skeleton nor
  // draws an unchecked story. Written after commit, read on the next render.
  const viewerId = session?.user?.id ?? null;
  const lastCheckRef = useRef<{ viewerId: string | null; authors: Set<string>; blocked: Set<string> } | null>(null);
  useEffect(() => {
    if (blockedAuthorIds === undefined) return;
    lastCheckRef.current = { viewerId, authors: new Set(storyAuthorIds), blocked: blockedAuthorIds };
  }, [blockedAuthorIds, storyAuthorIds, viewerId]);

  /**
   * The strip is drawn once, in its final order. It used to paint the snapshot from the last
   * visit, then the fresh stories, then reorder them when the ranking arrived and drop a
   * blocked author's when that check did — four versions of the strip in the first second.
   * It now holds its skeleton until the stories are current (fetched now, or still fresh in
   * memory), the ranking has answered and the block check has; a slow answer releases it at
   * the deadline rather than keep it hidden — except the block check, which no deadline
   * lifts: a story is drawn only once its author has been checked, or something has vouched
   * for it (`activeStories` below).
   */
  const storiesCurrent = storiesStatus === 'success' && (storiesFetchedNow || !storiesStale);
  const rankingSettled = !session?.user?.id || !rankingPending;
  const blockedSettled = storyAuthorIds.length === 0 || !blockedPending;
  // The deadline stops the wait for the ranking, the block check and a fresh copy of stories
  // already held — never for stories not held at all: an empty strip would say "no stories
  // yet" while they are still on the way. (Not `status !== 'pending'`: with `initialData`
  // in the options the query is typed as never pending, though it is when there is no copy.)
  // Stopping the wait for the block check only draws what is safe without it (`activeStories`).
  const storiesHeld = stories.length > 0 || storiesFetchedNow;
  // The deadline's clock starts only once the strip stops waiting for the feed's first answer
  // (useHomeStripsGate, the third argument) — never from mount: until then the strip may not ask
  // for its block check, and a deadline that ran out first would release a held copy nothing has
  // checked. Once open it stays open, so a later first page (a refresh) leaves the strip drawn.
  const ready = useReadyGate(storiesCurrent && rankingSettled && blockedSettled, STRIP_READY_DEADLINE_MS, !waiting)
    && storiesHeld;

  const activeStories = useMemo(() => {
    if (!blockAnswered) {
      // FAIL CLOSED. No answer about these authors (on its way, or the check failed), and the
      // stories come from a shared list no block filter has touched (get_paginated_turismo_posts,
      // the reels cache, the persisted query). Shown are only the stories the ranker returned —
      // rec_surface_stories and the aggregator's story_order both leave blocked and muted
      // accounts out on the server — and those whose author this viewer's last answer cleared.
      // Nothing else from the held list. Ranked first, in the ranker's order.
      const vouched = new Map((storyRanking?.items ?? []).map((item, index) => [item.id, index]));
      const last = lastCheckRef.current?.viewerId === viewerId ? lastCheckRef.current : null;
      const cleared = (authorId: string) =>
        Boolean(last && last.authors.has(authorId) && !last.blocked.has(authorId));
      return expiredFiltered
        .filter((story) => vouched.has(story.id) || cleared(story.user_id))
        .sort((a, b) =>
          (vouched.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (vouched.get(b.id) ?? Number.MAX_SAFE_INTEGER));
    }
    const blocked = blockedAuthorIds ?? new Set<string>();
    const notBlocked = blocked.size > 0
      ? expiredFiltered.filter((story) => !blocked.has(story.user_id))
      : expiredFiltered;

    const items = storyRanking?.items ?? [];
    if (items.length === 0) return notBlocked;

    // Anything the ranker excluded is REMOVED, not just demoted. On this surface the
    // exclusions are blocks and mutes, and a blocked account's story must not appear at
    // the end of the strip — it must not appear.
    const rank = new Map(items.map((item, index) => [item.id, index]));
    const eligible = notBlocked.filter((story) => rank.has(story.id));
    // If the ranker returned nothing recognisable (a shape change, a stale snapshot),
    // fall back rather than emptying the strip — still block-filtered, via `notBlocked`.
    if (eligible.length === 0) return notBlocked;

    return [...eligible].sort(
      (a, b) =>
        (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER)
    );
  }, [expiredFiltered, storyRanking, blockedAuthorIds, blockAnswered, viewerId]);

  // What each card says: only the author's name (the owner, 2026-10-08) — the avatar is drawn
  // over the photo too, by `renderAvatar`.
  const slides: CoverflowSlide[] = useMemo(
    () =>
      activeStories
        .filter((story) => !!story.media_url)
        .map((story) => ({
          id: story.id,
          src: story.media_url,
          alt: t('storyAlt'),
          title: story.full_name || t('user'),
        })),
    [activeStories, t]
  );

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

  // Swiping the centre card UP brings on the next story in the queue: the newest one not seen
  // yet, skipping the one swiped away (the owner, 2026-10-09). Skipped cards are remembered for
  // this visit only — skipping is not seeing.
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
  const openSlide = useCallback((slide: CoverflowSlide, _index: number, rect: DOMRect | null) => {
    setOriginRect(rect);
    setOpenId(slide.id);
  }, []);
  const renderAvatar = useCallback((slide: CoverflowSlide) => (
    <Avatar src={byId.get(slide.id)?.avatar_url} className="rounded-full" />
  ), [byId]);

  return (
    <>
      {/* The frame — the full-width band and the column the cards sit in — is shared with
          HomeFeedShell, which draws this same gallery before Home has any data. Posting a story
          is normally the `+` in the feed's mode bar; the band's own composer button only
          appears inline in its empty state. */}
      <StoriesStripFrame>
        {!ready || (blockChecking && slides.length === 0) ? (
          // Still on the way — including the block check for the stories held, when nothing
          // among them can be shown before it answers.
          <StoriesStripSkeletonCards />
        ) : slides.length === 0 && !blockAnswered ? (
          // Stories are held but none can be shown safely (the block check failed and nothing
          // vouched for any of them). Not "no stories yet" — that would be untrue.
          null
        ) : slides.length === 0 ? (
          // Stories expire two days after they are posted, so an empty strip is a
          // normal state rather than an error — it asks for the next one instead
          // of just reporting that there is nothing.
          <div className="w-full h-full flex flex-col items-center justify-center gap-2 sm:gap-3">
            <div className="w-12 h-12 sm:w-16 sm:h-16 rounded-sm bg-white/10 border border-white/20 flex items-center justify-center text-white">
              <Camera size={24} />
            </div>
            <p className="text-sm text-white/70 font-semibold">{t('noStoriesYet')}</p>
            <button
              onClick={() => setComposing(true)}
              className="ui-pill ui-pill--primary ui-pill--keep-label"
            >
              <Plus size={14} /> {t('newPostBtn')}
            </button>
          </div>
        ) : (
          <CoverflowGallery
            ariaLabel={t('storiesTab')}
            slides={slides}
            labels={labels}
            activeIndex={activeIndex ?? homeIndex}
            onIndexChange={setActiveIndex}
            onSelect={openSlide}
            onSwipeUp={nextUnseen}
            renderAvatar={renderAvatar}
          />
        )}
      </StoriesStripFrame>

      <StoryLightbox
        // Filtered, not raw: the lightbox pages between stories, so passing
        // the unfiltered list would let a swipe reach an expired one that the
        // strip itself correctly refuses to show.
        stories={activeStories}
        activeId={openId}
        originRect={originRect}
        onActiveIdChange={showStory}
        endPrompt
        onClose={() => setOpenId(null)}
      />

      <StoryComposer open={composing} onClose={() => setComposing(false)} />
    </>
  );
}
