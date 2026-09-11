import React, { useState, useEffect, useRef, useMemo, useCallback, lazy, Suspense } from 'react';
import { Heart, MessageCircle, Share2, Bookmark, CheckCircle2, Check, Image as ImageIcon, Send, User, Volume2, VolumeX, X, Loader2, Video, Clapperboard, MapPin, Smile, ShoppingBag, Briefcase, Globe, Calendar, Rss, ArrowRight, Shield, Star, Plus, Bed, Home, ChevronRight, FileText, Search, MessageSquare, Bell } from 'lucide-react';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { Session } from '@supabase/supabase-js';
import { useNavigate, Link } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { useBooking } from '../lib/BookingContext';
import { useHeaderScrollVisibility } from '../hooks/useHeaderScrollVisibility';
import { PostCard, PostProps } from './PostCard';
import { Stories } from './Stories';
import { StoryComposer } from './StoryComposer';
import { CreatePostModal } from './CreatePostModal';
import { TurismoFeedCard } from './TurismoFeedCard';
import { TurismoJourneyFeedCard } from './TurismoJourneyFeedCard';
import { EventFeedCard } from './EventFeedCard';
import { CommunityHelpFeedCard } from './CommunityHelpFeedCard';
import { PollFeedCard } from './PollFeedCard';
import { AdFeedCard } from './AdFeedCard';
import { adForFeedSlot, useFeedAds } from '../lib/feedAds';
import { mapSlideRows, POST_SLIDES_SELECT } from '../lib/postSlides';
import { mapPollRow, POLL_SELECT } from '../lib/pollDraft';
import {
  FEED_QUERY_KEY,
  FEED_FRESHNESS,
  INITIAL_FEED_PAGE_PARAM,
  normalizeFeedPageParam,
  type FeedPageParam,
} from '../lib/feedQuery';
import { INFINITE_QUERY_MAX_PAGES } from '../lib/queryPolicy';
import { WORKER_READ_ROUTES_ENABLED } from '../lib/workerReadRoutes';
import { publicContentQueryOptions, sensitiveQueryOptions } from '../lib/queryOptions';
import { queryKeys } from '../lib/queryKeys';
import { fetchFeedSessionPage, fetchRecConfig, fetchRecommendedOrder, openFeedSession } from '../lib/recommendations/client';
import { fetchBlockedAmong } from '../lib/recommendations/blocking';
import { recordImpressions } from '../lib/recommendations/signals';
import { mergeFeedInteractions } from '../lib/feedInteractionMutations';
import { filterActiveStories } from '../lib/storyExpiry';
import { formatDistanceToNow } from 'date-fns';
import { ptBR } from 'date-fns/locale';
import { PostSkeleton, Skeleton } from './ui/Skeleton';
import { Avatar } from './Avatar';
import { ShortsGrid } from './shorts/ShortsGrid';
// Lazy on purpose: Feed sits in the entry chunk, and pulling the player (ShortsFeed ->
// ShortCard -> playback) in eagerly put ~25KB of video code into every Home load for
// something only a tile tap needs. Measured: entry 609.86KB -> 635.36KB eager.
const ShortViewerModal = lazy(() => import('./shorts/ShortViewerModal'));
import type { ShortFeedItem, ShortPlaybackToken } from '../lib/shortsClient';
import { fetchBrowseFeed, fetchPlaybackTokens, fetchViralShorts, isPlaybackTokenUsable } from '../lib/shortsClient';
import { ViralShortsRow } from './shorts/ViralShortsRow';
import { SHORTS_PLAYBACK } from '../lib/shortsConfig';

import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useFooterSwipeTabs } from '../hooks/useFooterSwipeTabs';
import { useUnreadCounts } from '../hooks/useUnreadCounts';
import { useRouteUiState } from '../hooks/useRouteUiState';
import { AnimatePresence, motion } from 'motion/react';
import { NewsPreviewModal, type NewsPreviewItem } from './NewsPreviewModal';

type FeedMode = 'text' | 'video';

// Ordem das abas para o gesto de deslizar sobre o rodapé — a mesma da barra de
// modos abaixo, para que "deslizar para a esquerda" siga o que se vê no ecrã.
const FEED_MODES = ['text', 'video'] as const;
const isFeedMode = (value: unknown): value is FeedMode => value === 'text' || value === 'video';

// Keep the home feed independent from BlogPage. Importing the page's complete
// article catalogue here used to pull the entire blog route into the first
// download and defeated route-level code splitting.
// There are deliberately NO hardcoded fallback rows for the news and article rails.
//
// The two that used to live here ("Atualizacoes importantes para a comunidade migrante"
// and a Canada jobs piece) were invented, and they were appended even when real posts
// existed — so a fabricated headline sat alongside genuine ones, linking to a slug that
// resolves to nothing. On a platform whose readers act on immigration information, an
// empty rail is the honest outcome and a made-up one is not.

/**
 * Placeholder sidebar content, shown when the Worker route returns nothing for
 * a section (empty table, or a request that failed and degraded to null).
 *
 * Hoisted to module scope from inside the old fetch effect: they are static
 * demo rows, and rebuilding them on every fetch produced a new array identity
 * each time, which defeated memoisation downstream. `created_at` on the jobs
 * is now fixed at module load rather than per fetch — it is a display date on
 * hardcoded placeholder content, and a stable value is if anything the more
 * correct behaviour.
 */
const SIDEBAR_JOBS_FALLBACK = [
  {
    id: 'job-default-1',
    title: 'Consultor de Imigração Júnior',
    location: 'Lisboa, Portugal',
    country: 'Portugal',
    description: 'Auxílio em processos de solicitação de visto e residência para cidadãos estrangeiros.',
    created_at: new Date().toISOString(),
    author: { full_name: 'HIMMIH Team' },
  },
  {
    id: 'job-default-2',
    title: 'Analista de Relocação',
    location: 'Porto, Portugal',
    country: 'Portugal',
    description: 'Auxílio em integração de novos residentes, busca de moradia e serviços locais.',
    created_at: new Date().toISOString(),
    author: { full_name: 'EDX Group' },
  },
];

const SIDEBAR_ACCOMMODATIONS_FALLBACK = [
  {
    id: 'acc-default-1',
    title: 'Estúdio Moderno no Centro de Lisboa',
    price: 850,
    currency: 'EUR',
    location_city: 'Lisboa',
    location_country: 'Portugal',
    property_type: 'Estúdio',
    rooms: 1,
    bathrooms: 1,
    images: ['https://images.unsplash.com/photo-1522708323590-d24dbb6b0267?q=80&w=600'],
    expenses_included: true,
  },
  {
    id: 'acc-default-2',
    title: 'Quarto em Apartamento Compartilhado - Porto',
    price: 450,
    currency: 'EUR',
    location_city: 'Porto',
    location_country: 'Portugal',
    property_type: 'Quarto',
    rooms: 3,
    bathrooms: 2,
    images: ['https://images.unsplash.com/photo-1598928506311-c55ded91a20c?q=80&w=600'],
    expenses_included: false,
  },
];

const SIDEBAR_SPECIALISTS_FALLBACK = [
  {
    id: 'spec-default-1',
    business_name: 'Dra. Sandra Ramos',
    categories: ['Vistos'],
    logo_url: '',
    location: 'Lisboa, Portugal',
    is_verified: true,
  },
  {
    id: 'spec-default-2',
    business_name: 'Global Relocation Services',
    categories: ['Relocação'],
    logo_url: '',
    location: 'Porto, Portugal',
    is_verified: true,
  },
];

// How many Shorts the video tab's grid fetches per page. Larger than the vertical
// player's own page size (SHORTS_PLAYBACK.feedPageSize) because a 3-column grid needs
// several rows' worth of items to be worth a round trip.
const SHORTS_GRID_PAGE_SIZE = 24;

