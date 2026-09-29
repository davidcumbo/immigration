import React, { useState, useEffect, useMemo } from 'react';
import { User, Users, MapPin, Calendar, Edit3, Grid, MessageSquare, Share2, Shield, MoreHorizontal, Copy, Check, Loader2, Briefcase, AlertCircle, Clock, PlusCircle, X, MessageCircle, Trash2, Bookmark, Video, Smile, ShoppingBag, Zap, Save, Ticket, Sparkles, Wallet, BookOpen, LayoutDashboard, Compass, Repeat2, Globe, BarChart3, ChevronRight } from 'lucide-react';
import { UiSectionLabel, UiEmptyState } from '../components/ui/Surface';
import { ContactProfileHeader, ContactProfileAction } from '../components/ContactProfileHeader';
import { Avatar } from '../components/Avatar';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { safeHref } from '../lib/safeUrl';
import { openMessages } from '../lib/desktopMessages';
import { businessCache } from '../lib/businessCache';
import { Skeleton, PostSkeleton, ProfileSkeleton } from '../components/ui/Skeleton';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { sensitiveQueryOptions, publicContentQueryOptions } from '../lib/queryOptions';
import { queryKeys } from '../lib/queryKeys';
import { mapSlideRows, POST_SLIDES_SELECT } from '../lib/postSlides';
import { mapPollRow, POLL_SELECT } from '../lib/pollDraft';
import { mapReferencedArticle, POST_REFERENCE_SELECT } from '../lib/postReference';
import { CreatePostModal } from '../components/CreatePostModal';
import { getCachedCanvasEntry, getCanvasCategory, getCanvasManifest, resolveCanvasUrl } from '../lib/canvas/catalog';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { PostCarousel } from '../components/PostCarousel';
import { ShareMenu } from '../components/ShareMenu';
import { UserActionMenu } from '../components/UserActionMenu';
import { AccompanyButton } from '../components/AccompanyButton';
import { CompanionsListSheet } from '../components/CompanionsListSheet';
import { TurismoJourneyFeedCard } from '../components/TurismoJourneyFeedCard';
import { useAuth } from '../lib/AuthContext';
import { useAccompanyRelationship } from '../hooks/useAccompanyRelationship';
import { fetchProfileView } from '../lib/profileViewClient';
import { WORKER_READ_ROUTES_ENABLED } from '../lib/workerReadRoutes';
import { useRouteUiState } from '../hooks/useRouteUiState';
import { shouldShowInitialSkeleton } from '../lib/initialLoading';
import { CoinAmount } from '../components/CoinAmount';

type ProfileTab = 'posts' | 'about' | 'reposts' | 'reservations' | 'saved' | 'journey';
const isProfileTab = (value: unknown): value is ProfileTab =>
  ['posts', 'about', 'reposts', 'reservations', 'saved', 'journey'].includes(String(value));

/** Short "25 Aug" style label for a cover event. Falls back to the raw value
 *  rather than rendering "Invalid Date" if the column is ever malformed. */
function formatCoverEventDate(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
}

