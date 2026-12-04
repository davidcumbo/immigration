import React, { useState, useEffect, useMemo, useCallback } from 'react';
import type { ReviewSummary } from '../lib/specialistReviews';
import { User, Users, MapPin, Calendar, Pencil, Grid, Share, Shield, Loader2, Briefcase, AlertCircle, MessageCircle, Bookmark, Video, Ticket, Sparkles, BookOpen, LayoutDashboard, Compass, Repeat2, Globe, BarChart3, ChevronRight, FileText, Plane, Star, Clapperboard, Phone, Mail, LogIn, type LucideIcon } from 'lucide-react';
import { UiSectionLabel, UiEmptyState } from '../components/ui/Surface';
import { HOME_FEED_LAYOUT } from '../components/HomeFeedShell';
import { ContactProfileHeader, ContactProfileAction, type AvatarAccompany } from '../components/ContactProfileHeader';
import { ProfileStorySequence } from '../components/ProfileStorySequence';
import {
  fetchProfileStories,
  PROFILE_STORIES_LIMIT,
  PROFILE_STORIES_PAGE,
} from '../lib/profileStoriesClient';
import { filterActiveStories } from '../lib/storyExpiry';
import { livePinnedTopic } from '../lib/pinnedTopic';
import { motion, AnimatePresence } from 'motion/react';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { openMessages } from '../lib/desktopMessages';
import { Skeleton, PostGridSkeleton } from '../components/ui/Skeleton';
import { ProfilePageSkeleton } from '../components/ProfilePageSkeleton';
import { useParams, useNavigate, useSearchParams, useLocation, Link, Navigate } from 'react-router-dom';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { publicContentQueryOptions } from '../lib/queryOptions';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { queryKeys } from '../lib/queryKeys';
import { countryById, countryByName } from '../lib/referenceGeo';
import { fetchMemberGroups } from '../lib/memberGroups';
import { useMinWidth } from '../hooks/useMinWidth';
import { mapSlideRows, POST_SLIDES_SELECT } from '../lib/postSlides';
import { mapPollRow, POLL_SELECT } from '../lib/pollDraft';
import { mapReferencedArticle, POST_REFERENCE_SELECT } from '../lib/postReference';
import { pendingModerationNote, POST_MODERATION_SELECT } from '../lib/postModeration';
import { CreatePostModal } from '../components/CreatePostModal';
import { resolveCanvasUrl } from '../lib/canvas/catalog';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { posterCanvasId } from '../lib/canvas/defaultPosters';
import { PostCarousel } from '../components/PostCarousel';
import { ShareMenu } from '../components/ShareMenu';
import { UserActionMenu } from '../components/UserActionMenu';
import { CompanionsListSheet } from '../components/CompanionsListSheet';
import { TurismoJourneyFeedCard } from '../components/TurismoJourneyFeedCard';
import { applyJourneyState, journeyViewerStateQueryOptions } from '../lib/journeyViewerState';
import { useAuth } from '../lib/AuthContext';
import { useAccompanyRelationship } from '../hooks/useAccompanyRelationship';
import { fetchProfileView } from '../lib/profileViewClient';
import { freshAccessToken } from '../lib/freshAccessToken';
import { WORKER_READ_ROUTES_ENABLED } from '../lib/workerReadRoutes';
import { useRouteUiState } from '../hooks/useRouteUiState';
import { shouldShowInitialSkeleton } from '../lib/initialLoading';
import { CoinAmount } from '../components/CoinAmount';
import { useBooking } from '../lib/BookingContext';
import { BusinessServices } from '../components/booking/BusinessServices';
import { BusinessShortsTab } from '../components/shorts/BusinessShortsTab';
import { useShortPosterTokens } from '../components/shorts/ShortTile';
import { ShortViewerModal } from '../components/shorts/ShortViewerModal';
import { fetchPageShorts, fetchRepostedShorts, type RepostedShort, type ShortFeedItem, type ShortPlaybackToken } from '../lib/shortsClient';
import { ProfileContentGrid, ProfilePostTile, ProfileShortGridTile } from '../components/profile/ProfileContentGrid';
import { newestFirst, type ProfileGridTile } from '../lib/profileGrid';
import { InteractiveMenu } from '../components/InteractiveMenu';
import { interactiveMenuQueryOptions } from '../lib/interactiveMenuQuery';
import { SpecialistReviews } from '../components/specialist/SpecialistReviews';
import { SpecialistNotice } from '../components/specialist/SpecialistNotice';
import { useHubBusinessProfile } from '../lib/professionalHub';
import { fetchPublicSpecialistProfile } from '../lib/publicSeoDetail';
import { fetchReviewSummaries } from '../lib/specialistsDirectory';
import { recordPageEngagement } from '../lib/ads/engagementAudience';
import {
  SPECIALIST_SUMMARY_COLUMNS, isActiveSpecialist, isProfileTabId, profileRow, specialistTabs,
  type ProfileTabId, type SpecialistStats, type SpecialistSummary,
} from '../lib/specialistProfile';
import { parseViewedSpecialist } from '../lib/specialistWire';
import { hasSpecialistIdentity } from '../lib/specialistRegistration';
import {
  SPECIALIST_MIN_COMPANIONS,
  hasCompanionsForSpecialist,
} from '../lib/specialistCompanions';
import { CompanionsGate } from '../components/CompanionsGate';
import { mediaSrc } from '../lib/platform';
import { profileDisplayName } from '../lib/profileDisplayName';
import { useGoBack } from '../hooks/useGoBack';

/** A reposted Short opens on its own in the viewer: there is no page of further Shorts to swipe on to. */
const noFurtherShorts = () => Promise.resolve([]);

/** Each tab's circle: its symbol, and its name as a translation key with the Portuguese it stands for. */
const PROFILE_TAB_VIEW: Record<ProfileTabId, { icon: LucideIcon; label: string; fallback: string; phoneOnly?: boolean }> = {
  posts: { icon: Grid, label: 'posts', fallback: 'Posts' },
  // Desktop already shows this in the sidebar card — the tab is only needed below lg:, where
  // that sidebar isn't shown.
  about: { icon: User, label: 'about', fallback: 'Sobre', phoneOnly: true },
  reposts: { icon: Repeat2, label: 'reposts', fallback: 'Reposts' },
  journey: { icon: Compass, label: 'journey', fallback: 'Jornada' },
  services: { icon: Briefcase, label: 'services', fallback: 'Serviços' },
  shorts: { icon: Clapperboard, label: 'shorts', fallback: 'Shorts' },
  reviews: { icon: Star, label: 'reviewsLabel', fallback: 'Avaliações' },
  menu: { icon: FileText, label: 'menu', fallback: 'Menu' },
};

/**
 * The specialist as this page draws it, whoever is looking. Every read shares the summary
 * (lib/specialistProfile.ts); what differs is the edge of it: the owner's own row carries the
 * moderation columns, the two views compute the stats (has_menu, rating, reviews), and the
 * public envelope withholds the professional contacts.
 */
type ProfileSpecialist =
  Omit<SpecialistSummary, 'email' | 'phone' | 'admin_message' | 'deactivated_until'>
  & Partial<Pick<SpecialistSummary, 'email' | 'phone' | 'admin_message' | 'deactivated_until'>>
  & Partial<SpecialistStats>;

/**
 * A listed specialist as a signed-in visitor reads them: the summary less the owner-only
 * moderation columns, with the stats when the Worker's view carried them (lib/specialistWire.ts)
 * and without them when the page was read directly.
 */
type VisitedSpecialist = Omit<SpecialistSummary, 'admin_message' | 'deactivated_until'> & Partial<SpecialistStats>;

/** Short "25 Aug" style label for a cover event. Falls back to the raw value
 *  rather than rendering "Invalid Date" if the column is ever malformed. */
function formatCoverEventDate(value: string | null | undefined): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString(undefined, { day: '2-digit', month: 'short' });
}

/** Posts per page on a profile's grids (posts, reposts); "Ver mais" asks for the next. */
const PROFILE_GRID_PAGE_SIZE = 30;

/** From this width (Tailwind's `lg`) the desktop aside draws the sidebar cards; below it, only the "Sobre" tab does. */
const SIDEBAR_MIN_WIDTH = 1024;

/**
 * The columns of a profile row this page holds, and nothing else. Your own row is the session's
 * (useAuth().profile, read once at sign-in from profiles_private), cut down to these: that row also
 * carries the email and the moderation fields, which a profile page has no business holding.
 * Someone else's arrives already projected to the same list (get_profile_by_id,
 * get_cached_profile_view), with `leadership_country` embedded; a specialist's public profile
 * (public_specialist_profile, for a visitor with no session) carries the public few of them.
 */
const PROFILE_PAGE_COLUMNS = [
  'id', 'username', 'full_name', 'created_at', 'role', 'avatar_url', 'poster_url', 'poster_background_id',
  'continent', 'country', 'language', 'preferred_language', 'theme', 'gender', 'birth_date', 'bio',
  'origin_continent', 'origin_country', 'origin_city', 'current_city', 'destination_country', 'spoken_languages',
  'profession', 'interests', 'platform_role', 'leadership_country_id', 'leadership_city', 'appointed_at',
  'appointed_by', 'community_visas', 'pinned_topic',
] as const;

function profilePageRow(row: Record<string, any>): Record<string, any> {
  return Object.fromEntries(PROFILE_PAGE_COLUMNS.map((column) => [column, row[column] ?? null]));
}

