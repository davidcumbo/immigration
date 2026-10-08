import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Camera, Plus } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { getReelsFromCache } from '../lib/reelsCache';
import { FEED_FRESHNESS } from '../lib/feedQuery';
import { filterActiveStories } from '../lib/storyExpiry';
import { formatRelativeTime } from '../lib/utils';
import { Avatar } from './Avatar';
import { StoriesStripFrame, StoriesStripSkeletonCards } from './HomeFeedShell';
import { CoverflowGallery, type CoverflowLabels, type CoverflowSlide } from './ui/CoverflowGallery';
import { StoryLightbox, type LightboxStory } from './StoryLightbox';
import { StoryComposer } from './StoryComposer';
import { UserActionMenu } from './UserActionMenu';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchRecommendations } from '../lib/recommendations/client';
import { fetchBlockedAmong } from '../lib/recommendations/blocking';
import { recordRecEvent } from '../lib/recommendations/signals';
import { homeAggregatorFeedsStrips } from '../lib/homeAggregatorClient';
import { HOME_STRIP_LIMIT } from '../lib/homeStrips';
import { useReadyGate } from '../hooks/useReadyGate';

/** Row shape of `get_paginated_turismo_posts` — the platform's story feed. */
type TurismoStoryRow = LightboxStory;

/**
 * Enough to fill the coverflow several swipes deep without paging it. Shared with the Home
 * aggregator, which seeds this strip's queries (hooks/useHomeFeed.ts seedHomeStrips).
 */
const STRIP_LIMIT = HOME_STRIP_LIMIT;

/** The longest the strip holds its skeleton waiting for the ranking and the block check. */
const STRIP_READY_DEADLINE_MS = 1200;

/** "23 h" / "40 min" until a story expires; null once it has (the strip drops it anyway). */
function formatRemaining(expiresAt: string | null | undefined): string | null {
  if (!expiresAt) return null;
  const ms = new Date(expiresAt).getTime() - Date.now();
  if (!Number.isFinite(ms) || ms <= 0) return null;
  const hours = Math.floor(ms / 3_600_000);
  if (hours >= 1) return `${hours} h`;
  return `${Math.max(1, Math.floor(ms / 60_000))} min`;
}