export function ProfilePage() {
  const { id: profileId } = useParams();
  const { t, setLanguage } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { session, profile: authenticatedProfile } = useAuth();
  const sessionUser = session?.user;
  const effectiveId = profileId || sessionUser?.id;
  const isOwnProfile = !profileId || profileId === sessionUser?.id;
  const [searchParams, setSearchParams] = useSearchParams();
  const [copied, setCopied] = useState(false);
  const [showProfileShare, setShowProfileShare] = useState(false);
  const [showUserActions, setShowUserActions] = useState(false);
  const [companionsSheet, setCompanionsSheet] = useState<'companions' | 'accompanying' | null>(null);
  const [geminiKey, setGeminiKey] = useState(localStorage.getItem('GEMINI_API_KEY') || '');
  const [showCreatePost, setShowCreatePost] = useState(false);

  const [activeTab, setActiveTab] = useRouteUiState(
    sessionUser?.id,
    profileId ? '/profile/' + profileId : '/profile',
    'tab',
    (isOwnProfile ? 'journey' : 'posts') as ProfileTab,
    isProfileTab,
  );
  const [isActivating, setIsActivating] = useState(false);
  const [activationRequestSent, setActivationRequestSent] = useState(false);
  const [showRejectedModal, setShowRejectedModal] = useState(false);
  const [selectedSavedItem, setSelectedSavedItem] = useState<any | null>(null);
  const [ads, setAds] = useState<any[]>([]);
  // Upcoming events in this member's own country, shown in the cover rotation
  // alongside sponsored slides so the community's calendar reaches them where
  // they already look. Read-only and public — events_select is USING (true).
  const [coverEvents, setCoverEvents] = useState<any[]>([]);
  const [currentAdIndex, setCurrentAdIndex] = useState(0);
  const [isAdPaused, setIsAdPaused] = useState(false);

  useEffect(() => {
    if (!selectedSavedItem) return;

    const previousOverflow = document.body.style.overflow;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelectedSavedItem(null);
    };

    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', closeOnEscape);
    return () => {
      document.body.style.overflow = previousOverflow;
      window.removeEventListener('keydown', closeOnEscape);
    };
  }, [selectedSavedItem]);

  // Opened from PostCard's "Editar" menu (`/profile?edit=<id>`) or from an article's
  // "Criar post com este artigo" button (`/profile?refArticle=<id>`) — CreatePostModal
  // does the actual fetch/authorize/pre-fill itself; this just needs to mount it.
  useEffect(() => {
    if (searchParams.get('edit') || searchParams.get('refArticle')) setShowCreatePost(true);
  }, [searchParams]);
  const { data: profile, isLoading: loadingProfile } = useQuery({
    queryKey: queryKeys.profiles.detail(effectiveId || ''),
    queryFn: async () => {
      if (!effectiveId) return null;
      // Someone else's profile is servable from the Worker's Redis cache — see
      // src/lib/profileViewClient.ts and worker/cache/profileView.ts. Own-profile viewing
      // always uses the direct read below (private tabs need it regardless).
      if (WORKER_READ_ROUTES_ENABLED && !isOwnProfile && session?.access_token) {
        const cached = await fetchProfileView(effectiveId, session.access_token);
        // Cast to match the shape Supabase's typed query below infers — this route returns
        // the same PostgREST rows, just fetched through the Worker's cache instead.
        if (cached) return cached.profile as any;
      }
      if (!isOwnProfile) {
        // Routed through an RPC rather than a direct `profiles` select: a block in either
        // direction must hide the other person's profile page (see
        // 20260910240000_block_hides_profile_page.sql), and profiles' own SELECT policy is
        // USING(true) — correct for rendering authorship elsewhere, wrong for "open this
        // person's profile". The RPC returns null for a block, same as a deleted profile,
        // and the existing `!profile` branch below already renders that.
        const { data, error } = await supabase.rpc('get_profile_by_id', { p_user_id: effectiveId });
        if (error) throw error;
        return data;
      }
      const { data, error } = await supabase
        .from('profiles')
        // Named columns, not `*`: profiles is column-restricted, and a public
        // profile page has no business reading email or the moderation fields.
        .select('id, username, full_name, created_at, role, avatar_url, poster_url, poster_background_id, continent, country, language, preferred_language, theme, gender, birth_date, bio, origin_continent, origin_country, origin_city, current_city, spoken_languages, profession, interests, platform_role, leadership_country_id, leadership_city, appointed_at, appointed_by, community_visas, leadership_country:countries!leadership_country_id(name)')
        .eq('id', effectiveId)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!effectiveId,
    staleTime: 1000 * 60 * 5,
    // The auth bootstrap already fetched the signed-in member's profile. Reuse
    // that data in this same query while it synchronizes instead of flashing a
    // second full-page skeleton. Public profiles still cold-load normally.
    placeholderData:
      isOwnProfile && authenticatedProfile?.id === effectiveId
        ? authenticatedProfile
        : undefined,
  });

  // The cartaz can be a Canvas photo instead of an upload — resolved client-side
  // against the static catalog, never a database query.
  const { data: posterCanvasEntry } = useCanvasEntry((profile as any)?.poster_background_id ?? null);

  const accompanyRel = useAccompanyRelationship(effectiveId, 'profile');

  const { data: communityStats } = useQuery({
    queryKey: queryKeys.profiles.communityStats(effectiveId || ''),
    queryFn: async () => {
      // Never use the shared profile cache here. Live event_participants RLS is
      // viewer-dependent, so caching an admin/organizer result globally would leak attendance.
      const [{ count }, { data: lastAttended }] = await Promise.all([
        supabase.from('event_participants').select('id', { count: 'exact', head: true }).eq('user_id', effectiveId).eq('status', 'presente'),
        supabase.from('event_participants').select('checkin_at, events(title, city)').eq('user_id', effectiveId).eq('status', 'presente').order('checkin_at', { ascending: false }).limit(1).maybeSingle(),
      ]);
      return {
        eventsAttended: count || 0,
        lastEventTitle: (lastAttended as any)?.events?.title || null,
        lastEventCity: (lastAttended as any)?.events?.city || null,
        lastParticipationAt: (lastAttended as any)?.checkin_at || null,
      };
    },
    enabled: !!effectiveId,
    staleTime: 1000 * 60 * 5,
  });

  useEffect(() => {
    if (profile) {
      const fetchAds = async () => {
        const cacheKey = ['profiles', 'cover-ads', profile.continent || '', profile.country || ''] as const;
        const cached = queryClient.getQueryData<any[]>(cacheKey);
        const cachedState = queryClient.getQueryState(cacheKey);
        if (cached) setAds(cached);
        if (cachedState && Date.now() - cachedState.dataUpdatedAt < publicContentQueryOptions().staleTime) return;
        try {
          const now = new Date().toISOString();
          const { data: allAds } = await supabase
            .from('advertisements')
            .select('*')
            .eq('placement', 'cover')
            .eq('status', 'active')
            .gt('expires_at', now);
          
          if (allAds) {
            const filtered = allAds.filter(ad => {
              const continentMatch = !ad.target_continent || ad.target_continent === profile.continent;
              const countryMatch = !ad.target_country || ad.target_country === profile.country;
              return continentMatch && countryMatch;
            });
            setAds(filtered);
            queryClient.setQueryData(cacheKey, filtered);
          }
        } catch (error) {
          console.error('Error fetching ads:', error);
        }
      };
      fetchAds();

      const fetchCoverEvents = async () => {
        if (!profile.country) return;
        const cacheKey = ['profiles', 'cover-events', profile.country] as const;
        const cached = queryClient.getQueryData<any[]>(cacheKey);
        const cachedState = queryClient.getQueryState(cacheKey);
        if (cached) setCoverEvents(cached);
        if (cachedState && Date.now() - cachedState.dataUpdatedAt < publicContentQueryOptions().staleTime) return;
        try {
          // Match the member's country by name via the countries table, then take
          // the soonest upcoming events there. Columns are listed explicitly —
          // select('*') is refused for anon by the column-level grant.
          const { data: countryRow } = await supabase
            .from('countries')
            .select('id')
            .eq('name', profile.country)
            .maybeSingle();
          if (!countryRow) return;

          const today = new Date().toISOString().slice(0, 10);
          const { data: eventRows } = await supabase
            .from('events')
            .select('id, title, city, venue_name, event_date, start_time, category')
            .eq('country_id', countryRow.id)
            .gte('event_date', today)
            .order('event_date', { ascending: true })
            .limit(5);
          const nextEvents = eventRows || [];
          setCoverEvents(nextEvents);
          queryClient.setQueryData(cacheKey, nextEvents);
        } catch (error) {
          console.error('Error fetching cover events:', error);
        }
      };
      fetchCoverEvents();
    }
  }, [profile, queryClient]);

  // Auto-advance the cover slideshow. Pauses while the pointer is over it (or a
  // control has focus) so it can't slide out from under someone mid-interaction.
  // Sponsored slides first, then the soonest upcoming events in this member's
  // country. One rotation, so the cover never shows two competing carousels.
  const coverSlides = useMemo(
    () => [
      ...ads.map((ad: any) => ({ kind: 'ad' as const, key: `ad-${ad.id}`, data: ad })),
      ...coverEvents.map((event: any) => ({ kind: 'event' as const, key: `event-${event.id}`, data: event })),
    ],
    [ads, coverEvents],
  );

  // An index left over from a longer list would point past the end after the
  // slides change, so clamp it whenever the list shrinks.
  useEffect(() => {
    if (currentAdIndex >= coverSlides.length) setCurrentAdIndex(0);
  }, [coverSlides.length, currentAdIndex]);

  useEffect(() => {
    if (coverSlides.length > 1 && !isAdPaused) {
      const timer = setInterval(() => {
        setCurrentAdIndex((prev) => (prev + 1) % coverSlides.length);
      }, 6000);
      return () => clearInterval(timer);
    }
  }, [coverSlides.length, isAdPaused]);

  const { data: businessProfile } = useQuery({
    queryKey: queryKeys.profiles.businessSummary(effectiveId || ''),
    queryFn: async () => {
      if (!effectiveId) return null;
      if (WORKER_READ_ROUTES_ENABLED && !isOwnProfile && session?.access_token) {
        const cached = await fetchProfileView(effectiveId, session.access_token);
        if (cached) return cached.businessProfile as any;
      }
      const { data, error } = await supabase
        .from('business_profiles')
        .select('id, public_id, status, owner_id')
        .eq('owner_id', effectiveId)
        .single();
      if (error && error.code !== 'PGRST116') throw error;
      return data;
    },
    enabled: !!effectiveId,
    staleTime: 1000 * 60 * 10,
  });

  const { data: activationRequest } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.business.activationRequest(businessProfile?.id ?? ''),
    queryFn: async () => {
      if (!isOwnProfile || !businessProfile || !sessionUser) return null;
      const { data, error } = await supabase
        .from('activation_requests')
        .select('*')
        .eq('user_id', sessionUser.id)
        .eq('business_id', businessProfile.id)
        .in('status', ['pending', 'rejected'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: isOwnProfile && !!businessProfile && !!sessionUser,
  });

  useEffect(() => {
    if (activationRequest) {
      if (activationRequest.status === 'pending') {
        setActivationRequestSent(true);
      } else if (activationRequest.status === 'rejected' && businessProfile?.status !== 'active') {
        setShowRejectedModal(true);
      }
    }
  }, [activationRequest, businessProfile?.status]);

  const handleRequestActivation = async () => {
    if (!businessProfile || !sessionUser) return;
    try {
      setIsActivating(true);
      const { error } = await supabase
        .from('activation_requests')
        .insert({
          user_id: sessionUser.id,
          business_id: businessProfile.id,
          status: 'pending',
          reason: 'Owner requested reactivation via profile page.'
        });

      if (error) throw error;
      setActivationRequestSent(true);
      addToast(t('activationRequestSent'), 'success');
    } catch (err) {
      console.error('Error requesting activation:', err);
      addToast(t('errorRequestingActivation'), 'error');
    } finally {
      setIsActivating(false);
    }
  };

  const { data: rawSavedItems = [], isLoading: loadingSaved } = useQuery({
    ...sensitiveQueryOptions(),
    // effectiveId doubles as the viewer's own id here: this query is gated
    // `enabled: isOwnProfile && !!effectiveId` below, and isOwnProfile is by
    // definition only true when effectiveId === the signed-in user's id — so
    // queryKeys.profiles.saved's viewer scoping and this identity coincide.
    queryKey: queryKeys.profiles.saved(effectiveId),
    queryFn: async () => {
      if (!effectiveId) return [];
      const { data, error } = await supabase
        .from('saved_items')
        .select(`
          id,
          item_type,
          created_at,
          post_id,
          job_id,
          accommodation_id,
          message_id,
          direct_message_id,
          journey_id,
          post:posts(
            id, title, content, image_url,
            business:business_profiles(id, business_name, logo_url)
          ),
          job:jobs(
            id, title, description, location, country,
            author:profiles(full_name, avatar_url)
          ),
          accommodation:accommodations(
            id, title, description, images, location_city, location_country,
            profiles:owner_id(full_name, avatar_url)
          ),
          message:messages(
            id, body, text, image_url, media_url,
            sender:sender_id(full_name, avatar_url)
          ),
          direct_message:direct_messages(
            id, content,
            sender:sender_id(full_name, avatar_url)
          ),
          journey:turismo_journeys(
            id, title, description, media_url
          )
        `)
        .eq('user_id', effectiveId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    enabled: isOwnProfile && !!effectiveId,
  });
  const savedItems = Array.isArray(rawSavedItems) ? rawSavedItems : [];

  const { data: userPosts, isLoading: loadingPosts } = useQuery({
    queryKey: queryKeys.profiles.posts(effectiveId || ''),
    queryFn: async () => {
      if (!effectiveId) return [];
      let data: any[] | null = null;
      if (WORKER_READ_ROUTES_ENABLED && !isOwnProfile && session?.access_token) {
        const cached = await fetchProfileView(effectiveId, session.access_token);
        if (cached) data = cached.posts;
      }
      if (data === null) {
        const res = await supabase
          .from('posts')
          .select(`
            *,
            author:profiles(name:full_name, avatar:avatar_url, role),
            business:business_profiles(id, name:business_name, avatar:logo_url, is_verified),
            stamps:stamps(author_id),
            comments:comments(id),
            reposts:reposts(author_id),
            ${POST_SLIDES_SELECT}, ${POLL_SELECT}, ${POST_REFERENCE_SELECT}
          `)
          .eq('author_id', effectiveId)
          .is('business_id', null)
          .order('created_at', { ascending: false });

        if (res.error) throw res.error;
        data = res.data;
      }

      return data.map((post: any) => {
        const isBusinessPost = !!post.business_id && !!post.business;
        const authorName = isBusinessPost ? post.business.name : (post.author?.name || t('anonymous'));
        const handle = `@${(authorName || 'anonymous').toLowerCase().replace(/\s+/g, '')}`;
        const isStamped = sessionUser ? post.stamps?.some((s: any) => s.author_id === sessionUser.id) : false;
        const isReposted = sessionUser ? post.reposts?.some((r: any) => r.author_id === sessionUser.id) : false;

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
          },
          content: post.content,
          title: post.title,
          image: post.image_url,
          backgroundId: post.background_id,
          youtube_url: post.youtube_url,
          slides: mapSlideRows(post.slides),
          poll: mapPollRow(post.poll),
          referencedArticle: mapReferencedArticle(post.referenced_article),
          // RLS only returns a non-approved post to its own author (or an admin),
          // so surfacing the state here is safe and tells them where it stands.
          status: post.status,
          moderation_note: post.moderation_note,
          likes: post.stamps?.length || 0,
          comments: post.comments?.length || 0,
          reposts: post.reposts?.length || 0,
          timestamp: post.created_at,
          isStamped: isStamped,
          isReposted: isReposted,
        };
      });
    },
    enabled: !!effectiveId,
    staleTime: 1000 * 60 * 5,
  });

  // "Reposts" tab: posts this profile reposted, newest repost first — not the
  // post's own original timestamp, since repost recency is what the tab is
  // ordered by. Post shape mirrors userPosts above (same PostCard props).
  const { data: userReposts, isLoading: loadingReposts } = useQuery({
    queryKey: queryKeys.profiles.reposts(effectiveId || ''),
    queryFn: async () => {
      if (!effectiveId) return [];
      let data: any[] | null = null;
      if (WORKER_READ_ROUTES_ENABLED && !isOwnProfile && session?.access_token) {
        const cached = await fetchProfileView(effectiveId, session.access_token);
        if (cached) data = cached.reposts;
      }
      if (data === null) {
        const res = await supabase
          .from('reposts')
          .select(`
            created_at,
            post:posts(
              *,
              author:profiles(name:full_name, avatar:avatar_url, role),
              business:business_profiles(id, name:business_name, avatar:logo_url, is_verified),
              stamps:stamps(author_id),
              comments:comments(id),
              reposts:reposts(author_id),
              ${POST_SLIDES_SELECT}, ${POLL_SELECT}, ${POST_REFERENCE_SELECT}
            )
          `)
          .eq('author_id', effectiveId)
          .order('created_at', { ascending: false });

        if (res.error) throw res.error;
        data = res.data;
      }

      // A repost of a since-deleted (or, for the cached other-viewer path, non-approved)
      // post embeds `post: null` — drop those.
      return data
        .filter((row: any) => !!row.post)
        .map((row: any) => {
          const post = row.post;
          const isBusinessPost = !!post.business_id && !!post.business;
          const authorName = isBusinessPost ? post.business.name : (post.author?.name || t('anonymous'));
          const handle = `@${(authorName || 'anonymous').toLowerCase().replace(/\s+/g, '')}`;
          const isStamped = sessionUser ? post.stamps?.some((s: any) => s.author_id === sessionUser.id) : false;
          const isReposted = sessionUser ? post.reposts?.some((r: any) => r.author_id === sessionUser.id) : false;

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
            },
            content: post.content,
            title: post.title,
            image: post.image_url,
            youtube_url: post.youtube_url,
            slides: mapSlideRows(post.slides),
            poll: mapPollRow(post.poll),
            referencedArticle: mapReferencedArticle(post.referenced_article),
            status: post.status,
            moderation_note: post.moderation_note,
            likes: post.stamps?.length || 0,
            comments: post.comments?.length || 0,
            reposts: post.reposts?.length || 0,
            timestamp: post.created_at,
            isStamped: isStamped,
            isReposted: isReposted,
          };
        });
    },
    enabled: !!effectiveId,
    staleTime: 1000 * 60 * 5,
  });

  // Warms the Canvas catalog's per-category shard cache for whichever categories this
  // profile's posts/reposts actually use, so renderProfilePostGrid's synchronous
  // getCachedCanvasEntry lookup below has something to find. Imperative (not the
  // useCanvasCategory hook) because the set of categories to load is itself derived
  // from query data that only exists after render, and the grid function isn't a
  // component — only the category shards actually referenced are fetched, never the
  // whole catalog.
  const [, forceCanvasCacheRerender] = useState(0);
  useEffect(() => {
    const ids = [...(userPosts ?? []), ...(userReposts ?? [])]
      .map((p: any) => p.backgroundId as string | null | undefined)
      .filter((id): id is string => !!id);
    if (ids.length === 0) return;
    let cancelled = false;
    void getCanvasManifest().then(async (manifest) => {
      // Category ids can themselves contain hyphens (e.g. "travel-airports"), so the
      // real category list has to be matched against, not guessed from split('-')[0].
      const categories = new Set(
        ids
          .map((id) => manifest.categories.find((c) => id.startsWith(`${c.id}-`))?.id)
          .filter((c): c is string => !!c)
      );
      await Promise.all([...categories].map((category) => getCanvasCategory(category)));
      // getCanvasCategory populates the module-level entry cache as a side effect,
      // which getCachedCanvasEntry below reads synchronously — this tick is what
      // makes the grid actually re-render and pick the now-cached photos up.
      if (!cancelled) forceCanvasCacheRerender((n) => n + 1);
    });
    return () => { cancelled = true; };
  }, [userPosts, userReposts]);

  const { data: userJourneys, isLoading: loadingJourneys } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.profiles.journeys(effectiveId),
    queryFn: async ({ signal }) => {
      if (!effectiveId) return [];
      let data: any[] | null = null;
      if (WORKER_READ_ROUTES_ENABLED && !isOwnProfile && session?.access_token) {
        const cached = await fetchProfileView(effectiveId, session.access_token);
        if (cached) data = cached.journeys;
      }
      if (data === null) {
        // Cancelled if the visitor navigates away before this resolves — a
        // profile visit that immediately bounces to another page no longer
        // leaves this fetch running to completion for a component that has
        // already unmounted. postgrest-js supports this directly.
        let journeyQuery = supabase
          .from('turismo_journeys')
          .select(`
            *,
            profiles:user_id (
              full_name,
              avatar_url,
              role
            )
          `)
          .eq('user_id', effectiveId)
          .abortSignal(signal);

        // SECURITY FIX: this used to fetch every journey regardless of viewer —
        // drafts included — and rely ENTIRELY on filteredJourneys below to hide
        // them from anyone but the owner. The filter ran only in the render, so
        // the raw, unfiltered response (another user's unpublished drafts) still
        // reached and sat in every visitor's browser and React Query cache,
        // reachable by inspecting either one — the data was transmitted and
        // cached, merely not painted. Filtering here means a draft never leaves
        // the database for a visitor who is not its owner. Matches
        // filteredJourneys' exact predicate: `status === 'published' || !status`.
        if (!isOwnProfile) {
          journeyQuery = journeyQuery.or('status.eq.published,status.is.null');
        }

        const res = await journeyQuery.order('created_at', { ascending: false });
        if (res.error) throw res.error;
        data = res.data;
      }

      return (data || []).map((j: any) => {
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
          timestamp: j.created_at,
          status: j.status
        };
      });
    },
    enabled: !!effectiveId,
  });

  const filteredJourneys = React.useMemo(() => {
    if (!userJourneys) return [];
    if (isOwnProfile) return userJourneys;
    return userJourneys.filter((j: any) => j.status === 'published' || !j.status);
  }, [userJourneys, isOwnProfile]);

  const { data: rawUserBookings = [], isLoading: loadingBookings } = useQuery({
    ...sensitiveQueryOptions(),
    // Same reasoning as saved-items above: gated to isOwnProfile, so
    // effectiveId is always the viewer's own id whenever this actually runs.
    queryKey: queryKeys.bookings.forUser(effectiveId),
    queryFn: async () => {
      if (!effectiveId) return [];
      const { data, error } = await supabase
        .from('bookings')
        .select(`
          id,
          status,
          booking_date,
          booking_time,
          business:business_profiles(id, business_name, logo_url, owner_id),
          service:services(id, title)
        `)
        .eq('user_id', effectiveId)
        .order('booking_date', { ascending: false });
      if (error) throw error;
      return data;
    },
    enabled: isOwnProfile && !!effectiveId,
  });
  const userBookings = Array.isArray(rawUserBookings) ? rawUserBookings : [];

  const { data: userJoinedGroups } = useQuery({
    // Not migrated to queryKeys.profiles.joinedGroups: that factory function
    // is viewer-scoped (built for "MY OWN joined groups"), but this call has
    // no isOwnProfile gate — it runs for any profile, showing that profile's
    // public group affiliations to any visitor. Forcing it into the
    // viewer-scoped factory would misdescribe genuinely public data as
    // private. Left as its existing key; flagged in the Phase 3 report as a
    // factory/call-site mismatch worth reconciling later.
    ...publicContentQueryOptions(),
    queryKey: ['user-joined-groups', effectiveId],
    queryFn: async () => {
      if (!effectiveId) return [];
      try {
        const { data: memberData } = await supabase
          .from('group_members')
          .select('group_id')
          .eq('user_id', effectiveId)
          .limit(10);

        const groupIds = (memberData?.map(m => m.group_id).filter(Boolean) as string[]) || [];
        if (groupIds.length === 0) return [];

        const { data: groupsData } = await supabase
          .from('community_groups')
          .select('id, name, flag')
          .in('id', groupIds)
          .limit(5);

        return groupsData || [];
      } catch (e) {
        console.error('Error fetching user joined groups in ProfilePage:', e);
        return [];
      }
    },
    enabled: !!effectiveId,
  });

  // Sidebar's "Mercado de Emigrantes" preview — real, recent, active listings
  // (was two hardcoded fake items before).
  const { data: marketItems } = useQuery({
    queryKey: ['profile-market-items-preview'],
    queryFn: async () => {
      const { data, error } = await supabase
        .from('market_items')
        .select('id, name, price, image')
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(2);
      if (error) throw error;
      // market_items.price is Postgres `numeric`, which PostgREST serializes as
      // a JSON *string* ("5000.00") rather than a number, so that values it
      // cannot represent exactly as a float are not silently rounded. The
      // preview below formats it with .toFixed, which a string does not have —
      // so leaving the raw row in place throws TypeError mid-render and takes
      // the whole profile page down with it, for a two-item sidebar preview.
      // It only surfaced once someone actually listed an item: before that this
      // query returned [] and the empty branch rendered instead.
      //
      // Normalizing here rather than at the call site is what MarketPage
      // already does with the same column (`price: Number(d.price)`), which is
      // why its own dozen .toFixed calls are safe.
      return (data || []).map((item) => ({ ...item, price: Number(item.price) }));
    },
    staleTime: 1000 * 60 * 5,
  });

  const deleteBookingMutation = useMutation({
    mutationFn: async (bookingId: string) => {
      const { error } = await supabase
        .from('bookings')
        .delete()
        .eq('id', bookingId);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: queryKeys.bookings.forUser(effectiveId) });
    },
  });

  const handleSaveGeminiKey = () => {
    localStorage.setItem('GEMINI_API_KEY', geminiKey);
    addToast(t('geminiKeySaved'), 'success');
  };

  const handleDeleteBooking = (bookingId: string) => {
    if (!confirm(t('confirmDeleteBooking'))) return;
    deleteBookingMutation.mutate(bookingId);
  };

  const handleCopyId = () => {
    const idToCopy = businessProfile?.public_id || `EDX-USR-${profile?.id.slice(0, 6).toUpperCase()}`;
    navigator.clipboard.writeText(idToCopy);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (shouldShowInitialSkeleton(profile, loadingProfile)) {
    return (
      <div className="min-h-screen bg-background text-foreground p-4">
        <div className="max-w-5xl mx-auto space-y-8">
          <ProfileSkeleton />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-4">
              <div className="bg-surface p-6 rounded-xl space-y-4">
                <Skeleton className="h-6 w-32" />
                <Skeleton className="h-10 w-full" />
                <Skeleton className="h-10 w-full" />
              </div>
            </div>
            <div className="lg:col-span-8 space-y-6">
              <PostSkeleton />
              <PostSkeleton />
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center text-foreground">
        <p>{t('profileNotFound')}</p>
      </div>
    );
  }

  const hasAboutInfo = !!(
    profile.bio || profile.profession || profile.current_city || profile.country ||
    profile.origin_city || profile.origin_country ||
    profile.spoken_languages?.length || profile.interests?.length
  );

  // Defined before `aboutInfoRows` because that block now renders it: a const
  // referenced inside another const's JSX has to exist by then or it hits the TDZ.
  const specialistCta = isOwnProfile && (
    businessProfile ? (
      <div className="pt-4 border-t border-border space-y-2">
        <button
          onClick={() => navigate('/dashboard')}
          className="w-full py-3 bg-cta text-cta-foreground text-sm font-bold rounded-sm hover:bg-cta-hover transition-colors"
        >
           {t('specialistDashboard')}
        </button>
        <button
          onClick={() => navigate(`/specialists/${businessProfile.id}`)}
          className="w-full py-3 bg-surface border border-border text-muted-foreground hover:text-foreground text-sm font-semibold rounded-sm hover:bg-surface-2 transition-colors"
        >
           {t('viewBusinessProfile')}
        </button>
      </div>
    ) : (
      <div className="pt-4 border-t border-border">
        <button
          onClick={() => navigate('/register-business')}
          className="w-full py-3 bg-white text-black text-sm font-semibold rounded-sm hover:bg-gray-200 transition-colors"
        >
           {t('becomeSpecialist')}
        </button>
      </div>
    )
  );

  // Everything about the profile, bio first. Rendered in two
  // different spots depending on width: the desktop sidebar card replaces what
  // used to be a static "join your country" promo there; below lg, the sidebar
  // isn't shown at all, so the "Sobre" tab carries the exact same content
  // instead. Only the columns already public on this profile (see the anon
  // column-grant on `profiles`) — gender/birth_date are deliberately never
  // rendered here even though they may be present on `profile` for a signed-in
  // viewer.
  const aboutInfoRows = (
    <>
      {profile.bio && (
        <div className="flex items-start gap-3">
          <BookOpen size={16} className="text-muted-foreground shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{t('bio')}</p>
            <p className="text-sm font-semibold text-foreground whitespace-pre-line">{profile.bio}</p>
          </div>
        </div>
      )}

      {profile.profession && (
        <div className="flex items-start gap-3">
          <Briefcase size={16} className="text-muted-foreground shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{t('profession')}</p>
            <p className="text-sm font-semibold text-foreground">{profile.profession}</p>
          </div>
        </div>
      )}

      {(profile.current_city || profile.country) && (
        <div className="flex items-start gap-3">
          <MapPin size={16} className="text-muted-foreground shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{t('currentLocationLabel')}</p>
            <p className="text-sm font-semibold text-foreground">
              {[profile.current_city, profile.country].filter(Boolean).join(', ')}
            </p>
          </div>
        </div>
      )}

      {(profile.origin_city || profile.origin_country) && (
        <div className="flex items-start gap-3">
          <Compass size={16} className="text-muted-foreground shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{t('placeOfOrigin')}</p>
            <p className="text-sm font-semibold text-foreground">
              {[profile.origin_city, profile.origin_country].filter(Boolean).join(', ')}
            </p>
          </div>
        </div>
      )}

      {profile.spoken_languages?.length > 0 && (
        <div className="flex items-start gap-3">
          <Globe size={16} className="text-muted-foreground shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-muted-foreground mb-1.5">{t('spokenLanguages')}</p>
            <div className="flex flex-wrap gap-1.5">
              {/* Stored as display-ready strings (e.g. "Português"), unlike
                  interests below — never pass these through t(). */}
              {profile.spoken_languages.map((lang: string) => (
                <span key={lang} className="text-xs bg-surface-2 text-muted-foreground px-2 py-0.5 rounded-sm border border-border font-medium">
                  {lang}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {profile.interests?.length > 0 && (
        <div className="flex items-start gap-3">
          <Sparkles size={16} className="text-muted-foreground shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-muted-foreground mb-1.5">{t('areaOfInterest')}</p>
            <div className="flex flex-wrap gap-1.5">
              {/* Stored as i18n keys (e.g. "interestEmployment"), unlike
                  spoken_languages above — always render through t(). */}
              {profile.interests.map((key: string) => (
                <span key={key} className="text-xs bg-accent/10 border border-accent/20 text-accent px-2.5 py-1 rounded-sm font-semibold">
                  #{t(key) || key}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}

      {!hasAboutInfo && (
        <p className="text-xs text-muted-foreground font-semibold text-center py-2">
          {t('nadaParaMostrar') || 'Nada para mostrar aqui ainda...'}
        </p>
      )}

      {/* Absorbed from the old "Sobre o cidadão" card, which duplicated this one:
          it repeated the country already shown above and added only these two
          things. Same row shape as the rows above, so it reads as one card. */}
      <div className="flex items-start gap-3">
        <Calendar size={16} className="text-muted-foreground shrink-0 mt-0.5" />
        <div className="min-w-0">
          <p className="text-xs font-semibold text-muted-foreground">{t('joinedIn')}</p>
          <p className="text-sm font-semibold text-foreground">
            {new Date(profile.created_at).toLocaleDateString()}
          </p>
        </div>
      </div>

      {specialistCta}
    </>
  );

  // The "Sobre" TAB's card, in the reference format (/profile/edit): one field per row, label
  // on the left, value on the right, a hairline between rows, the actions as full-width pills
  // closing the card. Same content and conditions as `aboutInfoRows` above, which the desktop
  // sidebar keeps exactly as it was — the owner asked for the tab cards only.
  const aboutFieldRows = (
    <>
      {profile.bio && (
        <div className="ui-field">
          <span className="ui-field-label ui-field-label--inline">{t('bio')}</span>
          <p className="ui-row-title whitespace-pre-line">{profile.bio}</p>
        </div>
      )}
      {profile.profession && (
        <div className="ui-field">
          <span className="ui-field-label ui-field-label--inline">{t('profession')}</span>
          <p className="ui-row-title">{profile.profession}</p>
        </div>
      )}
      {(profile.current_city || profile.country) && (
        <div className="ui-field">
          <span className="ui-field-label ui-field-label--inline">{t('currentLocationLabel')}</span>
          <p className="ui-row-title">{[profile.current_city, profile.country].filter(Boolean).join(', ')}</p>
        </div>
      )}
      {(profile.origin_city || profile.origin_country) && (
        <div className="ui-field">
          <span className="ui-field-label ui-field-label--inline">{t('placeOfOrigin')}</span>
          <p className="ui-row-title">{[profile.origin_city, profile.origin_country].filter(Boolean).join(', ')}</p>
        </div>
      )}
      {profile.spoken_languages?.length > 0 && (
        <div className="ui-field">
          <span className="ui-field-label ui-field-label--inline">{t('spokenLanguages')}</span>
          {/* Stored as display-ready strings — never through t(). */}
          <div className="ui-chips">
            {profile.spoken_languages.map((lang: string) => <span key={lang} className="ui-chip ui-chip--sm">{lang}</span>)}
          </div>
        </div>
      )}
      {profile.interests?.length > 0 && (
        <div className="ui-field">
          <span className="ui-field-label ui-field-label--inline">{t('areaOfInterest')}</span>
          {/* Stored as i18n keys — always through t(). */}
          <div className="ui-chips">
            {profile.interests.map((key: string) => <span key={key} className="ui-chip ui-chip--sm ui-chip--accent">{t(key) || key}</span>)}
          </div>
        </div>
      )}
      {!hasAboutInfo && (
        <div className="ui-row">
          <p className="ui-row-desc">{t('nadaParaMostrar') || 'Nada para mostrar aqui ainda...'}</p>
        </div>
      )}
      <div className="ui-field">
        <span className="ui-field-label ui-field-label--inline">{t('joinedIn')}</span>
        <p className="ui-row-title">{new Date(profile.created_at).toLocaleDateString()}</p>
      </div>
      {isOwnProfile && (
        <div className="ui-row ui-row--actions">
          {businessProfile ? (
            <>
              <button type="button" onClick={() => navigate('/dashboard')} className="ui-pill ui-pill--primary ui-pill--keep-label w-full">
                {t('specialistDashboard')}
              </button>
              <button type="button" onClick={() => navigate(`/specialists/${businessProfile.id}`)} className="ui-pill ui-pill--keep-label w-full">
                {t('viewBusinessProfile')}
              </button>
            </>
          ) : (
            <button type="button" onClick={() => navigate('/register-business')} className="ui-pill ui-pill--primary ui-pill--keep-label w-full">
              {t('becomeSpecialist')}
            </button>
          )}
        </div>
      )}
    </>
  );

  const getSavedItemPresentation = (saved: any) => {
    const displayText = (value: unknown): string => (
      typeof value === 'string' || typeof value === 'number'
        ? String(value).trim()
        : ''
    );
    const firstText = (...values: unknown[]): string => (
      values.map(displayText).find(Boolean) || ''
    );
    const itemType = displayText(saved?.item_type);
    const type = firstText(itemType.replace(/_/g, ' '), t('savedItem'), 'Item guardado');
    const title = firstText(
      saved?.post?.title,
      saved?.job?.title,
      saved?.accommodation?.title,
      saved?.journey?.title,
      saved?.message?.sender?.full_name,
      saved?.direct_message?.sender?.full_name,
      t('savedItem'),
      'Item guardado',
    );
    const rawDescription = firstText(
      saved?.post?.content,
      saved?.job?.description,
      saved?.accommodation?.description,
      saved?.journey?.description,
      saved?.message?.body,
      saved?.message?.text,
      saved?.direct_message?.content,
    );
    const description = rawDescription
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n')
      .replace(/<[^>]*>/g, ' ')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const accommodationImage = Array.isArray(saved?.accommodation?.images)
      ? saved.accommodation.images.find((value: unknown) => typeof value === 'string')
      : '';
    const rawImage = firstText(
      saved?.post?.image_url,
      saved?.post?.business?.logo_url,
      saved?.job?.author?.avatar_url,
      accommodationImage,
      saved?.accommodation?.profiles?.avatar_url,
      saved?.journey?.media_url,
      saved?.message?.image_url,
      saved?.message?.media_url,
      saved?.message?.sender?.avatar_url,
      saved?.direct_message?.sender?.avatar_url,
    );
    const image = safeHref(rawImage, { allowRelative: true }) || '';
    const context = firstText(
      saved?.post?.business?.business_name,
      [firstText(saved?.job?.location), firstText(saved?.job?.country)].filter(Boolean).join(', '),
      saved?.job?.author?.full_name,
      [firstText(saved?.accommodation?.location_city), firstText(saved?.accommodation?.location_country)].filter(Boolean).join(', '),
      saved?.message?.sender?.full_name,
      saved?.direct_message?.sender?.full_name,
    );

    const idsByType: Record<string, unknown> = {
      post: saved?.post_id,
      job: saved?.job_id,
      accommodation: saved?.accommodation_id,
      journey: saved?.journey_id,
    };
    const itemId = displayText(idsByType[itemType]);
    const safeItemId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(itemId)
      ? itemId
      : '';
    const destination = itemType === 'post' && safeItemId
      ? `/post/${safeItemId}`
      : itemType === 'job' && safeItemId
        ? `/jobs/${safeItemId}`
        : itemType === 'accommodation' && safeItemId
          ? `/accommodations/${safeItemId}`
          : itemType === 'journey' && safeItemId
            ? `/turismo/jornada/${safeItemId}`
            : itemType === 'message' || itemType === 'direct_message'
              ? '/messages'
              : '#';

    return { type, title, description, image, context, destination };
  };
  const renderProfilePostGrid = (posts: any[]) => (
    <div className="grid grid-cols-3 gap-[2px] bg-background sm:gap-1">
      {posts.map((post: any) => {
        // Best-effort synchronous lookup (no hook — this is a plain map callback, not
        // a component): resolves instantly if the Canvas catalog is already warm from
        // elsewhere in this session, otherwise this tile falls back to the plain-text
        // treatment below until a full visit re-renders it with the photo.
        const cachedCanvasEntry = post.backgroundId ? getCachedCanvasEntry(post.backgroundId) : null;
        const coverImage = post.image || post.cover_image || (cachedCanvasEntry ? resolveCanvasUrl(cachedCanvasEntry, 'thumb') : '');
        const plainText = String(post.poll?.question || post.title || post.content || 'Publicação')
          .replace(/<[^>]*>/g, ' ')
          .replace(/\s+/g, ' ')
          .trim();

        return (
          <Link
            key={post.id}
            to={`/post/${post.id}`}
            aria-label={plainText || 'Abrir publicação'}
            className="group relative aspect-square min-w-0 overflow-hidden bg-surface-2 focus:outline-none focus:ring-2 focus:ring-inset focus:ring-accent"
          >
            {coverImage ? (
              <img src={coverImage} alt="" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" loading="lazy" referrerPolicy="no-referrer" />
            ) : (
              <div className="flex h-full w-full items-center justify-center p-3 text-center">
                <span className="line-clamp-5 text-[11px] font-bold leading-relaxed text-foreground sm:text-sm">
                  {plainText || 'Publicação'}
                </span>
              </div>
            )}

            {(post.youtube_url || post.poll || (post.slides?.length || 0) > 1) && (
              <span className="absolute right-2 top-2 rounded-sm bg-black/70 p-1.5 text-white">
                {post.youtube_url ? <Video size={14} /> : post.poll ? <BarChart3 size={14} /> : <Grid size={14} />}
              </span>
            )}

            <span className="absolute inset-x-0 bottom-0 translate-y-full bg-black/80 px-3 py-2 text-xs font-bold text-white transition-transform duration-200 group-hover:translate-y-0 group-focus:translate-y-0">
              <span className="line-clamp-1">{plainText || 'Publicação'}</span>
            </span>
          </Link>
        );
      })}
    </div>
  );

  // Sidebar cards. Rendered in the desktop-only <aside> (the specialist page
  // has the same sticky, desktop-only aside) and — below lg, where that aside
  // never renders — inside the "Sobre" tab, so nothing is lost on mobile.
  const sidebarCards = (
    <>
    {/* Marketplace Card */}
    <div className="bg-surface border border-border rounded-sm overflow-hidden">
      <div className="p-3 border-b border-border flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground">{t('mercadoAfro') || 'Mercado de Emigrantes'}</h3>
        <Link to="/market" className="text-sm font-semibold text-accent hover:underline transition-colors">{t('verGanhos') || 'Ver Ganhos'}</Link>
      </div>
      <div className="p-2 space-y-2">
        {!marketItems || marketItems.length === 0 ? (
          <div className="p-4 text-center bg-background/20 border border-border rounded-sm">
            <p className="text-xs text-muted-foreground font-semibold">{t('noItemsAvailable') || 'Sem itens disponíveis'}</p>
          </div>
        ) : (
          marketItems.map((item: any) => (
            <Link
              key={item.id}
              to="/market"
              className="flex gap-3 p-2 bg-surface-2 rounded-sm border border-border hover:border-muted-foreground transition-colors group"
            >
              <div className="w-12 h-12 bg-surface rounded-sm overflow-hidden border border-border shrink-0">
                <img src={item.image} alt={item.name} className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" referrerPolicy="no-referrer" />
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="text-sm font-semibold text-foreground leading-tight line-clamp-1">{item.name}</h4>
                <p className="text-sm font-semibold text-accent mt-0.5"><CoinAmount value={item.price} decimals={1} /></p>
              </div>
            </Link>
          ))
        )}
      </div>
    </div>

    {/* My Groups Card */}
    <div className="bg-surface border border-border rounded-sm overflow-hidden">
      <div className="p-3 border-b border-border flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Users size={12} className="text-accent" />
          {t('myGroups')}
        </h3>
        <Link to="/my-groups" className="text-xs font-semibold text-accent hover:underline transition-colors">
          {t('viewAllPlural')}
        </Link>
      </div>
      <div className="p-2 space-y-1.5">
        {!userJoinedGroups || userJoinedGroups.length === 0 ? (
          <div className="p-4 text-center bg-background/20 border border-border rounded-sm">
            <p className="text-xs text-muted-foreground font-semibold">{t('noGroupFound')}</p>
          </div>
        ) : (
          userJoinedGroups.map((group: any) => (
            <Link 
              key={group.id}
              to={`/chat-group/${group.id}`}
              className="flex items-center gap-3 p-2 bg-surface-2 rounded-sm border border-border hover:border-muted-foreground transition-colors group"
            >
              <div className="w-8 h-8 rounded-sm bg-surface border border-border flex items-center justify-center text-sm font-bold text-foreground">
                {group.flag ? group.flag : group.name?.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="text-sm font-semibold truncate text-foreground">r/{group.name?.replace(/\s+/g, '')}</h4>
                <span className="text-xs text-muted-foreground font-semibold">{t('activeCommunity')}</span>
              </div>
            </Link>
          ))
        )}
      </div>
    </div>

    {/* My Hired Services (Bookings) */}
    <div className="bg-surface border border-border rounded-sm overflow-hidden">
      <div className="p-3 border-b border-border flex items-center justify-between">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
          <Briefcase size={12} className="text-accent" />
          {t('services')}
        </h3>
        {userBookings.length > 0 && (
          <Link
            to="/services"
            className="text-xs font-semibold text-accent hover:underline transition-colors"
          >
            {t('viewAllPlural')}
          </Link>
        )}
      </div>
      <div className="p-2 space-y-1.5">
        {!userBookings || userBookings.length === 0 ? (
          <div className="p-4 text-center bg-background/20 border border-border rounded-sm">
            <p className="text-xs text-muted-foreground font-semibold">{t('noServiceHired')}</p>
          </div>
        ) : (
          userBookings.slice(0, 5).map((booking: any) => (
            <div 
              key={booking.id}
              className="flex items-center gap-3 p-2 bg-surface-2 rounded-sm border border-border hover:border-muted-foreground transition-colors group"
            >
              <div className="w-8 h-8 rounded-sm bg-surface border border-border overflow-hidden flex items-center justify-center">
                <img 
                  src={booking.business?.logo_url || 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?q=80&w=150'} 
                  alt={booking.business?.business_name} 
                  className="w-full h-full object-cover opacity-80"
                />
              </div>
              <div className="flex-1 min-w-0">
                <h4 className="text-sm font-semibold truncate text-foreground leading-tight">{booking.service?.title}</h4>
                <p className="text-xs text-accent font-semibold mt-0.5">{booking.business?.business_name}</p>
              </div>
              <span className={cn(
                "text-xs px-1.5 py-0.5 rounded-sm font-semibold border",
                booking.status === 'approved' ? "bg-accent/10 text-accent border-accent/20" : 
                booking.status === 'pending' ? "bg-accent/10 text-accent border-accent/20" : 
                "bg-accent/10 text-accent border-accent/20"
              )}>
                {booking.status === 'approved' ? t('confirmed') : 
                 booking.status === 'rejected' ? t('rejected') : t('pending')}
              </span>
            </div>
          ))
        )}
      </div>
    </div>

    {/* The "Sobre o cidadão" card that used to close this list is gone: it was a
        second About card in the same column, repeating the country the "Sobre"
        card already shows. Its two unique pieces — the join date and the
        specialist CTA — moved into `aboutInfoRows`, so they still reach both the
        desktop sidebar and the mobile "Sobre" tab. */}
    </>
  );

  // The same three cards for the "Sobre" TAB (below lg), in the reference format: each one
  // introduced by its section label, its items as rows of one card (a picture, the words, a
  // chevron) instead of little boxes, its "see all" as the card's last row. The desktop aside
  // keeps `sidebarCards` above, unchanged.
  const tabSidebarCards = (
    <>
      <UiSectionLabel>{t('mercadoAfro') || 'Mercado de Emigrantes'}</UiSectionLabel>
      <section className="ui-card ui-liquid">
        {!marketItems || marketItems.length === 0 ? (
          <div className="ui-row">
            <p className="ui-row-desc">{t('noItemsAvailable') || 'Sem itens disponíveis'}</p>
          </div>
        ) : (
          marketItems.map((item: any) => (
            <Link key={item.id} to="/market" className="ui-row ui-row--media">
              <span className="ui-row-thumb">
                <img src={item.image} alt={item.name} referrerPolicy="no-referrer" />
              </span>
              <span className="min-w-0">
                <span className="ui-row-title block truncate">{item.name}</span>
                <span className="ui-row-desc block"><CoinAmount value={item.price} decimals={1} /></span>
              </span>
              <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />
            </Link>
          ))
        )}
        <Link to="/market" className="ui-row">
          <span className="ui-row-title">{t('verGanhos') || 'Ver Ganhos'}</span>
          <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />
        </Link>
      </section>

      <UiSectionLabel>{t('myGroups')}</UiSectionLabel>
      <section className="ui-card ui-liquid">
        {!userJoinedGroups || userJoinedGroups.length === 0 ? (
          <div className="ui-row">
            <p className="ui-row-desc">{t('noGroupFound')}</p>
          </div>
        ) : (
          userJoinedGroups.map((group: any) => (
            <Link key={group.id} to={`/chat-group/${group.id}`} className="ui-row ui-row--media">
              <span className="ui-row-thumb">{group.flag ? group.flag : group.name?.charAt(0).toUpperCase()}</span>
              <span className="min-w-0">
                <span className="ui-row-title block truncate">r/{group.name?.replace(/\s+/g, '')}</span>
                <span className="ui-row-desc block">{t('activeCommunity')}</span>
              </span>
              <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />
            </Link>
          ))
        )}
        <Link to="/my-groups" className="ui-row">
          <span className="ui-row-title">{t('viewAllPlural')}</span>
          <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />
        </Link>
      </section>

      <UiSectionLabel>{t('services')}</UiSectionLabel>
      <section className="ui-card ui-liquid">
        {!userBookings || userBookings.length === 0 ? (
          <div className="ui-row">
            <p className="ui-row-desc">{t('noServiceHired')}</p>
          </div>
        ) : (
          userBookings.slice(0, 5).map((booking: any) => (
            <div key={booking.id} className="ui-row ui-row--media">
              <span className="ui-row-thumb">
                <img
                  src={booking.business?.logo_url || 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?q=80&w=150'}
                  alt={booking.business?.business_name}
                />
              </span>
              <span className="min-w-0">
                <span className="ui-row-title block truncate">{booking.service?.title}</span>
                <span className="ui-row-desc block truncate">{booking.business?.business_name}</span>
              </span>
              <span className="ui-chip ui-chip--sm ui-chip--accent">
                {booking.status === 'approved' ? t('confirmed') : booking.status === 'rejected' ? t('rejected') : t('pending')}
              </span>
            </div>
          ))
        )}
        {userBookings.length > 0 && (
          <Link to="/services" className="ui-row">
            <span className="ui-row-title">{t('viewAllPlural')}</span>
            <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />
          </Link>
        )}
      </section>
    </>
  );

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 20 }}
      className="contact-profile-page min-h-screen overflow-y-auto overflow-x-hidden"
    >
      <div className="contact-profile-layout">
        {/* Main Content (Split Layout starting from top) */}
        <div className="contact-profile-columns">

          {/* Main profile column. Same shell as the specialist page
              (BusinessPage.tsx): cover, identity block, tabs, content — so both
              profiles read identically. */}
          <main className="min-w-0">

            {/* Action row = real actions only; the tab bar owns navigation, so a
                button never appears in both. Own-only sections sit in the menu
                to keep the tab bar identical for visitors. */}
            <ContactProfileHeader
              name={profile.full_name || 'Utilizador'}
              avatar={profile.avatar_url}
              backgroundImage={(posterCanvasEntry && resolveCanvasUrl(posterCanvasEntry, 'preview')) || profile.poster_url || profile.avatar_url}
              verified={profile.role === 'admin'}
              backLabel={t('back') || 'Voltar'}
              optionsLabel={t('userOptions') || 'Opções'}
              onBack={() => navigate(-1)}
              subtitle={<>                {(profile.platform_role === 'leader' || profile.platform_role === 'coordinator') ? (
                  isOwnProfile ? (
                    <button
                      type="button"
                      onClick={() => navigate('/community-management')}
                      title={t('communityManagement')}
                      className="text-sm text-muted-foreground"
                    >
                      {profile.platform_role === 'leader'
                        ? `${t('officialNationalLeaderBadge')}${profile.leadership_country?.name ? ` — ${profile.leadership_country.name}` : ''}`
                        : `${t('officialCoordinatorBadge')}${[profile.leadership_city, profile.leadership_country?.name].filter(Boolean).length ? ` — ${[profile.leadership_city, profile.leadership_country?.name].filter(Boolean).join(', ')}` : ''}`}
                    </button>
                  ) : (
                    <p className="text-sm text-muted-foreground">
                      {profile.platform_role === 'leader'
                        ? `${t('officialNationalLeaderBadge')}${profile.leadership_country?.name ? ` — ${profile.leadership_country.name}` : ''}`
                        : `${t('officialCoordinatorBadge')}${[profile.leadership_city, profile.leadership_country?.name].filter(Boolean).length ? ` — ${[profile.leadership_city, profile.leadership_country?.name].filter(Boolean).join(', ')}` : ''}`}
                    </p>
                  )
                ) : profile.profession ? (
                  <p className="text-sm text-muted-foreground">{profile.profession}</p>
                ) : null}</>}
              toolbarContent={
                <div className="contact-profile-metrics contact-profile-toolbar-metrics">
                  <button type="button" onClick={() => setActiveTab('posts')}>
                    <span>{userPosts?.length || 0}</span>
                    <span>{t('profilePostsMetric') || 'Posts'}</span>
                  </button>
                  <button type="button" onClick={() => setCompanionsSheet('accompanying')}>
                    <span>{accompanyRel.accompanyingCount ?? 0}</span>
                    <span>{t('accompanying') || 'Acompanhando'}</span>
                  </button>
                  <button type="button" onClick={() => setCompanionsSheet('companions')}>
                    <span>{accompanyRel.companionCount ?? 0}</span>
                    <span>{t('companions') || 'Companheiros'}</span>
                  </button>
                </div>
              }
              options={isOwnProfile ? <>
                <button type="button" onClick={() => setActiveTab('reservations')}><Ticket size={18} />{t('reservations') || 'Reservas'}</button>
                <button type="button" onClick={() => setActiveTab('saved')}><Bookmark size={18} />{t('saved') || 'Salvos'}</button>
              </> : (
                <button type="button" onClick={() => setShowUserActions(true)}><Shield size={18} />{t('userOptions') || 'Opções'}</button>
              )}
              actions={isOwnProfile ? <>
                <ContactProfileAction icon={<Edit3 />} label={t('editProfile') || 'Editar perfil'} onClick={() => navigate('/profile/edit')} />
                <ContactProfileAction icon={<Share2 />} label={t('share') || 'Partilhar'} onClick={() => setShowProfileShare(true)} />
              </> : <>
                <ContactProfileAction icon={<MessageCircle />} label={t('message') || 'Mensagem'} onClick={() => openMessages(navigate, `/messages?type=user&id=${profile.id}`)} />
                <ContactProfileAction icon={<Share2 />} label={t('share') || 'Partilhar'} onClick={() => setShowProfileShare(true)} />
              </>}
            >
              {!isOwnProfile && <div className="flex justify-center"><AccompanyButton userId={profile.id} userName={profile.full_name} surface="profile" /></div>}


              {((profile.community_visas || 0) > 0 || (communityStats?.eventsAttended || 0) > 0) && (
                <button type="button" onClick={() => isOwnProfile && navigate('/profile/community')} disabled={!isOwnProfile} className="contact-profile-card ui-liquid flex items-center justify-center gap-3 text-sm font-bold">
                  <Users size={20} />{t('inPersonCommunityMember') || 'Membro da Comunidade Presencial'}
                </button>
              )}
            </ContactProfileHeader>
            <AnimatePresence>
              {showProfileShare && <ShareMenu url={window.location.href} title={profile.full_name || 'Utilizador'} onClose={() => setShowProfileShare(false)} />}
            </AnimatePresence>
            {coverSlides.length > 0 && (<>            <section
              className="contact-profile-cover ui-liquid"
              onMouseEnter={() => setIsAdPaused(true)}
              onMouseLeave={() => setIsAdPaused(false)}
              onFocusCapture={() => setIsAdPaused(true)}
              onBlurCapture={() => setIsAdPaused(false)}
            >
              {coverSlides.length > 0 && (
                <PostCarousel
                  activeIndex={currentAdIndex}
                  onIndexChange={setCurrentAdIndex}
                  showIndicator={coverSlides.length > 1}
                  indicatorText={t('profileCoverClickCta') || 'CLICK!'}
                  showProgress={coverSlides.length > 1}
                  enableKeyboard={coverSlides.length > 1}
                  staticHeight
                  className="h-full"
                  ariaLabel={t('sponsored')}
                >
                  {coverSlides.map((slide) => {
                    if (slide.kind === 'ad') {
                      const ad: any = slide.data;
                      return (
                        <div key={slide.key} className="w-full h-full relative">
                          {ad.type === 'image' ? (
                            <img
                              src={ad.image_url}
                              alt={t('adAlt')}
                              className="w-full h-full object-cover"
                              referrerPolicy="no-referrer"
                            />
                          ) : (
                            <div className="w-full h-full flex flex-col items-center justify-center bg-surface-2/95 text-center p-4">
                              <h2 className="text-xl md:text-2xl font-semibold text-foreground mb-1 tracking-tighter line-clamp-1">{ad.title}</h2>
                              <p className="max-w-2xl text-muted-foreground text-xs font-medium mb-2 leading-relaxed line-clamp-1 md:line-clamp-2">{ad.content}</p>
                            </div>
                          )}
                        </div>
                      );
                    }

                    const event: any = slide.data;
                    return (
                      <Link
                        key={slide.key}
                        to={`/eventos/${event.id}`}
                        className="w-full h-full relative flex flex-col items-center justify-center bg-surface-2/95 text-center p-4 group/event"
                      >
                        <span className="mb-2 inline-flex items-center gap-1.5 rounded-sm border border-white/20 bg-black/40 px-2 py-0.5 text-xs font-bold text-white/80 backdrop-blur-md">
                          <Calendar size={11} />
                          {formatCoverEventDate(event.event_date)}
                          {event.start_time ? ` · ${String(event.start_time).slice(0, 5)}` : ''}
                        </span>
                        <h2 className="text-xl md:text-2xl font-semibold text-foreground mb-1 tracking-tighter line-clamp-1 group-hover/event:underline">
                          {event.title}
                        </h2>
                        <p className="max-w-2xl text-muted-foreground text-xs font-medium leading-relaxed line-clamp-1">
                          {[event.venue_name, event.city].filter(Boolean).join(', ')}
                        </p>
                      </Link>
                    );
                  })}
                </PostCarousel>
              )}

            </section></>)}
                          <nav
                aria-label={t('profileNavigation') || 'Conteúdo do perfil'}
                className="contact-profile-tabs ui-liquid"
              >
                <div className="flex items-center overflow-x-auto scrollbar-hide">
                  {[
                    { id: 'posts', label: t('posts') || 'Posts', icon: Grid, hideOnDesktop: false },
                    // Desktop already shows this in the sidebar card — the tab
                    // is only needed below lg:, where that sidebar isn't shown.
                    { id: 'about', label: t('about') || 'Sobre', icon: User, hideOnDesktop: true },
                    { id: 'reposts', label: t('reposts') || 'Reposts', icon: Repeat2, hideOnDesktop: false },
                    { id: 'journey', label: t('journey') || 'Jornada', icon: Compass, hideOnDesktop: false },
                    // Own-only sections are opened from the "…" menu; the tab
                    // only joins the bar once selected, so it can stay highlighted.
                    isOwnProfile && activeTab === 'saved' && { id: 'saved', label: t('saved') || 'Salvos', icon: Bookmark, hideOnDesktop: false },
                    isOwnProfile && activeTab === 'reservations' && { id: 'reservations', label: t('reservations') || 'Reservas', icon: Ticket, hideOnDesktop: false }
                  ].filter((tab): tab is { id: string; label: string; icon: typeof Grid; hideOnDesktop: boolean } => !!tab).map((tab) => (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id as any)}
                      title={tab.label}
                      aria-label={tab.label}
                      aria-current={activeTab === tab.id ? 'page' : undefined}
                      className={cn(
                        "relative flex min-w-[64px] flex-1 shrink-0 items-center justify-center gap-1.5 px-2 py-3 text-xs font-semibold transition-colors sm:gap-2",
                        tab.hideOnDesktop && "lg:hidden",
                        activeTab === tab.id
                          ? "text-foreground"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      <tab.icon size={16} className="shrink-0" />
                      <span className="hidden sm:inline">{tab.label}</span>

                    </button>
                  ))}
                </div>
              </nav>


            {/* Dynamic Content Area inside Left Column */}
            <div className="mt-6">
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTab}
                  initial={{ opacity: 0, x: 20 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: -20 }}
                  transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                >
                {activeTab === 'posts' && (
                  <div className="space-y-6">
                    {loadingPosts ? (
                      <div className="space-y-6">
                        <PostSkeleton />
                        <PostSkeleton />
                      </div>
                    ) : userPosts && userPosts.length > 0 ? (
                      renderProfilePostGrid(userPosts)
                    ) : (
                      <div className="flex min-h-64 flex-col items-center justify-center border-b border-border px-6 text-center">
                        <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-border text-foreground">
                          <Grid size={28} />
                        </span>
                        <p className="text-sm font-bold text-foreground">{t('nadaParaMostrar') || 'Nada para mostrar aqui ainda...'}</p>
                      </div>
                    )}
                  </div>
                )}
                {activeTab === 'about' && (
                  <div className="contact-profile-tab-cards">
                    {/* The reference format (/profile/edit): label, card, label, card. */}
                    <UiSectionLabel>{t('about') || 'Sobre'}</UiSectionLabel>
                    <section className="ui-card ui-liquid">{aboutFieldRows}</section>
                    {/* The sidebar is desktop-only (same as the specialist page), so
                        its cards ride along here below lg, in the same format. */}
                    {tabSidebarCards}
                  </div>
                )}
                {activeTab === 'reposts' && (
                  <div className="space-y-6">
                    {loadingReposts ? (
                      <div className="space-y-6">
                        <PostSkeleton />
                        <PostSkeleton />
                      </div>
                    ) : userReposts && userReposts.length > 0 ? (
                      renderProfilePostGrid(userReposts)
                    ) : (
                      <div className="flex min-h-64 flex-col items-center justify-center border-b border-border px-6 text-center">
                        <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-border text-foreground">
                          <Repeat2 size={28} />
                        </span>
                        <p className="text-sm font-bold text-foreground">{t('noReposts') || 'Ainda não há reposts.'}</p>
                      </div>
                    )}
                  </div>
                )}
                {activeTab === 'journey' && (
                  <div className="space-y-6">
                    {isOwnProfile && (
                      <div className="contact-profile-tab-cards">
                        <UiSectionLabel>{t('journeyWithPanfilo')}</UiSectionLabel>
                        <section className="ui-card ui-card--padded ui-card--flush ui-liquid">
                          <p className="ui-row-desc">{t('journeyPanfiloDescription')}</p>
                          <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                            <button type="button" onClick={() => navigate('/my-journey')} className="ui-pill ui-pill--primary ui-pill--keep-label w-full">
                              {t('manageJourney')}
                            </button>
                            <button type="button" onClick={() => navigate('/process')} className="ui-pill ui-pill--keep-label w-full">
                              {t('viewGuide')}
                            </button>
                          </div>
                        </section>
                      </div>
                    )}
                    {/* Journeys List */}
                    <div className="space-y-4">
                      <div className="flex items-center justify-center border-b border-border pb-3">
                        <h3 className="w-full text-center text-sm font-bold text-foreground">
                          {isOwnProfile ? 'As Minhas Jornadas Interativas' : 'Jornadas Interativas / Experiências'}
                        </h3>
                      </div>

                      {loadingJourneys ? (
                        <div className="space-y-4">
                          <Skeleton className="h-40 w-full rounded-sm" />
                          <Skeleton className="h-40 w-full rounded-sm" />
                        </div>
                      ) : filteredJourneys.length > 0 ? (
                        <div className="flex flex-col gap-1 sm:gap-[10px]">
                          {filteredJourneys.map((journey: any) => (
                            <div key={journey.id} className="relative">
                              {isOwnProfile && journey.status === 'draft' && (
                                <div className="absolute top-2.5 right-2.5 z-20 bg-surface border border-border text-muted-foreground text-xs font-semibold px-2 py-0.5 rounded-sm">
                                  {t('draft')}
                                </div>
                              )}
                              <TurismoJourneyFeedCard journey={journey} session={session} className="mb-0" />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <UiEmptyState
                          className="ui-card--flush ui-liquid"
                          icon={<Compass size={26} />}
                          title={isOwnProfile
                            ? 'Ainda não publicou nenhuma teia interativa ou experiência.'
                            : 'Este usuário ainda não publicou nenhuma teia interativa ou experiência.'}
                        />
                      )}
                    </div>
                  </div>
                )}
                {activeTab === 'reservations' && isOwnProfile && (
                  <div>
                    {/* The reference format: one card, one row per booking, a hairline
                        between rows; the empty state is the reference's own. */}
                    {loadingBookings ? (
                      <section className="ui-card ui-card--flush ui-liquid">
                        <Skeleton className="h-[70px] w-full rounded-none" />
                        <Skeleton className="h-[70px] w-full rounded-none border-t border-border" />
                      </section>
                    ) : userBookings.length === 0 ? (
                      <UiEmptyState className="ui-card--flush ui-liquid" icon={<Ticket size={26} />} title={t('noReservationsYet')} />
                    ) : (
                      <section className="ui-card ui-card--flush ui-liquid">
                        {userBookings.map((booking: any) => (
                          <div key={booking.id} className="ui-row ui-row--media">
                            <span className="ui-row-thumb">
                              <Avatar src={booking.business?.logo_url} className="h-full w-full object-cover" />
                            </span>
                            <div className="min-w-0">
                              <p className="ui-row-title truncate">{booking.business?.business_name}</p>
                              <p className="ui-row-desc truncate">{booking.service?.title}</p>
                              <p className="ui-row-desc">
                                {booking.status === 'approved' ? t('confirmed') : booking.status === 'rejected' ? t('rejected') : t('pending')}
                                {' · '}{String(booking.booking_date || '').split('-').reverse().join('/')}
                                {' · '}{String(booking.booking_time || '').slice(0, 5)}
                              </p>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {booking.status === 'approved' && (
                                <Link
                                  to={`/messages?type=user&id=${booking.business?.owner_id}`}
                                  title={t('messageBusiness')}
                                  aria-label={t('messageBusiness')}
                                  className="ui-control ui-control--liquid"
                                >
                                  <MessageCircle size={16} />
                                </Link>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteBooking(booking.id)}
                                disabled={deleteBookingMutation.isPending}
                                title={t('deleteBooking')}
                                aria-label={t('deleteBooking')}
                                className="ui-control ui-control--liquid"
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </section>
                    )}
                  </div>
                )}
                {activeTab === 'saved' && isOwnProfile && (
                  <div>
                    {loadingSaved ? (
                      <section className="ui-card ui-card--flush ui-liquid">
                        <Skeleton className="h-[70px] w-full rounded-none" />
                        <Skeleton className="h-[70px] w-full rounded-none border-t border-border" />
                      </section>
                    ) : savedItems?.length === 0 ? (
                      <UiEmptyState className="ui-card--flush ui-liquid" icon={<Bookmark size={26} />} title={t('noSavedItems')} />
                    ) : (
                      <section className="ui-card ui-card--flush ui-liquid">
                        {savedItems?.map((saved: any) => {
                          const details = getSavedItemPresentation(saved);

                          return (
                            <div key={saved.id} className="ui-row ui-row--media">
                              <span className="ui-row-thumb">
                                {details.image ? (
                                  <img src={details.image} alt="" loading="lazy" referrerPolicy="no-referrer" />
                                ) : (
                                  <Bookmark size={18} />
                                )}
                              </span>
                              <div className="min-w-0">
                                <p className="ui-row-title truncate">{details.title}</p>
                                <p className="ui-row-desc truncate">{details.type}</p>
                              </div>
                              <div className="flex shrink-0 items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setSelectedSavedItem(saved)}
                                  className="ui-chip"
                                >
                                  {t('viewDetails')}
                                </button>
                                <button
                                  type="button"
                                  onClick={async () => {
                                    const { error } = await supabase.from('saved_items').delete().eq('id', saved.id);
                                    if (!error) queryClient.invalidateQueries({ queryKey: queryKeys.profiles.saved(effectiveId) });
                                  }}
                                  title={t('delete') || 'Remover'}
                                  aria-label={t('delete') || 'Remover'}
                                  className="ui-control ui-control--liquid"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </section>
                    )}
                  </div>
                )}
                </motion.div>
              </AnimatePresence>
            </div>
          </main>

          {/* Right sidebar — desktop-only and sticky, exactly like the specialist
              page's aside. Below lg it isn't rendered at all, so its cards ride
              along inside the "Sobre" tab instead (see sidebarCards above). */}
          <aside className="contact-profile-sidebar hidden lg:block lg:self-start lg:sticky lg:top-4 space-y-4">
            {/* About Card — the "Sobre" tab carries this same content below lg
                (see aboutInfoRows above). Replaces what used to be a static
                "join your country" promo card here. */}
            <div className="bg-surface border border-border rounded-sm overflow-hidden">
              <div className="flex items-center justify-between gap-3 border-b border-border p-4">
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                  <User size={14} className="text-accent" /> {t('about') || 'Sobre'}
                </h3>
                {!isOwnProfile && (
                  <button
                    type="button"
                    onClick={() => openMessages(navigate, `/messages?type=user&id=${profile.id}`)}
                    className="shrink-0 rounded-sm border border-cta bg-cta px-4 py-2 text-xs font-black text-cta-foreground transition-colors hover:bg-cta-hover"
                  >
                    {t('message') || 'Mensagem'}
                  </button>
                )}
              </div>
              <div className="p-4 space-y-4">
                {aboutInfoRows}
              </div>
            </div>

            {sidebarCards}
          </aside>

        </div>
      </div>

      {showCreatePost && (
        <CreatePostModal
          session={session}
          avatarUrl={profile?.avatar_url}
          editPostId={searchParams.get('edit') || undefined}
          initialReferencedArticleId={searchParams.get('refArticle') || undefined}
          onClose={() => {
            setShowCreatePost(false);
            if (searchParams.get('edit') || searchParams.get('refArticle')) setSearchParams({}, { replace: true });
          }}
        />
      )}
      <AnimatePresence>
        {selectedSavedItem && (() => {
          const details = getSavedItemPresentation(selectedSavedItem);
          return (
            <div className="fixed inset-0 z-[10000] flex items-center justify-center p-3 sm:p-5">
              <motion.button
                type="button"
                aria-label={t('close')}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onClick={() => setSelectedSavedItem(null)}
                className="absolute inset-0 bg-black/85 backdrop-blur-sm"
              />
              <motion.section
                role="dialog"
                aria-modal="true"
                aria-labelledby="saved-item-modal-title"
                initial={{ opacity: 0, scale: 0.97, y: 12 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.97, y: 12 }}
                transition={{ duration: 0.18 }}
                className="relative z-10 flex max-h-[88vh] w-full max-w-lg flex-col overflow-hidden rounded-sm border border-border bg-surface shadow-2xl"
                onClick={(event) => event.stopPropagation()}
              >
                <header className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-[10px] font-black uppercase tracking-[0.16em] text-accent">{details.type}</p>
                    <h2 id="saved-item-modal-title" className="mt-0.5 truncate text-base font-bold text-foreground">{details.title}</h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedSavedItem(null)}
                    aria-label={t('close')}
                    className="ml-3 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
                  >
                    <X size={18} />
                  </button>
                </header>

                <div className="overflow-y-auto">
                  {details.image && (
                    <div className="flex max-h-[48vh] min-h-48 items-center justify-center bg-black">
                      <img src={details.image} alt="" className="max-h-[48vh] w-full object-contain" referrerPolicy="no-referrer" />
                    </div>
                  )}
                  <div className="p-4 sm:p-5">
                    {details.context && <p className="mb-2 text-xs font-bold text-accent">{details.context}</p>}
                    {details.description ? (
                      <p className="whitespace-pre-wrap text-sm font-medium leading-relaxed text-foreground">{details.description}</p>
                    ) : (
                      <p className="text-sm font-medium text-muted-foreground">{t('nadaParaMostrar') || 'Nada para mostrar aqui ainda...'}</p>
                    )}
                  </div>
                </div>

                <footer className="flex shrink-0 items-center justify-end gap-2 border-t border-border px-4 py-3">
                  <button
                    type="button"
                    onClick={() => setSelectedSavedItem(null)}
                    className="rounded-sm bg-surface-2 px-4 py-2 text-xs font-bold text-foreground transition-colors hover:bg-border"
                  >
                    {t('close')}
                  </button>
                  {details.destination !== '#' && (
                    <Link
                      to={details.destination}
                      onClick={() => setSelectedSavedItem(null)}
                      className="rounded-sm bg-cta px-4 py-2 text-xs font-black text-cta-foreground transition-colors hover:bg-cta-hover"
                    >
                      {t('showOriginal')}
                    </Link>
                  )}
                </footer>
              </motion.section>
            </div>
          );
        })()}
      </AnimatePresence>
      {/* Rejected Modal */}
      {showRejectedModal && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setShowRejectedModal(false)}
            className="absolute inset-0 bg-black/80 backdrop-blur-sm"
          />
          <motion.div
            initial={{ scale: 0.9, opacity: 0, y: 20 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            exit={{ scale: 0.9, opacity: 0, y: 20 }}
            className="relative w-full max-w-md bg-surface border border-border rounded-sm p-8 text-center z-10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-16 h-16 bg-surface-2 rounded-sm border border-border flex items-center justify-center mx-auto mb-6">
              <AlertCircle className="text-accent" size={32} />
            </div>
            <h3 className="text-xl font-semibold text-foreground mb-3 tracking-tight">
              {t('activationRejected')}
            </h3>
            <p className="text-muted-foreground text-sm leading-relaxed mb-8 px-4 font-semibold">
              {t('activationRejectedDesc')}
            </p>
            <div className="flex flex-col gap-3">
              <button 
                onClick={() => {
                  setShowRejectedModal(false);
                  openMessages(navigate);
                }}
                className="w-full py-3 bg-cta text-cta-foreground font-bold text-sm rounded-sm hover:bg-cta-hover transition-all flex items-center justify-center gap-2 active:scale-95"
              >
                <MessageSquare size={16} />
                {t('contactSupport')}
              </button>
              <button 
                onClick={() => setShowRejectedModal(false)}
                className="w-full py-3 bg-surface-2 text-muted-foreground border border-border font-semibold text-sm rounded-sm hover:text-foreground transition-all active:scale-95"
              >
                {t('close')}
              </button>
            </div>
          </motion.div>
        </div>
      )}
      {!isOwnProfile && profile && (
        <UserActionMenu
          userId={profile.id}
          userName={profile.full_name || 'Utilizador'}
          open={showUserActions}
          onClose={() => setShowUserActions(false)}
        />
      )}
      {profile && (
        <CompanionsListSheet
          userId={profile.id}
          kind={companionsSheet ?? 'companions'}
          open={companionsSheet !== null}
          onClose={() => setCompanionsSheet(null)}
        />
      )}
    </motion.div>
  );
}
