import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { stuckScrollTop } from '../lib/stickyHold';
import { useScrollIdleVisibility } from '../hooks/useScrollIdleVisibility';
import { ChevronRight, FileText, MapPin, Search, MessageSquare, Bell, Plus, MonitorPlay, ArrowUp, AlertCircle, RotateCw } from 'lucide-react';
import { CREATE_ACTIONS, onCreateRequested, type CreateAction } from './createActions';
import { cn } from '../lib/utils';
import { isWireBooleanOrNull, isWireRecord, isWireStringListOrNull, isWireStringOrNull } from '../lib/schedulingWire';
import { externalVideoIdOf } from '../lib/externalVideo';
import { supabase } from '../lib/supabase';
import { freshAccessToken } from '../lib/freshAccessToken';
import { useNavigate, Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { PullToRefresh } from './ui/PullToRefresh';
import { PostCard } from './PostCard';
import { ViewportFeedItem } from './ViewportFeedItem';
import { FeedToTopButton } from './FeedToTopButton';
import { PanfiloStartBox } from './PanfiloStartBox';
import { lapKey, maxExtraLaps, withLaps } from '../lib/feedLaps';
import { openingItems } from '../lib/openingMedia';
import { warmCanvasEntries } from '../lib/canvas/catalog';
import { StoriesCoverflow } from './StoriesCoverflow';
import { PublishBar } from './publish/PublishBar';
import { StoryComposer } from './StoryComposer';
import { TurismoFeedCard } from './TurismoFeedCard';
import { EventFeedCard } from './EventFeedCard';
import { CommunityHelpFeedCard } from './CommunityHelpFeedCard';
import { GroupTopicFeedCard } from './GroupTopicFeedCard';
import { PlacesToVisitFeedCard } from './PlacesToVisitFeedCard';
import { ViralExplorersFeedCard } from './ViralExplorersFeedCard';
import { PollFeedCard } from './PollFeedCard';
import { AdFeedCard } from './AdFeedCard';
import { PeopleSuggestions } from './PeopleSuggestions';
import { SpecialistsSuggestions } from './SpecialistsSuggestions';
import { CommunitySuggestions } from './CommunitySuggestions';
import { withHomeSpecialistsRail } from '../lib/homeSpecialistsRail';
import { useCommunitySuggestions } from '../hooks/useCommunitySuggestions';
import { COMMUNITIES_PER_RAIL } from '../lib/communitySuggestions';
import { usePeopleSuggestions } from '../hooks/usePeopleSuggestions';
import { useSpecialistSuggestions } from '../hooks/useSpecialistSuggestions';
import { PEOPLE_PER_RAIL } from '../lib/peopleSuggestions';
import { useGroupTopicFeed } from '../hooks/useGroupTopicFeed';
import { usePlacesToVisitFeed } from '../hooks/usePlacesToVisitFeed';
import { useViralExplorersFeed } from '../hooks/useViralExplorersFeed';
import { GROUP_TOPIC_DISCOVERY_GUTTER, TOPICS_PER_SLOT } from '../lib/groupTopicFeed';
import { PLACES_PER_SLOT } from '../lib/placesToVisitFeed';
import { useDiscoveryMix } from '../hooks/useDiscoveryMix';
import { composeDiscoveryMix, prepareDiscoveryStream } from '../lib/discovery/compose';
import { adForFeedSlot, useFeedAds } from '../lib/feedAds';
import { FEED_FRESHNESS } from '../lib/feedQuery';
import { INFINITE_QUERY_MAX_PAGES } from '../lib/queryPolicy';
import { publicContentQueryOptions } from '../lib/queryOptions';
import { queryKeys } from '../lib/queryKeys';
import { recordImpressions } from '../lib/recommendations/signals';
import { reportPostView } from '../lib/postViews';
import { filterActiveStories } from '../lib/storyExpiry';
import { FeedListSkeleton, PostSkeleton, RailRowsSkeleton } from './ui/Skeleton';
import { Avatar } from './Avatar';
import { ExternalVideoGrid, type ExternalVideoPost } from './videos/ExternalVideoGrid';
// Lazy on purpose: Feed sits in the entry chunk, and pulling the player (ShortsFeed ->
// ShortCard -> playback) in eagerly put ~25KB of video code into every Home load for
// something only a tile tap needs. Measured: entry 609.86KB -> 635.36KB eager.
const ShortViewerModal = lazy(() => import('./shorts/ShortViewerModal'));
import type { ShortFeedItem, ShortPlaybackToken } from '../lib/shortsClient';
import { useShortsQueue } from '../hooks/useShortsQueue';
import { ViralShortsRow } from './shorts/ViralShortsRow';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useFooterSwipeTabs } from '../hooks/useFooterSwipeTabs';
import { useUnreadCounts } from '../hooks/useUnreadCounts';
import { UnreadBadge } from './UnreadBadge';
import { useRouteUiState } from '../hooks/useRouteUiState';
import { useMinWidth } from '../hooks/useMinWidth';
import { useHomeFeed } from '../hooks/useHomeFeed';
import { AnimatePresence, motion } from 'motion/react';
import { motionDurations, motionSprings } from '../lib/motion';
import { Reveal, usePlatformReducedMotion } from './ui/PlatformMotion';
import { NewsPreviewModal, type NewsPreviewItem } from './NewsPreviewModal';
import { UiSectionLabel } from './ui/Surface';
import { PublicLanding } from './PublicLanding';
import { HOME_FEED_LAYOUT } from './HomeFeedShell';
import { VerifiedBadge } from './VerifiedBadge';
import { mediaSrc, platformUrl } from '../lib/platform';
import {
  BOOT_SPLASH_MIN_FEED_ITEMS,
  releaseBootSplashHold,
  reportHomeFeedBootReady,
} from '../lib/bootSplash';

type FeedMode = 'text' | 'video';

// Ordem das abas para o gesto de deslizar sobre o rodapé — a mesma da barra de
// modos abaixo, para que "deslizar para a esquerda" siga o que se vê no ecrã.
const FEED_MODES = ['text', 'video'] as const;
const isFeedMode = (value: unknown): value is FeedMode => value === 'text' || value === 'video';

// Keep the home feed independent from BlogPage. Importing the page's complete
// article catalogue here used to pull the entire blog route into the first
// download and defeated route-level code splitting.
//
// There are deliberately NO hardcoded fallback rows in ANY sidebar rail. News and
// articles lost theirs when a fabricated headline was found sitting beside real ones;
// accommodations and specialists lost theirs on 2026-10-06 for the same reason — a
// "verified" specialist and two listings that did not exist, linking to pages that 404.
// On a platform whose readers act on what they see, an empty rail says so.

// How many external video posts the video tab fetches per page. Each one mounts an iframe,
// so this stays deliberately small.
const EXTERNAL_VIDEO_PAGE_SIZE = 12;

/**
 * How far below the screen the next page starts loading. Far enough that a reader
 * scrolling at an ordinary pace never meets the loading card; near enough that a
 * reader who stops early never costs a page they will not see.
 */
const PREFETCH_MARGIN = '0px 0px 800px 0px';

/** The sidebar is drawn from this width (Tailwind's `lg`); below it, it is never fetched. */
const SIDEBAR_MIN_WIDTH = 1024;

/** One row of the sidebar's specialists rail, as worker/cache/homeSidebar.ts serves it. */
interface SidebarSpecialistRow {
  id: string;
  /** The person behind the page: the rail opens their profile. */
  owner_id: string;
  business_name: string | null;
  categories: string[] | null;
  logo_url: string | null;
  is_verified: boolean | null;
}

/**
 * True for a rail entry that names the person behind the page. An entry the edge cached before
 * the Worker selected `owner_id` (home:sidebar lives two minutes) does not, and has no profile
 * to open.
 */
