import React, { useState, useEffect, useMemo } from 'react';
import { User, Users, MapPin, Calendar, Edit3, Grid, MessageSquare, Share2, CheckCircle, Shield, MoreHorizontal, Copy, Check, ArrowLeft, Loader2, Briefcase, AlertCircle, Clock, PlusCircle, Send, Image as ImageIcon, X, MessageCircle, Trash2, Bookmark, Video, Smile, ShoppingBag, Zap, Save, Ticket, Search, Sparkles, Wallet, BookOpen, LayoutDashboard, Compass, Repeat2, Globe } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { motion, AnimatePresence } from 'motion/react';
import { cn, extractYouTubeUrl } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { safeHref } from '../lib/safeUrl';
import { businessCache } from '../lib/businessCache';
import { Skeleton, PostSkeleton, ProfileSkeleton } from '../components/ui/Skeleton';
import { useParams, useNavigate, useSearchParams, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { sensitiveQueryOptions, publicContentQueryOptions } from '../lib/queryOptions';
import { queryKeys } from '../lib/queryKeys';
import type { Editor } from '@tiptap/react';
import { RichTextEditor, RichTextToolbar } from '../components/RichTextEditor';
import { PostSlidesEditor, COVER_KEY } from '../components/PostSlidesEditor';
import { SlideDraft, TextAlign, VerticalAlign, DEFAULT_TEXT_ALIGN, DEFAULT_VERTICAL_ALIGN, toSlidePayload, mapSlideRows, slidesToDrafts, POST_SLIDES_SELECT } from '../lib/postSlides';
import { CoverPicker } from '../components/CoverPicker';
import { PostCoverEditor } from '../components/PostCoverEditor';
import { PostCarousel } from '../components/PostCarousel';
import { ShareMenu } from '../components/ShareMenu';
import { TurismoJourneyFeedCard } from '../components/TurismoJourneyFeedCard';
import { useAuth } from '../lib/AuthContext';
import { fetchProfileView } from '../lib/profileViewClient';
import { WORKER_READ_ROUTES_ENABLED } from '../lib/workerReadRoutes';
import { useRouteUiState } from '../hooks/useRouteUiState';
import { shouldShowInitialSkeleton } from '../lib/initialLoading';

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
  const [geminiKey, setGeminiKey] = useState(localStorage.getItem('GEMINI_API_KEY') || '');
  const [showCreatePost, setShowCreatePost] = useState(false);
  const [editingPostId, setEditingPostId] = useState<string | null>(null);
  const [newPostContent, setNewPostContent] = useState('');
  const [newPostTitle, setNewPostTitle] = useState('');
  const [newPostImage, setNewPostImage] = useState<string | null>(null);
  const [newPostTextAlign, setNewPostTextAlign] = useState<TextAlign>(DEFAULT_TEXT_ALIGN);
  const [newPostVerticalAlign, setNewPostVerticalAlign] = useState<VerticalAlign>(DEFAULT_VERTICAL_ALIGN);
  const [showCoverPicker, setShowCoverPicker] = useState(false);
  const [newPostVideoUrl, setNewPostVideoUrl] = useState('');
  const [postType, setPostType] = useState<'image' | 'video'>('image');
  const [newPostSlides, setNewPostSlides] = useState<SlideDraft[]>([]);
  const [activeSlideKey, setActiveSlideKey] = useState<string>(COVER_KEY);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [allCommunityGroups, setAllCommunityGroups] = useState<any[]>([]);
  const [groupSearchQuery, setGroupSearchQuery] = useState('');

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
  useEffect(() => {
    if (!showCreatePost) return;
    const fetchGroups = async () => {
      const { data } = await supabase.from('community_groups').select('id, name').order('name');
      if (data) setAllCommunityGroups(data);
    };
    fetchGroups();
  }, [showCreatePost]);

  useEffect(() => {
    const youtubeUrl = extractYouTubeUrl(newPostContent);
    if (youtubeUrl && postType !== 'video') {
      setPostType('video');
      setNewPostVideoUrl(youtubeUrl);
    }
  }, [newPostContent, postType]);

  // Opened from PostCard's "Editar" menu (`/profile?edit=<id>`): load the post
  // straight into the same composer used to create one, instead of a second form.
  useEffect(() => {
    const editId = searchParams.get('edit');
    if (!editId || !sessionUser) return;

    let cancelled = false;
    (async () => {
      const { data, error } = await supabase
        .from('posts')
        .select(`id, title, content, image_url, youtube_url, author_id, text_align, vertical_align, ${POST_SLIDES_SELECT}`)
        .eq('id', editId)
        .maybeSingle();

      if (cancelled) return;

      if (error || !data) {
        console.error('Error loading post for editing:', error);
        addToast(t('errorLoadingPost') || 'Não foi possível carregar a publicação.', 'error');
        setSearchParams({}, { replace: true });
        return;
      }
      if (data.author_id !== sessionUser.id) {
        addToast(t('notYourPost') || 'Só pode editar as suas próprias publicações.', 'error');
        setSearchParams({}, { replace: true });
        return;
      }
      // Video posts are create/delete only — the composer has no video-edit path
      // (youtube_url is set once at creation and PostCard doesn't offer "Editar"
      // for them either), so bounce out rather than open a broken edit state.
      if (data.youtube_url) {
        addToast(t('videoPostsNotEditable') || 'Publicações de vídeo não podem ser editadas.', 'error');
        setSearchParams({}, { replace: true });
        return;
      }

      setEditingPostId(data.id);
      setNewPostTitle(data.title || '');
      setNewPostContent(data.content || '');
      setNewPostImage(data.image_url || null);
      setNewPostTextAlign((data as any).text_align === 'left' || (data as any).text_align === 'right' ? (data as any).text_align : DEFAULT_TEXT_ALIGN);
      setNewPostVerticalAlign((data as any).vertical_align === 'top' || (data as any).vertical_align === 'bottom' ? (data as any).vertical_align : DEFAULT_VERTICAL_ALIGN);
      setPostType('image');
      setNewPostSlides(slidesToDrafts(mapSlideRows(data.slides as any)));
      setActiveSlideKey(COVER_KEY);
      setShowCreatePost(true);
    })();

    return () => { cancelled = true; };
    // Only re-run when the `edit` param itself changes, not on every session poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams.get('edit'), sessionUser?.id]);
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
      const { data, error } = await supabase
        .from('profiles')
        // Named columns, not `*`: profiles is column-restricted, and a public
        // profile page has no business reading email or the moderation fields.
        .select('id, username, full_name, created_at, role, avatar_url, continent, country, language, preferred_language, theme, gender, birth_date, bio, origin_continent, origin_country, origin_city, current_city, spoken_languages, profession, interests, platform_role, leadership_country_id, leadership_city, appointed_at, appointed_by, community_visas, leadership_country:countries!leadership_country_id(name)')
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
            ${POST_SLIDES_SELECT}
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
          youtube_url: post.youtube_url,
          slides: mapSlideRows(post.slides),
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
              ${POST_SLIDES_SELECT}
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
      return data || [];
    },
    staleTime: 1000 * 60 * 5,
  });

  // Shared by both the success path and the modal's own close button, so
  // reopening "create" after an edit never carries over stale post state.
  const resetComposer = () => {
    setNewPostContent('');
    setNewPostTitle('');
    setNewPostImage(null);
    setNewPostTextAlign(DEFAULT_TEXT_ALIGN);
    setNewPostVerticalAlign(DEFAULT_VERTICAL_ALIGN);
    setNewPostVideoUrl('');
    setNewPostSlides([]);
    setActiveSlideKey(COVER_KEY);
    setPostType('image');
    setShowCreatePost(false);
    setEditingPostId(null);
    if (searchParams.get('edit')) setSearchParams({}, { replace: true });
  };

  const createPostMutation = useMutation({
    mutationFn: async ({ title, content, image, slides }: { title: string; content: string; image: string | null; slides: SlideDraft[] }) => {
      if (!sessionUser) return;
      let postId = editingPostId;

      if (editingPostId) {
        const { error } = await supabase
          .from('posts')
          .update({ title, content, image_url: image, text_align: newPostTextAlign, vertical_align: newPostVerticalAlign })
          .eq('id', editingPostId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('posts')
          .insert({
            author_id: sessionUser.id,
            title: title,
            content: content,
            image_url: image,
            text_align: newPostTextAlign,
            vertical_align: newPostVerticalAlign
          })
          .select('id')
          .single();
        if (error) throw error;
        postId = data?.id ?? null;
      }

      // Slides are written through the RPC (the table itself is read-only to
      // clients). A failure here must not silently lose the author's deck.
      // Editing always calls it, even with zero slides — that's what clears
      // slides the author deleted; a brand-new post with none has nothing to
      // clear, so it's skipped there to save the round trip.
      const payload = toSlidePayload(slides);
      if (postId && (editingPostId || payload.length > 0)) {
        const { error: slidesError } = await supabase.rpc('save_post_slides', {
          p_post_id: postId,
          p_slides: payload,
        });
        if (slidesError) throw slidesError;
      }
    },
    onSuccess: () => {
      // Posts enter the moderation queue rather than the feed — say so, otherwise
      // the author thinks publishing failed when the post doesn't appear. An
      // edit isn't re-queued (only title/content/image_url change, status is
      // left alone), so it gets its own, non-approval-flavoured toast.
      addToast(
        editingPostId
          ? (t('postUpdated') || 'Publicação atualizada.')
          : (t('postSentForApproval') || 'Pedido enviado para aprovação da equipa.'),
        'success'
      );
      resetComposer();
      // No 'posts' root has ever existed as a query key — this used to
      // invalidate a key nothing had ever used, silently doing nothing.
      // 'feed' and 'user-posts' below are the two that actually matter here.
      queryClient.invalidateQueries({ queryKey: ['feed'] });
      if (sessionUser) {
        queryClient.invalidateQueries({ queryKey: queryKeys.profiles.posts(sessionUser.id) });
      }
    },
    onError: (err) => {
      console.error('Error creating post:', err);
      addToast(t('errorPosting'), 'error');
    },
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

  const hasSlideContent = newPostSlides.length > 0 && toSlidePayload(newPostSlides).length > 0;

  const handleCreatePost = async () => {
    // A deck with slides is publishable even if the cover description is empty.
    if (postType === 'image' && !newPostContent.trim() && !hasSlideContent) return;
    if (postType === 'video' && !newPostVideoUrl.trim()) return;
    
    if (postType === 'video') {
      // Video posts are create/delete only — no edit path (see handleEditPost).
      if (!newPostVideoUrl.trim()) {
        addToast(t('enterVideoUrl'), 'error');
        return;
      }

      try {
        const { data: postData, error: postError } = await supabase
          .from('posts')
          .insert({
            author_id: sessionUser.id,
            business_id: businessProfile?.id || null,
            title: newPostTitle,
            content: newPostContent,
            youtube_url: newPostVideoUrl
          })
          .select()
          .single();

        if (postError) throw postError;

        if (selectedGroupIds.length > 0) {
          const groupLinks = selectedGroupIds.map(groupId => ({
            post_id: postData.id,
            group_id: groupId
          }));
          await supabase.from('post_community_groups').insert(groupLinks);
        }

        addToast(t('postSentForApproval') || 'Pedido enviado para aprovação da equipa.', 'success');
        setSelectedGroupIds([]);
        resetComposer();
        queryClient.invalidateQueries({ queryKey: queryKeys.profiles.posts(effectiveId || '') });
      } catch (err) {
        console.error('Error submitting video post:', err);
        addToast(t('errorPosting'), 'error');
      }
    } else {
      createPostMutation.mutate({ title: newPostTitle, content: newPostContent, image: newPostImage, slides: newPostSlides });
    }
  };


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
    profile.profession || profile.current_city || profile.country ||
    profile.origin_city || profile.origin_country ||
    profile.spoken_languages?.length || profile.interests?.length
  );

  // Everything about the profile except bio (that sits by itself right under
  // the avatar instead — see the identity section below). Rendered in two
  // different spots depending on width: the desktop sidebar card replaces what
  // used to be a static "join your country" promo there; below lg, the sidebar
  // isn't shown at all, so the "Sobre" tab carries the exact same content
  // instead. Only the columns already public on this profile (see the anon
  // column-grant on `profiles`) — gender/birth_date are deliberately never
  // rendered here even though they may be present on `profile` for a signed-in
  // viewer.
  const aboutInfoRows = (
    <>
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
    </>
  );

  // Shared with the desktop-only Intro/About Card below so the CTA is not
  // duplicated there while also reaching mobile, where that card never
  // renders (see aboutInfoRows above for the same mirroring pattern).
  const specialistCta = isOwnProfile && (
    businessProfile ? (
      <div className="pt-4 border-t border-border space-y-2">
        <button
          onClick={() => navigate('/dashboard')}
          className="w-full py-3 bg-accent text-accent-foreground text-sm font-bold rounded-sm hover:bg-accent-hover transition-colors"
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
        const coverImage = post.image || post.cover_image || '';
        const plainText = String(post.title || post.content || 'Publicação')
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

            {(post.youtube_url || (post.slides?.length || 0) > 1) && (
              <span className="absolute right-2 top-2 rounded-sm bg-black/70 p-1.5 text-white">
                {post.youtube_url ? <Video size={14} /> : <Grid size={14} />}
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
                <p className="text-sm font-semibold text-accent mt-0.5">E {item.price.toFixed(1)}</p>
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

    {/* Intro/About Card */}
    <div className="bg-surface border border-border rounded-sm p-4">
       <h3 className="text-sm font-semibold text-muted-foreground mb-4">{t('aboutTheCitizen')}</h3>
       <div className="space-y-4">
         <div className="flex items-center gap-3">
           <div className="p-2 bg-surface-2 rounded-sm border border-border">
             <MapPin size={14} className="text-muted-foreground" />
           </div>
           <span className="text-xs font-bold text-foreground">{profile.country || 'Estados Federados'}</span>
         </div>
         <div className="flex items-center gap-3">
           <div className="p-2 bg-surface-2 rounded-sm border border-border">
             <Calendar size={14} className="text-muted-foreground" />
           </div>
           <span className="text-xs font-bold text-foreground">{t('joinedIn')} {new Date(profile.created_at).toLocaleDateString()}</span>
         </div>
         
         {specialistCta}
       </div>
    </div>
    </>
  );

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 20 }}
      className="min-h-screen bg-background text-foreground overflow-y-auto overflow-x-hidden"
    >
      <div className="max-w-5xl mx-auto px-1 sm:px-4 lg:px-8 pt-4">
        {/* Main Content (Split Layout starting from top) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pb-20">

          {/* Main profile column. Same shell as the specialist page
              (BusinessPage.tsx): cover, identity block, tabs, content — so both
              profiles read identically. */}
          <main className="lg:col-span-8 min-w-0">
            {/* Cover publicity slideshow. Driven by the platform's own
                PostCarousel rather than a bespoke fader, so it inherits swipe,
                dot indicators, arrows and keyboard nav — and stays consistent
                with the carousels in the feed. The timer above just moves the
                controlled index; the carousel animates the transition. */}
            <section
              className="relative h-40 sm:h-48 md:h-56 overflow-hidden bg-surface-2 border-y sm:border border-border sm:rounded-sm"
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

              {/* Labels the CURRENT slide, so an event slide is never mislabelled
                  as sponsored content. Sits bottom-right because the top-right
                  corner now carries the owner's edit control, as on BusinessPage. */}
              {coverSlides[currentAdIndex] && (
                <div className="absolute bottom-3 right-3 bg-black/40 backdrop-blur-md text-xs font-semibold tracking-[0.2em] text-white/70 px-2 py-0.5 rounded-sm border border-white/10 z-30 pointer-events-none">
                  {coverSlides[currentAdIndex].kind === 'ad' ? t('sponsored') : t('events')}
                </div>
              )}

              {/* Same cover controls as the specialist page: a round back button
                  on the left, and the owner's edit shortcut on the right. */}
              <button
                onClick={() => navigate(-1)}
                aria-label={t('back')}
                className="absolute left-3 top-3 z-30 flex h-9 w-9 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-black/75"
              >
                <ArrowLeft size={18} />
              </button>
              {isOwnProfile && (
                <button
                  onClick={() => navigate('/settings')}
                  title={t('editProfile') || 'Editar perfil'}
                  aria-label={t('editProfile') || 'Editar perfil'}
                  className="absolute right-3 top-3 z-30 hidden h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-black/75 md:flex"
                >
                  <Edit3 size={19} />
                </button>
              )}

            </section>

            {/* Instagram-inspired identity: avatar, real profile metrics, bio and actions. */}
            <section className="border-b border-border bg-background px-4 pb-0 sm:px-6">
              <div className="flex items-end gap-4 sm:gap-6">
                <div className="relative -mt-10 shrink-0 sm:-mt-12">
                  <div className="h-24 w-24 overflow-hidden rounded-full border-4 border-background bg-surface-2 sm:h-28 sm:w-28">
                    <Avatar src={profile.avatar_url} className="h-full w-full object-cover" />
                  </div>
                  {profile.role === 'admin' && (
                    <span className="absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-background bg-accent text-black">
                      <Check size={14} strokeWidth={3} />
                    </span>
                  )}
                </div>

                <div className="grid min-w-0 flex-1 grid-cols-3 pb-2 text-center sm:pb-6">
                  <button type="button" onClick={() => setActiveTab('posts')} className="px-1 py-2 transition-opacity hover:opacity-75">
                    <span className="block text-base font-bold text-foreground">{userPosts?.length || 0}</span>
                    <span className="block text-[11px] text-muted-foreground sm:text-xs">{t('posts') || 'Publicações'}</span>
                  </button>
                  <button type="button" onClick={() => setActiveTab('journey')} className="px-1 py-2 transition-opacity hover:opacity-75">
                    <span className="block text-base font-bold text-foreground">{filteredJourneys.length}</span>
                    <span className="block text-[11px] text-muted-foreground sm:text-xs">{t('journey') || 'Jornadas'}</span>
                  </button>
                  <button type="button" onClick={() => setActiveTab('reposts')} className="px-1 py-2 transition-opacity hover:opacity-75">
                    <span className="block text-base font-bold text-foreground">{userReposts?.length || 0}</span>
                    <span className="block text-[11px] text-muted-foreground sm:text-xs">{t('reposts') || 'Reposts'}</span>
                  </button>
                </div>
              </div>

              <div className="pt-3">
                <div className="flex min-w-0 items-center gap-2">
                  <h1 className="truncate text-lg font-bold text-foreground sm:text-xl">
                    {profile.full_name || 'Utilizador'}
                  </h1>
                  {profile.role === 'admin' && <CheckCircle size={16} className="shrink-0 text-accent" aria-label={t('verified') || 'Perfil verificado'} />}
                </div>

                {/* Same slot the specialist page uses for its category line. */}
                {(profile.platform_role === 'leader' || profile.platform_role === 'coordinator') ? (
                  isOwnProfile ? (
                    <button
                      type="button"
                      onClick={() => navigate('/community-management')}
                      title={t('communityManagement')}
                      className="mt-0.5 block max-w-full truncate bg-transparent p-0 text-left text-sm font-medium text-accent transition-colors hover:text-accent-hover hover:underline focus:outline-none focus-visible:underline"
                    >
                      {profile.platform_role === 'leader'
                        ? `${t('officialNationalLeaderBadge')}${profile.leadership_country?.name ? ` — ${profile.leadership_country.name}` : ''}`
                        : `${t('officialCoordinatorBadge')}${[profile.leadership_city, profile.leadership_country?.name].filter(Boolean).length ? ` — ${[profile.leadership_city, profile.leadership_country?.name].filter(Boolean).join(', ')}` : ''}`}
                    </button>
                  ) : (
                    <p className="mt-0.5 max-w-full truncate text-sm font-medium text-accent">
                      {profile.platform_role === 'leader'
                        ? `${t('officialNationalLeaderBadge')}${profile.leadership_country?.name ? ` — ${profile.leadership_country.name}` : ''}`
                        : `${t('officialCoordinatorBadge')}${[profile.leadership_city, profile.leadership_country?.name].filter(Boolean).length ? ` — ${[profile.leadership_city, profile.leadership_country?.name].filter(Boolean).join(', ')}` : ''}`}
                    </p>
                  )
                ) : profile.profession ? (
                  <p className="mt-0.5 text-sm font-medium text-muted-foreground">{profile.profession}</p>
                ) : null}

                {profile.bio && (
                  <p className="mt-3 max-w-2xl whitespace-pre-line text-sm font-medium leading-5 text-foreground">
                    {profile.bio}
                  </p>
                )}

                {(profile.current_city || profile.country) && (
                  <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                    <MapPin size={13} className="text-accent" />
                    {[profile.current_city, profile.country].filter(Boolean).join(', ')}
                  </p>
                )}
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-2">
                {isOwnProfile ? (
                  <>
                    <button
                      type="button"
                      onClick={() => setShowCreatePost(true)}
                      className="min-w-[132px] flex-1 rounded-sm bg-accent px-4 py-2 text-xs font-black text-black transition-colors hover:bg-accent-hover sm:flex-none"
                    >
                      {t('createPost') || 'Nova publicação'}
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate('/settings')}
                      className="min-w-[132px] flex-1 rounded-sm border border-border bg-surface-2 px-4 py-2 text-xs font-bold text-foreground transition-colors hover:bg-border sm:flex-none"
                    >
                      {t('editProfile') || 'Editar perfil'}
                    </button>
                  </>
                ) : (
                  <>
                    {/* Desktop keeps its "Mensagem" button in the sidebar About
                        card, exactly as the specialist page does — so this one
                        only exists below lg. */}
                    <button
                      type="button"
                      onClick={() => navigate(`/messages?type=user&id=${profile.id}`)}
                      className="min-w-[132px] flex-1 rounded-sm bg-accent px-4 py-2 text-xs font-black text-black transition-colors hover:bg-accent-hover sm:flex-none lg:hidden"
                    >
                      {t('message') || 'Mensagem'}
                    </button>
                  </>
                )}
                <button
                  type="button"
                  onClick={() => setShowProfileShare((open) => !open)}
                  aria-label={t('share') || 'Partilhar'}
                  className="relative flex h-9 w-10 items-center justify-center rounded-sm border border-border bg-surface-2 text-foreground transition-colors hover:bg-border"
                >
                  <Share2 size={17} />
                  <AnimatePresence>
                    {showProfileShare && (
                      <ShareMenu
                        url={window.location.href}
                        title={profile.full_name || 'Utilizador'}
                        onClose={() => setShowProfileShare(false)}
                      />
                    )}
                  </AnimatePresence>
                </button>
              </div>

              {/* Compact community summary, kept secondary to the profile identity.
                  Bleeds to the section edges so its rules line up with the tabs. */}
              {((profile.community_visas || 0) > 0 || (communityStats?.eventsAttended || 0) > 0) && (
                <button
                  type="button"
                  onClick={() => isOwnProfile && navigate('/profile/community')}
                  disabled={!isOwnProfile}
                  className="-mx-4 mt-4 grid w-[calc(100%+2rem)] grid-cols-[minmax(0,1fr)_auto_auto] items-center gap-4 border-y border-border bg-transparent px-4 py-3 text-left transition-colors enabled:hover:bg-surface sm:-mx-6 sm:w-[calc(100%+3rem)] sm:px-6"
                >
                  <span className="min-w-0">
                    <strong className="block truncate text-xs font-bold text-foreground">{t('inPersonCommunity')}</strong>
                    <span className="mt-0.5 block truncate text-[10px] font-semibold text-muted-foreground">{t('communityPresenceSummary')}</span>
                  </span>
                  <span className="text-center">
                    <strong className="block text-sm font-black text-foreground">{profile.community_visas || 0}</strong>
                    <span className="block text-[10px] font-semibold text-muted-foreground">{t('communityVisas')}</span>
                  </span>
                  <span className="text-center">
                    <strong className="block text-sm font-black text-foreground">{communityStats?.eventsAttended || 0}</strong>
                    <span className="block text-[10px] font-semibold text-muted-foreground">{t('eventsAttended')}</span>
                  </span>
                </button>
              )}

              {/* Navigation Tabs — icon-only on mobile (not enough width for six
                  full labels side by side), icon+label from sm: up. */}
              <nav aria-label={t('profileNavigation') || 'Conteúdo do perfil'} className="mt-5 border-t border-border">
                <div className="flex items-center overflow-x-auto scrollbar-hide">
                  {[
                    { id: 'posts', label: t('posts') || 'Posts', icon: Grid, hideOnDesktop: false },
                    // Desktop already shows this in the sidebar card — the tab
                    // is only needed below lg:, where that sidebar isn't shown.
                    { id: 'about', label: t('about') || 'Sobre', icon: User, hideOnDesktop: true },
                    { id: 'reposts', label: t('reposts') || 'Reposts', icon: Repeat2, hideOnDesktop: false },
                    { id: 'journey', label: t('journey') || 'Jornada', icon: Compass, hideOnDesktop: false },
                    isOwnProfile && { id: 'saved', label: t('saved') || 'Salvos', icon: Bookmark, hideOnDesktop: false },
                    isOwnProfile && { id: 'reservations', label: t('reservations') || 'Reservas', icon: Ticket, hideOnDesktop: false }
                  ].filter((tab): tab is { id: string; label: string; icon: typeof Grid; hideOnDesktop: boolean } => !!tab).map((tab) => (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id as any)}
                      title={tab.label}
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
                      {activeTab === tab.id && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-accent" />}
                    </button>
                  ))}
                </div>
              </nav>
            </section>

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
                  <div className="space-y-4">
                    <div className="bg-surface border border-border rounded-sm overflow-hidden">
                      <div className="p-4 border-b border-border">
                        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                          <User size={14} className="text-accent" /> {t('about') || 'Sobre'}
                        </h3>
                      </div>
                      <div className="p-4 space-y-4">
                        {aboutInfoRows}
                      </div>
                    </div>
                    {/* The sidebar is desktop-only (same as the specialist page),
                        so its cards ride along here below lg — including the
                        "Sobre o cidadão" card that carries specialistCta, which
                        is why this card above no longer repeats it. */}
                    {sidebarCards}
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
                      <div className="rounded-sm border border-border bg-surface p-5 sm:p-6">
                        <p className="m-0 text-[10px] font-bold uppercase tracking-[0.16em] text-accent">
                          {t('journeyWithPanfilo')}
                        </p>
                        <div className="mt-2 flex flex-wrap items-baseline gap-x-2">
                          <h3 className="m-0 text-base font-bold text-foreground">{t('myJourney')}</h3>
                          <span className="text-xs font-semibold text-muted-foreground">{t('roadmapRelocation')}</span>
                        </div>
                        <p className="m-0 mt-2 max-w-2xl text-xs font-medium leading-relaxed text-muted-foreground sm:text-sm">
                          {t('journeyPanfiloDescription')}
                        </p>

                        <div className="mt-5 grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <button type="button" onClick={() => navigate('/my-journey')} className="w-full rounded-sm border border-accent bg-accent px-4 py-2.5 text-xs font-black text-black transition-colors hover:bg-accent-hover">
                            {t('manageJourney')}
                          </button>
                          <button type="button" onClick={() => navigate('/process')} className="w-full rounded-sm border border-border bg-background px-4 py-2.5 text-xs font-bold text-foreground transition-colors hover:bg-surface-2">
                            {t('viewGuide')}
                          </button>
                        </div>
                      </div>
                    )}
                    {/* Journeys List */}
                    <div className="space-y-4">
                      <div className="flex items-center justify-between border-b border-border pb-3">
                        <h3 className="text-sm font-bold text-foreground">
                          {isOwnProfile ? 'As Minhas Jornadas Interativas' : 'Jornadas Interativas / Experiências'}
                        </h3>
                        <span className="text-sm text-muted-foreground font-bold">
                          {filteredJourneys.length} {filteredJourneys.length === 1 ? 'Jornada' : 'Jornadas'}
                        </span>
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
                        <div className="text-center py-16 bg-surface border border-border rounded-sm text-muted-foreground text-xs">
                          {isOwnProfile 
                            ? 'Ainda não publicou nenhuma teia interativa ou experiência.' 
                            : 'Este usuário ainda não publicou nenhuma teia interativa ou experiência.'}
                        </div>
                      )}
                    </div>
                  </div>
                )}
                {activeTab === 'reservations' && isOwnProfile && (
                  <div>
                    {loadingBookings ? (
                      <div className="overflow-hidden rounded-sm border border-border bg-surface">
                        <Skeleton className="h-20 w-full rounded-none" />
                        <Skeleton className="h-20 w-full rounded-none border-t border-border" />
                      </div>
                    ) : userBookings.length === 0 ? (
                      <div className="rounded-sm border border-border bg-surface py-16 text-center text-sm text-muted-foreground">
                        {t('noReservationsYet')}
                      </div>
                    ) : (
                      <div className="overflow-hidden rounded-sm border border-border bg-surface">
                        {userBookings.map((booking: any) => (
                          <div key={booking.id} className="group flex items-center gap-3 border-b border-border px-3 py-3 last:border-b-0 sm:px-4">
                            <div className="h-12 w-12 shrink-0 overflow-hidden rounded-sm bg-surface-2 sm:h-14 sm:w-14">
                              <Avatar src={booking.business?.logo_url} className="h-full w-full object-cover" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <h4 className="truncate text-sm font-bold leading-tight text-foreground">{booking.business?.business_name}</h4>
                              <p className="mt-0.5 truncate text-xs font-semibold text-muted-foreground">{booking.service?.title}</p>
                              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-[10px] font-semibold text-muted-foreground sm:text-[11px]">
                                <span className="font-bold text-accent">
                                  {booking.status === 'approved' ? t('confirmed') : booking.status === 'rejected' ? t('rejected') : t('pending')}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span>{String(booking.booking_date || '').split('-').reverse().join('/')}</span>
                                <span aria-hidden="true">·</span>
                                <span>{String(booking.booking_time || '').slice(0, 5)}</span>
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {booking.status === 'approved' && (
                                <Link
                                  to={`/messages?type=user&id=${booking.business?.owner_id}`}
                                  title={t('messageBusiness')}
                                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-sm bg-surface-2 px-2.5 text-[11px] font-bold text-foreground transition-colors hover:bg-border"
                                >
                                  <MessageCircle size={14} />
                                  <span className="hidden sm:inline">{t('messageBusiness')}</span>
                                </Link>
                              )}
                              <button
                                type="button"
                                onClick={() => handleDeleteBooking(booking.id)}
                                disabled={deleteBookingMutation.isPending}
                                title={t('deleteBooking')}
                                className="inline-flex h-8 w-8 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-surface-2 hover:text-accent disabled:opacity-50"
                              >
                                <Trash2 size={15} />
                                <span className="sr-only">{t('deleteBooking')}</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {activeTab === 'saved' && isOwnProfile && (
                  <div>
                    {loadingSaved ? (
                      <div className="overflow-hidden rounded-sm border border-border bg-surface">
                        <Skeleton className="h-20 w-full rounded-none" />
                        <Skeleton className="h-20 w-full rounded-none border-t border-border" />
                      </div>
                    ) : savedItems?.length === 0 ? (
                      <div className="rounded-sm border border-border bg-surface py-16 text-center text-sm text-muted-foreground">
                        {t('noSavedItems')}
                      </div>
                    ) : (
                      <div className="overflow-hidden rounded-sm border border-border bg-surface">
                        {savedItems?.map((saved: any) => {
                          const details = getSavedItemPresentation(saved);

                          return (
                            <div key={saved.id} className="group flex items-center gap-3 border-b border-border px-3 py-3 last:border-b-0 sm:px-4">
                              <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-sm bg-surface-2 text-muted-foreground sm:h-14 sm:w-14">
                                {details.image ? (
                                  <img src={details.image} alt="" className="h-full w-full object-cover" loading="lazy" referrerPolicy="no-referrer" />
                                ) : (
                                  <Bookmark size={18} />
                                )}
                              </div>
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-bold text-foreground">{details.title}</p>
                                <p className="mt-1 truncate text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
                                  {details.type}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setSelectedSavedItem(saved)}
                                  className="rounded-sm bg-surface-2 px-2.5 py-2 text-[11px] font-bold text-foreground transition-colors hover:bg-border"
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
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-surface-2 hover:text-accent"
                                >
                                  <Trash2 size={15} />
                                  <span className="sr-only">{t('delete') || 'Remover'}</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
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
          <aside className="hidden lg:col-span-4 lg:block lg:self-start lg:sticky lg:top-4 space-y-4">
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
                    onClick={() => navigate(`/messages?type=user&id=${profile.id}`)}
                    className="shrink-0 rounded-sm border border-accent bg-accent px-4 py-2 text-xs font-black text-black transition-colors hover:bg-accent-hover"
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

      {/* Create Post Modal */}
      {showCreatePost && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100] flex items-stretch sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.98, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            className="bg-surface border-0 sm:border border-border sm:rounded-md w-full max-w-5xl flex flex-col h-full sm:h-auto sm:max-h-[94vh] overflow-hidden shadow-2xl shadow-black/40"
          >
            {/* Word-style composer header: identity and document state stay
                separate from the ribbon, so every tool remains easy to scan. */}
            <div className="shrink-0 px-4 sm:px-5 pt-4 pb-3 border-b border-border bg-surface">
              <div className="flex items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-full overflow-hidden border border-border bg-surface-2 shrink-0">
                    <Avatar src={profile.avatar_url} className="w-full h-full" />
                  </div>
                  <div className="min-w-0">
                    <h3 className="text-base font-bold text-foreground truncate">
                      {editingPostId ? (t('editingPostBanner') || 'A editar publicação') : t('createPost')}
                    </h3>
                    <p className="hidden sm:block text-xs text-muted-foreground truncate">
                      {t('postEditorHelper')}
                    </p>
                  </div>
                </div>
                <button
                  onClick={resetComposer}
                  aria-label={t('close') || 'Fechar'}
                  className="w-9 h-9 shrink-0 flex items-center justify-center border border-transparent hover:border-border hover:bg-surface-2 rounded-sm transition-colors"
                >
                  <X size={20} className="text-muted-foreground" />
                </button>
              </div>
              <RichTextToolbar editor={editor} />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide p-4 sm:p-5">
                <div className="min-w-0 space-y-4">
                  {/* Photo posts get their title on the cover itself (see
                      PostCoverEditor); only video posts still need a plain field. */}
                  {postType === 'video' && (
                    <input
                      type="text"
                      placeholder={t('postTitlePlaceholder')}
                      className="w-full bg-transparent border-b border-border focus:border-accent focus:ring-0 text-lg font-bold py-2 outline-none text-foreground placeholder:text-muted-foreground/50"
                      value={newPostTitle}
                      onChange={(e) => setNewPostTitle(e.target.value)}
                    />
                  )}

                  {postType === 'video' ? (
                    <div className="space-y-4">
                      <div className="bg-surface-2 rounded-sm border border-border p-4">
                        <div className="flex items-center justify-between mb-4">
                          <p className="text-sm font-semibold text-muted-foreground">{t('selectGroups')}</p>
                          <div className="flex items-center gap-2 bg-surface rounded-sm px-3 py-1 border border-border">
                            <Search size={14} className="text-muted-foreground" />
                            <input
                              type="text"
                              placeholder={t('filterGroupsPlaceholder')}
                              value={groupSearchQuery}
                              onChange={(e) => setGroupSearchQuery(e.target.value)}
                              className="bg-transparent border-none text-sm text-foreground focus:outline-none w-24 md:w-56"
                            />
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-2 max-h-[160px] overflow-y-auto p-1 scrollbar-hide">
                          {allCommunityGroups
                            .filter(group => {
                              const searchTerms = groupSearchQuery.toLowerCase().split(' ').filter(term => term.trim() !== '');
                              if (searchTerms.length === 0) return true;
                              const groupName = group.name.toLowerCase();
                              return searchTerms.every(term => groupName.includes(term));
                            })
                            .map(group => (
                            <button
                              key={group.id}
                              onClick={() => {
                                if (selectedGroupIds.includes(group.id)) {
                                  setSelectedGroupIds(prev => prev.filter(id => id !== group.id));
                                } else {
                                  setSelectedGroupIds(prev => [...prev, group.id]);
                                }
                              }}
                              className={cn(
                                "px-3 py-1.5 rounded-sm text-sm font-bold transition-all border flex items-center gap-2",
                                selectedGroupIds.includes(group.id) 
                                  ? "bg-accent text-black border-accent"
                                  : "bg-surface text-muted-foreground border-border hover:bg-surface-2"
                              )}
                            >
                              {selectedGroupIds.includes(group.id) && <Check size={12} />}
                              {group.name}
                            </button>
                          ))}
                        </div>
                        
                        <div className="mt-4 flex items-center justify-between text-xs font-bold text-muted-foreground bg-surface p-2 rounded-sm">
                          <span>Selecionados: {selectedGroupIds.length}</span>
                          {selectedGroupIds.length > 0 && (
                            <button onClick={() => setSelectedGroupIds([])} className="hover:text-foreground transition-colors cursor-pointer">{t('clearBtn')}</button>
                          )}
                        </div>
                      </div>

                      <div className="bg-surface-2 rounded-sm border border-border p-4">
                        <p className="text-sm font-semibold text-muted-foreground mb-2">{t('descriptionOptional')}</p>
                        <RichTextEditor 
                          content={newPostContent}
                          onChange={setNewPostContent}
                          placeholder={t('whatsOnYourMind')}
                          onEditorReady={setEditor}
                        />
                      </div>
                    </div>
                  ) : (
                    /* Cover + slides. The right-hand pane is the same editor as
                       before; only the slide sidebar is new. */
                    <PostSlidesEditor
                      slides={newPostSlides}
                      onSlidesChange={setNewPostSlides}
                      activeKey={activeSlideKey}
                      onActiveKeyChange={setActiveSlideKey}
                      onEditorReady={setEditor}
                    >
                      {/* The cover is written on directly — title and description
                          are typed over the artwork, not in fields above it. */}
                      <PostCoverEditor
                        image={newPostImage}
                        title={newPostTitle}
                        onTitleChange={setNewPostTitle}
                        content={newPostContent}
                        onContentChange={setNewPostContent}
                        textAlign={newPostTextAlign}
                        onTextAlignChange={setNewPostTextAlign}
                        verticalAlign={newPostVerticalAlign}
                        onVerticalAlignChange={setNewPostVerticalAlign}
                        onEditorReady={setEditor}
                        onPickCover={() => setShowCoverPicker(true)}
                      />
                    </PostSlidesEditor>
                  )}
                  
                  {/* Sticky document status bar, mirroring a desktop editor: the
                      content type, contextual media action and primary save live
                      in one predictable place on desktop and mobile. */}
                  <div className="sticky bottom-0 z-20 -mx-4 sm:-mx-5 px-4 sm:px-5 py-3 border-t border-border bg-surface/95 backdrop-blur-md flex flex-wrap items-center gap-3">
                    {/* Editing is image/slide-post only (see handleEditPost / the
                        loader effect), so switching to Video mid-edit isn't offered. */}
                    {editingPostId ? (
                      <div className="px-3 py-1.5 rounded-sm bg-accent text-black flex items-center gap-2 text-sm font-bold">
                        <ImageIcon size={16} />
                        {t('photo')}
                      </div>
                    ) : (
                      <div className="flex items-center gap-1 p-0.5 bg-surface-2 border border-border rounded-sm">
                        <button
                          onClick={() => setPostType('image')}
                          className={cn(
                            "px-3 py-1.5 rounded-sm flex items-center gap-2 text-sm font-semibold transition-all",
                            postType === 'image' ? "bg-accent text-black" : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <ImageIcon size={16} />
                          {t('photo')}
                        </button>
                        <button
                          onClick={() => setPostType('video')}
                          className={cn(
                            "px-3 py-1.5 rounded-sm flex items-center gap-2 text-sm font-semibold transition-all",
                            postType === 'video' ? "bg-accent text-black" : "text-muted-foreground hover:text-foreground"
                          )}
                        >
                          <Video size={16} />
                          {t('video')}
                        </button>
                      </div>
                    )}

                    {postType === 'image' ? (
                      /* The cover is the only place an image is allowed, so the
                         upload control is hidden while a slide is selected. */
                      activeSlideKey === COVER_KEY ? (
                        <button
                          onClick={() => setShowCoverPicker(true)}
                          className="flex items-center gap-2 px-3 py-2 bg-surface-2 hover:bg-border rounded-sm cursor-pointer text-foreground font-semibold text-sm transition-colors border border-border"
                        >
                          <ImageIcon size={16} className="text-accent" />
                          {t('chooseCover')}
                        </button>
                      ) : (
                        <span className="text-xs font-bold text-muted-foreground">
                          {t('slidesNoImagesHint') || 'Imagens só na capa.'}
                        </span>
                      )
                    ) : (
                      <input
                        type="text"
                        placeholder={t('youtubeLinkPlaceholder')}
                        value={newPostVideoUrl}
                        onChange={(e) => setNewPostVideoUrl(e.target.value)}
                        className="w-full sm:flex-1 sm:w-auto min-w-0 bg-surface border border-border rounded-sm px-4 py-2 text-sm text-foreground focus:border-accent outline-none transition-all"
                      />
                    )}

                    <button
                      onClick={handleCreatePost}
                      disabled={createPostMutation.isPending || (postType === 'image' && !newPostContent.trim() && !hasSlideContent) || (postType === 'video' && !newPostVideoUrl.trim())}
                      className="w-full sm:w-auto sm:ml-auto px-6 py-2.5 sm:py-2 bg-accent text-black border border-accent font-bold rounded-sm hover:bg-[#1a8cd8] transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-[0.98] text-sm"
                    >
                      {createPostMutation.isPending
                        ? t('posting')
                        : (editingPostId ? (t('saveChanges') || 'Guardar Alterações') : t('postNow'))}
                      <Send size={16} />
                    </button>
                  </div>
              </div>
            </div>
          </motion.div>

          <CoverPicker
            open={showCoverPicker}
            value={newPostImage}
            onSelect={setNewPostImage}
            onClose={() => setShowCoverPicker(false)}
          />
        </div>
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
                      className="rounded-sm bg-accent px-4 py-2 text-xs font-black text-black transition-colors hover:bg-accent-hover"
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
                  navigate('/messages');
                }}
                className="w-full py-3 bg-accent text-accent-foreground font-bold text-sm rounded-sm hover:bg-accent-hover transition-all flex items-center justify-center gap-2 active:scale-95"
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
    </motion.div>
  );
}