/**
 * The stories gallery docked into the feed: the newest platform stories shown
 * as a glass coverflow (the owner's reference video, 2026-10-08), flush under the header and
 * spanning the full content width.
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
  const { t, language } = useLanguage();
  const { session, user } = useAuth();
  const { addToast } = useToast();
  const queryClient = useQueryClient();
  const [openId, setOpenId] = useState<string | null>(null);
  const [originRect, setOriginRect] = useState<DOMRect | null>(null);
  // Its own composer rather than the feed's: this button only ever appears when
  // the strip is empty, and reaching the feed's state from here would mean
  // threading a callback through Stories.tsx for a mutually exclusive case.
  const [composing, setComposing] = useState(false);
  // The "…" chip's target: the platform's own mute/block/report menu for that author.
  const [menuTarget, setMenuTarget] = useState<TurismoStoryRow | null>(null);

  // Painted from the same localStorage cache /turismo warms, so the strip has
  // content on first frame; `initialDataUpdatedAt: 0` marks it stale straight
  // away, so a fresh page is fetched in the background regardless.
  const cached = getReelsFromCache() as TurismoStoryRow[] | null;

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
    enabled: Boolean(session) && !homeAggregatorFeedsStrips(),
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
    enabled: Boolean(session?.user?.id) && !homeAggregatorFeedsStrips(),
  });

  // Independent of the ranking query above ON PURPOSE. The ranker (rec_surface_stories)
  // already excludes blocked authors, but activeStories below falls back to the raw,
  // unfiltered `expiredFiltered` list whenever the ranker hasn't resolved yet, failed, or
  // returned nothing recognisable — and that fallback used to mean a blocked account's
  // story could still appear during that window. This query is the belt-and-suspenders
  // that keeps blocking correct even then: cheap, batched, and scoped to only the authors
  // actually on the currently-loaded strip.
  const storyAuthorIds = useMemo(
    () => Array.from(new Set(expiredFiltered.map((story) => story.user_id))).sort(),
    [expiredFiltered],
  );

  const { data: blockedAuthorIds, isPending: blockedPending } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.recommendations.blockedAmong(session?.user?.id, 'stories', storyAuthorIds),
    queryFn: () => fetchBlockedAmong(storyAuthorIds),
    enabled: Boolean(session?.user?.id) && storyAuthorIds.length > 0 && !homeAggregatorFeedsStrips(),
  });

  /**
   * The strip is drawn once, in its final order. It used to paint the snapshot from the last
   * visit, then the fresh stories, then reorder them when the ranking arrived and drop a
   * blocked author's when that check did — four versions of the strip in the first second.
   * It now holds its skeleton until the stories are current (fetched now, or still fresh in
   * memory), the ranking has answered and the block check has; a slow answer releases it at
   * the deadline rather than keep it hidden.
   */
  const storiesCurrent = storiesStatus === 'success' && (storiesFetchedNow || !storiesStale);
  const rankingSettled = !session?.user?.id || !rankingPending;
  const blockedSettled = storyAuthorIds.length === 0 || !blockedPending;
  // The deadline stops the wait for the ranking, the block check and a fresh copy of stories
  // already held — never for stories not held at all: an empty strip would say "no stories
  // yet" while they are still on the way. (Not `status !== 'pending'`: with `initialData`
  // in the options the query is typed as never pending, though it is when there is no copy.)
  const storiesHeld = stories.length > 0 || storiesFetchedNow;
  const ready = useReadyGate(storiesCurrent && rankingSettled && blockedSettled, STRIP_READY_DEADLINE_MS)
    && storiesHeld;

  // Authors muted or blocked from this strip's own "…" menu leave it at once, without waiting
  // for the ranking and block queries to be read again (with the Home aggregator answering
  // for the strip, those queries are off and an invalidation alone would not re-read them).
  const [hiddenAuthors, setHiddenAuthors] = useState<ReadonlySet<string>>(() => new Set());

  const activeStories = useMemo(() => {
    const blocked = blockedAuthorIds ?? new Set<string>();
    const notBlocked = blocked.size > 0 || hiddenAuthors.size > 0
      ? expiredFiltered.filter((story) => !blocked.has(story.user_id) && !hiddenAuthors.has(story.user_id))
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
  }, [expiredFiltered, storyRanking, blockedAuthorIds, hiddenAuthors]);

  // What each card says. The reference card carries a title, a counter, a teaser and two
  // meta lines; a story has an author, a caption (or none), a posting time, a view count and
  // an expiry — mapped in that order, with the expiry on the "technical" monospace line.
  const slides: CoverflowSlide[] = useMemo(
    () =>
      activeStories
        .filter((story) => !!story.media_url)
        .map((story) => {
          const ago = formatRelativeTime(story.created_at, language);
          const views = story.views_count ?? null;
          const remaining = formatRemaining(story.expires_at);
          const caption = story.description?.trim();
          const description = caption && caption.length > 0
            ? caption
            : story.media_type === 'video'
              ? t('storiesVideoStory')
              : t('storiesPostedStory');
          return {
            id: story.id,
            src: story.media_url,
            alt: t('storyAlt'),
            title: story.full_name || t('user'),
            subtitle: ago,
            description,
            metaPrimary: views !== null ? `${ago} • ${views} ${t('storiesViewsLabel')}` : ago,
            metaSecondary: remaining ? t('storiesExpiresIn').replace('{time}', remaining) : undefined,
            badge: (story.reactions_count ?? 0) > 0 ? String(story.reactions_count) : undefined,
            // The author menu is never offered against your own story.
            menu: !user?.id || story.user_id !== user.id,
          };
        }),
    [activeStories, language, t, user?.id]
  );

  const byId = useMemo(
    () => new Map(activeStories.map((story) => [story.id, story])),
    [activeStories]
  );

  const labels = useMemo<CoverflowLabels>(() => ({
    expand: t('expand'),
    more: t('moreOptions'),
    previous: t('previous'),
    next: t('next'),
    play: t('storiesAutoplayPlay'),
    pause: t('storiesAutoplayPause'),
    like: t('like'),
    counter: (current, total) =>
      t('storiesCounter').replace('{current}', String(current)).replace('{total}', String(total)),
  }), [t]);

  // The newest story is the one the strip features. The RPC already returns
  // created_at DESC, so that is slide 0 — and whenever a genuinely newer story
  // arrives on a poll, the coverflow swings back to it instead of leaving the
  // reader parked on whatever index they had happened to stop at.
  const [activeIndex, setActiveIndex] = useState(0);
  const newestId = slides[0]?.id;
  const lastNewestId = useRef<string | undefined>(undefined);
  useEffect(() => {
    // Not while someone is reading: swinging the strip underneath an open
    // lightbox would leave the close animation shrinking onto a different photo.
    if (openId || !newestId || lastNewestId.current === newestId) return;
    lastNewestId.current = newestId;
    setActiveIndex(0);
  }, [newestId, openId]);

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

  /**
   * The heart in the control pill. The same write the viewer makes (StoryLightbox.react):
   * the counter RPC, then the recommendation signal only once the RPC succeeded. Two call
   * sites on purpose — the viewer keeps its own per-slide state — so a change to how a
   * reaction is recorded must be made in both.
   */
  const [reacted, setReacted] = useState<Record<string, boolean>>({});
  const bumpReactions = useCallback((id: string, delta: number) => {
    queryClient.setQueryData<TurismoStoryRow[]>(['turismo-stories-strip'], (rows) =>
      rows?.map((row) =>
        row.id === id
          ? { ...row, reactions_count: Math.max(0, (row.reactions_count ?? 0) + delta) }
          : row,
      ),
    );
  }, [queryClient]);
  const react = useCallback(async (slide: CoverflowSlide) => {
    const story = byId.get(slide.id);
    if (!story) return;
    if (!user) { addToast(t('needLoginToReact'), 'info'); return; }
    if (reacted[story.id]) return;
    setReacted((r) => ({ ...r, [story.id]: true }));
    bumpReactions(story.id, 1);
    const { error } = await supabase.rpc('increment_turismo_reactions', { post_id: story.id });
    if (error) {
      setReacted((r) => ({ ...r, [story.id]: false }));
      bumpReactions(story.id, -1);
      return;
    }
    recordRecEvent({ type: 'story_reaction', kind: 'story', id: story.id }, 'stories');
  }, [addToast, bumpReactions, byId, reacted, t, user]);

  // Stable handlers: the gallery's cards are memoised, and a new function on every render
  // would re-render all of them on every midpoint the strip crosses.
  const openSlide = useCallback((slide: CoverflowSlide, _index: number, rect: DOMRect | null) => {
    setOriginRect(rect);
    setOpenId(slide.id);
  }, []);
  const openMenu = useCallback((slide: CoverflowSlide) => {
    const story = byId.get(slide.id);
    if (story) setMenuTarget(story);
  }, [byId]);
  const isLiked = useCallback((slide: CoverflowSlide) => !!reacted[slide.id], [reacted]);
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
        {!ready ? (
          <StoriesStripSkeletonCards />
        ) : slides.length === 0 ? (
          // Stories expire two days after they are posted, so an empty strip is a
          // normal state rather than an error — it asks for the next one instead
          // of just reporting that there is nothing.
          <div className="w-full h-full flex flex-col items-center justify-center gap-3">
            <div className="w-16 h-16 rounded-sm bg-white/10 border border-white/20 flex items-center justify-center text-white">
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
            activeIndex={activeIndex}
            onIndexChange={setActiveIndex}
            onSelect={openSlide}
            onMore={openMenu}
            onLike={react}
            isLiked={isLiked}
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

      {menuTarget && (
        <UserActionMenu
          userId={menuTarget.user_id}
          // The same name the card shows (`t('user')` for an author without one).
          userName={menuTarget.full_name || t('user')}
          open={!!menuTarget}
          onClose={() => setMenuTarget(null)}
          onRelationshipChange={(kind) => {
            // A mute or block from the strip takes effect at once: the author's cards leave
            // it now, and the ranking and the block check are re-read where they are on.
            if (kind === 'none') return;
            const authorId = menuTarget.user_id;
            setHiddenAuthors((prev) => new Set(prev).add(authorId));
            queryClient.invalidateQueries({ queryKey: queryKeys.recommendations.all });
          }}
        />
      )}

      <StoryComposer open={composing} onClose={() => setComposing(false)} />
    </>
  );
}