function isSidebarSpecialistRow(row: unknown): row is SidebarSpecialistRow {
  return isWireRecord(row)
    && typeof row.id === 'string'
    && typeof row.owner_id === 'string'
    && isWireStringOrNull(row.business_name)
    && isWireStringListOrNull(row.categories)
    && isWireStringOrNull(row.logo_url)
    && isWireBooleanOrNull(row.is_verified);
}

export function Feed() {
  const reduceMotion = usePlatformReducedMotion();
  const { session, profile } = useAuth();
  // Search/Messages/Notifications/Avatar used to live in the site header
  // (Navbar) on Home; they now live in the mode bar below instead, so this
  // is the one place that needs the unread badges.
  const { hasNewMessages, hasNewNotifications, unreadMessagesCount, unreadNotificationsCount } = useUnreadCounts();
  // Mode bar + black top: hide while scrolling, return when the reader pauses.
  const modeBarVisible = useScrollIdleVisibility();
  const { t, translateValue } = useLanguage();
  const loaderRef = useRef<HTMLDivElement>(null);
  const isWide = useMinWidth(SIDEBAR_MIN_WIDTH);

  // Text is the feed's main mode: videos are kept out of it entirely and only
  // shown when the reader switches to the video tab.
  const [feedMode, setFeedMode] = useRouteUiState(
    session?.user?.id,
    '/',
    'mode',
    'text' as FeedMode,
    isFeedMode,
  );
  // The story composer opens over the feed, from the + in the mode bar below —
  // posting a story never leaves the page for /turismo.
  const [isComposingStory, setIsComposingStory] = useState(false);
  // The + expands into two options anchored to the mode bar itself — a story
  // action above, a post action below.
  const [isCreateMenuOpen, setIsCreateMenuOpen] = useState(false);
  // Panfilo.ai's input, open under the create menu: while it is, the buttons above it fold away.
  const [isPanfiloInputOpen, setIsPanfiloInputOpen] = useState(false);
  useEffect(() => { if (!isCreateMenuOpen) setIsPanfiloInputOpen(false); }, [isCreateMenuOpen]);
  const navigate = useNavigate();

  // What the "+" does, here and in the platform menu (components/createActions.ts): the bar's own
  // buttons call this, and the menu's "+" asks for it from wherever it was opened — the Feed owns
  // the composers. Only a signed-in reader has the bar, and the menu only offers the "+" to one.
  // Publication opens `/compose` (Notes-style page), never a modal.
  const performCreate = useCallback((action: CreateAction) => {
    setIsCreateMenuOpen(action === 'journey');
    setIsPanfiloInputOpen(action === 'journey');
    if (action === 'story') setIsComposingStory(true);
    if (action === 'post') navigate('/compose');
  }, [navigate]);
  useEffect(() => {
    if (!session) return;
    return onCreateRequested(performCreate);
  }, [session, performCreate]);

  // Deslizar para o lado SOBRE o rodapé troca de aba, sem ter de chegar à barra
  // de modos lá em cima. Só corre com sessão: a vista anónima não tem abas nenhumas.
  useFooterSwipeTabs(FEED_MODES, feedMode, (mode) => {
    setFeedMode(mode);
    setIsCreateMenuOpen(false);
    window.scrollTo({ top: 0 });
  }, { enabled: !!session });

  // `/` stays in the public route allowlist for SEO — but the Feed it renders is the main
  // social product, which must not be reachable by an anonymous visitor. Every data-fetching
  // hook below is gated on `session` for that reason; below the hooks, an anonymous render
  // returns a static landing view instead of the feed, firing zero queries.
  const isAnonymous = !session;

  /**
   * The Home sidebar payload.
   *
   * One Worker route (worker/cache/homeSidebar.ts, edge-cached): every authenticated user gets
   * identical bytes, so the key is not viewer-scoped, and it is not persisted. Fetched for every
   * signed-in session: desktop draws the sticky rail, and phones fold specialists into the
   * centre column (the rail itself stays `hidden lg:flex`).
   *
   * Errors are swallowed into `null` rather than thrown: a Worker or network hiccup degrades to
   * empty rails instead of taking down the rest of Home. The token is the one supabase-js holds
   * now (lib/freshAccessToken.ts): React state's copy is expired after a resume.
   */
  const { data: sidebarData, isLoading: loadingSidebar } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.home.sidebar(),
    queryFn: async ({ signal }) => {
      const token = await freshAccessToken();
      if (!token) return null;
      const response = await fetch(platformUrl('/api/home/sidebar'), {
        headers: { Authorization: `Bearer ${token}` },
        signal,
      }).catch(() => null);
      if (!response?.ok) return null;
      return response.json();
    },
    enabled: !isAnonymous && !!session,
  });

  // The news item being previewed in the modal, or null. Local to the Home rail: the
  // preview is a transient reading decision, not routing state worth putting in the URL.
  const [previewNews, setPreviewNews] = useState<NewsPreviewItem | null>(null);

  /**
   * News and articles arrive as two separate lists from the Worker, so each rail's budget is
   * its own. `blogNews` is optional on the payload type so an entry cached by an older deploy
   * (which had no such key) degrades to an empty rail instead of throwing.
   */
  const { sidebarNews, sidebarArticles } = useMemo(() => ({
    sidebarNews: (sidebarData?.blogNews ?? []).slice(0, 3),
    sidebarArticles: (sidebarData?.blog ?? []).slice(0, 3),
  }), [sidebarData]);

  // HIMMIH Talent's open jobs (worker/cache/homeSidebar.ts). An empty rail says so.
  const sidebarJobs = useMemo(
    () => (Array.isArray(sidebarData?.jobs) ? sidebarData.jobs : []) as Array<{
      id: string; title: string; city: string | null; country_code: string; organization: { name: string; verified: boolean };
    }>,
    [sidebarData],
  );
  const sidebarAccommodations = useMemo(
    () => (Array.isArray(sidebarData?.accommodations) ? sidebarData.accommodations : []) as any[],
    [sidebarData],
  );
  // A specialist's page is their profile (one profile per person, 2026-10-23), so a row is
  // only worth drawing with the person behind it.
  const sidebarSpecialists = useMemo(
    () => (Array.isArray(sidebarData?.specialists) ? sidebarData.specialists : []).filter(isSidebarSpecialistRow),
    [sidebarData],
  );

  /**
   * The feed itself — its pages, its personal layer and every rule about when what is on
   * screen may change live in hooks/useHomeFeed.ts and lib/homeFeed.ts. This component draws.
   */
  const feed = useHomeFeed({ session, t, enabled: feedMode === 'text' });

  // Texto/Vídeos tapped on a stuck mode bar (the owner, 2026-10-24: "nada pode mexer"): the page
  // goes back to where the bar sticks — the new mode from its start, under a bar that has not
  // moved — before anything is painted. Tapped at the top, nothing scrolls.
  const columnInner = useRef<HTMLDivElement>(null);
  const sheetTopRef = useRef<HTMLDivElement>(null);
  const modeShown = useRef(false);
  useLayoutEffect(() => {
    if (!modeShown.current) {
      modeShown.current = true;
      return;
    }
    const bar = sheetTopRef.current;
    if (!bar) return;
    const hold = stuckScrollTop(
      window.scrollY,
      bar.getBoundingClientRect().top + window.scrollY,
      parseFloat(getComputedStyle(bar).top) || 0,
    );
    if (hold !== null) window.scrollTo({ top: hold, behavior: 'instant' });
  }, [feedMode]);
  const feedItems = feed.items;
  const feedPostCount = useMemo(
    () => feedItems.filter((item) => item.type === 'post').length,
    [feedItems],
  );

  // Warm Canvas category shards for the posts on screen — one shard per category, not one
  // request per card — so thumb URLs resolve from cache and the cover can paint without
  // Warm catalog shards + prefetch preview-tier bytes from Cloudflare's immutable cache
  // so covers paint sharp and fast (owner, 2026-11-15: quality stays; edge + browser cache).
  useEffect(() => {
    warmCanvasEntries(feedItems.map((item) => (item.type === 'post' ? item.backgroundId : null)));
  }, [feedItems]);

  /**
   * THE DISCOVERY MIX (lib/discovery/, owner's rule 2026-10-09).
   *
   * What the reader did not ask for — suggested posts, story rows from people they do not
   * follow, the Shorts strip, the people and community rails — is not placed by arithmetic any
   * more. One budget decides how much of this feed may be discovery right now and how far
   * apart it falls, from this reader's network, from what the loaded pages actually hold, from
   * how long this session has run, and from how they have been treating suggestions. Both
   * planners commit a decision per position and never revisit it, so a budget that grows while
   * someone is scrolling only shows up below them (lib/homeFeed.ts).
   */
  const mixEnabled = !isAnonymous && feedMode === 'text';
  const mix = useDiscoveryMix({
    viewerId: session?.user.id, enabled: mixEnabled, items: feedItems, generation: feed.generation,
  });
  /**
   * The rails are asked for AS SOON AS the feed has items, not after the cadence read resolves.
   * Their positions are decided once and never revisited (lib/discovery/blocks.ts), so a rail
   * whose candidates arrive after the first page is drawn can only ever land further down — and
   * waiting for two round trips instead of one meant it never made the first page at all.
   *
   * The cooldown still gates the request, because it can be answered without the server: when
   * the rail was last seen is in this device's session storage, and the only thing the cadence
   * read adds is HOW LONG the wait should be (the neutral baseline until it resolves). That
   * matters: a rail is `rec_recommend`, which is the single most expensive thing this database
   * does — 7 067 calls at 74 ms over 36 days, 28 % of all query time — so asking for one the
   * reader is not going to be shown is the one cost not worth paying for a faster first page.
   */
  // Each rail has its own cooldown. People, communities and themes may all appear in the
  // same visit when their cadence allows — gating on a single XOR focus left Shorts and
  // Search empty whenever the locked kind had nothing to show (owner 2026-12-04).
  const railsWanted = (surface: 'people' | 'communities' | 'topics' | 'places' | 'explorers') =>
    mixEnabled && mix.cooldownReady(surface);
  // From MOUNT, not from "the feed has N items": that is the very render in which the first page
  // is composed and its positions committed, so a rail asked for then could only ever land on page
  // two. Asked for at mount, it races the feed's own first paint (page + personal layer, two round
  // trips) with one. A feed too short for a rail is the planner's call, not the fetch's: no block
  // goes before the third item, and the gap does the rest.
  const suggestedPeople = usePeopleSuggestions(railsWanted('people'));
  // Phone specialists strip — ranked surface with persistent dismiss + booking proof.
  // Desktop keeps the sidebar list from /api/home/sidebar.
  const suggestedSpecialists = useSpecialistSuggestions(!isAnonymous && !!session);
  const suggestedCommunities = useCommunitySuggestions(railsWanted('communities'));
  const suggestedTopics = useGroupTopicFeed(railsWanted('topics'));
  const suggestedPlaces = usePlacesToVisitFeed(railsWanted('places'));
  // Own discovery kind — never glued to a Locais para visitar slot.
  const suggestedExplorers = useViralExplorersFeed(railsWanted('explorers'));
  // Whether followed can be told from suggested at all (hooks/useDiscoveryMix.ts): the read
  // resolved, the reader did not opt out of personalization, and their follow set fits the
  // payload's cap. Until then the feed is composed exactly as it arrives.
  const classifies = mixEnabled && mix.classifies;
  /**
   * Step 1: the inventory and the stream (lib/discovery/compose.ts). Kept separate from the
   * blocks below so the ads engine can plan against the SAME list the render walks — its rule
   * is "a card after every 6th item", and a list that still held the story rows the mix pulled
   * out would put every sponsored card against a different post than it was planned for.
   */
  const prepared = useMemo(
    () => prepareDiscoveryStream(feedItems, {
      budget: mix.budget,
      mixer: mix.mixer,
      router: mix.router,
      isFollowed: mix.isFollowed,
      isOwn: mix.isOwn,
      classifies,
    }),
    [feedItems, classifies, mix.budget, mix.isFollowed, mix.isOwn, mix.mixer, mix.router],
  );

  // Sponsored cards (HIMMIH Ads, placement FEED — see feedAds.ts). The inventory is the one
  // edge-cached copy every visitor shares; matching it to this reader happens on the device.
  const feedAds = useFeedAds({ enabled: mixEnabled, items: prepared.stream });

  // While a wanted rail is still loading, the planner must not lock page-one misses as null —
  // that used to blank people recommendations for the whole visit (laps never create new slots).
  const railsPending = (railsWanted('people') && suggestedPeople.loading)
    || (railsWanted('communities') && suggestedCommunities.loading)
    || (railsWanted('topics') && suggestedTopics.loading)
    || (railsWanted('places') && suggestedPlaces.loading)
    || (railsWanted('explorers') && suggestedExplorers.isLoading);
  // Cap how long first-page slots stay undecided. Late rails after this settle commit
  // below what was already drawn — otherwise each rail arrival inserts above the fold
  // and the column jumps (same open-thrash class as topic chat).
  const [openRailsFrozen, setOpenRailsFrozen] = useState(false);
  useEffect(() => {
    if (feed.status !== 'ready' || openRailsFrozen) return;
    if (!railsPending) {
      setOpenRailsFrozen(true);
      return;
    }
    const timer = window.setTimeout(() => setOpenRailsFrozen(true), 600);
    return () => window.clearTimeout(timer);
  }, [feed.status, railsPending, openRailsFrozen]);
  useEffect(() => {
    setOpenRailsFrozen(false);
  }, [feed.generation]);
  const railsPendingForCompose = railsPending && !openRailsFrozen;

  // Standalone / native splash stays until the first two posts are drawn AND the
  // open rails window has frozen — otherwise the splash fades onto a column that
  // is still inserting rails / painting cards (owner: wait for ≥2 processed
  // posts). Latch once so feed item identity churn cannot re-schedule hide.
  // Gate on session (not isAnonymous) so publicFeedGuard still finds
  // PublicLanding as the first anonymous early-return block.
  const bootSplashLatched = useRef(false);
  useEffect(() => {
    if (bootSplashLatched.current) return;
    if (!session) {
      bootSplashLatched.current = true;
      releaseBootSplashHold();
      return;
    }
    if (feed.status === 'loading') return;
    if (feed.status === 'error') {
      bootSplashLatched.current = true;
      releaseBootSplashHold();
      return;
    }
    if (feed.status !== 'ready') return;
    // Wait for the open rails freeze so the first paint under the splash is stable.
    if (!openRailsFrozen) return;
    if (feedPostCount >= BOOT_SPLASH_MIN_FEED_ITEMS) {
      bootSplashLatched.current = true;
      reportHomeFeedBootReady(feedPostCount);
      return;
    }
    // Ready with fewer than two posts (empty or short feed) — do not hold forever.
    bootSplashLatched.current = true;
    releaseBootSplashHold();
  }, [session, feed.status, feedPostCount, openRailsFrozen]);

  // Step 2: the blocks, and the sponsored cards, between the stream’s items.
  // On a phone the specialists list has nowhere else to live (sidebar is lg-only), so fold
  // one rail into the centre column after Shorts when the Worker answered with rows.
  const visibleItems = useMemo(
    () => withHomeSpecialistsRail(
      composeDiscoveryMix(prepared, {
        budget: mix.budget,
        planner: mix.planner,
        availablePeople: mix.cooldownReady('people') ? suggestedPeople.people.length : 0,
        availableCommunities: mix.cooldownReady('communities') ? suggestedCommunities.communities.length : 0,
        availableTopics: mix.cooldownReady('topics') ? suggestedTopics.topics.length : 0,
        availablePlaces: mix.cooldownReady('places') ? suggestedPlaces.countries.length : 0,
        // One leaderboard card when the explorers rail has people and its own cooldown allows it.
        availableExplorers: mix.cooldownReady('explorers') && suggestedExplorers.people.length > 0 ? 1 : 0,
        peoplePerRail: PEOPLE_PER_RAIL,
        communitiesPerRail: COMMUNITIES_PER_RAIL,
        topicsPerSlot: TOPICS_PER_SLOT,
        placesPerSlot: PLACES_PER_SLOT,
        explorersPerSlot: 1,
        adFor: (realCount: number) => adForFeedSlot(feedAds, realCount),
        railsPending: railsPendingForCompose,
        shortsPin: mix.shortsPin,
      }),
      { narrow: !isWide, hasSpecialists: suggestedSpecialists.specialists.length > 0 },
    ),
    // The planner is stable for the lifetime of this feed and the budget is memoised, so this
    // recomputes when the stream, the ads or the cadence actually change, not on every render.
    [prepared, feedAds, mix.budget, mix.planner, mix.shortsPin, suggestedPeople.people, suggestedCommunities.communities, suggestedTopics.topics, suggestedPlaces.countries, suggestedExplorers.people, railsPendingForCompose, isWide, suggestedSpecialists.specialists.length],
  );

  /**
   * Feed and story impressions drive fatigue control for both recommendation surfaces, and the
   * engine's 7-day record is what the discovery cadence reads. So they are counted over what the
   * feed actually DRAWS, not over what was loaded: a story row the mix is holding back for a
   * discovery slot has not been seen by anybody, and counting it would teach the budget that this
   * reader ignores stories it never showed them. (signals.ts de-duplicates.)
   */
  // Laps: when the feed has no more pages it goes on with another lap of itself (lib/feedLaps.ts)
  // instead of ending. A refreshed feed starts over from its own first lap.
  const [laps, setLaps] = useState(0);
  const extraLapsAllowed = maxExtraLaps(visibleItems.length);
  useEffect(() => { setLaps(0); }, [feed.generation]);
  const lappedItems = useMemo(() => withLaps(visibleItems, laps), [visibleItems, laps]);
  // The only end: no more pages, every lap drawn, and nothing on its way.
  const feedEnded = !feed.hasMore && !feed.isFetchingMore && feed.status === 'ready'
    && visibleItems.length > 0 && laps >= extraLapsAllowed;

  const firstItems = useMemo(() => openingItems(visibleItems), [visibleItems]);
  const firstItemIds = useMemo(() => new Set(firstItems.map(item => item.id)), [firstItems]);
  // Intervening cards receive the same opening priority. Media is anticipated inside
  // each rendered card, using its actual cover and existing visibility checks.

  const reportItemVisible = useCallback((item: any) => {
    if (isAnonymous) return;
    if (item.type === 'post') {
      recordImpressions('post', [item.id], 'home_feed');
      // Specialist Creator metrics: real post views (Worker → record_post_views_batch).
      reportPostView(item.id);
    }
    if (item.type === 'turismo_group') recordImpressions('story', (item.posts ?? []).map((story: any) => story.id), 'stories');
  }, [isAnonymous]);

  // --- External videos (the "Vídeos" tab) -----------------------------------------------
  // The community's posts that carry a video link, newest first. Its own query because it
  // is a different data shape, and it only runs while this tab is actually open.
  const {
    data: externalVideoData,
    fetchNextPage: fetchNextExternalVideoPage,
    hasNextPage: hasNextExternalVideoPage,
    isFetchingNextPage: isFetchingNextExternalVideoPage,
    isLoading: isLoadingExternalVideos,
    isError: isExternalVideoError,
  } = useInfiniteQuery({
    queryKey: ['external-video-posts'],
    initialPageParam: 0,
    queryFn: async ({ pageParam }: { pageParam: number }) => {
      const from = pageParam * EXTERNAL_VIDEO_PAGE_SIZE;
      const { data: rows, error } = await supabase
        .from('posts')
        .select('id, title, youtube_url, created_at, author_id, author:profiles!posts_author_id_fkey(full_name, avatar_url)')
        .eq('status', 'approved')
        .not('youtube_url', 'is', null)
        .order('created_at', { ascending: false })
        .range(from, from + EXTERNAL_VIDEO_PAGE_SIZE - 1);

      if (error) throw error;

      // A row whose stored link holds no external video id has nothing to show — dropped
      // here rather than rendered as an empty card. The page param still advances on the
      // RAW row count, so a page that filters down to nothing still pages on.
      const videos = (rows || [])
        .map((row: any) => ({ ...row, youtube_url: row.youtube_url || '' }))
        .filter((row: ExternalVideoPost) => !!externalVideoIdOf(row.youtube_url));

      return {
        videos: videos as ExternalVideoPost[],
        nextPage: rows?.length === EXTERNAL_VIDEO_PAGE_SIZE ? pageParam + 1 : undefined,
      };
    },
    getNextPageParam: (lastPage) => lastPage.nextPage,
    maxPages: INFINITE_QUERY_MAX_PAGES.feed,
    ...FEED_FRESHNESS,
    enabled: !isAnonymous && feedMode === 'video',
  });

  const externalVideos = useMemo(
    () => externalVideoData?.pages.flatMap((page) => page.videos) ?? [],
    [externalVideoData]
  );

  // The Short opened from the viral strip below, and the poster token that strip already
  // holds — so the viewer paints the first frame without re-minting. Rail seed + chained
  // loadPage (viral → for_you → browse) so swipe is not stuck on the carousel's local list.
  const [selectedShort, setSelectedShort] = useState<ShortFeedItem | null>(null);
  const [selectedShortToken, setSelectedShortToken] = useState<ShortPlaybackToken | undefined>();
  const [selectedShortRail, setSelectedShortRail] = useState<ShortFeedItem[]>([]);
  const shortsQueue = useShortsQueue({ selected: selectedShort, rail: selectedShortRail });

  // Whichever tab is open drives the shared scroll-triggered pagination below.
  const activeHasNextPage = feedMode === 'video' ? Boolean(hasNextExternalVideoPage) : feed.hasMore;
  const activeIsFetchingNextPage = feedMode === 'video' ? isFetchingNextExternalVideoPage : feed.isFetchingMore;
  const activeLoadMore = useCallback(() => {
    if (feedMode === 'video') {
      if (hasNextExternalVideoPage && !isFetchingNextExternalVideoPage) void fetchNextExternalVideoPage({ cancelRefetch: false });
      return;
    }
    // Pages first; once the feed has none, the next lap of it.
    if (feed.hasMore) { feed.loadMore(); return; }
    if (feed.status === 'ready' && !feed.isFetchingMore) setLaps((current) => (current < extraLapsAllowed ? current + 1 : current));
  }, [feedMode, hasNextExternalVideoPage, isFetchingNextExternalVideoPage, fetchNextExternalVideoPage, feed.loadMore, feed.hasMore, feed.status, feed.isFetchingMore, extraLapsAllowed]);
  const activeLoadMoreRef = useRef(activeLoadMore);
  activeLoadMoreRef.current = activeLoadMore;

  // The next page starts loading well before the reader reaches the end (PREFETCH_MARGIN).
  // Listener deps stay on the tab/status — rebinding on every activeLoadMore identity
  // remounted the observer after each page and chained loads on open (list thrash).
  useEffect(() => {
    const node = loaderRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) activeLoadMoreRef.current();
      },
      { rootMargin: PREFETCH_MARGIN },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [feedMode, feed.status]);

  // One quiet continue when a fetch finishes and the sentinel is still on screen —
  // without remounting the observer on every fetch flip. Skips the first ready
  // paint (the observer handles that) so laps are not double-bumped.
  const wasFetchingMoreRef = useRef(false);
  useEffect(() => {
    if (activeIsFetchingNextPage) {
      wasFetchingMoreRef.current = true;
      return;
    }
    if (!wasFetchingMoreRef.current || feed.status !== 'ready') return;
    wasFetchingMoreRef.current = false;
    const node = loaderRef.current;
    if (!node || (!activeHasNextPage && laps >= extraLapsAllowed)) return;
    const rect = node.getBoundingClientRect();
    if (rect.top < window.innerHeight + 800) activeLoadMoreRef.current();
  }, [activeIsFetchingNextPage, activeHasNextPage, feed.status, laps, extraLapsAllowed]);

  // Zero queries have fired above for this render (every hook is `enabled`-gated on the
  // session). `/` stays indexable — this view is what a crawler and a logged-out visitor
  // actually see — while the feed itself stays behind a session.
  if (isAnonymous) {
    // The join screen with city photographs (PublicLanding.tsx): static, no queries.
    return <PublicLanding />;
  }

  // ONE tree from the first frame to the last. The loading state used to be a separate early
  // return with its own copy of the layout, which made the stories gallery unmount and mount
  // again the moment the data arrived, and the feed column jump 48px (only the loaded copy had
  // the overlap margin). Now only the list's contents swap — skeleton cards for real ones, in
  // the very same container — and the gallery, the mode bar and the sidebar never move.
  const showFeedSkeleton = feed.status === 'loading';
  const showSidebarSkeleton = loadingSidebar || (isWide && sidebarData === undefined);

  return (
    <PullToRefresh onRefresh={feed.refresh}>
      {/* Destinos country peek: stories carousel behind; feed sheet overlaps with rounded top. */}
      <div
        data-static-shell={showFeedSkeleton ? 'home-feed' : undefined}
        aria-busy={showFeedSkeleton || undefined}
        className={HOME_FEED_LAYOUT.stage}
      >
      <StoriesCoverflow />
      <div className={HOME_FEED_LAYOUT.sheet}>
      {/* Sticky black bar — full radius contours; away while scrolling. */}
      <div
        ref={sheetTopRef}
        className={cn(
          HOME_FEED_LAYOUT.sheetTop,
          !modeBarVisible && 'home-feed-sheet-top--away',
        )}
      >
        <div className={HOME_FEED_LAYOUT.modeBar}>
          <AnimatePresence initial={false}>
            {isCreateMenuOpen && !isPanfiloInputOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={reduceMotion ? { duration: 0 } : motionSprings.panel}
                className="overflow-hidden"
              >
                <div className="grid grid-cols-2 gap-2 p-2 pb-0">
                  {CREATE_ACTIONS.filter((a) => a.id !== 'journey').map((a) => (
                    <button key={a.id} onClick={() => performCreate(a.id)} data-guide={a.id === 'story' ? 'feed-story' : undefined} className="ui-pill ui-pill--keep-label w-full min-w-0">
                      <a.icon size={14} className="text-accent shrink-0" />
                      <span className="truncate">{t(a.key) || a.fallback}</span>
                    </button>
                  ))}
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          <div className={HOME_FEED_LAYOUT.modeBarRow}>
            <button
              onClick={() => { setFeedMode('text'); setIsCreateMenuOpen(false); }}
              aria-pressed={feedMode === 'text'}
              className={cn("ui-pill ui-pill--liquid flex-1", feedMode === 'text' && "ui-pill--primary")}
            >
              <FileText size={14} className="shrink-0" />
              <span className="ui-pill-label">{t('feedTabText') || 'Texto'}</span>
            </button>

            <Link to="/search" title={t('search') || 'Pesquisar'} className="ui-control ui-control--liquid">
              <Search size={15} />
            </Link>
            <Link to="/messages" title={t('messages') || 'Mensagens'} className="relative ui-control ui-control--liquid">
              <MessageSquare size={15} className={cn(hasNewMessages && "text-accent")} />
              <UnreadBadge count={unreadMessagesCount} showDot={hasNewMessages} />
            </Link>

            <button
              onClick={() => setIsCreateMenuOpen((open) => !open)}
              data-guide="feed-create"
              aria-label={t('createMenuBtn') || 'Criar'}
              aria-expanded={isCreateMenuOpen}
              className={cn("ui-control ui-control--liquid", isCreateMenuOpen && "ui-control--primary")}
            >
              <motion.span
                animate={{ rotate: isCreateMenuOpen ? 45 : 0 }}
                transition={reduceMotion ? { duration: 0 } : motionSprings.control}
                className="flex"
              >
                <Plus size={22} strokeWidth={4.5} aria-hidden="true" />
              </motion.span>
            </button>

            <Link to="/notifications" title={t('notifications') || 'Notificações'} className="relative ui-control ui-control--liquid">
              <Bell size={15} className={cn(hasNewNotifications && "fill-foreground")} />
              <UnreadBadge count={unreadNotificationsCount} showDot={hasNewNotifications} />
            </Link>
            <Link to="/profile" title={t('profile') || 'Perfil'} className="ui-control ui-control--liquid overflow-hidden">
              <Avatar src={profile?.avatar_url} userId={session?.user?.id} className="w-full h-full" />
            </Link>

            <button
              onClick={() => { setFeedMode('video'); setIsCreateMenuOpen(false); }}
              aria-pressed={feedMode === 'video'}
              className={cn("ui-pill ui-pill--liquid flex-1", feedMode === 'video' && "ui-pill--primary")}
            >
              <MonitorPlay size={14} className="shrink-0" />
              <span className="ui-pill-label">{t('feedTabVideos') || 'Vídeos'}</span>
            </button>
          </div>

          <AnimatePresence initial={false}>
            {isCreateMenuOpen && (
              <motion.div
                initial={{ height: 0, opacity: 0 }}
                animate={{ height: 'auto', opacity: 1 }}
                exit={{ height: 0, opacity: 0 }}
                transition={reduceMotion ? { duration: 0 } : motionSprings.panel}
                className="overflow-hidden"
              >
                <PanfiloStartBox open={isPanfiloInputOpen} onOpenChange={setIsPanfiloInputOpen} onLaunch={() => setIsCreateMenuOpen(false)} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>

      <div className={HOME_FEED_LAYOUT.page}>
      <div className={HOME_FEED_LAYOUT.grid}>

        {/* Left Column: posts under the sheet-top mode bar. */}
        <div className={HOME_FEED_LAYOUT.column}>
          <div ref={columnInner} className={HOME_FEED_LAYOUT.columnInner}>
            {/* Upload progress below the mode bar, with a gap — never glued to the
                + / messages / notifications card (owner 2026-11-30). */}
            <PublishBar placement="home" />

            {/* "Novas publicações". A zero-height sticky strip just under the mode bar: the pill
                floats over the feed and takes no room in it, so it can appear and go without
                moving a single card. Tapping it is the only way a newer top of the feed
                replaces what a reader further down is reading (lib/homeFeed.ts, rule 3). */}
            {feedMode === 'text' && (
              <div
                className={cn(
                  "sticky z-20 h-0 flex justify-center",
                  // Same offsets as the mode bar: phone under safe-area only, desktop under Navbar.
                  "top-[calc(4.25rem+env(safe-area-inset-top))]",
                  "md:top-[calc(2rem+4.25rem+env(safe-area-inset-top))]",
                )}
              >
                <AnimatePresence>
                  {feed.newPostsAvailable && (
                    <motion.button
                      type="button"
                      initial={reduceMotion ? false : { opacity: 0, y: -8 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: reduceMotion ? 0 : -8 }}
                      transition={reduceMotion ? { duration: 0 } : motionSprings.control}
                      onClick={feed.showNewPosts}
                      className="ui-pill ui-pill--primary ui-pill--keep-label absolute top-0"
                    >
                      <ArrowUp size={14} strokeWidth={2.8} className="shrink-0" />
                      {t('feedNewPosts') || 'Novas publicações'}
                    </motion.button>
                  )}
                </AnimatePresence>
              </div>
            )}

            {/* Transparent backdrop: any tap outside the (now taller) card closes the menu. A
                sibling of the card rather than a child of it, and below its z-20. */}
            <AnimatePresence>
              {isCreateMenuOpen && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: reduceMotion ? 0 : motionDurations.fast }}
                  onClick={() => setIsCreateMenuOpen(false)}
                  // A tap-catcher, not a modal: hidden from assistive tech, and so it never locks
                  // the page under the stuck bar (index.css's lock skips aria-hidden layers).
                  aria-hidden="true"
                  className="fixed inset-0 z-[15]"
                />
              )}
            </AnimatePresence>

            {feedMode === 'video' ? (
              /* The Vídeos tab lists the community's external videos. */
              <div className="lg:max-w-[480px] lg:mx-auto">
              <ExternalVideoGrid
                videos={externalVideos}
                loading={isLoadingExternalVideos}
                isError={isExternalVideoError}
                errorMessage={t('errorLoadingVideos') || 'Não foi possível carregar os vídeos.'}
                emptyMessage={t('noVideoPosts') || 'Ainda não há vídeos publicados.'}
                anonymousLabel={t('anonymous') || 'Anónimo'}
                videoLabel={t('video') || 'Vídeo'}
              />
              </div>
            ) : (
            <div className={HOME_FEED_LAYOUT.list}>
              {/* Mobile cards reach the page edges; desktop keeps the centered 480px column. */}
              <div className={HOME_FEED_LAYOUT.listInner}>
                {showFeedSkeleton ? (
                  <FeedListSkeleton />
                ) : feed.status === 'error' || (feed.status === 'ready' && lappedItems.length === 0 && !feed.isFetchingMore) ? (
                  <div role="alert" className="ui-card ui-card--padded flex flex-col items-center gap-3 text-center">
                    <AlertCircle size={22} className="text-error" />
                    <p className="text-sm font-semibold text-error">
                      {t('feedLoadError') || 'Não foi possível carregar o feed.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => { void feed.refresh(); }}
                      className="ui-pill ui-pill--keep-label"
                    >
                      <RotateCw size={14} className="shrink-0" />
                      {t('retry') || 'Tentar novamente'}
                    </button>
                  </div>
                ) : lappedItems.map(({ item, lap }) => {
                  const priority = lap === 0 && firstItemIds.has(item.id);
                  const content = (() => {
                  // Match each type explicitly. A catch-all `else` here is what made a
                  // stale cached item render as the wrong card entirely — an unknown
                  // shape must render nothing, never fall through to another card.
                  if (item.type === 'post') {
                    // A poll post gets its own compact preview in the feed — question + vote
                    // count, click-through to the permalink — rather than the full voting UI.
                    if (item.poll) {
                      return (
                        <PollFeedCard priority={priority} key={item.id} post={item} session={session} className="mb-0" />
                      );
                    }
                    return (
                      <PostCard
                        key={item.id}
                        post={item}
                        session={session}
                        className="mb-0"
                        priority={priority}
                        // Said out loud, the way the model requires: a post from someone this
                        // reader does not follow is a suggestion, and the card's menu already
                        // carries the "não me interessa" that teaches the budget otherwise.
                        suggested={classifies && !mix.isFollowed(item)}
                      />
                    );
                  }
                  if (item.type === 'community_suggestions') {
                    return (
                      <Reveal immediate={priority} key={item.id} className="mb-0 empty:hidden">
                        <CommunitySuggestions priority={priority}
                          feedStyle="card"
                          communities={suggestedCommunities.communities.slice(item.slot * COMMUNITIES_PER_RAIL, (item.slot + 1) * COMMUNITIES_PER_RAIL)}
                          onDismiss={suggestedCommunities.dismiss}
                          onJoin={suggestedCommunities.join}
                          busy={suggestedCommunities.busy}
                          dismissingId={suggestedCommunities.dismissingId}
                          joiningId={suggestedCommunities.joiningId}
                          viewerId={session?.user.id}
                        />
                      </Reveal>
                    );
                  }
                  if (item.type === 'group_topic') {
                    const topic = suggestedTopics.topics[item.slot * TOPICS_PER_SLOT];
                    if (!topic) return null;
                    return (
                      <Reveal immediate={priority} key={item.id} className="mb-0 w-full min-w-0 empty:hidden">
                        <div className={GROUP_TOPIC_DISCOVERY_GUTTER}>
                          <GroupTopicFeedCard
                            priority={priority}
                            topic={topic}
                            viewerId={session?.user.id}
                            className="mb-0"
                          />
                        </div>
                      </Reveal>
                    );
                  }
                  if (item.type === 'viral_explorers') {
                    if (suggestedExplorers.people.length === 0) return null;
                    return (
                      <Reveal immediate={priority} key={item.id} className="mb-0 w-full min-w-0 empty:hidden">
                        <div className={GROUP_TOPIC_DISCOVERY_GUTTER}>
                          <ViralExplorersFeedCard
                            priority={priority}
                            people={suggestedExplorers.people}
                            viewerId={session?.user.id}
                            className="mb-0"
                          />
                        </div>
                      </Reveal>
                    );
                  }
                  if (item.type === 'places_to_visit') {
                    // One "Para si" photo rail per wave — first places slot draws every
                    // country; later slots stay empty so the carousel is not repeated.
                    if (item.slot !== 0) return null;
                    if (suggestedPlaces.countries.length === 0) return null;
                    return (
                      <Reveal immediate={priority} key={item.id} className="mb-0 w-full min-w-0 empty:hidden">
                        <div className={GROUP_TOPIC_DISCOVERY_GUTTER}>
                          <PlacesToVisitFeedCard
                            priority={priority}
                            countries={suggestedPlaces.countries}
                            viewerId={session?.user.id}
                            className="mb-0"
                          />
                        </div>
                      </Reveal>
                    );
                  }
                  if (item.type === 'people_suggestions') {
                    return (
                      <Reveal immediate={priority} key={item.id} className="mb-0 empty:hidden">
                        <PeopleSuggestions priority={priority}
                          feedStyle="card"
                          people={suggestedPeople.people.slice(item.slot * PEOPLE_PER_RAIL, (item.slot + 1) * PEOPLE_PER_RAIL)}
                          onDismiss={suggestedPeople.dismiss}
                          dismissingId={suggestedPeople.dismissingId}
                          viewerId={session?.user.id}
                        />
                      </Reveal>
                    );
                  }
                  if (item.type === 'specialists_suggestions') {
                    return (
                      <Reveal immediate={priority} key={item.id} className="mb-0 empty:hidden">
                        <SpecialistsSuggestions
                          priority={priority}
                          specialists={suggestedSpecialists.specialists}
                          onDismiss={suggestedSpecialists.dismiss}
                          dismissingId={suggestedSpecialists.dismissingId}
                        />
                      </Reveal>
                    );
                  }
                  if (item.type === 'viral_shorts') {
                    // Never `empty:hidden` here — that collapsed the strip when ViralShortsRow
                    // briefly returned null after paint (BUG A). Freeze keeps posters once shown.
                    return (
                      <Reveal immediate={priority} key={item.id} className="mb-0">
                        <ViralShortsRow priority={priority}
                          className="mb-0"
                          enabled={!isAnonymous}
                          generation={feed.generation}
                          onSelect={(short, token, rail) => {
                            setSelectedShortToken(token);
                            setSelectedShortRail(rail);
                            setSelectedShort(short);
                          }}
                        />
                      </Reveal>
                    );
                  }
                  if (item.type === 'turismo_group' && item.posts?.length > 0) {
                    // Re-filtered at render, not only at fetch: this item can come from a
                    // persisted snapshot written before the tab was closed, and the stories
                    // inside it may have expired in the meantime.
                    const activeGroupPosts = filterActiveStories<any>(item.posts);
                    if (activeGroupPosts.length === 0) return null;
                    return (
                      <Reveal immediate={priority} key={item.id} className="mb-0">
                        <TurismoFeedCard priority={priority} posts={activeGroupPosts} session={session} className="mb-0" />
                      </Reveal>
                    );
                  }
                  if (item.type === 'event_group' && item.events?.length > 0) {
                    return (
                      <EventFeedCard priority={priority} key={item.id} events={item.events} session={session} className="mb-0" />
                    );
                  }
                  if (item.type === 'help_request_group' && item.requests?.length > 0) {
                    return (
                      <CommunityHelpFeedCard priority={priority} key={item.id} requests={item.requests} className="mb-0" />
                    );
                  }
                  if (item.type === 'ad') {
                    return (
                      <AdFeedCard priority={priority} key={item.id} ad={item.ad} session={session} className="mb-0" />
                    );
                  }
                  return null;
                  })();
                  if (!content) return null;
                  // A repeated lap is not a new view: only the feed itself counts impressions.
                  // Retain ads + the Shorts strip: ViewportFeedItem otherwise unmounts
                  // off-screen children and would wipe ViralShortsRow's freeze (BUG A).
                  return <ViewportFeedItem key={lapKey(`${item.type}:${item.id}`, lap)} initial={priority}
                    retain={item.type === 'ad' || item.type === 'viral_shorts'}
                    onVisible={() => { if (lap === 0) reportItemVisible(item); }}>{content}</ViewportFeedItem>;
                })}
              </div>
            </div>
            )}

            {feedMode === 'text' && <FeedToTopButton />}

            {/* Infinite scroll. Shared by both tabs — `active*` resolves to whichever is on
                screen. While a page is on its way, one post-card skeleton stands where its
                first card will be. */}
            <div ref={loaderRef} className="py-8 flex justify-center w-full">
              {activeIsFetchingNextPage && (
                <div className="-mx-1 min-w-0 flex-1 space-y-4 sm:mx-0 lg:max-w-[480px] lg:mx-auto">
                  <PostSkeleton />
                </div>
              )}
              {feedMode === 'text' && feedEnded && (
                <div className="flex flex-col items-center gap-3 text-center">
                  <p className="text-muted-foreground text-sm">{t('noMorePosts') || 'Você chegou ao fim do feed.'}</p>
                  <button
                    type="button"
                    onClick={() => { window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' }); void feed.refresh(); }}
                    className="ui-pill ui-pill--keep-label"
                  >
                    <ArrowUp size={14} className="shrink-0" />
                    {t('feedBackToTop') || 'Voltar ao início'}
                  </button>
                </div>
              )}
              {feedMode === 'video' && !activeHasNextPage && !activeIsFetchingNextPage && externalVideos.length > 0 && (
                <p className="text-muted-foreground text-sm">{t('noMorePosts') || 'Você chegou ao fim do feed.'}</p>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: News, Jobs, Accommodations, Blog Articles & Specialists.
            The negative margin lifts it over the full-bleed stories gallery above. It is
            exactly the gallery's own height (StoriesStripFrame: sm:h-[172px], and this column
            only renders at lg), which lands
            the first card at the wrapper's own py-4 — so `top-4` below matches its resting
            position and the column does not jump when it starts sticking. Keep the three in
            step. `self-start` keeps it from stretching, which is what `sticky` needs.

            It also scrolls on its own: capped to the viewport and `overflow-y-auto`, so a rail
            taller than the screen is reachable. `overscroll-contain` keeps that scroll from
            chaining to the page. */}
        <div className={HOME_FEED_LAYOUT.rail}>

          {/* 1. PLANTÃO DE NOTÍCIAS (News Section) */}
          <div>
            <div className="flex items-start justify-between gap-3">
              <UiSectionLabel>{t('breakingNews')}</UiSectionLabel>
              <Link to="/blog" className="shrink-0 self-center flex items-center gap-0.5 text-sm font-semibold text-accent hover:underline">
                {t('viewAllFem')} <ChevronRight size={10} />
              </Link>
            </div>
            <div className={HOME_FEED_LAYOUT.railCard}>
              {showSidebarSkeleton ? (
                <RailRowsSkeleton variant="media" />
              ) : sidebarNews.length === 0 ? (
                <p className="text-sm text-muted-foreground font-semibold">{t('noNewsAvailable')}</p>
              ) : (
                <div className="divide-y divide-border/50">
                  {sidebarNews.map((news: any) => (
                    <div
                      key={news.id}
                      // Opens a preview in place rather than navigating away. Deciding whether
                      // a headline is worth reading should not cost the reader their position
                      // in the feed; the modal's "Ler notícia" button is what leaves.
                      onClick={() => setPreviewNews(news)}
                      role="button"
                      tabIndex={0}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setPreviewNews(news);
                        }
                      }}
                      className="group cursor-pointer py-3 first:pt-0 last:pb-0 focus-visible:outline-none flex gap-3"
                    >
                      {news.cover_image && (
                        <div className="w-14 h-14 rounded-sm overflow-hidden shrink-0 bg-surface-2 border border-border/50">
                          <img src={mediaSrc(news.cover_image)} alt={news.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" referrerPolicy="no-referrer" loading="lazy" decoding="async" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className={cn(
                              "ui-chip ui-chip--sm",
                              news.urgency === 'alta' ? "ui-chip--accent" : undefined
                            )}>
                              {news.urgency === 'alta' ? t('urgent') : 'Notícia'}
                            </span>
                            <span className="text-xs font-semibold text-muted-foreground">{news.category}</span>
                          </div>
                          <p className="ui-row-title line-clamp-2">{news.title}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 2. OPORTUNIDADES DE TRABALHO (Jobs Section) */}
          <div>
            <div className="flex items-start justify-between gap-3">
              <UiSectionLabel>{t('recentJobs')}</UiSectionLabel>
              <Link to="/jobs" className="shrink-0 self-center flex items-center gap-0.5 text-sm font-semibold text-accent hover:underline">
                {t('viewAllPlural')} <ChevronRight size={10} />
              </Link>
            </div>
            <div className={HOME_FEED_LAYOUT.railCard}>
              {showSidebarSkeleton ? (
                <RailRowsSkeleton variant="text" />
              ) : sidebarJobs.length === 0 ? (
                <p className="text-sm text-muted-foreground font-semibold">{t('noRecentVacancies')}</p>
              ) : (
                <div className="divide-y divide-border/50">
                  {sidebarJobs.map((job) => (
                    <div
                      key={job.id}
                      onClick={() => navigate(`/jobs/${job.id}`)}
                      className="group cursor-pointer py-3 first:pt-0 last:pb-0 flex flex-col justify-between"
                    >
                      <div>
                        <p className="ui-row-title line-clamp-1">{job.title}</p>
                        <p className="text-xs text-muted-foreground font-bold mt-0.5 flex items-center gap-1">
                          <MapPin size={10} /> {job.city || job.country_code}
                        </p>
                      </div>
                      <div className="mt-2.5 pt-2 border-t border-border/30 flex items-center justify-between text-xs text-muted-foreground">
                        <span className="font-bold truncate max-w-[120px]">
                          {job.organization.name}
                        </span>
                        <span className="ui-chip ui-chip--sm ui-chip--accent">
                          {t('applyBtn')}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 3. ALOJAMENTOS EM DESTAQUE (Accommodations Section) */}
          <div>
            <div className="flex items-start justify-between gap-3">
              <UiSectionLabel>{t('recommendedAccommodations')}</UiSectionLabel>
              <Link to="/accommodations" className="shrink-0 self-center flex items-center gap-0.5 text-sm font-semibold text-accent hover:underline">
                {t('viewAllPlural')} <ChevronRight size={10} />
              </Link>
            </div>
            <div className={HOME_FEED_LAYOUT.railCard}>
              {showSidebarSkeleton ? (
                <RailRowsSkeleton variant="media" />
              ) : sidebarAccommodations.length === 0 ? (
                <p className="text-sm text-muted-foreground font-semibold">{t('noAccommodationsAvailable')}</p>
              ) : (
                <div className="divide-y divide-border/50">
                  {sidebarAccommodations.map((acc) => (
                    <div
                      key={acc.id}
                      onClick={() => navigate(`/accommodations/${acc.id}`)}
                      className="group cursor-pointer py-3 first:pt-0 last:pb-0 flex gap-3"
                    >
                      {acc.images && acc.images[0] && (
                        <div className="w-14 h-14 rounded-sm overflow-hidden shrink-0 bg-surface-2 border border-border/50">
                          <img src={mediaSrc(acc.images[0])} alt={acc.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" referrerPolicy="no-referrer" loading="lazy" decoding="async" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 flex flex-col justify-between">
                        <div>
                          <p className="ui-row-title line-clamp-1">{acc.title}</p>
                          <p className="text-xs text-muted-foreground font-bold flex items-center gap-1 mt-0.5">
                            <MapPin size={10} /> {acc.location_city}, {acc.location_country}
                          </p>
                        </div>
                        <div className="flex items-center justify-between mt-1 text-sm font-semibold text-accent">
                          <span>{acc.price} {acc.currency || 'USD'}</span>
                          <span className="ui-chip ui-chip--sm">
                            {acc.property_type}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 4. ARTIGOS DO BLOG (Blog Section) */}
          <div>
            <div className="flex items-start justify-between gap-3">
              <UiSectionLabel>{t('blogArticles')}</UiSectionLabel>
              <Link to="/blog" className="shrink-0 self-center flex items-center gap-0.5 text-sm font-semibold text-accent hover:underline">
                {t('viewAllPlural')} <ChevronRight size={10} />
              </Link>
            </div>
            <div className={HOME_FEED_LAYOUT.railCard}>
              {showSidebarSkeleton ? (
                <RailRowsSkeleton variant="media" />
              ) : sidebarArticles.length === 0 ? (
                <p className="text-sm text-muted-foreground font-semibold">{t('noArticlesAvailable')}</p>
              ) : (
                <div className="divide-y divide-border/50">
                  {sidebarArticles.map((article: any) => (
                    <div
                      key={article.id}
                      onClick={() => navigate(`/blog/${encodeURIComponent(article.slug)}`)}
                      className="group cursor-pointer py-3 first:pt-0 last:pb-0 flex gap-3"
                    >
                      {article.cover_image && (
                        <div className="w-14 h-14 rounded-sm overflow-hidden shrink-0 bg-surface-2 border border-border/50">
                          <img src={mediaSrc(article.cover_image)} alt={article.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" referrerPolicy="no-referrer" loading="lazy" decoding="async" />
                        </div>
                      )}
                      <div className="min-w-0 flex-1 flex flex-col justify-between">
                        <div>
                          <div className="flex items-center gap-1.5 mb-1">
                            <span className="ui-chip ui-chip--sm ui-chip--accent">{article.category}</span>
                            <span className="text-xs font-semibold text-muted-foreground">{article.read_time} min</span>
                          </div>
                          <p className="ui-row-title line-clamp-2">{article.title}</p>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* 5. ESPECIALISTAS RECOMENDADOS (Specialists Section) */}
          <div>
            <div className="flex items-start justify-between gap-3">
              <UiSectionLabel>{t('recommendedSpecialists')}</UiSectionLabel>
              <Link to="/specialists" className="shrink-0 self-center flex items-center gap-0.5 text-sm font-semibold text-accent hover:underline">
                {t('viewAllPlural')} <ChevronRight size={10} />
              </Link>
            </div>
            <div className={HOME_FEED_LAYOUT.railCard}>
              {showSidebarSkeleton ? (
                <RailRowsSkeleton variant="person" />
              ) : sidebarSpecialists.length === 0 ? (
                <p className="text-sm text-muted-foreground font-semibold">{t('noSpecialistsAvailable')}</p>
              ) : (
                <div className="divide-y divide-border/50">
                  {sidebarSpecialists.map((spec) => (
                    <div
                      key={spec.id}
                      onClick={() => navigate(`/profile/${spec.owner_id}`)}
                      className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0 cursor-pointer group"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <div className="w-9 h-9 rounded-full overflow-hidden shrink-0 border border-border/50 bg-surface-2">
                          <Avatar src={spec.logo_url} className="w-full h-full" />
                        </div>
                        <div className="min-w-0">
                          <p className="ui-row-title truncate flex items-center gap-1.5">
                            {spec.business_name}
                            {spec.is_verified && <VerifiedBadge size={15} label={t('verified') || 'Verificado'} />}
                          </p>
                          <p className="text-xs text-muted-foreground truncate font-bold mt-0.5">
                            {spec.categories?.[0] ? translateValue(spec.categories[0]) : 'Especialista'}
                          </p>
                        </div>
                      </div>
                      <ChevronRight size={14} className="text-muted-foreground group-hover:text-foreground transition-colors shrink-0" />
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

        </div>

      </div>
      </div>
      </div>
      </div>

      <StoryComposer open={isComposingStory} onClose={() => setIsComposingStory(false)} />

      {selectedShort && (
        // No fallback: the modal paints its own full-screen black surface, and a spinner
        // behind it would flash the feed for one frame on a chunk that is already cached
        // after the first open.
        <Suspense fallback={null}>
        <ShortViewerModal
          shortId={selectedShort.id}
          // Not "for_you": the viral strip is its own ranking, so bucketing its views with the
          // ranked feed's would distort that feed's own numbers. `direct` is the surface for
          // "the viewer picked this exact Short". The DB CHECK allows only four values.
          // Continuation still chains viral → for_you → browse so swipe is not stuck on the rail.
          surface="direct"
          loadPage={shortsQueue.loadPage}
          recycleWhenEmpty={shortsQueue.recycleWhenEmpty}
          resetKey={`feed-viral-${selectedShort.id}`}
          initialShort={selectedShort}
          initialItems={shortsQueue.initialItems}
          initialToken={selectedShortToken}
          emptyMessage={t('noShortsYet') || 'Ainda não há Shorts para mostrar.'}
          onClose={() => {
            setSelectedShort(null);
            setSelectedShortRail([]);
          }}
        />
        </Suspense>
      )}

      {/* Home news preview. Portals to document.body, so it is unaffected by the sidebar's own
          sticky/overflow context. Navigation stays here rather than in the modal. */}
      <NewsPreviewModal
        news={previewNews}
        onClose={() => setPreviewNews(null)}
        onRead={(news) => {
          setPreviewNews(null);
          navigate(`/blog/${encodeURIComponent(news.slug)}`);
        }}
      />
    </PullToRefresh>
  );
}