export function Feed() {
  const { session, profile } = useAuth();
  // Search/Messages/Notifications/Avatar used to live in the site header
  // (Navbar) on Home; they now live in the mode bar below instead, so this
  // is the one place that needs the unread badges.
  const { hasNewMessages, hasNewNotifications } = useUnreadCounts();
  // Drives the mode bar's sticky offset below: flush with the header (top-8)
  // while it's showing, flush with the literal screen edge (top-0) once it hides
  // on mobile scroll-down — reclaiming its 32px instead of leaving it blank.
  const isHeaderVisible = useHeaderScrollVisibility();
  const { t } = useLanguage();
  const loaderRef = useRef<HTMLDivElement>(null);
  const queryClient = useQueryClient();
  const { translateValue } = useLanguage();

  // Dev-only Home timing: mount is the proxy for "feed request start", since the main query
  // below now fires essentially at mount (nothing upstream gates it on profile/worker any
  // more — see AuthContext's sessionLoading). Logs nothing sensitive, no-ops in production.
  const mountedAtRef = useRef(performance.now());
  const loggedFirstFeedDataRef = useRef(false);
  /**
   * The open Home Feed session, if this viewer is in the rollout. A ref, not query state:
   * it must reset on an actual remount/reload (matching "a refresh should establish a new
   * session") and must NOT be part of the persisted TanStack Query cache — a sessionId
   * surviving in localStorage across a 2-hour TTL would just mean paging against an
   * expired session, which rec_feed_session_page already answers safely with an empty
   * page, but there is no reason to court that when a ref sidesteps it for free. It also
   * must not be re-derived every render, so a plain useState with its own re-render would
   * be the wrong tool even before the persistence question.
   */
  const feedSessionRef = useRef<{ id: string } | null>(null);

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
  // action above, a post action below — instead of jumping straight to the
  // story composer the way it used to.
  const [isCreateMenuOpen, setIsCreateMenuOpen] = useState(false);
  const [showCreatePost, setShowCreatePost] = useState(false);
  const navigate = useNavigate();

  // Deslizar para o lado SOBRE o rodapé troca de aba, sem ter de chegar à barra
  // de modos lá em cima. Lista circular: com duas abas o gesto é um alternador,
  // por isso nenhum deslize fica sem resposta. O topo é reposto porque o
  // conteúdo das duas abas não tem nada a ver um com o outro — manter o scroll
  // deixaria a nova aba a abrir a meio (ou depois do fim) da lista.
  // Só corre com sessão: a vista anónima não tem abas nenhumas.
  useFooterSwipeTabs(FEED_MODES, feedMode, (mode) => {
    setFeedMode(mode);
    setIsCreateMenuOpen(false);
    window.scrollTo({ top: 0 });
  }, { enabled: !!session });

  // `/` stays in the public route allowlist for SEO — but the Feed it renders is the main
  // social product, which must not be reachable by an anonymous visitor. Every data-fetching
  // effect and query below is gated on `session` for that reason; below the hooks, an
  // anonymous render returns a static landing view instead of the feed, firing zero queries.
  const isAnonymous = !session;

  /**
   * Per-viewer resolved config — currently read for exactly one field,
   * `homeFeedSessions`, which decides whether this mount pages posts through a frozen
   * backend session (rec_feed_open_session/rec_feed_session_page) or keeps the phase-1
   * in-page reordering. Staged rollout: recommendation_settings.surfaces.
   * home_feed_sessions (master switch) + home_feed_sessions_rollout_percent (Stage B/C
   * percentage), resolved server-side — the client never computes its own bucket.
   */
  const { data: recConfig } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.recommendations.config(session?.user?.id),
    queryFn: fetchRecConfig,
    enabled: !isAnonymous,
  });
  const homeFeedSessionsEnabled = recConfig?.homeFeedSessions === true;

  /**
   * The Home sidebar payload.
   *
   * Was a useEffect writing six pieces of useState, which meant a fresh
   * request on every single Home mount — navigating away and back re-fetched
   * it unconditionally, no matter how recently it had loaded. It is now a
   * normal query, so repeat Home navigation inside publicContentQueryOptions'
   * staleTime is served from cache and issues no request at all.
   *
   * The Worker route behind it (worker/cache/homeSidebar.ts) is unchanged and
   * still Redis-backed: this reuses that HTTP response rather than duplicating
   * its caching. Every authenticated user gets identical bytes — there is no
   * per-caller component — so the key is not viewer-scoped, and it is not
   * persisted.
   *
   * Errors are swallowed into `null` rather than thrown, preserving the
   * original documented behaviour: a Worker or network hiccup degrades to the
   * fallback content below instead of taking down the rest of Home.
   */
  const { data: sidebarData, isLoading: loadingSidebar } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.home.sidebar(),
    queryFn: async ({ signal }) => {
      const response = await fetch('/api/home/sidebar', {
        headers: { Authorization: `Bearer ${session!.access_token}` },
        signal,
      }).catch(() => null);
      if (!response?.ok) return null;
      const payload = await response.json();
      if (import.meta.env.DEV) {
        console.debug(`[home-perf] sidebar ready: ${Math.round(performance.now() - mountedAtRef.current)}ms`);
      }
      return payload;
    },
    enabled: !isAnonymous && !!session,
  });

  // Each list below is derived from that single payload, with the same
  // fallback rules the effect applied. Split into separate memos so a change
  // in one section does not re-create the arrays for the other four.
  // The news item being previewed in the modal, or null. Local to the Home rail: the
  // preview is a transient reading decision, not routing state worth putting in the URL.
  const [previewNews, setPreviewNews] = useState<NewsPreviewItem | null>(null);

  /**
   * News and articles arrive as two separate lists from the Worker.
   *
   * They used to be one "newest 8 posts" query split here by is_news, which let whichever
   * type had the more recent timestamps starve the other — and it did, because the seeded
   * SEO articles are future-dated, so news published today never made the cut. Splitting
   * at the query keeps each rail's budget its own.
   *
   * `blogNews` is optional on the payload type so an entry cached by the previous deploy
   * (which had no such key) degrades to an empty rail instead of throwing.
   */
  const { sidebarNews, sidebarArticles } = useMemo(() => ({
    sidebarNews: (sidebarData?.blogNews ?? []).slice(0, 3),
    sidebarArticles: (sidebarData?.blog ?? []).slice(0, 3),
  }), [sidebarData]);

  const sidebarJobs = useMemo(() => {
    const jobsData = sidebarData?.jobs ?? null;
    return jobsData && jobsData.length > 0 ? jobsData : SIDEBAR_JOBS_FALLBACK;
  }, [sidebarData]);

  const sidebarAccommodations = useMemo(() => {
    const accData = sidebarData?.accommodations ?? null;
    return accData && accData.length > 0 ? accData : SIDEBAR_ACCOMMODATIONS_FALLBACK;
  }, [sidebarData]);

  const sidebarSpecialists = useMemo(() => {
    const specsData = sidebarData?.specialists ?? null;
    return specsData && specsData.length > 0 ? specsData : SIDEBAR_SPECIALISTS_FALLBACK;
  }, [sidebarData]);

  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    isRefetching,
  } = useInfiniteQuery({
    // The key still starts with FEED_QUERY_KEY, so the existing prefix invalidation
    // (`['feed']`, from ProfilePage) still clears this alongside the Shorts grid query.
    queryKey: FEED_QUERY_KEY,
    queryFn: async ({ pageParam }: { pageParam: FeedPageParam }) => {
      // Normalised rather than destructured directly: pageParam can come back
      // from the persisted localStorage cache in an older shape. See
      // normalizeFeedPageParam for the incident this guards against.
      const { page, turismoCursor } = normalizeFeedPageParam(pageParam);
      const PAGE_SIZE_POSTS = 20;

      // The shared, non-personalized part of this page (posts/turismo/journeys/events) is
      // served from the Worker's Redis cache when possible — see worker/cache/feed.ts. It
      // forces the same public-safe subset (approved posts, published journeys) that this
      // client query relied on RLS for, so the response shape is a drop-in replacement. A
      // fetch failure (network error, cold Worker, non-2xx) falls through to the original
      // 4 direct Supabase calls below rather than ever leaving the feed empty — this is
      // primary content, not a decorative rail like the Home sidebar.
      let postsData: any[] | null = null;
      let turismoData: any[] | null = null;
      let journeysData: any[] | null = null;
      let eventsData: any[] | null = null;
      let helpData: any[] | null = null;

      // Backend-ranked session for posts (§3 of the phase-3 brief). Gated by
      // homeFeedSessionsEnabled, which is already resolved per-viewer server-side — this
      // block does no rollout math of its own.
      //
      // Only POSTS come from here. Turismo/journeys/events keep using the worker-cache or
      // direct-fetch paths below exactly as before; this is deliberately a narrow change to
      // one source among four, not a feed rewrite.
      let postsFromSession = false;
      const postsProjection = `
            id, title, content, image_url, youtube_url, created_at, author_id, business_id,
            text_align, vertical_align, likes_count, comments_count, reposts_count,
            status, moderation_note,
            author:profiles(name:full_name, avatar:avatar_url, role),
            business:business_profiles(id, name:business_name, avatar:logo_url, is_verified, public_id),
            ${POST_SLIDES_SELECT}, ${POLL_SELECT}
          `;
      // Full rows come back from `.in(...)` in an arbitrary order — the session's whole
      // point is the ORDER, so every fetch here re-sorts by the id list the ranker returned.
      const fetchPostsInOrder = async (ids: string[]): Promise<any[] | null> => {
        if (ids.length === 0) return [];
        const { data, error } = await supabase.from('posts').select(postsProjection).in('id', ids);
        if (error || !data) return null;
        const byId = new Map(data.map((row: any) => [row.id, row]));
        return ids.map((id) => byId.get(id)).filter(Boolean);
      };

      if (homeFeedSessionsEnabled && !isAnonymous) {
        if (page === 0) {
          // A fresh session every time page 0 is (re)requested — an explicit reload, or
          // React Query's own refetchOnMount, both legitimately want a session that
          // reflects whatever changed since the last one. Cheap: the surface it ranks
          // (rec_feed_posts) is the same bounded query the in-page reordering already
          // called every render before this.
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
            feedSessionRef.current.id, page * PAGE_SIZE_POSTS, PAGE_SIZE_POSTS
          );
          // An empty page here is genuinely ambiguous — legitimate end of feed, or a
          // session that expired/was never opened in this browser tab (a persisted cache
          // can resume straight into a later page without page 0 ever running in this
          // mount). Either way the SAFE reading is "not from a session": falling through
          // to the ordinary offset-paginated fetch below for just this one page costs at
          // worst a briefly out-of-order page, never a blank feed.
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

      if (WORKER_READ_ROUTES_ENABLED && session?.access_token) {
        try {
          const params = new URLSearchParams({ page: String(page) });
          if (turismoCursor) params.set('turismoCursor', turismoCursor);
          const response = await fetch(`/api/feed/page?${params.toString()}`, {
            headers: { Authorization: `Bearer ${session.access_token}` },
          });
          if (response.ok) {
            const cached = await response.json();
            // Session-derived posts already carry the ranked order; the worker cache's
            // posts are plain chronological and must not overwrite them. Turismo/
            // journeys/events are unaffected by session mode either way.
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

      // Keyed on turismoData rather than postsData: session mode can leave postsData
      // already filled while turismo/journeys/events still need their normal fetch, and
      // this block is the only place that gets them.
      if (turismoData === null) {
        // The 4 sources below are independent of each other, so they run as one
        // Promise.all round trip instead of 4 sequential awaits (previously the
        // total latency was the SUM of all 4; now it's the slowest one).
        //
        // `posts` no longer embeds `stamps:stamps(author_id)` / `comments:comments(id)`
        // — those pulled EVERY like and EVERY comment row for all 20 posts on the
        // page just to read `.length`, so response size grew with a post's total
        // engagement instead of with page size (a post with 50k likes made the
        // feed unloadable for everyone). `likes_count`/`comments_count` are now
        // maintained by triggers (see the 20260808101000 migration) and read
        // directly; "did I like this?" is answered by one small batched query
        // below instead of embedding the whole stamps table per post.
        // posts.youtube_url stays excluded from this feed: a pasted YouTube link used to be
        // this platform's only "video post" and got its own tab here, but that tab now shows
        // Shorts instead (see the separate Shorts-grid query below) — the text feed never
        // showed these rows either, so this keeps that half unchanged rather than suddenly
        // surfacing old YouTube-link posts nobody has seen in the main feed before.
        const postsQuery = supabase
          .from('posts')
          .select(`
            id, title, content, image_url, youtube_url, created_at, author_id, business_id,
            text_align, vertical_align, likes_count, comments_count, reposts_count,
            status, moderation_note,
            author:profiles(name:full_name, avatar:avatar_url, role),
            business:business_profiles(id, name:business_name, avatar:logo_url, is_verified, public_id),
            ${POST_SLIDES_SELECT}, ${POLL_SELECT}
          `)
          .is('youtube_url', null)
          .order('created_at', { ascending: false })
          .range(page * PAGE_SIZE_POSTS, (page + 1) * PAGE_SIZE_POSTS - 1);

        const [postsRes, turismoRes, journeysRes, eventsRes, helpRes] = await Promise.all([
          // Already have session-ranked posts for this page: skip the redundant
          // chronological fetch entirely rather than running it and discarding the result.
          postsFromSession ? Promise.resolve({ data: null, error: null }) : postsQuery,
          // Real cursor now (was a no-op `p_cursor: pageParam === 0 ? null : null`
          // that made every page after the first refetch the same 10 rows).
          // turismoCursor is carried in pageParam itself (see getNextPageParam
          // below) rather than a ref, so it stays correct across refetches —
          // React Query re-invokes queryFn once per already-fetched page in order
          // when FEED_FRESHNESS triggers a refetch, and a ref would desync from
          // which page is actually being re-run; deriving the next cursor from
          // each page's own returned data does not have that problem.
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
          // Same reasoning as get_cached_feed_page's feed_help CTE: this RPC has no
          // offset of its own, so every direct-fetch page repeats the same 5 —
          // an accepted degrade for a small, secondary feed element.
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

      // Oldest row this page returned — passed as next page's turismoCursor. Computed from
      // the UNFILTERED postsData/turismoData above, deliberately before the block filter
      // just below: pagination has to keep counting the real page size the server returned,
      // or a page that happens to contain a blocked author's posts would look "short" and
      // stop the infinite scroll early even though more content exists.
      const nextTurismoCursor =
        turismoData && turismoData.length > 0 ? turismoData[turismoData.length - 1].created_at : turismoCursor;

      // Mutual blocking hides stories and feed posts, not just recommendation ranking
      // (see 20260911090000_block_hides_content.sql). Session mode and the Worker's cache
      // route already exclude blocked authors server-side, but this is the ONE place every
      // path — session, cache, and the direct-fallback query above, which has no exclusion
      // of its own — converges before rendering, so filtering here covers all of them
      // uniformly regardless of which path actually produced postsData/turismoData.
      let visiblePostsData = postsData;
      let visibleTurismoData = turismoData;
      if (session?.user?.id) {
        const candidateIds = [
          ...(postsData || []).map((p: any) => p.author_id),
          ...(turismoData || []).map((t: any) => t.user_id),
        ];
        const blockedIds = await fetchBlockedAmong(candidateIds);
        if (blockedIds.size > 0) {
          visiblePostsData = (postsData || []).filter((p: any) => !blockedIds.has(p.author_id));
          visibleTurismoData = (turismoData || []).filter((t: any) => !blockedIds.has(t.user_id));
        }
      }

      // Viewer interaction state (did I like/repost/save this?) is
      // DELIBERATELY not fetched here any more. This queryFn's result is
      // persisted to localStorage (FEED_QUERY_KEY is on the public allowlist),
      // and that used to mean real per-viewer state — someone's own likes,
      // reposts and saves — sat inside a payload with no viewer scoping in its
      // key. It never leaked in practice (the logout/account-switch purge
      // clears the whole cache regardless), but the guarantee rested entirely
      // on that purge running rather than on this data being safe to persist
      // by construction. See the separate, viewer-scoped, NEVER-persisted
      // interactionsQuery below — Feed.tsx merges its result into feedItems
      // before anything reaches PostCard. isStamped/isReposted/isSaved below
      // are safe, public, always-false placeholders, corrected at that merge.

      // Extract formatted items (same logic as before)
      const formattedPosts = (visiblePostsData || []).map((post: any) => {
        const isBusinessPost = !!post.business_id && !!post.business;
        const authorName = isBusinessPost ? post.business.name : (post.author?.name || t('anonymous'));
        const handle = `@${(authorName || 'anonymous').toLowerCase().replace(/\s+/g, '')}`;

        return {
          id: post.id,
          type: 'post',
          author: {
            id: isBusinessPost ? post.business.id : post.author_id,
            name: authorName,
            handle: handle,
            avatar: isBusinessPost ? post.business.avatar : (post.author?.avatar || ''),
            isVerified: isBusinessPost ? post.business.is_verified : (post.author?.role === 'admin'),
            isBusiness: isBusinessPost,
            public_id: isBusinessPost ? post.business.public_id : null,
          },
          content: post.content,
          title: post.title,
          image: post.image_url,
          youtube_url: post.youtube_url,
          text_align: post.text_align,
          vertical_align: post.vertical_align,
          slides: mapSlideRows(post.slides),
          poll: mapPollRow(post.poll),
          // RLS only ever hands a non-approved post back to its own author (or an
          // admin/worker with permission) — surfacing the state here is what lets
          // PostCard's "aguarda aprovação, visível só para si" banner actually fire.
          // Previously never selected, so every pending post rendered identically
          // to an approved one for whoever could see it at all.
          status: post.status,
          moderation_note: post.moderation_note,
          likes: post.likes_count || 0,
          comments: post.comments_count || 0,
          reposts: post.reposts_count || 0,
          timestamp: post.created_at,
          // Safe public placeholders — see the note above. Never the real
          // answer; interactionsQuery's merge (below) supplies that.
          isStamped: false,
          isReposted: false,
          isSaved: false,
        };
      });

      const formattedJourneys = (journeysData || []).map((j: any) => {
        const authorName = j.profiles?.full_name || t('anonymous') || t('userSingular');
        const handle = `@${(authorName || 'anonymous').toLowerCase().replace(/\s+/g, '')}`;
        return {
          id: j.id,
          type: 'turismo_journey',
          author: {
            id: j.user_id,
            name: authorName,
            handle: handle,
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

      // Events collapse into a single carousel slot instead of one feed row
      // each — with several upcoming events, stacking them individually would
      // push everything else down the page. Sorts with the others by its most
      // recent event, same as turismo_group does with its own timestamp.
      const eventGroup = formattedEvents.length > 0
        ? { id: `event-group-${page}`, type: 'event_group', events: formattedEvents, timestamp: formattedEvents[0].timestamp }
        : null;

      // Approved Community Help requests, exactly the same carousel-group
      // treatment as events: community_help_public_list() already returns
      // only status IN ('active','goal_reached') — nothing pending/rejected/
      // suspended can ever reach the feed through this path.
      const formattedHelp = (helpData || []).map((h: any) => ({
        id: h.id,
        title: h.title,
        city: h.city,
        country_name: h.country_name,
        currency: h.currency,
        target_amount: h.target_amount,
        confirmed_gross: h.confirmed_gross,
        progress_pct: h.progress_pct,
        timestamp: h.reviewed_at || h.created_at,
      }));
      const helpGroup = formattedHelp.length > 0
        ? { id: `help-group-${page}`, type: 'help_request_group', requests: formattedHelp, timestamp: formattedHelp[0].timestamp }
        : null;

      // Merge and sort posts, journeys, the event group and the help group
      // chronologically by timestamp — each item stands on its own in the
      // feed, independent of who else posted alongside it.
      const mergedItems = [
        ...formattedPosts,
        ...formattedJourneys,
        ...(eventGroup ? [eventGroup] : []),
        ...(helpGroup ? [helpGroup] : [])
      ];

      // Sort DESC by timestamp to ensure newer items appear at the top
      mergedItems.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

      // Recommended experiences are intentionally editorial rather than a
      // mechanical ad slot. A stable daily seed decides both whether the card
      // appears and where it sits, so it never jumps around during refetches.
      // It is considered only on the first feed page, therefore it can appear
      // at most once in the complete feed (and on some days not at all).
      // Stories embedded in the feed's experiences card expire like any other
      // story, and this page payload is persisted — so an unfiltered list here
      // would let a restored snapshot keep showing expired stories inside the
      // feed even after the dedicated story surfaces stopped. Filtered again
      // at render below, since a snapshot can also expire while it sits in
      // localStorage between visits. See storyExpiry.ts.
      const tData = filterActiveStories(visibleTurismoData || []);
      const interleaved: any[] = [...mergedItems];
      // Date-only, deliberately not per-viewer: this key decides whether the
      // experiences card appears at all and WHERE it sits in the page — i.e.
      // it shapes the persisted PAGE payload's own structure, not just an
      // item's flag. A per-viewer id here would have made that structure
      // viewer-dependent while living under a key with no viewer scoping and
      // on the public persistence allowlist. Same card, same slot, for every
      // viewer on a given day; it already varies day to day, which is what
      // the "editorial, not mechanical" framing above actually requires.
      const dailyKey = new Date().toISOString().slice(0, 10);
      const dailyHash = Array.from(dailyKey).reduce((hash, char) => ((hash * 31) + char.charCodeAt(0)) >>> 0, 2166136261);
      const shouldShowExperiences = page === 0 && tData.length > 0 && dailyHash % 100 >= 35;

      if (shouldShowExperiences) {
        const insertionIndex = interleaved.length > 1
          ? 1 + ((dailyHash >>> 8) % (interleaved.length - 1))
          : interleaved.length;
        interleaved.splice(insertionIndex, 0, {
          id: `turismo-group-${dailyKey}`,
          type: 'turismo_group',
          posts: tData,
        });
      }

      return {
        items: interleaved,
        nextPage: (postsData?.length || 0) === PAGE_SIZE_POSTS ? page + 1 : undefined,
        nextTurismoCursor,
      };
    },
    initialPageParam: INITIAL_FEED_PAGE_PARAM,
    getNextPageParam: (lastPage): FeedPageParam | undefined =>
      lastPage.nextPage === undefined
        ? undefined
        : { page: lastPage.nextPage, turismoCursor: lastPage.nextTurismoCursor },
    // Caps retained pages so a long scroll session has a memory ceiling, and so
    // the persisted localStorage snapshot (this query is on the public
    // allowlist) cannot grow without bound — previously every page ever
    // fetched was serialized on every write. Forward-only pagination (no
    // getPreviousPageParam) trims correctly on just maxPages: React Query's
    // addToEnd drops the oldest page once the ceiling is reached.
    maxPages: INFINITE_QUERY_MAX_PAGES.feed,
    // Without these the persisted snapshot is never revalidated — see feedQuery.ts.
    ...FEED_FRESHNESS,
    // The feed is not part of the public surface: no session, no query. See `isAnonymous`.
    enabled: !isAnonymous,
  });

  // Flattened items for rendering. No client-side video filter any more — the query above
  // already excludes youtube_url posts server-side, and video content now lives in the
  // Shorts grid query below instead, so everything this query returns belongs in the text
  // feed as-is.
  const feedItems = useMemo(() => data?.pages.flatMap(page => page.items) || [], [data]);

  // Viewer's own like/repost/save state for whatever posts are currently
  // loaded — kept OUT of the persisted query above (see the note there) and
  // merged back in here. Batched per the current page COUNT, not per
  // individual post, so this refetches once whenever a new page of posts
  // loads rather than once per post; bounded by maxPages (≤5 pages of feed
  // posts can ever be loaded at once, per INFINITE_QUERY_MAX_PAGES).
  const postIdsOnScreen = useMemo(
    () => feedItems.filter((item: any) => item.type === 'post').map((item: any) => item.id as string),
    [feedItems]
  );
  const { data: interactionState } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.feedInteractions.forViewer(session?.user?.id, data?.pages.length ?? 0),
    queryFn: async () => {
      const viewerId = session!.user.id;
      const [{ data: myStamps }, { data: myReposts }, { data: mySaves }] = await Promise.all([
        supabase.from('stamps').select('post_id').eq('author_id', viewerId).in('post_id', postIdsOnScreen),
        supabase.from('reposts').select('post_id').eq('author_id', viewerId).in('post_id', postIdsOnScreen),
        supabase.from('saved_items').select('post_id').eq('user_id', viewerId)
          .eq('item_type', 'post').in('post_id', postIdsOnScreen),
      ]);
      return {
        stamped: new Set((myStamps || []).map((s: any) => s.post_id as string)),
        reposted: new Set((myReposts || []).map((r: any) => r.post_id as string)),
        saved: new Set((mySaves || []).map((s: any) => s.post_id as string)),
      };
    },
    enabled: !isAnonymous && postIdsOnScreen.length > 0,
  });

  // Every downstream consumer (visibleItems -> PostCard) reads from this, not
  // from feedItems directly, so nothing ever renders the raw always-false
  // placeholders as if they were a real answer.
  //
  // mergeFeedInteractions (feedInteractionMutations.ts) reuses the SAME item
  // reference when its own flags didn't change — liking POST A used to
  // produce a brand new object for every OTHER post in the feed too (a plain
  // .map() always allocates), which meant PostCard could never memoize:
  // every interaction re-rendered every card on screen, whether or not
  // anything about it actually changed. Preserving identity here is what
  // makes React.memo on PostCard (Phase 8) actually do something.
  const feedItemsWithInteractions = useMemo(
    () => mergeFeedInteractions(feedItems, interactionState),
    [feedItems, interactionState]
  );

  /**
   * Personalized post ORDERING, applied at render (§11).
   *
   * Three deliberate constraints shaped this, and they are worth stating because the
   * obvious implementation violates all of them:
   *
   *   1. It does NOT go in the feed queryFn. That result is persisted to localStorage
   *      under a key with no viewer in it. A ranking is a statement about one person, so
   *      writing it there would put an interest profile on disk — the exact class of
   *      problem the isStamped/isSaved placeholders above were introduced to fix.
   *   2. It does NOT change pagination. Posts are reordered WITHIN what is already
   *      loaded; page boundaries, cursors and getNextPageParam are untouched. Reordering
   *      across pages is how a feed starts serving duplicates.
   *   3. It only moves posts. Turismo, journeys, event and ad items keep their positions
   *      exactly, so the interleaving the feed was designed around still holds.
   *
   * An empty order — engine off, viewer opted out, request failed — leaves the feed in
   * precisely the order it already had. That is the fallback, and it is the same code
   * path as success.
   */
  const { data: recommendedPostOrder = [] } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.recommendations.surface(session?.user?.id, 'home_feed', 100),
    queryFn: () => fetchRecommendedOrder('home_feed', 100),
    // Skipped once Home Feed sessions are active: posts already arrive from the queryFn
    // pre-ordered by the frozen session, and re-ranking them here against a SEPARATE,
    // unfrozen rec_feed_posts call is exactly the page-to-page instability sessions exist
    // to prevent — two different requests to the same ranker can disagree with each other
    // even a few seconds apart as behaviour keeps accumulating.
    enabled: !isAnonymous && Boolean(session?.user?.id) && !homeFeedSessionsEnabled,
  });

  const personalizedFeedItems = useMemo(() => {
    if (recommendedPostOrder.length === 0) return feedItemsWithInteractions;
    const rank = new Map(recommendedPostOrder.map((id, index) => [id, index]));

    // Collect the post slots and the posts occupying them, reorder the posts by rank,
    // then put them back into the SAME slots. Non-post items never move.
    const postSlots: number[] = [];
    const posts: any[] = [];
    feedItemsWithInteractions.forEach((item: any, index: number) => {
      if (item?.type === 'post') {
        postSlots.push(index);
        posts.push(item);
      }
    });
    if (posts.length < 2) return feedItemsWithInteractions;

    const ordered = [...posts].sort(
      (a, b) =>
        (rank.get(a.id) ?? Number.MAX_SAFE_INTEGER) - (rank.get(b.id) ?? Number.MAX_SAFE_INTEGER)
    );
    // Nothing changed: return the original array so referential equality holds and
    // PostCard's memoization keeps working.
    if (ordered.every((item, i) => item === posts[i])) return feedItemsWithInteractions;

    const next = [...feedItemsWithInteractions];
    postSlots.forEach((slot, i) => {
      next[slot] = ordered[i];
    });
    return next;
  }, [feedItemsWithInteractions, recommendedPostOrder]);

  // Impressions feed fatigue control (§23) — without them the ranker cannot tell the
  // difference between "not shown yet" and "shown four times and ignored". Capped at the
  // first 20 so a long scroll session does not report the entire loaded history at once;
  // the emitter dedupes per session on top of that.
  useEffect(() => {
    if (isAnonymous) return;
    recordImpressions(
      'post',
      personalizedFeedItems
        .filter((item: any) => item?.type === 'post')
        .slice(0, 20)
        .map((item: any) => item.id as string),
      'home_feed'
    );
  }, [personalizedFeedItems, isAnonymous]);

  // Sponsored cards, edge-cached via /api/public/ads (see feedAds.ts) rather than a direct
  // Supabase read — this is the one ad surface that must return byte-identical bytes to
  // every visitor, which is what makes it safe to sit in Cloudflare's shared edge cache in
  // front of Redis and Postgres. `enabled: !isAnonymous` matters here even though an
  // anonymous Home render already fires zero feed queries: it keeps this hook's own
  // contract explicit rather than relying on a sibling query's gating.
  const feedAds = useFeedAds({
    enabled: !isAnonymous,
    continent: profile?.continent ?? null,
    country: profile?.country ?? null,
  });

  // Where the Shorts strip lands among the posts. Drawn once per mount rather than per
  // render: re-rolling it on every render would move the strip to a different place in the
  // list while someone is scrolling past it. So it varies from one visit to the next —
  // which is what "randomly between the posts" has to mean for something the reader scrolls
  // back and forth over — and holds still within a visit. Never slot 0: the strip sits
  // BETWEEN posts, not on top of the feed.
  const viralShortsSlotRef = useRef(2 + Math.floor(Math.random() * 4));

  // The two things interleaved into the post list: one Shorts strip at the drawn slot, and
  // a sponsored card after every 6th real item (see adForFeedSlot). Both are computed over
  // the whole flattened, cross-page list rather than per page, so the running count stays
  // correct as more pages load — a per-page splice would restart the count at zero on every
  // page and place an ad far too often.
  const visibleItems = useMemo(() => {
    const withInserts: any[] = [];
    personalizedFeedItems.forEach((item: any, index: number) => {
      withInserts.push(item);
      const realCount = index + 1;
      if (realCount === viralShortsSlotRef.current) {
        withInserts.push({ id: 'viral-shorts-row', type: 'viral_shorts' });
      }
      const ad = adForFeedSlot(feedAds, realCount);
      if (ad) withInserts.push({ id: `ad-slot-${index}`, type: 'ad', ad });
    });
    // A feed shorter than the drawn slot would drop the strip entirely — append it rather
    // than lose it, so a thin feed still shows one.
    if (personalizedFeedItems.length > 0 && personalizedFeedItems.length < viralShortsSlotRef.current) {
      withInserts.push({ id: 'viral-shorts-row', type: 'viral_shorts' });
    }
    return withInserts;
  }, [personalizedFeedItems, feedAds]);

  // --- Shorts grid (the "Vídeos" tab) ---------------------------------------------------
  // Recency-ordered with a before-cursor, mirroring ShortViewerModal's own paging for the
  // same shorts_browse_feed. Not exclusion-based like the swipe feed: a browse grid is
  // expected to keep showing something already watched, the same way Instagram's own Reels
  // tab does. Kept in its own query (rather than folded into the one above) because it is a
  // completely different data shape — Shorts, not posts/journeys/events — and because it
  // only needs to run at all while this tab is actually open.
  const {
    data: shortsGridData,
    fetchNextPage: fetchNextShortsPage,
    hasNextPage: hasNextShortsPage,
    isFetchingNextPage: isFetchingNextShortsPage,
    isLoading: isLoadingShortsGrid,
  } = useInfiniteQuery({
    queryKey: [...FEED_QUERY_KEY, 'shorts-grid'],
    queryFn: async ({ pageParam }: { pageParam: string | null }) => {
      const items = await fetchBrowseFeed(SHORTS_GRID_PAGE_SIZE, pageParam);
      return { items, nextBefore: items.at(-1)?.published_at ?? null };
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => (lastPage.items.length > 0 ? lastPage.nextBefore : undefined),
    maxPages: INFINITE_QUERY_MAX_PAGES.shorts,
    ...FEED_FRESHNESS,
    // Unlike the vertical player, the grid does not loop — it behaves like Instagram's own
    // Reels tab, which stops once it has shown everything rather than repeating.
    enabled: !isAnonymous && feedMode === 'video',
  });

  const shortsGridItems = useMemo(
    () => shortsGridData?.pages.flatMap((page) => page.items) ?? [],
    [shortsGridData]
  );

  const [shortsGridTokens, setShortsGridTokens] = useState<Record<string, ShortPlaybackToken>>({});

  // Posters are served through the same tokenized media route as full playback — the
  // bucket is never addressable directly, not even for a grid thumbnail.
  useEffect(() => {
    // `poster_path || video_path`, matching BusinessShortsTab and ViralShortsRow. The token
    // minted here is also the one handed to the viewer when a tile is opened, so gating it
    // on the thumbnail alone left a poster-less Short unplayable rather than merely
    // unillustrated — which is exactly what happened to every Short posted from an iPhone,
    // back when the poster route demanded a WebP that Safari cannot encode.
    const ids = shortsGridItems
      .filter((item) => (item.poster_path || item.video_path) && !isPlaybackTokenUsable(shortsGridTokens[item.id]))
      .map((item) => item.id);
    if (ids.length === 0) return;
    let cancelled = false;
    fetchPlaybackTokens(ids)
      .then((minted) => {
        if (!cancelled) setShortsGridTokens((current) => ({ ...current, ...minted }));
      })
      .catch(() => {
        // A thumbnail that never gets a token falls back to the placeholder icon already
        // rendered by ShortsGrid — not worth a toast for a grid the viewer is just browsing.
      });
    return () => { cancelled = true; };
    // `shortsGridTokens` is deliberately absent — see BusinessShortsTab's identical guard.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shortsGridItems]);

  // Tapping a tile opens the player over the feed, exactly like a business profile's
  // Shorts tab does — no route change, so closing lands back on the same grid at the same
  // scroll position instead of on /shorts with its own tab bar.
  const [selectedShort, setSelectedShort] = useState<ShortFeedItem | null>(null);
  // The poster token the surface that opened it already holds, so the viewer paints the
  // first frame without re-minting. Tracked next to the selection rather than read out of
  // the grid's map, because the viral row keeps its own tokens and both open this viewer.
  const [selectedShortToken, setSelectedShortToken] = useState<ShortPlaybackToken | undefined>();
  // Which stream swiping on inside the viewer continues through — the browse grid's, or
  // the viral row's ranking. Opening from one surface and paging into the other's order
  // is how a viewer ends up somewhere they cannot explain.
  const [shortsSource, setShortsSource] = useState<'browse' | 'viral'>('browse');

  // Swiping on inside the viewer continues through the same browse feed the grid shows,
  // picking up right after the Short that was opened (ShortsFeed passes the last item's
  // published_at as `before`).
  const loadBrowsePage = useCallback(
    ({ before }: { excludeIds: string[]; before: string | null }) =>
      fetchBrowseFeed(SHORTS_PLAYBACK.feedPageSize, before),
    []
  );

  // The viral row's own continuation. Exclusion-based rather than cursor-based: its order
  // is a score, not a timeline, so there is no `before` to page on — the viewer hands back
  // what it has already shown and the ranking answers with the next best.
  const loadViralPage = useCallback(
    ({ excludeIds }: { excludeIds: string[]; before: string | null }) =>
      fetchViralShorts(SHORTS_PLAYBACK.feedPageSize, excludeIds),
    []
  );

  useEffect(() => {
    if (data && !loggedFirstFeedDataRef.current && import.meta.env.DEV) {
      loggedFirstFeedDataRef.current = true;
      console.debug(`[home-perf] first feed data received: ${Math.round(performance.now() - mountedAtRef.current)}ms (${feedItems.length} items)`);
    }
  }, [data, feedItems.length]);

  // Whichever tab is open drives the shared scroll-triggered pagination below.
  const activeHasNextPage = feedMode === 'video' ? hasNextShortsPage : hasNextPage;
  const activeIsFetchingNextPage = feedMode === 'video' ? isFetchingNextShortsPage : isFetchingNextPage;
  const activeFetchNextPage = feedMode === 'video' ? fetchNextShortsPage : fetchNextPage;

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && activeHasNextPage && !activeIsFetchingNextPage) {
          activeFetchNextPage();
        }
      },
      { threshold: 0.1 }
    );
    if (loaderRef.current) observer.observe(loaderRef.current);
    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Zero queries have fired above for this render (the sidebar effect returned early, the
  // infinite query is `enabled: false`). `/` stays indexable — this view is what a crawler and
  // a logged-out visitor actually see — while the feed itself, and everything it would query,
  // stays behind a session exactly like the rest of the social product.
  if (isAnonymous) {
    return (
      <div className="max-w-3xl mx-auto px-4 py-16 sm:py-24 text-center">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent mb-4">
          {t('landingEyebrow') || 'Imigração, com quem já passou por isto'}
        </p>
        <h1 className="text-3xl sm:text-4xl font-bold text-foreground tracking-tight text-balance">
          {t('landingHeadline') || 'A comunidade que acompanha a tua mudança do primeiro passo à chegada'}
        </h1>
        <p className="mt-4 text-base text-muted-foreground max-w-xl mx-auto">
          {t('landingSubhead') || 'Especialistas verificados, vagas, alojamento e eventos — entra ou cria uma conta gratuita para ver a comunidade.'}
        </p>
        <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
          <Link
            to="/auth"
            className="w-full sm:w-auto px-8 py-3 bg-cta text-cta-foreground font-semibold text-sm rounded-sm hover:opacity-90 transition-opacity"
          >
            {t('createAccount') || 'Criar conta gratuita'}
          </Link>
          <Link
            to="/auth"
            className="w-full sm:w-auto px-8 py-3 border border-border text-foreground font-semibold text-sm rounded-sm hover:bg-surface transition-colors"
          >
            {t('login') || 'Entrar'}
          </Link>
        </div>
        <nav aria-label={t('legalLinks') || 'Páginas institucionais'} className="mt-12 flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-muted-foreground">
          <Link to="/about" className="hover:text-foreground transition-colors">{t('about') || 'Sobre'}</Link>
          <Link to="/terms" className="hover:text-foreground transition-colors">{t('terms') || 'Termos'}</Link>
          <Link to="/privacy" className="hover:text-foreground transition-colors">{t('privacy') || 'Privacidade'}</Link>
          <Link to="/cookies" className="hover:text-foreground transition-colors">{t('cookies') || 'Cookies'}</Link>
          <Link to="/accessibility" className="hover:text-foreground transition-colors">{t('accessibility') || 'Acessibilidade'}</Link>
        </nav>
      </div>
    );
  }

  if (isLoading) {
    return (
      <>
      <Stories />
      <div data-static-shell="home-feed" aria-busy="true" className="max-w-6xl mx-auto px-1 sm:px-4 lg:px-8 py-4">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <nav aria-label="Modos do feed" className="flex min-h-14 items-center justify-between rounded-sm border border-border bg-surface p-3">
              <button type="button" disabled className="px-4 text-sm font-bold text-accent">Texto</button>
              <div className="flex gap-2">
                <Link to="/search" className="grid size-8 place-items-center rounded-sm border border-border text-muted-foreground"><Search size={15} /></Link>
                <Link to="/messages" className="grid size-8 place-items-center rounded-sm border border-border text-muted-foreground"><MessageSquare size={15} /></Link>
              </div>
              <button type="button" disabled className="px-4 text-sm font-bold text-muted-foreground">Shorts</button>
            </nav>
            <PostSkeleton />
            <PostSkeleton />
            <PostSkeleton />
          </div>
          <div className="lg:col-span-4 space-y-6 hidden lg:block">
            <div className="bg-surface border border-border/50 rounded-sm p-5 min-h-64"><h2 className="mb-4 font-bold text-foreground">Descobrir</h2><Skeleton className="h-4 w-full mb-3" /><Skeleton className="h-4 w-4/5" /></div>
            <div className="bg-surface border border-border/50 rounded-sm p-5 min-h-64"><h2 className="mb-4 font-bold text-foreground">Sugestões</h2><Skeleton className="h-4 w-full mb-3" /><Skeleton className="h-4 w-3/4" /></div>
          </div>
        </div>
      </div>
      </>
    );
  }

  return (
    <>
      {/* Full-bleed stories gallery: sits at the top of the page content (below
          the site header, which reserves its own 32px via App.tsx's `pt-8`) and
          spans the platform's full content width — deliberately outside the
          max-w-7xl/max-w-2xl wrappers below, which is what caps everything
          else to the centered reading column. */}
      <Stories />

      <div
        className="max-w-6xl mx-auto px-1 sm:px-4 lg:px-8 py-4 relative min-h-screen"
        data-loading={isLoading}
      >
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 relative min-h-screen">

        {/* Left Column: Feed — pulled up with a negative margin so the first
            post overlaps the stories gallery's bottom edge instead of sitting
            below it with a gap (the gallery reserves that edge with its own
            bottom padding, so no story card is ever covered). Only this column
            shifts; the sidebar keeps
            its normal position.
            No max-w-2xl/mx-auto here on purpose: that centered the column
            WITHIN its col-span-8 slot, leaving empty space on both sides —
            including between the feed and the right sidebar, which is
            absolutely positioned independently of the grid (see below) and
            so doesn't move to close that gap on its own. Filling the full
            grid column keeps the feed flush against it. */}
        <div className="lg:col-span-8 space-y-6 w-full -mt-12 relative z-10">
          <div className="relative z-10">
            {/* Mode bar. Deliberately the same box as a post card's header row:
                same width (same container as the cards), same surface/border/
                radius, and the same 56px height — p-3 around a 32px control,
                exactly like the header's own 32px height (h-8) and its logo icon.
                Home's site header is back (trimmed to logo/name/search — see
                Navigation.tsx's `isHome` branches), so this ducks under it at
                `top-8` — except on mobile once the header has hidden itself on
                scroll-down (the owner's request: this bar should reclaim that
                32px rather than leave it blank, exactly like before the header
                existed), where it drops to `top-0` instead. `isHeaderVisible` is
                the same useHeaderScrollVisibility() the header itself reads, so
                the two move in lockstep — `md:top-8` pins desktop regardless,
                since the header never hides there. Search/messages/notifications/profile
                still live in this bar rather than the header, unchanged. It sits
                OUTSIDE the wrapper below on purpose: that wrapper is
                `overflow-hidden`, which would kill `sticky`. Gap to the first
                card matches the card-to-card gap (4px mobile, 10px desktop). */}
            {/* The + expands this same card in place — a "post a story" row
                grows in above the Texto/+/Shorts row, "create a post" grows
                in below it — rather than floating panels positioned off the
                bar's own box, so nothing can render underneath any fixed
                element above it (there no longer is one on Home, but the
                growing-card approach doesn't depend on that). Growing the
                card itself downward has no ceiling: the sticky top edge never
                moves, the card just gets taller. `overflow-hidden` is what
                makes the height animation clip cleanly instead of letting
                content flash outside the card edges mid-animation. */}
            {/* Narrower than the col-span-8 slot on desktop — a Twitter-width reading
                column reads better than one stretched to fill a wide sidebar layout.
                Centred with `mx-auto` within that slot. Mobile is unaffected. */}
            <div className={cn(
              "sticky z-20 mb-1 sm:mb-[10px] lg:max-w-[640px] lg:mx-auto bg-surface border border-border rounded-sm overflow-hidden transition-[top] duration-300",
              isHeaderVisible ? "top-8" : "top-0",
              "md:top-8"
            )}>
              <AnimatePresence initial={false}>
                {isCreateMenuOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ type: "spring", stiffness: 420, damping: 38 }}
                    className="overflow-hidden"
                  >
                    <div className="p-2 pb-0">
                      <button
                        onClick={() => { setIsComposingStory(true); setIsCreateMenuOpen(false); }}
                        className="w-full h-11 flex items-center justify-center gap-2 rounded-sm border border-border bg-surface-2 text-xs font-semibold text-foreground hover:bg-background transition-all active:scale-95"
                      >
                        <ImageIcon size={14} className="text-accent shrink-0" />
                        {t('postStoryBtn') || 'Postar Story'}
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>

              <div className="h-14 p-3 flex items-center gap-2">
                {([
                  { mode: 'text' as const, icon: FileText, label: t('feedTabText') || 'Texto' },
                  { mode: 'video' as const, icon: Clapperboard, label: t('feedTabShorts') || 'Shorts' },
                ]).map(({ mode, icon: Icon, label }, i) => (
                  <React.Fragment key={mode}>
                    {/* Everything that used to live in the site header on Home
                        — search, messages, the create menu, notifications,
                        profile — now lives here instead, between the two
                        tabs. Search/messages sit to the left of +, matching
                        their old left-to-right order in the header; the
                        header no longer renders any of these on Home (see
                        Navbar). Texto/Shorts stay `flex-1` at the two
                        extremities and simply get squeezed by the fixed-width
                        icons now sitting between them — their label is
                        icon-only below `sm:` so it never wraps or truncates
                        on a narrow phone. */}
                    {i === 1 && (
                      <>
                        <Link
                          to="/search"
                          title={t('search') || 'Pesquisar'}
                          className="h-full aspect-square shrink-0 flex items-center justify-center rounded-sm border border-border bg-surface-2 text-muted-foreground hover:text-foreground transition-all active:scale-95"
                        >
                          <Search size={15} />
                        </Link>
                        <Link
                          to="/messages"
                          title={t('messages') || 'Mensagens'}
                          className="relative h-full aspect-square shrink-0 flex items-center justify-center rounded-sm border border-border bg-surface-2 text-muted-foreground hover:text-foreground transition-all active:scale-95"
                        >
                          <MessageSquare size={15} className={cn(hasNewMessages && "text-accent")} />
                          {hasNewMessages && (
                            <span className="absolute top-1 right-1 w-1.5 h-1.5 bg-accent rounded-full border border-surface" />
                          )}
                        </Link>

                        <button
                          onClick={() => setIsCreateMenuOpen((open) => !open)}
                          aria-label={t('createMenuBtn') || 'Criar'}
                          aria-expanded={isCreateMenuOpen}
                          className={cn(
                            "h-full aspect-square shrink-0 flex items-center justify-center rounded-sm border transition-all active:scale-95",
                            isCreateMenuOpen
                              ? "bg-accent/10 border-accent text-accent"
                              : "border-border bg-surface-2 text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <motion.span
                            animate={{ rotate: isCreateMenuOpen ? 45 : 0 }}
                            transition={{ type: "spring", stiffness: 400, damping: 25 }}
                            className="flex"
                          >
                            <Plus size={16} />
                          </motion.span>
                        </button>

                        <Link
                          to="/notifications"
                          title={t('notifications') || 'Notificações'}
                          className="relative h-full aspect-square shrink-0 flex items-center justify-center rounded-sm border border-border bg-surface-2 text-muted-foreground hover:text-foreground transition-all active:scale-95"
                        >
                          <Bell size={15} className={cn(hasNewNotifications && "fill-foreground")} />
                          {hasNewNotifications && (
                            <span className="absolute top-1 right-1 w-1.5 h-1.5 bg-accent rounded-full border border-surface" />
                          )}
                        </Link>
                        <Link
                          to="/profile"
                          title={t('profile') || 'Perfil'}
                          className="h-full aspect-square shrink-0 rounded-sm overflow-hidden border border-border hover:brightness-110 transition-all active:scale-95"
                        >
                          <Avatar src={profile?.avatar_url} className="w-full h-full" />
                        </Link>
                      </>
                    )}
                    <button
                      onClick={() => { setFeedMode(mode); setIsCreateMenuOpen(false); }}
                      aria-pressed={feedMode === mode}
                      className={cn(
                        "flex-1 h-full flex items-center justify-center gap-2 rounded-sm border text-xs font-semibold transition-all active:scale-95",
                        feedMode === mode
                          ? "bg-cta text-cta-foreground border-cta"
                          : "bg-surface-2 text-muted-foreground border-border hover:text-foreground"
                      )}
                    >
                      <Icon size={14} className="shrink-0" />
                      <span className="hidden sm:inline">{label}</span>
                    </button>
                  </React.Fragment>
                ))}
              </div>

              <AnimatePresence initial={false}>
                {isCreateMenuOpen && (
                  <motion.div
                    initial={{ height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ type: "spring", stiffness: 420, damping: 38 }}
                    className="overflow-hidden"
                  >
                    <div className="p-2 pt-0">
                      <button
                        onClick={() => { setIsCreateMenuOpen(false); setShowCreatePost(true); }}
                        className="w-full h-11 flex items-center justify-center gap-2 rounded-sm border border-border bg-surface-2 text-xs font-semibold text-foreground hover:bg-background transition-all active:scale-95"
                      >
                        <FileText size={14} className="text-accent shrink-0" />
                        {t('createPost') || 'Criar Publicação'}
                      </button>
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>

            {/* Transparent backdrop: any tap outside the (now taller) card
                closes the menu, no mousedown listener needed. A sibling of
                the card rather than a child of it, and below its z-20, so it
                never sits on top of the card's own buttons. */}
            <AnimatePresence>
              {isCreateMenuOpen && (
                <motion.div
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setIsCreateMenuOpen(false)}
                  className="fixed inset-0 z-[15]"
                />
              )}
            </AnimatePresence>

            {feedMode === 'video' ? (
              /* The Vídeos tab is the Shorts browse grid. It used to list posts carrying a
                 pasted YouTube link — an older idea of "video post" that predates Shorts
                 and sent people off-platform.
                 Same lg:max-w-[640px]/mx-auto as the mode bar and the text feed's card
                 list above — the grid must stay on the feed's centre column rather than
                 stretching to the full col-span-8 slot whenever the bar above it narrows. */
              <div className="lg:max-w-[640px] lg:mx-auto">
              <ShortsGrid
                items={shortsGridItems}
                tokens={shortsGridTokens}
                loading={isLoadingShortsGrid}
                emptyMessage={t('noShortsYet') || 'Ainda não há Shorts para mostrar.'}
                onSelect={(short) => {
                  setShortsSource('browse');
                  setSelectedShortToken(shortsGridTokens[short.id]);
                  setSelectedShort(short);
                }}
              />
              </div>
            ) : (
            <div
              className="flex flex-col gap-1 sm:gap-[10px] relative overflow-hidden lg:max-w-[640px] lg:mx-auto"
            >
              {/* Mobile keeps every card's own rounded corners/border/container
                  inset — only the gap between cards shrinks (10px -> 4px) so
                  they read as tightly packed instead of loosely scattered.
                  Desktop (sm+) is unchanged at the original 10px gap. */}
              <div className="relative z-10 flex flex-col gap-1 sm:gap-[10px]">
                {visibleItems.map((item, index) => {
                  // Match each type explicitly. A catch-all `else` here is what made a
                  // stale cached item render as the wrong card entirely — an unknown
                  // shape must render nothing, never fall through to another card.
                  if (item.type === 'post') {
                    // A poll post gets its own compact, EventFeedCard-style preview in
                    // the feed — question + vote count, click-through to the permalink
                    // — rather than the full interactive voting UI PostCard renders
                    // inline for every other post type. Voting, results and comments
                    // all live on /post/:id, where PostCard renders the full poll.
                    if (item.poll) {
                      return (
                        <PollFeedCard key={item.id} post={item} session={session} className="mb-0" />
                      );
                    }
                    return (
                      <PostCard key={item.id} post={item} session={session} className="mb-0" priority={index === 0} />
                    );
                  }
                  if (item.type === 'viral_shorts') {
                    return (
                      <ViralShortsRow
                        key={item.id}
                        className="mb-0"
                        enabled={!isAnonymous}
                        onSelect={(short, token) => {
                          setShortsSource('viral');
                          setSelectedShortToken(token);
                          setSelectedShort(short);
                        }}
                      />
                    );
                  }
                  if (item.type === 'turismo_journey') {
                    return (
                      <TurismoJourneyFeedCard key={item.id} journey={item} session={session} className="mb-0" />
                    );
                  }
                  if (item.type === 'turismo_group' && item.posts?.length > 0) {
                    // Re-filtered at render, not only at fetch: this item can
                    // come from a persisted snapshot written before the tab
                    // was closed, and the stories inside it may have expired
                    // in the meantime. Hide the whole card if nothing is left.
                    // `item` is `any` (the feed carries heterogeneous item
                    // types), so the generic has nothing to infer from —
                    // annotated explicitly rather than letting it collapse to
                    // the bare constraint type.
                    const activeGroupPosts = filterActiveStories<any>(item.posts);
                    if (activeGroupPosts.length === 0) return null;
                    return (
                      <div key={item.id} className="mb-0">
                        <TurismoFeedCard posts={activeGroupPosts} session={session} className="mb-0" />
                      </div>
                    );
                  }
                  if (item.type === 'event_group' && item.events?.length > 0) {
                    return (
                      <EventFeedCard key={item.id} events={item.events} session={session} className="mb-0" />
                    );
                  }
                  if (item.type === 'help_request_group' && item.requests?.length > 0) {
                    return (
                      <CommunityHelpFeedCard key={item.id} requests={item.requests} className="mb-0" />
                    );
                  }
                  if (item.type === 'ad') {
                    return (
                      <AdFeedCard key={item.id} ad={item.ad} className="mb-0" />
                    );
                  }
                  return null;
                })}
              </div>
            </div>
            )}

            {/* Infinite Scroll Loader. Shared by both tabs — `active*` resolves to
                whichever query is currently on screen. */}
            <div ref={loaderRef} className="py-8 flex justify-center w-full">
              {activeIsFetchingNextPage && (
                <div className="w-full space-y-4">
                  <PostSkeleton />
                </div>
              )}
              {!activeHasNextPage && (feedMode === 'video' ? shortsGridItems.length > 0 : visibleItems.length > 0) && (
                <p className="text-muted-foreground text-sm">{t('noMorePosts') || 'Você chegou ao fim do feed.'}</p>
              )}
            </div>
          </div>
        </div>

        {/* Right Column: News, Jobs, Accommodations, Blog Articles & Specialists.
            The negative margin lifts it over the full-bleed stories gallery above,
            the same trick the feed column uses with -mt-12. It is exactly the
            gallery's own height (StoriesCoverflow: h-[220px] sm:h-[260px], and this
            column only renders at lg), which lands the first card at the wrapper's
            own py-4 — so `top-4` below matches its resting position and the column
            does not jump when it starts sticking.

            Keep the three in step. This was -mt-[328px], tuned back when the gallery
            was 320px tall and a 48px site header sat above it; the gallery later
            shrank to 260px and Home lost its header, which left the first card
            starting 52px ABOVE the viewport and permanently clipped.
            `self-start` keeps it from stretching, which is what `sticky` needs.

            It also scrolls on its own: capped to the viewport (minus the 16px above
            and a matching 16px below) and `overflow-y-auto`, so a rail taller than
            the screen is reachable instead of having its bottom pinned out of view.
            `overscroll-contain` is what makes that scroll take priority under the
            cursor — without it the browser chains the leftover delta to the page, so
            reaching the rail's end would yank the whole feed. Over the feed itself
            nothing changes: that is still the normal page scroll. */}
        <div className="lg:col-span-4 w-full max-w-[340px] ml-auto space-y-4 hidden lg:flex flex-col self-start sticky top-4 -mt-[260px] z-20 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain custom-scrollbar">
          
          {/* 1. PLANTÃO DE NOTÍCIAS (News Section) */}
          <div className="bg-surface border border-border/50 rounded-sm p-5">
            <div className="flex items-center justify-between gap-2 mb-4 border-b border-border/50 pb-3">
              <div className="flex items-center gap-2">
                <Rss size={16} className="text-accent animate-pulse" />
                <h3 className="text-xs font-semibold text-foreground">{t('breakingNews')}</h3>
              </div>
              <Link to="/blog" className="text-sm font-semibold text-accent hover:underline flex items-center gap-0.5">
                {t('viewAllFem')} <ChevronRight size={10} />
              </Link>
            </div>
            
            {loadingSidebar ? (
              <div className="space-y-4 animate-pulse">
                {[1, 2].map(i => (
                  <div key={i} className="h-16 bg-surface-2 rounded-sm" />
                ))}
              </div>
            ) : sidebarNews.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noNewsAvailable')}</p>
            ) : (
              <div className="space-y-4">
                {sidebarNews.map((news) => (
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
                    className="group cursor-pointer bg-surface-2/30 p-3 rounded-sm border border-border/50 hover:border-accent/30 focus-visible:border-accent/50 focus-visible:outline-none transition-all flex gap-3"
                  >
                    {news.cover_image && (
                      <div className="w-14 h-14 rounded-sm overflow-hidden shrink-0 bg-surface-2 border border-border/50">
                        <img src={news.cover_image} alt={news.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" referrerPolicy="no-referrer" loading="lazy" decoding="async" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className={cn(
                            "text-xs font-semibold px-1.5 py-0.5 rounded-sm",
                            news.urgency === 'alta' ? "bg-accent/20 text-accent" : "bg-surface-2 text-muted-foreground"
                          )}>
                            {news.urgency === 'alta' ? 'Urgente' : 'Notícia'}
                          </span>
                          <span className="text-xs font-semibold text-muted-foreground">{news.category}</span>
                        </div>
                        <h4 className="text-sm font-semibold text-foreground tracking-tight line-clamp-2 group-hover:text-accent transition-colors">{news.title}</h4>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. OPORTUNIDADES DE TRABALHO (Jobs Section) */}
          <div className="bg-surface border border-border/50 rounded-sm p-5">
            <div className="flex items-center justify-between gap-2 mb-4 border-b border-border/50 pb-3">
              <div className="flex items-center gap-2">
                <Briefcase size={16} className="text-accent" />
                <h3 className="text-xs font-semibold text-foreground">{t('recentJobs')}</h3>
              </div>
              <Link to="/jobs" className="text-sm font-semibold text-accent hover:underline flex items-center gap-0.5">
                {t('viewAllPlural')} <ChevronRight size={10} />
              </Link>
            </div>
            
            {loadingSidebar ? (
              <div className="space-y-4 animate-pulse">
                {[1, 2].map(i => (
                  <div key={i} className="h-16 bg-surface-2 rounded-sm" />
                ))}
              </div>
            ) : sidebarJobs.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noRecentVacancies')}</p>
            ) : (
              <div className="space-y-3">
                {sidebarJobs.map((job) => (
                  <div 
                    key={job.id}
                    onClick={() => navigate(`/jobs/${job.id}`)}
                    className="group cursor-pointer bg-surface-2/30 p-3 rounded-sm border border-border/50 hover:border-accent/30 transition-all flex flex-col justify-between"
                  >
                    <div>
                      <h4 className="text-sm font-semibold text-foreground tracking-tight line-clamp-1 group-hover:text-accent transition-colors">{job.title}</h4>
                      <p className="text-xs text-muted-foreground font-bold mt-0.5 flex items-center gap-1">
                        <MapPin size={10} /> {job.location || job.country}
                      </p>
                    </div>
                    <div className="mt-2.5 pt-2 border-t border-border/30 flex items-center justify-between text-xs text-muted-foreground">
                      <span className="font-bold truncate max-w-[120px]">
                        Por {job.author?.full_name || 'Recrutador'}
                      </span>
                      <span className="text-xs font-semibold bg-accent/10 text-accent px-1.5 py-0.5 rounded-sm group-hover:bg-accent group-hover:text-foreground transition-all">
                        {t('applyBtn')}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. ALOJAMIENTOS EM DESTAQUE (Accommodations Section) */}
          <div className="bg-surface border border-border/50 rounded-sm p-5">
            <div className="flex items-center justify-between gap-2 mb-4 border-b border-border/50 pb-3">
              <div className="flex items-center gap-2">
                <Home size={16} className="text-accent" />
                <h3 className="text-xs font-semibold text-foreground">{t('recommendedAccommodations')}</h3>
              </div>
              <Link to="/accommodations" className="text-sm font-semibold text-accent hover:underline flex items-center gap-0.5">
                {t('viewAllPlural')} <ChevronRight size={10} />
              </Link>
            </div>
            
            {loadingSidebar ? (
              <div className="space-y-4 animate-pulse">
                {[1, 2].map(i => (
                  <div key={i} className="h-16 bg-surface-2 rounded-sm" />
                ))}
              </div>
            ) : sidebarAccommodations.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noAccommodationsAvailable')}</p>
            ) : (
              <div className="space-y-3">
                {sidebarAccommodations.map((acc) => (
                  <div 
                    key={acc.id}
                    onClick={() => navigate(`/accommodations/${acc.id}`)}
                    className="group cursor-pointer bg-surface-2/30 p-3 rounded-sm border border-border/50 hover:border-accent/30 transition-all flex gap-3"
                  >
                    {acc.images && acc.images[0] && (
                      <div className="w-14 h-14 rounded-sm overflow-hidden shrink-0 bg-surface-2 border border-border/50">
                        <img src={acc.images[0]} alt={acc.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" referrerPolicy="no-referrer" loading="lazy" decoding="async" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 flex flex-col justify-between">
                      <div>
                        <h4 className="text-sm font-semibold text-foreground tracking-tight line-clamp-1 group-hover:text-accent transition-colors">{acc.title}</h4>
                        <p className="text-xs text-muted-foreground font-bold flex items-center gap-1 mt-0.5">
                          <MapPin size={10} /> {acc.location_city}, {acc.location_country}
                        </p>
                      </div>
                      <div className="flex items-center justify-between mt-1 text-sm font-semibold text-accent">
                        <span>{acc.price} {acc.currency || 'EUR'}</span>
                        <span className="text-xs font-bold text-muted-foreground bg-surface-2 px-1.5 py-0.5 rounded-sm">
                          {acc.property_type}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 4. ARTIGOS DO BLOG (Blog Section) */}
          <div className="bg-surface border border-border/50 rounded-sm p-5">
            <div className="flex items-center justify-between gap-2 mb-4 border-b border-border/50 pb-3">
              <div className="flex items-center gap-2">
                <Globe size={16} className="text-accent" />
                <h3 className="text-xs font-semibold text-foreground">{t('blogArticles')}</h3>
              </div>
              <Link to="/blog" className="text-sm font-semibold text-accent hover:underline flex items-center gap-0.5">
                {t('viewAllPlural')} <ChevronRight size={10} />
              </Link>
            </div>
            
            {loadingSidebar ? (
              <div className="space-y-4 animate-pulse">
                {[1, 2].map(i => (
                  <div key={i} className="h-16 bg-surface-2 rounded-sm" />
                ))}
              </div>
            ) : sidebarArticles.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noArticlesAvailable')}</p>
            ) : (
              <div className="space-y-3">
                {sidebarArticles.map((article) => (
                  <div 
                    key={article.id}
                    onClick={() => navigate(`/blog?slug=${article.slug}`)}
                    className="group cursor-pointer bg-surface-2/30 p-3 rounded-sm border border-border/50 hover:border-accent/30 transition-all flex gap-3"
                  >
                    {article.cover_image && (
                      <div className="w-14 h-14 rounded-sm overflow-hidden shrink-0 bg-surface-2 border border-border/50">
                        <img src={article.cover_image} alt={article.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" referrerPolicy="no-referrer" loading="lazy" decoding="async" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1 flex flex-col justify-between">
                      <div>
                        <div className="flex items-center gap-1.5 mb-1">
                          <span className="text-xs font-semibold text-accent bg-accent/10 px-1.5 py-0.5 rounded-sm">{article.category}</span>
                          <span className="text-xs font-semibold text-muted-foreground">{article.read_time} min</span>
                        </div>
                        <h4 className="text-sm font-semibold text-foreground tracking-tight line-clamp-2 group-hover:text-accent transition-colors">{article.title}</h4>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 5. ESPECIALISTAS RECOMENDADOS (Specialists Section) */}
          <div className="bg-surface border border-border/50 rounded-sm p-5">
            <div className="flex items-center justify-between gap-2 mb-4 border-b border-border/50 pb-3">
              <div className="flex items-center gap-2">
                <Star className="text-accent fill-accent" size={16} />
                <h3 className="text-xs font-semibold text-foreground">{t('recommendedSpecialists')}</h3>
              </div>
              <Link to="/specialists" className="text-sm font-semibold text-accent hover:underline flex items-center gap-0.5">
                {t('viewAllPlural')} <ChevronRight size={10} />
              </Link>
            </div>
            
            {loadingSidebar ? (
              <div className="space-y-4 animate-pulse">
                {[1, 2].map(i => (
                  <div key={i} className="h-16 bg-surface-2 rounded-sm" />
                ))}
              </div>
            ) : sidebarSpecialists.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noSpecialistsAvailable')}</p>
            ) : (
              <div className="space-y-3">
                {sidebarSpecialists.map((spec) => (
                  <div 
                    key={spec.id} 
                    onClick={() => navigate(`/specialists/${spec.id}`)}
                    className="flex items-center justify-between gap-3 bg-surface-2/30 p-2.5 rounded-sm border border-border/50 hover:border-accent/30 transition-all cursor-pointer group"
                  >
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-9 h-9 rounded-full overflow-hidden shrink-0 border border-border/50 bg-surface-2">
                        <Avatar src={spec.logo_url || spec.avatar} className="w-full h-full" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-semibold text-foreground truncate tracking-tight flex items-center gap-1.5 group-hover:text-accent transition-colors">
                          {spec.business_name || spec.name}
                          {spec.is_verified && <CheckCircle2 size={10} className="text-accent fill-current" />}
                        </h4>
                        <p className="text-xs text-muted-foreground truncate font-bold mt-0.5">
                          {spec.categories?.[0] ? translateValue(spec.categories[0]) : 'Especialista'}
                        </p>
                      </div>
                    </div>
                    <ChevronRight size={14} className="text-muted-foreground group-hover:text-foreground transition-colors" />
                  </div>
                ))}
              </div>
            )}
          </div>

        </div>

      </div>
      </div>

      <StoryComposer open={isComposingStory} onClose={() => setIsComposingStory(false)} />

      {/* Opens right here instead of navigating to /profile?create=true first
          — the composer is the same component ProfilePage uses, just mounted
          without the intermediate page hop. */}
      {showCreatePost && (
        <CreatePostModal
          session={session}
          avatarUrl={profile?.avatar_url}
          onClose={() => setShowCreatePost(false)}
        />
      )}

      {selectedShort && (
        // No fallback: the modal paints its own full-screen black surface, and a spinner
        // behind it would flash the feed for one frame on a chunk that is already cached
        // after the first open.
        <Suspense fallback={null}>
        <ShortViewerModal
          shortId={selectedShort.id}
          // Not "for_you": this stream is shorts_browse_feed, which is deliberately
          // unranked and unpersonalized, so bucketing its views with the ranked feed's
          // would quietly distort that feed's own numbers. `direct` is the existing
          // surface for "the viewer picked this exact Short" and is otherwise unused.
          // The DB CHECK on short_view_events.surface allows only these four values.
          surface="direct"
          loadPage={shortsSource === 'viral' ? loadViralPage : loadBrowsePage}
          resetKey={`feed-${shortsSource}-${selectedShort.id}`}
          initialShort={selectedShort}
          initialToken={selectedShortToken}
          emptyMessage={t('noShortsYet') || 'Ainda não há Shorts para mostrar.'}
          onClose={() => setSelectedShort(null)}
        />
        </Suspense>
      )}

      {/* Home news preview. Portals to document.body, so it is unaffected by the sidebar's
          own sticky/overflow context — rendering it inside that rail would clip the sheet
          to a 340px column. Navigation stays here rather than in the modal. */}
      <NewsPreviewModal
        news={previewNews}
        onClose={() => setPreviewNews(null)}
        onRead={(news) => {
          setPreviewNews(null);
          navigate(`/blog?slug=${encodeURIComponent(news.slug)}`);
        }}
      />
    </>
  );
}