/**
 * A grid post with what its tile draws — and no list of its likes, comments or reposts. The
 * moderation note comes from post_moderation, whose policy returns it only to the post's author
 * and the admins (20261015190000): anyone else's posts, and every repost, embed null.
 */
const PROFILE_POST_SELECT = `
  *,
  author:profiles(name:full_name, avatar:avatar_url, role),
  ${POST_MODERATION_SELECT}, ${POST_SLIDES_SELECT}, ${POLL_SELECT}, ${POST_REFERENCE_SELECT}
`;

export function ProfilePage() {
  const { id: profileId } = useParams();
  const { t } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const goBack = useGoBack('/');
  const location = useLocation();
  const queryClient = useQueryClient();
  const { openBooking } = useBooking();
  const { session, profile: authenticatedProfile, loading: accountLoading, refreshProfile } = useAuth();
  const sessionUser = session?.user;
  const effectiveId = profileId || sessionUser?.id;
  const isOwnProfile = !profileId || profileId === sessionUser?.id;
  const [searchParams, setSearchParams] = useSearchParams();
  const [showProfileShare, setShowProfileShare] = useState(false);
  const [showUserActions, setShowUserActions] = useState(false);
  const [companionsSheet, setCompanionsSheet] = useState<'companions' | 'accompanying' | null>(null);
  const [showCreatePost, setShowCreatePost] = useState(false);

  const defaultTab: ProfileTabId = isOwnProfile ? 'journey' : 'posts';
  const [activeTab, setActiveTab] = useRouteUiState(
    sessionUser?.id,
    profileId ? '/profile/' + profileId : '/profile',
    'tab',
    defaultTab,
    isProfileTabId,
  );
  const wide = useMinWidth(SIDEBAR_MIN_WIDTH);
  const [coverIndex, setCoverIndex] = useState(0);
  const [isCoverPaused, setIsCoverPaused] = useState(false);

  // Opened from PostCard's "Editar" menu (`/profile?edit=<id>`) or from an article's
  // "Criar post com este artigo" button (`/profile?refArticle=<id>`) — CreatePostModal
  // does the actual fetch/authorize/pre-fill itself; this just needs to mount it.
  useEffect(() => {
    if (searchParams.get('edit') || searchParams.get('refArticle')) setShowCreatePost(true);
  }, [searchParams]);

  // A deep link's tab (`/profile/<id>?tab=services`, from a specialist's card, the Hub or the old
  // /specialists address): applied once, then dropped from the address, so Back returns to the
  // tab the visitor last chose rather than to the link's.
  useEffect(() => {
    const requested = searchParams.get('tab');
    if (!isProfileTabId(requested)) return;
    setActiveTab(requested);
    const rest = new URLSearchParams(searchParams);
    rest.delete('tab');
    setSearchParams(rest, { replace: true });
  }, [searchParams, setActiveTab, setSearchParams]);

  /**
   * Someone else's profile from the Worker's cache (src/lib/profileViewClient.ts,
   * worker/cache/profileView.ts) — one request however many queries below ask — or null, and
   * each query reads directly. Own-profile viewing always reads directly (private tabs need it).
   * The token is the one supabase-js holds now (lib/freshAccessToken.ts), never React state's
   * copy, which is expired after a resume and made every one of these reads go direct.
   */
  const readProfileView = async () => {
    if (!WORKER_READ_ROUTES_ENABLED || isOwnProfile || !effectiveId || !sessionUser) return null;
    const token = await freshAccessToken(sessionUser.id);
    return token ? fetchProfileView(effectiveId, token) : null;
  };

  // Someone else's profile. Routed through the Worker's view or an RPC rather than a direct
  // `profiles` select: a block in either direction must hide the other person's profile page (see
  // 20260910240000_block_hides_profile_page.sql), and profiles' own SELECT policy is USING(true) —
  // correct for rendering authorship elsewhere, wrong for "open this person's profile". Both answer
  // null for a block, same as a deleted profile, and the `!profile` branch below renders that.
  const { data: otherProfile, isLoading: loadingOtherProfile } = useQuery({
    queryKey: queryKeys.profiles.detail(effectiveId || ''),
    queryFn: async () => {
      if (!effectiveId) return null;
      const cached = await readProfileView();
      // Cast to match the shape the RPC below answers — this route returns the same row,
      // just fetched through the Worker's cache instead.
      if (cached) return cached.profile as any;
      const { data, error } = await supabase.rpc('get_profile_by_id', { p_user_id: effectiveId });
      if (error) throw error;
      return data;
    },
    enabled: !!effectiveId && !isOwnProfile && !!sessionUser,
    staleTime: 1000 * 60 * 5,
  });

  // A visitor with no session: a specialist's profile is public, like their page was (Google
  // and shared links), and it is ONE request — the public envelope carries the person and the
  // professional extension together. Any other profile, or a page that is not listed, answers
  // null, and the visitor is sent to the Join screen below.
  const { data: publicSpecialist, isLoading: loadingPublicProfile } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: ['profiles', 'public-specialist', effectiveId || ''],
    queryFn: () => fetchPublicSpecialistProfile(effectiveId || ''),
    enabled: !!effectiveId && !sessionUser,
  });

  // Your own profile is the row the session already holds — no request of its own; it changes
  // when the session's does (refreshProfile after an edit). The leader's country name comes from
  // the shared geography reference (one cached Worker answer), not from a join.
  const ownRow = isOwnProfile && authenticatedProfile?.id === effectiveId ? authenticatedProfile : null;
  const leadershipCountryId: string | null = ownRow?.leadership_country_id ?? null;
  const { data: leadershipCountry } = useQuery({
    queryKey: queryKeys.reference.country(leadershipCountryId ?? ''),
    queryFn: () => countryById(leadershipCountryId as string),
    enabled: leadershipCountryId !== null,
    staleTime: QUERY_TIMING.referenceStaleTime,
    gcTime: QUERY_TIMING.referenceGcTime,
  });
  const ownProfile = useMemo(
    () => ownRow && { ...profilePageRow(ownRow), leadership_country: leadershipCountry ? { name: leadershipCountry.name } : null },
    [ownRow, leadershipCountry],
  );

  // Signed in, loading finished, and still no row: the startup read failed (a 5xx, a timeout)
  // or the 8 s failsafe gave up on it. That is not "profile not found" — the account is asked
  // for once (joining a read still in flight, never doubling it) while the page keeps its
  // skeleton, and only a failed retry offers to try again. A profile that arrived costs nothing.
  const accountMissing = isOwnProfile && !!sessionUser && !accountLoading && !authenticatedProfile;
  const [accountRetry, setAccountRetry] = useState<{ userId: string; settled: boolean } | null>(null);
  const accountRetried = !!sessionUser && accountRetry?.userId === sessionUser.id;
  useEffect(() => {
    if (!accountMissing || accountRetried || !sessionUser) return;
    const userId = sessionUser.id;
    setAccountRetry({ userId, settled: false });
    void refreshProfile({ ifMissing: true }).finally(() => setAccountRetry({ userId, settled: true }));
  }, [accountMissing, accountRetried, sessionUser, refreshProfile]);
  const accountRetryFailed = accountMissing && accountRetried && !!accountRetry?.settled;

  const profile = isOwnProfile
    ? ownProfile
    : sessionUser
      ? otherProfile
      : publicSpecialist && profilePageRow(publicSpecialist.profile);
  const loadingProfile = isOwnProfile
    ? accountLoading || (accountMissing && !accountRetryFailed)
    : sessionUser ? loadingOtherProfile : loadingPublicProfile;

  // The three sidebar cards (market, groups, services) are drawn by the desktop aside and, below
  // it, by the "Sobre" tab — and only for a profile there is to show, to a member. Someone else's
  // read answers null for a block in either direction (the Worker's view fails closed when it
  // cannot check), so a blocked, hidden or deleted profile never has its cards — its groups —
  // asked for; and a visitor with no session holds no grant on any of their tables.
  const sidebarCardsShown = !!profile && !!sessionUser && (wide || activeTab === 'about');

  // The cartaz can be a Canvas photo instead of an upload — resolved client-side
  // against the static catalog, never a database query. With neither chosen, the profile's
  // default Canvas photo (defaultPosters.ts) — never the avatar a second time behind the avatar.
  const { data: posterCanvasEntry } = useCanvasEntry(posterCanvasId(profile));

  // The counters are the profile's own row, read by the hook for a member; a visitor with no
  // session has them in the public envelope instead.
  const accompanyRel = useAccompanyRelationship(effectiveId, 'profile', {
    includeCounts: !!sessionUser,
    displayName: profile?.full_name ?? profile?.username ?? null,
  });

  // The cover: the soonest upcoming events in this member's country — the community's calendar
  // where they already look. Keyed by the profile's country, not by the profile object, so a
  // profile drawn twice asks once.
  const coverCountry: string | null = profile?.country ?? null;
  const { data: coverEvents = [] } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.profiles.coverEvents(coverCountry ?? ''),
    queryFn: async () => {
      // The country's id from the geography reference (no request of its own), then its events —
      // public rows (events_select is USING (true)), columns listed explicitly.
      const country = await countryByName(coverCountry as string);
      if (!country) return [];
      const today = new Date().toISOString().slice(0, 10);
      const { data, error } = await supabase
        .from('events')
        .select('id, title, city, venue_name, event_date, start_time, category')
        .eq('country_id', country.id)
        .gte('event_date', today)
        .order('event_date', { ascending: true })
        .limit(5);
      if (error) throw error;
      return data ?? [];
    },
    // The cover is decoration: a failure draws none rather than asking twice more in a brownout.
    retry: false,
    enabled: coverCountry !== null && !!sessionUser,
  });

  // An index left over from a longer list would point past the end after the
  // events change, so clamp it whenever the list shrinks.
  useEffect(() => {
    if (coverIndex >= coverEvents.length) setCoverIndex(0);
  }, [coverEvents.length, coverIndex]);

  // Auto-advance the cover slideshow. Pauses while the pointer is over it (or a
  // control has focus) so it can't slide out from under someone mid-interaction.
  useEffect(() => {
    if (coverEvents.length > 1 && !isCoverPaused) {
      const timer = setInterval(() => {
        setCoverIndex((prev) => (prev + 1) % coverEvents.length);
      }, 6000);
      return () => clearInterval(timer);
    }
  }, [coverEvents.length, isCoverPaused]);

  /**
   * The professional extension of this profile — one person, one profile (the owner, 2026-10-22):
   * a specialist's page adds tabs, actions and facts to the person's own profile, never a
   * second identity. Where it comes from depends on who is looking:
   *   - your own: the Hub's read of your page (one cache entry for the whole session — the
   *     blog, the dashboard and the editor ask the same question), in any status, so the
   *     notice can say where it stands;
   *   - someone else's, signed in: the Worker's view carries the owner's ACTIVE page with its
   *     stats; when the view is unavailable, one direct read of the listed page by its owner;
   *   - no session: the public envelope read above.
   */
  const { data: ownPage } = useHubBusinessProfile();
  const { data: visitedPage } = useQuery({
    queryKey: queryKeys.profiles.businessSummary(effectiveId || ''),
    queryFn: async (): Promise<VisitedSpecialist | null> => {
      if (!effectiveId) return null;
      const cached = await readProfileView();
      if (cached) return cached.businessProfile && parseViewedSpecialist(cached.businessProfile);
      const { data, error } = await supabase
        .from('business_profiles')
        .select(SPECIALIST_SUMMARY_COLUMNS)
        .eq('owner_id', effectiveId)
        .eq('status', 'active')
        .maybeSingle();
      if (error) throw error;
      return data;
    },
    enabled: !!effectiveId && !isOwnProfile && !!sessionUser,
    staleTime: 1000 * 60 * 10,
  });
  const specialist: ProfileSpecialist | null = isOwnProfile
    ? ownPage ?? null
    : sessionUser
      ? visitedPage ?? null
      : publicSpecialist?.specialist ?? null;
  // Listed (approved, not deactivated): what visitors see as a specialist. The owner sees the
  // professional facts and the Hub in any status, and the notice says why the rest is not there.
  const isSpecialist = isActiveSpecialist(specialist);
  // Retargeting: remember that this device opened the business page (local only; see engagementAudience).
  useEffect(() => {
    if (isSpecialist && specialist?.id) recordPageEngagement(specialist.id);
  }, [isSpecialist, specialist?.id]);
  const tabs = specialistTabs(specialist, { isOwner: isOwnProfile });
  // A remembered or deep-linked tab this profile does not have (a specialist tab on a member's
  // profile) shows the default instead of an empty pane.
  const shownTab: ProfileTabId = tabs.includes(activeTab) ? activeTab : defaultTab;

  // The owner's own row carries no stats: their rating is the directory's one summary RPC, read
  // only for a listed page (there are no reviews before).
  const ownPageId = isOwnProfile && ownPage ? ownPage.id : null;
  const { data: ownReviewSummary } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: ['business', 'review-summary', ownPageId ?? ''],
    queryFn: async () => (ownPageId === null ? null : (await fetchReviewSummaries([ownPageId])).get(ownPageId) ?? null),
    enabled: ownPageId !== null && isSpecialist,
  });
  // A visitor's header comes from the Worker's cached profile view (5 minutes at the edge): the
  // reviews tab's fresh summary is written over it, so the header never shows an older score.
  const patchHeaderRating = useCallback((summary: ReviewSummary) => {
    if (isOwnProfile || !effectiveId) return;
    queryClient.setQueryData<VisitedSpecialist | null>(queryKeys.profiles.businessSummary(effectiveId), (old) =>
      (old && 'rating' in old ? { ...old, rating: summary.average, reviews: summary.count } : old));
  }, [isOwnProfile, effectiveId, queryClient]);
  const rating = specialist?.rating ?? ownReviewSummary?.rating ?? null;
  const reviewsCount = specialist?.reviews ?? ownReviewSummary?.reviews ?? 0;

  // Live story sequence above the avatar — first page only; more as the filmstrip slides.
  const [profileStoryLimit, setProfileStoryLimit] = useState(PROFILE_STORIES_PAGE);
  useEffect(() => {
    setProfileStoryLimit(PROFILE_STORIES_PAGE);
  }, [effectiveId]);
  const { data: profileStoriesRaw = [] } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.profiles.stories(effectiveId || '', profileStoryLimit),
    queryFn: () => fetchProfileStories(effectiveId as string, profileStoryLimit),
    enabled: Boolean(effectiveId),
    staleTime: 45_000,
    placeholderData: keepPreviousData,
  });
  const profileStories = useMemo(() => filterActiveStories(profileStoriesRaw), [profileStoriesRaw]);
  const profileStoriesMayHaveMore = (
    profileStories.length >= profileStoryLimit
    && profileStoryLimit < PROFILE_STORIES_LIMIT
  );

  /**
   * One grid tile's data from a posts row — the same shape for the posts and the reposts tab.
   *
   * The counts come from the row's own counters (likes_count, comments_count, reposts_count).
   * Every post used to arrive with the full list of its likes, comments and reposts, embedded
   * just to count them and to tell whether the viewer had liked it — and the grid shows neither.
   * A post with 10 000 likes cost 10 000 rows on every profile it appeared on.
   */
  const toGridPost = (post: any) => {
    const authorName = post.author?.name || t('anonymous');
    return {
      id: post.id,
      type: 'post',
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
      slides: mapSlideRows(post.slides),
      poll: mapPollRow(post.poll),
      referencedArticle: mapReferencedArticle(post.referenced_article),
      // RLS only returns a non-approved post to its own author (or an admin),
      // so surfacing the state here is safe and tells them where it stands.
      status: post.status,
      moderation_note: pendingModerationNote(post),
      likes: post.likes_count ?? 0,
      comments: post.comments_count ?? 0,
      reposts: post.reposts_count ?? 0,
      timestamp: post.created_at,
    };
  };

  // "Reposts" tab: posts this profile reposted, newest repost first — not the
  // post's own original timestamp, since repost recency is what the tab is
  // ordered by. Same tiles as the posts tab, PROFILE_GRID_PAGE_SIZE at a time.
  // A repost of a since-deleted (or, for the cached other-viewer path, non-approved)
  // post embeds `post: null` — dropped.
  const toRepostTile = (row: any) => ({ ...toGridPost(row.post), repostedAt: row.created_at as string });
  const toRepostsPage = (rows: any[]) => ({
    reposts: rows.filter((row: any) => !!row.post).map(toRepostTile),
    full: rows.length >= PROFILE_GRID_PAGE_SIZE,
  });

  // The posts tab: the newest PROFILE_GRID_PAGE_SIZE, and how many there are in all (the
  // profile's "N Posts" — it used to be the length of a list that held every post ever made).
  // Someone else's profile comes from the Worker's shared cache (get_cached_profile_view); your
  // own is read directly, so it includes what still awaits approval. A visitor with no session
  // reads none: the tab asks them to sign in.
  const { data: postsFirstPage, isLoading: loadingPosts } = useQuery({
    queryKey: queryKeys.profiles.posts(effectiveId || ''),
    queryFn: async (): Promise<{ posts: any[]; total: number }> => {
      if (!effectiveId) return { posts: [], total: 0 };
      const cached = await readProfileView();
      if (cached) {
        // The same answer carries the reposts tab: kept for it, so opening the tab asks the
        // Worker nothing more (each view request checks the block pair again, uncached).
        if (cached.reposts) queryClient.setQueryData(queryKeys.profiles.reposts(effectiveId), toRepostsPage(cached.reposts));
        // A payload cached before 20261005336000 holds every post and no count.
        return { posts: cached.posts.map(toGridPost), total: cached.postsCount ?? cached.posts.length };
      }
      // The count rides on the page's own request (its Content-Range), under the same RLS, so
      // the two always agree — it used to be a second request.
      const res = await supabase
        .from('posts')
        .select(PROFILE_POST_SELECT, { count: 'exact' })
        .eq('author_id', effectiveId)
        .order('created_at', { ascending: false })
        .limit(PROFILE_GRID_PAGE_SIZE);
      if (res.error) throw res.error;
      const posts = (res.data ?? []).map(toGridPost);
      return { posts, total: res.count ?? posts.length };
    },
    enabled: !!effectiveId && !!sessionUser,
    staleTime: 1000 * 60 * 5,
  });

  // Older posts, read directly as the visitor asks for them ("Ver mais"), from where the list
  // stops. A new first page — another profile, a refresh after posting — starts it over.
  const [olderPosts, setOlderPosts] = useState<any[]>([]);
  const [olderPostsDone, setOlderPostsDone] = useState(false);
  const [loadingOlderPosts, setLoadingOlderPosts] = useState(false);
  useEffect(() => {
    setOlderPosts([]);
    setOlderPostsDone(false);
  }, [postsFirstPage]);
  const userPosts = useMemo(() => {
    const first = postsFirstPage?.posts ?? [];
    if (olderPosts.length === 0) return first;
    const listed = new Set(first.map((post: any) => post.id));
    return [...first, ...olderPosts.filter((post) => !listed.has(post.id))];
  }, [postsFirstPage, olderPosts]);
  const postsTotal = postsFirstPage?.total ?? 0;
  const hasMorePosts = !olderPostsDone && userPosts.length > 0 && userPosts.length < postsTotal;
  const loadOlderPosts = async () => {
    const oldest = userPosts[userPosts.length - 1];
    if (!effectiveId || !oldest || loadingOlderPosts) return;
    setLoadingOlderPosts(true);
    try {
      const { data, error } = await supabase
        .from('posts')
        .select(PROFILE_POST_SELECT)
        .eq('author_id', effectiveId)
        .lt('created_at', oldest.timestamp)
        .order('created_at', { ascending: false })
        .limit(PROFILE_GRID_PAGE_SIZE);
      if (error) throw error;
      const page = (data ?? []).map(toGridPost);
      setOlderPosts((current) => [...current, ...page]);
      if (page.length < PROFILE_GRID_PAGE_SIZE) setOlderPostsDone(true);
    } catch (err) {
      console.error('Error loading older posts:', err);
      addToast(t('errorGeneric') || 'Ocorreu um erro. Tente novamente.', 'error');
    } finally {
      setLoadingOlderPosts(false);
    }
  };

  const { data: repostsFirstPage, isLoading: loadingReposts } = useQuery({
    queryKey: queryKeys.profiles.reposts(effectiveId || ''),
    queryFn: async (): Promise<{ reposts: any[]; full: boolean }> => {
      if (!effectiveId) return { reposts: [], full: false };
      let rows: any[] | null = (await readProfileView())?.reposts ?? null;
      if (rows === null) {
        const res = await supabase
          .from('reposts')
          .select(`created_at, post:posts(${PROFILE_POST_SELECT})`)
          .eq('author_id', effectiveId)
          .order('created_at', { ascending: false })
          .limit(PROFILE_GRID_PAGE_SIZE);
        if (res.error) throw res.error;
        rows = res.data ?? [];
      }
      return toRepostsPage(rows);
    },
    // Asked when the tab opens: nothing else on the page draws reposts. Someone else's profile
    // usually has them already, from the posts query's Worker view (above).
    enabled: !!effectiveId && !!sessionUser && shownTab === 'reposts',
    staleTime: 1000 * 60 * 5,
  });

  // The Shorts this profile reposted (2026-10-24): read when the tab opens, beside the posts.
  const { data: repostedShorts = [], isLoading: loadingRepostedShorts } = useQuery({
    queryKey: queryKeys.profiles.repostedShorts(effectiveId || ''),
    queryFn: () => fetchRepostedShorts(effectiveId as string),
    enabled: !!effectiveId && !!sessionUser && shownTab === 'reposts',
    staleTime: 1000 * 60,
  });
  const repostedShortItems = useMemo(() => repostedShorts.map((reposted) => reposted.short), [repostedShorts]);
  const repostedShortTokens = useShortPosterTokens(repostedShortItems);
  // The Short opened from a grid (Posts or Reposts), with the token its poster was drawn with.
  const [openGridShort, setOpenGridShort] = useState<{ id: string; token: ShortPlaybackToken | undefined } | null>(null);

  const [olderReposts, setOlderReposts] = useState<any[]>([]);
  const [olderRepostsDone, setOlderRepostsDone] = useState(false);
  const [loadingOlderReposts, setLoadingOlderReposts] = useState(false);
  useEffect(() => {
    setOlderReposts([]);
    setOlderRepostsDone(false);
  }, [repostsFirstPage]);
  const userReposts = useMemo(() => {
    const first = repostsFirstPage?.reposts ?? [];
    if (olderReposts.length === 0) return first;
    const listed = new Set(first.map((post: any) => post.id));
    return [...first, ...olderReposts.filter((post) => !listed.has(post.id))];
  }, [repostsFirstPage, olderReposts]);
  const hasMoreReposts = !olderRepostsDone && Boolean(repostsFirstPage?.full) && userReposts.length > 0;
  const loadOlderReposts = async () => {
    const oldest = userReposts[userReposts.length - 1];
    if (!effectiveId || !oldest || loadingOlderReposts) return;
    setLoadingOlderReposts(true);
    try {
      const { data, error } = await supabase
        .from('reposts')
        .select(`created_at, post:posts(${PROFILE_POST_SELECT})`)
        .eq('author_id', effectiveId)
        .lt('created_at', oldest.repostedAt)
        .order('created_at', { ascending: false })
        .limit(PROFILE_GRID_PAGE_SIZE);
      if (error) throw error;
      const rows = data ?? [];
      setOlderReposts((current) => [...current, ...rows.filter((row: any) => !!row.post).map(toRepostTile)]);
      if (rows.length < PROFILE_GRID_PAGE_SIZE) setOlderRepostsDone(true);
    } catch (err) {
      console.error('Error loading older reposts:', err);
      addToast(t('errorGeneric') || 'Ocorreu um erro. Tente novamente.', 'error');
    } finally {
      setLoadingOlderReposts(false);
    }
  };

  // A specialist's published Shorts, beside its posts in the Posts tab (the Guardados grid's
  // order: everything together, newest first). The same query, key and page size as the Shorts
  // tab (BusinessShortsTab), so opening either reads them once; read only when the Posts tab is open.
  const { data: pageShorts = [] } = useQuery({
    queryKey: ['business-shorts-live', specialist?.id ?? ''],
    queryFn: (): Promise<ShortFeedItem[]> => fetchPageShorts(specialist!.id, 30, null),
    enabled: !!specialist?.id && !!sessionUser && shownTab === 'posts',
    staleTime: 1000 * 60,
  });
  const pageShortTokens = useShortPosterTokens(pageShorts);

  const { data: userJourneys, isLoading: loadingJourneys } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.profiles.journeys(effectiveId),
    queryFn: async ({ signal }) => {
      if (!effectiveId) return [];
      let data: any[] | null = (await readProfileView())?.journeys ?? null;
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
          // The row already carries its counters: the card used to read them again, one
          // request per card. journey_viewer_state's live numbers replace these when it answers.
          likes: j.likes_count || 0,
          comments: j.comments_count || 0,
          reposts: j.reposts_count || 0,
          timestamp: j.created_at,
          status: j.status
        };
      });
    },
    enabled: !!effectiveId && !!sessionUser,
  });

  const filteredJourneys = React.useMemo(() => {
    if (!userJourneys) return [];
    if (isOwnProfile) return userJourneys;
    return userJourneys.filter((j: any) => j.status === 'published' || !j.status);
  }, [userJourneys, isOwnProfile]);

  // The viewer's stamps/reposts/saves on these journeys and their live counters: ONE request for
  // the whole list (lib/journeyViewerState.ts), and only once the journey tab is on screen — the
  // cards read nothing of their own, where each used to make four requests when it mounted.
  const journeyStateQuery = journeyViewerStateQueryOptions(
    session?.user?.id,
    effectiveId,
    filteredJourneys.map((journey: any) => journey.id),
  );
  const { data: journeyState } = useQuery({
    ...journeyStateQuery,
    enabled: journeyStateQuery.enabled && shownTab === 'journey',
  });
  const journeysWithState = React.useMemo(
    () => applyJourneyState(filteredJourneys, journeyState),
    [filteredJourneys, journeyState],
  );

  // "My CV": the id of this member's Professional Profile, only when they made it public
  // (talent_profile_public_cv). Anything else — private, recruiters only, none — hides the button.
  const { data: publicCvId } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: ['talent-public-cv', effectiveId],
    queryFn: async () => {
      if (!effectiveId) return null;
      const { data, error } = await supabase.rpc('talent_profile_public_cv', { p_user_id: effectiveId });
      if (error) return null;
      return typeof data === 'string' ? data : null;
    },
    enabled: !!effectiveId && !!sessionUser,
  });
  // "Meu C.V" is in the "…" menu, not the row of circles (the owner, 2026-10-10).
  const cvOption = publicCvId ? (
    <button type="button" onClick={() => navigate(`/jobs/profile/${publicCvId}`)}><FileText size={18} />{t('tpMyCv')}</button>
  ) : null;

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
    queryFn: () => fetchMemberGroups(effectiveId as string, 5),
    // A side card: a failure leaves it empty rather than asking twice more in a brownout.
    retry: false,
    enabled: sidebarCardsShown,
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
    enabled: sidebarCardsShown,
    staleTime: 1000 * 60 * 5,
  });

  // The interactive menu, through the shared query Dashboard's My Page row also uses
  // (lib/interactiveMenuQuery.ts): read when the tab opens, by a member — its tables are not
  // open to a visitor without a session.
  const { data: interactiveMenu = null, isLoading: loadingMenu } = useQuery({
    ...interactiveMenuQueryOptions(specialist?.id),
    enabled: shownTab === 'menu' && !!specialist && !!sessionUser,
  });

  // The page itself, drawn in shapes — the same shell the route showed while this code downloaded.
  if (shouldShowInitialSkeleton(profile, loadingProfile)) {
    return <ProfilePageSkeleton />;
  }

  if (accountRetryFailed) {
    return (
      <div className="min-h-screen bg-background flex flex-col items-center justify-center gap-4 text-foreground">
        <p role="alert" className="flex items-center gap-2 text-sm font-semibold text-error">
          <AlertCircle size={16} aria-hidden="true" />
          {t('errorGeneric')}
        </p>
        <button
          type="button"
          onClick={() => setAccountRetry(null)}
          className="px-5 py-2.5 bg-cta text-cta-foreground text-sm font-bold rounded-sm hover:bg-cta-hover transition-colors"
        >
          {t('tryAgain')}
        </button>
      </div>
    );
  }

  // No session and no public specialist here: the Join screen, as for every other page a
  // visitor cannot browse (App.tsx's isPublicRoute leaves /profile/:id to this page to decide).
  if (!sessionUser && !profile) {
    return <Navigate to="/auth" replace state={{ from: location }} />;
  }

  if (!profile) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center text-foreground">
        <p>{t('profileNotFound')}</p>
      </div>
    );
  }

  // Where a visitor with no session is sent by anything that needs one (the Join screen, and
  // back here after); a member goes straight to the thing.
  const signIn = () => navigate('/auth', { state: { from: location } });
  const signInBlock = (
    <UiEmptyState
      className="ui-card--flush ui-liquid"
      icon={<LogIn size={26} />}
      title={t('signInToSeeProfileContent') || 'Inicia sessão para ver este conteúdo.'}
      action={<button type="button" onClick={signIn} className="ui-pill ui-pill--primary ui-pill--keep-label">{t('signIn') || 'Entrar'}</button>}
    />
  );
  const messageTarget = `/messages?type=user&id=${profile.id}`;
  const openConversation = () => (sessionUser ? openMessages(navigate, messageTarget) : signIn());

  // The professional facts: a listed specialist's, to everyone; the owner's, in any status
  // (the notice says where the page stands). The first category is the headline under the name.
  const showsSpecialistFacts = !!specialist && (isSpecialist || isOwnProfile);
  const specialistCategories: string[] = specialist?.categories ?? (specialist?.category ? [specialist.category] : []);
  const headlineCategory = isSpecialist ? specialistCategories[0] ?? null : null;
  const leadershipLabel = profile.platform_role === 'leader'
    ? `${t('officialNationalLeaderBadge')}${profile.leadership_country?.name ? ` — ${profile.leadership_country.name}` : ''}`
    : profile.platform_role === 'coordinator'
      ? `${t('officialCoordinatorBadge')}${[profile.leadership_city, profile.leadership_country?.name].filter(Boolean).length ? ` — ${[profile.leadership_city, profile.leadership_country?.name].filter(Boolean).join(', ')}` : ''}`
      : null;

  const hasAboutInfo = !!(
    profile.bio || profile.profession || profile.current_city || profile.country ||
    profile.origin_city || profile.origin_country || profile.destination_country ||
    profile.spoken_languages?.length || profile.interests?.length || showsSpecialistFacts
  );

  // A specialist is never anonymous (the owner, 2026-10-22): registering needs a name and a
  // photo on the profile, so the call to action says which first — the one rule the
  // registration, the editor and the dashboard apply (lib/specialistRegistration.ts).
  const identityComplete = hasSpecialistIdentity(profile);
  const companionsEnough = hasCompanionsForSpecialist(accompanyRel.companionCount);
  // The owner's notice on an unlisted page: drawn once, above whatever the tab shows, at every
  // width (in the computer's "Sobre" card it sat below the fold of an 800px window).
  const ownNotice = isOwnProfile && sessionUser && ownPage ? <SpecialistNotice specialist={ownPage} ownerId={sessionUser.id} /> : null;
  const hubDisabled = ownPage?.status === 'deactivated';

  // The seal on the avatar: blue once HIMMIH verified the specialist (and for staff); a listed
  // specialist not yet verified always carries it in grey (the owner, 2026-10-24); a member, none.
  const profileSeal = profile.role === 'admin' || specialist?.is_verified
    ? { verified: true, label: t('verified') || 'Verificado' }
    : isSpecialist
      ? { verified: false, label: t('notVerifiedYet') || 'Ainda não verificado' }
      : undefined;

  // The row's actions for this viewer, as one list, so the row rule below counts exactly what is
  // drawn: a visitor books a listed specialist — accompanying is the avatar itself and "Mensagem"
  // the round control under the "…" button (both below). The owner
  // has none: "Editar perfil" and the Hub are in the "…" menu (the owner, 2026-10-24), and the row
  // is all tabs.
  const rowActions = (isOwnProfile
    ? []
    : [
        isSpecialist && specialist && (
          <ContactProfileAction key="book" icon={<Calendar />} label={t('bookNow') || 'Marcar'} onClick={() => (sessionUser ? openBooking(specialist.id) : signIn())} />
        ),
      ]).filter(Boolean);
  // Someone else's avatar is their Acompanhar (the owner, 2026-10-24): one tap starts, the next
  // stops, through the same relationship the counts above read, so "Companheiros" moves with it.
  const avatarAccompany: AvatarAccompany | undefined = sessionUser && !isOwnProfile ? {
    on: accompanyRel.isAccompanying,
    busy: accompanyRel.busy,
    label: `${accompanyRel.isAccompanying ? t('stopAccompanying') || 'Deixar de acompanhar' : t('accompany') || 'Acompanhar'} ${profile.full_name || ''}`.trim(),
    thanks: t('accompanyThanks') || 'Obrigado por acompanhar-me!',
    farewell: t('accompanyFarewell') || 'Volte quando puder!',
    onToggle: () => {
      (accompanyRel.isAccompanying ? accompanyRel.unaccompany() : accompanyRel.accompany())
        .catch(() => addToast(t('recSaveFailed') || 'Não foi possível guardar', 'error'));
    },
  } : undefined;
  // Five circles at most (the owner, 2026-10-24): the actions, then the tabs that earn a place;
  // the rest open from the "…" menu (lib/specialistProfile.ts profileRow). A computer shows
  // "Sobre" beside the page, so it is no tab there — neither a circle nor a menu entry.
  const { row: rowTabs, menu: menuTabs } = profileRow(wide ? tabs.filter((id) => !PROFILE_TAB_VIEW[id].phoneOnly) : tabs, {
    actions: rowActions.length,
    isOwner: isOwnProfile,
    isSpecialist,
    open: shownTab,
  });

  // Defined before `aboutInfoRows` because that block now renders it: a const
  // referenced inside another const's JSX has to exist by then or it hits the TDZ.
  const specialistCta = isOwnProfile && (
    ownPage ? (
      <div className="pt-4 border-t border-border space-y-3">
        <button
          type="button"
          onClick={() => navigate('/dashboard')}
          disabled={hubDisabled}
          className="w-full py-3 bg-cta text-cta-foreground text-sm font-bold rounded-sm hover:bg-cta-hover transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {t('hubOpenHub') || 'Hub Profissional'}
        </button>
      </div>
    ) : !identityComplete ? (
      <div className="pt-4 border-t border-border space-y-2">
        <p className="text-xs font-semibold text-muted-foreground">
          {t('completeProfileToBecomeSpecialist') || 'Para te tornares especialista, o teu perfil precisa de um nome e de uma fotografia.'}
        </p>
        <button
          type="button"
          onClick={() => navigate('/profile/edit')}
          className="w-full py-3 bg-white text-black text-sm font-semibold rounded-sm hover:bg-gray-200 transition-colors"
        >
          {t('completeYourProfile') || 'Completa o teu perfil'}
        </button>
      </div>
    ) : !companionsEnough && sessionUser ? (
      <div className="pt-4 border-t border-border">
        <CompanionsGate
          kind="specialist"
          companions={accompanyRel.companionCount}
          min={SPECIALIST_MIN_COMPANIONS}
          userId={sessionUser.id}
        />
      </div>
    ) : (
      <div className="pt-4 border-t border-border">
        <button
          type="button"
          onClick={() => navigate('/register-business')}
          className="w-full py-3 bg-white text-black text-sm font-semibold rounded-sm hover:bg-gray-200 transition-colors"
        >
          {t('becomeSpecialist') || 'Tornar-me especialista'}
        </button>
      </div>
    )
  );

  // The professional facts in the sidebar card's row shape (an icon, a label, the value).
  const specialistInfoRows = showsSpecialistFacts && specialist && (
    <>
      {specialistCategories.length > 0 && (
        <div className="flex items-start gap-3">
          <Briefcase size={16} className="text-muted-foreground shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-semibold text-muted-foreground mb-1.5">{t('categories') || 'Categorias'}</p>
            <div className="flex flex-wrap gap-1.5">
              {/* Stored as i18n keys (lib/specialistCategories.ts) — always through t(). */}
              {specialistCategories.map((key) => (
                <span key={key} className="text-xs bg-accent/10 border border-accent/20 text-accent px-2.5 py-1 rounded-sm font-semibold">
                  {t(key) || key}
                </span>
              ))}
            </div>
          </div>
        </div>
      )}
      {specialist.address && (
        <div className="flex items-start gap-3">
          <MapPin size={16} className="text-muted-foreground shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{t('address') || 'Morada'}</p>
            <p className="text-sm font-semibold text-foreground">{specialist.address}</p>
          </div>
        </div>
      )}
      {/* The professional contacts come only to a member: the public envelope withholds them. */}
      {specialist.email && (
        <div className="flex items-start gap-3">
          <Mail size={16} className="text-muted-foreground shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">Email</p>
            <p className="text-sm font-semibold text-foreground break-words">{specialist.email}</p>
          </div>
        </div>
      )}
      {specialist.phone && (
        <div className="flex items-start gap-3">
          <Phone size={16} className="text-muted-foreground shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{t('phone') || 'Telefone'}</p>
            <p className="text-sm font-semibold text-foreground">{specialist.phone}</p>
          </div>
        </div>
      )}
      {rating !== null && (
        <div className="flex items-start gap-3">
          <Star size={16} className="text-accent fill-accent shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{t('rating') || 'Avaliação'}</p>
            <p className="text-sm font-semibold text-foreground">
              {rating} <span className="text-muted-foreground font-normal">({reviewsCount} {t('reviewsCount') || 'avaliações'})</span>
            </p>
          </div>
        </div>
      )}
    </>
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

      {specialistInfoRows}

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

      {profile.destination_country && (
        <div className="flex items-start gap-3">
          <Plane size={16} className="text-muted-foreground shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{t('destinationCountry')}</p>
            <p className="text-sm font-semibold text-foreground">{profile.destination_country}</p>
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
      {profile.created_at && (
        <div className="flex items-start gap-3">
          <Calendar size={16} className="text-muted-foreground shrink-0 mt-0.5" />
          <div className="min-w-0">
            <p className="text-xs font-semibold text-muted-foreground">{t('joinedIn')}</p>
            <p className="text-sm font-semibold text-foreground">
              {new Date(profile.created_at).toLocaleDateString()}
            </p>
          </div>
        </div>
      )}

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
      {showsSpecialistFacts && specialist && (
        <>
          {specialistCategories.length > 0 && (
            <div className="ui-field">
              <span className="ui-field-label ui-field-label--inline">{t('categories') || 'Categorias'}</span>
              {/* Stored as i18n keys — always through t(). */}
              <div className="ui-chips">
                {specialistCategories.map((key) => <span key={key} className="ui-chip ui-chip--sm ui-chip--accent">{t(key) || key}</span>)}
              </div>
            </div>
          )}
          {specialist.address && (
            <div className="ui-field">
              <span className="ui-field-label ui-field-label--inline">{t('address') || 'Morada'}</span>
              <p className="ui-row-title">{specialist.address}</p>
            </div>
          )}
          {(specialist.email || specialist.phone) && (
            <div className="ui-field">
              <span className="ui-field-label ui-field-label--inline">{t('professionalContacts') || 'Contactos profissionais'}</span>
              <div className="min-w-0">
                {specialist.email && <p className="ui-row-title break-words">{specialist.email}</p>}
                {specialist.phone && <p className="ui-row-title">{specialist.phone}</p>}
              </div>
            </div>
          )}
          {rating !== null && (
            <div className="ui-field">
              <span className="ui-field-label ui-field-label--inline">{t('rating') || 'Avaliação'}</span>
              <p className="ui-row-title">{rating} <span className="ui-row-desc">({reviewsCount} {t('reviewsCount') || 'avaliações'})</span></p>
            </div>
          )}
        </>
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
      {profile.destination_country && (
        <div className="ui-field">
          <span className="ui-field-label ui-field-label--inline">{t('destinationCountry')}</span>
          <p className="ui-row-title">{profile.destination_country}</p>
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
      {profile.created_at && (
        <div className="ui-field">
          <span className="ui-field-label ui-field-label--inline">{t('joinedIn')}</span>
          <p className="ui-row-title">{new Date(profile.created_at).toLocaleDateString()}</p>
        </div>
      )}
      {isOwnProfile && (
        <div className="ui-row ui-row--actions">
          {ownPage ? (
            <>
              <button type="button" onClick={() => navigate('/dashboard')} disabled={hubDisabled} className="ui-pill ui-pill--primary ui-pill--keep-label w-full disabled:opacity-50">
                {t('hubOpenHub') || 'Hub Profissional'}
              </button>
            </>
          ) : !identityComplete ? (
            <>
              <p className="ui-row-desc">
                {t('completeProfileToBecomeSpecialist') || 'Para te tornares especialista, o teu perfil precisa de um nome e de uma fotografia.'}
              </p>
              <button type="button" onClick={() => navigate('/profile/edit')} className="ui-pill ui-pill--primary ui-pill--keep-label w-full">
                {t('completeYourProfile') || 'Completa o teu perfil'}
              </button>
            </>
          ) : !companionsEnough && sessionUser ? (
            <CompanionsGate
              kind="specialist"
              companions={accompanyRel.companionCount}
              min={SPECIALIST_MIN_COMPANIONS}
              userId={sessionUser.id}
              className="w-full space-y-3"
            />
          ) : (
            <button type="button" onClick={() => navigate('/register-business')} className="ui-pill ui-pill--primary ui-pill--keep-label w-full">
              {t('becomeSpecialist') || 'Tornar-me especialista'}
            </button>
          )}
        </div>
      )}
    </>
  );

  // Posts and Shorts are drawn as the Guardados grid draws them (ProfileContentGrid): one look
  // for every grid of contents (the owner, 2026-10-29).
  const postLabel = t('savedTypePost') || 'Publicação';
  const shortLabel = t('savedTypeShort') || 'Short';
  const renderProfilePostTile = (post: any) => <ProfilePostTile key={`post-${post.id}`} post={post} fallbackLabel={postLabel} />;
  // The Posts tab: the profile's posts and — a specialist's — its published Shorts, together,
  // newest first, as the Guardados grid mixes them.
  const renderProfilePostGrid = (posts: any[]) => (
    <ProfileContentGrid>
      {newestFirst<ProfileGridTile<any, ShortFeedItem>>(
        posts.map((post: any) => ({ kind: 'post' as const, id: post.id as string, at: post.timestamp as string, post })),
        pageShorts.map((short) => ({ kind: 'short' as const, id: short.id, at: short.published_at ?? '', short })),
      ).map((tile) => (tile.kind === 'post'
        ? renderProfilePostTile(tile.post)
        : <ProfileShortGridTile key={`short-${tile.id}`} item={tile.short} token={pageShortTokens[tile.id]} label={shortLabel} onOpen={() => setOpenGridShort({ id: tile.id, token: pageShortTokens[tile.id] })} />))}
    </ProfileContentGrid>
  );
  // The Reposts tab: reposted posts and reposted Shorts together, newest repost first.
  const renderRepostsGrid = () => (
    <ProfileContentGrid>
      {newestFirst<ProfileGridTile<any, RepostedShort['short']>>(
        (userReposts ?? []).map((post: any) => ({ kind: 'post' as const, id: post.id as string, at: post.repostedAt as string, post })),
        repostedShorts.map((reposted) => ({ kind: 'short' as const, id: reposted.short.id, at: reposted.repostedAt, short: reposted.short })),
      ).map((tile) => (tile.kind === 'post'
        ? renderProfilePostTile(tile.post)
        : <ProfileShortGridTile key={`short-${tile.id}`} item={tile.short} token={repostedShortTokens[tile.id]} label={shortLabel} onOpen={() => setOpenGridShort({ id: tile.id, token: repostedShortTokens[tile.id] })} />))}
    </ProfileContentGrid>
  );

  // Sidebar cards. Rendered in the desktop-only <aside> and — below lg, where that aside
  // never renders — inside the "Sobre" tab, so nothing is lost on mobile.
  // The computer's right column in the Home rail's format (the owner, 2026-10-24: "mesmo formato
  // que a barra lateral do home"): each section's label above its card with its "see all" beside
  // it, and the items as divided rows of one card (HOME_FEED_LAYOUT.railCard).
  const sidebarCards = (
    <>
      <div>
        <div className="flex items-start justify-between gap-3">
          <UiSectionLabel>{t('mercadoAfro') || 'Mercado de Emigrantes'}</UiSectionLabel>
          <Link to="/market" className="shrink-0 self-center flex items-center gap-0.5 text-sm font-semibold text-accent hover:underline">
            {t('verGanhos') || 'Ver Ganhos'} <ChevronRight size={10} />
          </Link>
        </div>
        <div className={HOME_FEED_LAYOUT.railCard}>
          {!marketItems || marketItems.length === 0 ? (
            <p className="text-sm text-muted-foreground font-semibold">{t('noItemsAvailable') || 'Sem itens disponíveis'}</p>
          ) : (
            <div className="divide-y divide-border/50">
              {marketItems.map((item: any) => (
                <Link key={item.id} to="/market" className="group flex gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="w-14 h-14 rounded-sm overflow-hidden shrink-0 bg-surface-2 border border-border/50">
                    <img src={mediaSrc(item.image)} alt={item.name} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" referrerPolicy="no-referrer" loading="lazy" decoding="async" />
                  </span>
                  <span className="min-w-0 flex-1 self-center">
                    <span className="ui-row-title line-clamp-2 block">{item.name}</span>
                    <span className="text-sm font-semibold text-accent block mt-0.5"><CoinAmount value={item.price} decimals={1} /></span>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      <div>
        <div className="flex items-start justify-between gap-3">
          <UiSectionLabel>{t('myGroups')}</UiSectionLabel>
          <Link to="/my-groups" className="shrink-0 self-center flex items-center gap-0.5 text-sm font-semibold text-accent hover:underline">
            {t('viewAllPlural')} <ChevronRight size={10} />
          </Link>
        </div>
        <div className={HOME_FEED_LAYOUT.railCard}>
          {!userJoinedGroups || userJoinedGroups.length === 0 ? (
            <p className="text-sm text-muted-foreground font-semibold">{t('noGroupFound')}</p>
          ) : (
            <div className="divide-y divide-border/50">
              {userJoinedGroups.map((group: any) => (
                <Link key={group.id} to={`/chat-group/${group.id}`} className="flex items-center gap-3 py-3 first:pt-0 last:pb-0">
                  <span className="w-10 h-10 rounded-sm bg-surface-2 border border-border/50 flex items-center justify-center text-sm font-bold text-foreground shrink-0">
                    {group.flag ? group.flag : group.name?.charAt(0).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="ui-row-title block truncate">{group.name}</span>
                    <span className="text-xs text-muted-foreground font-bold block mt-0.5">{t('activeCommunity')}</span>
                  </span>
                </Link>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* The bookings are listed on /reservations; the profile links there. */}
      <div>
        <div className="flex items-start justify-between gap-3">
          <UiSectionLabel>{t('myReservations')}</UiSectionLabel>
          <Link to="/reservations" className="shrink-0 self-center flex items-center gap-0.5 text-sm font-semibold text-accent hover:underline">
            {t('viewAllPlural')} <ChevronRight size={10} />
          </Link>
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
                <img src={mediaSrc(item.image)} alt={item.name} referrerPolicy="no-referrer" />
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
                <span className="ui-row-title block truncate">{group.name}</span>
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

      <UiSectionLabel>{t('myReservations')}</UiSectionLabel>
      <section className="ui-card ui-liquid">
        <Link to="/reservations" className="ui-row">
          <span className="ui-row-title">{t('viewAllPlural')}</span>
          <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />
        </Link>
      </section>
    </>
  );

  return (
    <motion.div
      // Opacity only — never a transform. The cartaz (`.contact-profile-poster`) is
      // `position: fixed` inside this element, and a transformed ancestor becomes a fixed
      // descendant's containing block: while the old 0.95 → 1 spring ran, the poster was
      // sized to this (taller) scroll container and `object-fit: cover` enlarged the photo;
      // when the spring settled, motion wrote `transform: none`, the poster snapped back to
      // the viewport and the photo visibly shrank. The same scaled frame also fed
      // ContactProfileHeader's alignPoster() a 95%-wide main on desktop.
      // `data-motion="off"`: skip the platform route spring (scale/translate bounce). Opening
      // a profile is a calm fade only — short, no overshoot.
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.18, ease: [0.25, 0.1, 0.25, 1] }}
      data-motion="off"
      className="contact-profile-page min-h-screen"
    >
      <div className="contact-profile-layout">
        {/* Main Content (Split Layout starting from top) */}
        <div className="contact-profile-columns">

          {/* Main profile column: cover, identity block, tabs, content — the one profile a
              member and a specialist share. */}
          <main className="min-w-0">

            {/* Action row = real actions only; the tab bar owns navigation, so a
                button never appears in both. Own-only sections sit in the menu
                to keep the tab bar identical for visitors. */}
            <ContactProfileHeader
              name={profileDisplayName(profile)}
              userId={profile.id}
              avatar={profile.avatar_url}
              liveStoryIds={profileStories.map((story) => story.id)}
              aboveAvatar={profileStories.length > 0 ? (
                <ProfileStorySequence
                  stories={profileStories}
                  authorName={profileDisplayName(profile)}
                  authorAvatar={profile.avatar_url}
                  hasMore={profileStoriesMayHaveMore}
                  onNeedMore={() => {
                    setProfileStoryLimit((limit) => Math.min(
                      limit + PROFILE_STORIES_PAGE,
                      PROFILE_STORIES_LIMIT,
                    ));
                  }}
                />
              ) : null}
              backgroundImage={(posterCanvasEntry && resolveCanvasUrl(posterCanvasEntry, 'preview')) || profile.poster_url || null}
              seal={profileSeal}
              backLabel={t('back') || 'Voltar'}
              // A signed-in visitor accompanies the person by tapping their photo (the owner, 2026-10-24).
              accompany={avatarAccompany}
              openTab={shownTab}
              // A visitor's "Mensagem": right under the "…" button, the same circle (the owner, 2026-10-24).
              sideAction={!isOwnProfile && (
                <button type="button" className="contact-profile-control ui-liquid" onClick={openConversation} aria-label={t('message') || 'Mensagem'} title={t('message') || 'Mensagem'}>
                  <MessageCircle size={20} />
                </button>
              )}
              optionsLabel={t('userOptions') || 'Opções'}
              onBack={goBack}
              // Under the name: the leadership badge, else a listed specialist's first category,
              // else the profession.
              subtitle={leadershipLabel ? (
                isOwnProfile ? (
                  <button
                    type="button"
                    onClick={() => navigate('/community-management')}
                    title={t('communityManagement')}
                    className="text-sm text-muted-foreground"
                  >
                    {leadershipLabel}
                  </button>
                ) : (
                  <p className="text-sm text-muted-foreground">{leadershipLabel}</p>
                )
              ) : headlineCategory ? (
                <p className="text-sm text-muted-foreground">{t(headlineCategory) || headlineCategory}</p>
              ) : profile.profession ? (
                <p className="text-sm text-muted-foreground">{profile.profession}</p>
              ) : null}
              toolbarContent={
                <div className={cn('contact-profile-metrics contact-profile-toolbar-metrics', isSpecialist && 'contact-profile-metrics-business')}>
                  {/* The counts a visitor with no session cannot read say so, and open nothing. */}
                  {sessionUser ? <>
                    <button type="button" onClick={() => setActiveTab('posts')}>
                      <span>{postsTotal}</span>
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
                  </> : <>
                    <div>
                      <span>—</span>
                      <span>{t('profilePostsMetric') || 'Posts'}</span>
                    </div>
                    <div>
                      <span>—</span>
                      <span>{t('accompanying') || 'Acompanhando'}</span>
                    </div>
                    <div>
                      <span>{publicSpecialist?.profile.companions_count ?? 0}</span>
                      <span>{t('companions') || 'Companheiros'}</span>
                    </div>
                  </>}
                  {isSpecialist && (
                    <button type="button" onClick={() => setActiveTab('reviews')}>
                      <span>{rating ?? '—'}</span>
                      <span>{t('rating') || 'Avaliação'}</span>
                    </button>
                  )}
                </div>
              }
              // The "…" menu: the tabs that did not earn a circle (the owner, 2026-10-24), then the
              // owner's own places, "Meu C.V" and "Partilhar" (the owner, 2026-10-10); a specialist's
              // "Agenda" (the Hub's schedule) joins them.
              options={<>
                {menuTabs.map((id) => {
                  const tab = PROFILE_TAB_VIEW[id];
                  return <button key={id} type="button" onClick={() => setActiveTab(id)}><tab.icon size={18} />{t(tab.label) || tab.fallback}</button>;
                })}
                {isOwnProfile && <>
                  <button type="button" onClick={() => navigate('/profile/edit')}><Pencil size={18} />{t('editProfile') || 'Editar perfil'}</button>
                  {ownPage && <button type="button" disabled={hubDisabled} onClick={() => navigate('/dashboard')}><LayoutDashboard size={18} />{t('hubOpenHub') || 'Hub Profissional'}</button>}
                  <button type="button" onClick={() => navigate('/reservations')}><Ticket size={18} />{t('myReservations')}</button>
                  {ownPage && <button type="button" onClick={() => navigate('/dashboard?section=schedule')}><Calendar size={18} />{t('agenda') || 'Agenda'}</button>}
                  <button type="button" onClick={() => navigate('/saved')}><Bookmark size={18} />{t('savedPageTitle')}</button>
                </>}
                {cvOption}
                <button type="button" onClick={() => setShowProfileShare(true)}><Share size={18} />{t('share') || 'Partilhar'}</button>
                {sessionUser && !isOwnProfile && (
                  <button type="button" onClick={() => setShowUserActions(true)}><Shield size={18} />{t('userOptions') || 'Opções'}</button>
                )}
              </>}
              // ONE row of circles, as on the iOS 26 contact card (the owner, 2026-10-10): the
              // actions, then the tabs that earned a place — five circles at most (the owner,
              // 2026-10-24) — and it is this row that stops under the name while the page scrolls.
              actionsLabel={t('profileNavigation') || 'Conteúdo do perfil'}
              actions={<>
                {rowActions}
                {rowTabs.map((id) => {
                  const tab = PROFILE_TAB_VIEW[id];
                  const label = t(tab.label) || tab.fallback;
                  return (
                    <button
                      key={id}
                      onClick={() => setActiveTab(id)}
                      title={label}
                      aria-label={label}
                      aria-current={shownTab === id ? 'page' : undefined}
                      className="contact-profile-tab ui-liquid"
                    >
                      <tab.icon aria-hidden="true" />
                      <span className="contact-profile-tab-label">{label}</span>
                    </button>
                  );
                })}
              </>}
            >

              {/* A visa is counted at every check-in (trg_event_checkin_visa), so a member who
                  attended has one: the row says it, with no attendance read. */}
              {(profile.community_visas || 0) > 0 && (
                <button type="button" onClick={() => isOwnProfile && navigate('/profile/community')} disabled={!isOwnProfile} className="contact-profile-card contact-profile-card--compact ui-liquid flex items-center justify-center gap-2 font-bold">
                  <Users size={15} />{t('inPersonCommunityMember') || 'Membro da Comunidade Presencial'}
                </button>
              )}
            </ContactProfileHeader>
            {(() => {
              const pin = livePinnedTopic(profile.pinned_topic);
              if (!pin) return null;
              return (
                <Link
                  to={pin.general ? `/chat-group/${pin.group_id}` : `/chat-group/${pin.group_id}?topic=${pin.id}`}
                  className="contact-profile-card ui-liquid mt-3 flex items-center gap-3"
                >
                  <span className="h-8 w-8 shrink-0 rounded-full border border-border" style={{ backgroundColor: pin.color }} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-foreground">{pin.general ? (t('generalLabel') || pin.name) : pin.name}</span>
                    {pin.group_name && <span className="block truncate text-xs font-semibold text-muted-foreground">{pin.group_name}</span>}
                  </span>
                </Link>
              );
            })()}
            <AnimatePresence>
              {showProfileShare && <ShareMenu url={window.location.href} title={profileDisplayName(profile)} onClose={() => setShowProfileShare(false)} />}
            </AnimatePresence>
            {coverEvents.length > 0 && (
            <section
              className="contact-profile-cover ui-liquid"
              onMouseEnter={() => setIsCoverPaused(true)}
              onMouseLeave={() => setIsCoverPaused(false)}
              onFocusCapture={() => setIsCoverPaused(true)}
              onBlurCapture={() => setIsCoverPaused(false)}
            >
              <PostCarousel
                activeIndex={coverIndex}
                onIndexChange={setCoverIndex}
                showIndicator={coverEvents.length > 1}
                indicatorText={t('profileCoverClickCta') || 'CLICK!'}
                showProgress={coverEvents.length > 1}
                enableKeyboard={coverEvents.length > 1}
                staticHeight
                className="h-full"
                ariaLabel={t('upcomingEvents')}
              >
                {coverEvents.map((event) => (
                  <Link
                    key={event.id}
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
                ))}
              </PostCarousel>
            </section>
            )}

            {/* The owner's notice, above whatever the tab shows. */}
            {ownNotice && <div className="mt-6">{ownNotice}</div>}

            {/* Dynamic Content Area inside Left Column — at least a screen tall, so changing tabs
                while the row is docked never shortens the page under it (contactProfile.css). */}
            <div className="contact-profile-tab-content mt-6">
              <AnimatePresence mode="wait">
                <motion.div
                  key={shownTab}
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: 0.16, ease: [0.25, 0.1, 0.25, 1] }}
                >
                {shownTab === 'posts' && (
                  <div className="space-y-6">
                    {!sessionUser ? signInBlock : loadingPosts ? (
                      <PostGridSkeleton />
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
                    {hasMorePosts && (
                      <div className="px-3 sm:px-0">
                        <button
                          type="button"
                          onClick={() => void loadOlderPosts()}
                          disabled={loadingOlderPosts}
                          className="ui-pill ui-pill--keep-label w-full"
                        >
                          {loadingOlderPosts && <Loader2 size={14} className="animate-spin shrink-0" />}
                          {t('seeMore') || 'Ver mais'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {shownTab === 'about' && (
                  <div className="contact-profile-tab-cards">
                    {/* The reference format (/profile/edit): label, card, label, card. */}
                    <UiSectionLabel>{t('about') || 'Sobre'}</UiSectionLabel>
                    <section className="ui-card ui-liquid">{aboutFieldRows}</section>
                    {/* The sidebar is desktop-only, so its cards ride along here below lg, in the
                        same format — for a member; a visitor with no session has none of them. */}
                    {sessionUser && tabSidebarCards}
                  </div>
                )}
                {shownTab === 'reposts' && (
                  <div className="space-y-6">
                    {!sessionUser ? signInBlock : loadingReposts || loadingRepostedShorts ? (
                      <PostGridSkeleton />
                    ) : (userReposts?.length ?? 0) + repostedShorts.length > 0 ? (
                      renderRepostsGrid()
                    ) : (
                      <div className="flex min-h-64 flex-col items-center justify-center border-b border-border px-6 text-center">
                        <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-border text-foreground">
                          <Repeat2 size={28} />
                        </span>
                        <p className="text-sm font-bold text-foreground">{t('noReposts') || 'Ainda não há reposts.'}</p>
                      </div>
                    )}
                    {hasMoreReposts && (
                      <div className="px-3 sm:px-0">
                        <button
                          type="button"
                          onClick={() => void loadOlderReposts()}
                          disabled={loadingOlderReposts}
                          className="ui-pill ui-pill--keep-label w-full"
                        >
                          {loadingOlderReposts && <Loader2 size={14} className="animate-spin shrink-0" />}
                          {t('seeMore') || 'Ver mais'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
                {shownTab === 'journey' && (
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
                    {!sessionUser ? signInBlock : (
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
                          {journeysWithState.map((journey: any) => (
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
                    )}
                  </div>
                )}
                {/* The specialist's tabs: each component asks for what it draws when it opens, and
                    asks a visitor with no session to sign in instead of reading. */}
                {shownTab === 'services' && specialist && (
                  <BusinessServices
                    businessId={specialist.id}
                    viewerId={sessionUser?.id ?? null}
                    onBook={(serviceId) => openBooking(specialist.id, serviceId)}
                    onMessage={openConversation}
                    onSignIn={signIn}
                  />
                )}
                {shownTab === 'shorts' && specialist && (
                  <div className="flex w-full justify-center">
                    <BusinessShortsTab businessPageId={specialist.id} isOwner={isOwnProfile} />
                  </div>
                )}
                {shownTab === 'reviews' && specialist && (
                  <SpecialistReviews
                    businessId={specialist.id}
                    isOwner={isOwnProfile}
                    specialistName={profileDisplayName(profile)}
                    viewerId={sessionUser?.id ?? null}
                    onSignIn={signIn}
                    onBrowseServices={() => setActiveTab('services')}
                    onSummary={patchHeaderRating}
                  />
                )}
                {shownTab === 'menu' && specialist && (
                  !sessionUser ? signInBlock : loadingMenu ? (
                    <p className="ui-row-desc">{t('loading') || 'A carregar…'}</p>
                  ) : interactiveMenu ? (
                    <InteractiveMenu
                      data={interactiveMenu}
                      isOwner={isOwnProfile}
                      currentUserName={authenticatedProfile?.full_name}
                      onBookService={openConversation}
                      onTalkToExpert={openConversation}
                      onViewReviews={() => setActiveTab('reviews')}
                      onContactUser={(userId) => openMessages(navigate, `/messages?type=user&id=${userId}`)}
                    />
                  ) : (
                    <UiEmptyState
                      className="ui-card--flush ui-liquid"
                      icon={<FileText size={26} />}
                      title={t('noMenuAvailable') || 'Página sem menu disponível'}
                      desc={isOwnProfile ? undefined : t('noMenuContactInfo') || undefined}
                      action={isOwnProfile ? (
                        <button type="button" onClick={() => navigate('/dashboard?section=mypage')} className="ui-pill ui-pill--primary ui-pill--keep-label">
                          {t('hubOpenHub') || 'Hub Profissional'}
                        </button>
                      ) : (
                        <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                          <button type="button" onClick={() => setActiveTab('services')} className="ui-pill ui-pill--keep-label">
                            {t('viewServices') || 'Ver serviços'}
                          </button>
                          <button type="button" onClick={openConversation} className="ui-pill ui-pill--primary ui-pill--keep-label">
                            {t('message') || 'Mensagem'}
                          </button>
                        </div>
                      )}
                    />
                  )
                )}
                </motion.div>
              </AnimatePresence>
            </div>
          </main>

          {/* Right sidebar — desktop-only; it scrolls with the page (it is taller than a screen,
              so pinned it would hide its last cards). Below lg it isn't rendered at all, so its
              cards ride along inside the "Sobre" tab instead (see sidebarCards above). */}
          <aside className="contact-profile-sidebar hidden lg:block lg:self-start w-full max-w-[340px] ml-auto space-y-4">
            {/* About Card — the "Sobre" tab carries this same content below lg
                (see aboutInfoRows above). Replaces what used to be a static
                "join your country" promo card here. */}
            <div>
              <div className="flex items-start justify-between gap-3">
                <UiSectionLabel>{t('about') || 'Sobre'}</UiSectionLabel>
                {!isOwnProfile && (
                  <button
                    type="button"
                    onClick={openConversation}
                    className="shrink-0 self-center text-sm font-semibold text-accent hover:underline"
                  >
                    {t('message') || 'Mensagem'}
                  </button>
                )}
              </div>
              <div className={cn(HOME_FEED_LAYOUT.railCard, 'space-y-4')}>
                {aboutInfoRows}
              </div>
            </div>

            {sessionUser && sidebarCards}
          </aside>

        </div>
      </div>

      {openGridShort && (
        <ShortViewerModal
          shortId={openGridShort.id}
          surface="direct"
          loadPage={noFurtherShorts}
          resetKey={`grid-${openGridShort.id}`}
          initialToken={openGridShort.token}
          onClose={() => setOpenGridShort(null)}
        />
      )}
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
      {sessionUser && !isOwnProfile && profile && (
        <UserActionMenu
          userId={profile.id}
          userName={profileDisplayName(profile)}
          open={showUserActions}
          onClose={() => setShowUserActions(false)}
        />
      )}
      {sessionUser && profile && (
        <CompanionsListSheet
          userId={profile.id}
          kind={companionsSheet ?? 'companions'}
          open={companionsSheet !== null}
          onClose={() => setCompanionsSheet(null)}
          totalCount={
            companionsSheet === 'accompanying'
              ? accompanyRel.accompanyingCount
              : accompanyRel.companionCount
          }
        />
      )}
    </motion.div>
  );
}
