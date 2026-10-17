import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { MapPin, Briefcase, Star, CheckCircle2, MessageSquare, Calendar, MoreHorizontal, Grid, FileText, StarHalf, X, Clock, DollarSign, Check, PlusCircle, Send, Image as ImageIcon, Loader2, User, Trash2, Shield, Mail, Phone, Bookmark, Share2, Share, MessageCircle, Bell, CheckCircle, AlertCircle, AlertTriangle, Edit3, Globe, Zap, Package, Copy, Video, Search, LayoutDashboard, Settings as LucideSettings, Plus, Clapperboard, Megaphone, BarChart3 } from 'lucide-react';
import { ContactProfileHeader, ContactProfileAction, ContactProfileTabs } from './ContactProfileHeader';
import { UiField, UiEmptyState } from './ui/Surface';
import { Avatar } from './Avatar';
import { motion, AnimatePresence } from 'motion/react';
import { cn, extractYouTubeUrl } from '../lib/utils';
import { parseYouTubeLink, youtubeIdOf, youtubeWatchUrl } from '../lib/youtube';
import { communityGroupPath } from '../lib/communityRoutes';
import { YouTubePlayer } from './video/YouTubePlayer';
import { YouTubeLinkField } from './video/YouTubeLinkField';
import { VideoTitleField } from './video/VideoTitleField';
import { ContentTagFields } from './paths/ContentTagFields';
import {
  CONTENT_TAGS_MESSAGES, cleanRoutePhrase, contentTagsErrorFrom, hashtagsError, parseHashtags, routePhraseError,
} from '../lib/paths/contentTags';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { dismissSavePrompt, promptSaveToCollection } from '../lib/savePrompt';
import { socialApi, messageApi } from '../lib/socialApi';
import { fetchContinents as fetchContinentsReference, fetchCountriesByContinent } from '../lib/referenceGeo';
import { sanitizeHtml } from '../lib/sanitize';
import { useBooking } from '../lib/BookingContext';
import { bookingErrorMessageKey } from '../lib/bookings';
import { useToast } from '../lib/ToastContext';
import { businessCache } from '../lib/businessCache';
import { fetchBusinessSuggestions, mapSuggestedServices } from '../lib/businessSuggestionsClient';
import { freshAccessToken } from '../lib/freshAccessToken';
import { WORKER_READ_ROUTES_ENABLED } from '../lib/workerReadRoutes';
import { openMessages } from '../lib/desktopMessages';
import { ShareMenu } from './ShareMenu';
import { ImageUpload } from './ImageUpload';
import { LoginRequiredModal } from './LoginRequiredModal';
import { RichTextEditor, RichTextToolbar } from './RichTextEditor';
import { PostSlidesEditor, COVER_KEY } from './PostSlidesEditor';
import { CanvasPicker } from './canvas/CanvasPicker';
import { useCanvasEntry } from '../hooks/useCanvasCatalog';
import { resolveCanvasUrl } from '../lib/canvas/catalog';
import { PostCoverEditor } from './PostCoverEditor';
import { SlideDraft, TextAlign, VerticalAlign, DEFAULT_TEXT_ALIGN, DEFAULT_VERTICAL_ALIGN, toSlidePayload, mapSlideRows, POST_SLIDES_SELECT } from '../lib/postSlides';
import { mapPollRow, POLL_SELECT } from '../lib/pollDraft';
import { mapReferencedArticle, POST_REFERENCE_SELECT } from '../lib/postReference';
import { pendingModerationNote, POST_MODERATION_SELECT } from '../lib/postModeration';
import type { Editor } from '@tiptap/react';
import { useQuery } from '@tanstack/react-query';
import { InteractiveMenu, InteractiveMenuData } from './InteractiveMenu';
import { interactiveMenuQueryOptions } from '../lib/interactiveMenuQuery';
import { saveInteractiveMenu } from '../lib/interactiveMenuSave';
import { InteractiveMenuEditor } from './InteractiveMenuEditor';
import { FollowBusinessButton } from './FollowBusinessButton';
import { useRefreshOnVisible } from '../hooks/useRefreshOnVisible';

/** One of this page's own advertising submissions, as shown in the professional panel. */
import { BusinessShortsTab } from './shorts/BusinessShortsTab';
import { PostGridSkeleton } from './ui/Skeleton';
import { PostCard } from './PostCard';
import { useAuth } from '../lib/AuthContext';
import { fetchFeedOverlay } from '../lib/feedOverlayClient';
import { mergeAnsweredIds } from '../lib/feedOverlay';
import { VerifiedBadge } from './VerifiedBadge';

/** Posts per page on a business's grid; "Ver mais" asks for the next. */
const BUSINESS_POSTS_PAGE_SIZE = 30;

interface Service {
  id: string;
  title: string;
  price: string;
  currency?: string;
  duration: string;
  description: string;
  available_days?: string[];
  available_hours?: string[];
}

interface BusinessProfileProps {
  id: string;
  name: string;
  categories: string[];
  email?: string;
  phone?: string;
  avatar: string;
  cover: string;
  /** A Canvas photo picked instead of an uploaded cover — takes precedence over `cover`. */
  coverBackgroundId?: string | null;
  bio: string;
  location: string;
  continent?: string;
  country?: string;
  continent_id?: string;
  country_id?: string;
  experience: string;
  rating: number;
  reviewsCount: number;
  isVerified: boolean;
  status?: string;
  public_id?: string;
  services: Service[];
  ownerId?: string;
}

interface PostItemProps {
  post: any;
  stampedPostIds: Set<string>;
  savedPostIds: Set<string>;
  activeSharePostId: string | null;
  setActiveSharePostId: (id: string | null) => void;
  handleToggleStamp: (id: string) => void;
  handleToggleSave: (id: string) => void;
  profile: any;
  t: (key: string) => string;
  setSelectedImage: (url: string | null) => void;
}

function PostItem({ 
  post, 
  stampedPostIds, 
  savedPostIds, 
  activeSharePostId, 
  setActiveSharePostId, 
  handleToggleStamp, 
  handleToggleSave, 
  profile, 
  t, 
  setSelectedImage 
}: PostItemProps) {
  const [isExpanded, setIsExpanded] = React.useState(false);
  const [isTruncated, setIsTruncated] = React.useState(false);
  const contentRef = React.useRef<HTMLDivElement>(null);

  const youtubeId = youtubeIdOf(post.youtube_url || extractYouTubeUrl(post.content));

  React.useEffect(() => {
    const checkTruncation = () => {
      const el = contentRef.current;
      if (el) {
        setIsTruncated(el.scrollHeight > el.clientHeight);
      }
    };

    checkTruncation();
    // Re-check after a small delay to ensure styles are applied
    const timer = setTimeout(checkTruncation, 100);
    return () => clearTimeout(timer);
  }, [post.content, isExpanded]);

  return (
    <motion.div 
      layout
      className="ui-card ui-card--flush w-full max-w-xl group hover:border-accent/40 transition-all relative"
    >
      <div className="absolute top-4 right-6 text-sm text-muted-foreground font-semibold opacity-50 z-10">
        {new Date(post.created_at).toLocaleDateString()}
      </div>
      
      {youtubeId ? (
        <YouTubePlayer videoId={youtubeId} title={post.title || t('video') || 'Vídeo'} className="rounded-none" />
      ) : post.image_url && (
        <div 
          className="aspect-video overflow-hidden cursor-pointer bg-black/20"
          onClick={() => setSelectedImage(post.image_url)}
        >
          <img 
            src={post.image_url} 
            alt={t('postAlt')} 
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" 
            referrerPolicy="no-referrer" 
          />
        </div>
      )}
      <div className="p-6">
        {post.title && (
          <p className="ui-row-title">
            {post.title}
          </p>
        )}
        <div 
          ref={contentRef}
          className={cn(
            "text-base text-foreground leading-relaxed font-medium prose dark:prose-invert max-w-none transition-all",
            !isExpanded && "line-clamp-[7]"
          )}
          dangerouslySetInnerHTML={{ __html: sanitizeHtml(post.content) }}
        />

        {isTruncated && !isExpanded && (
          <button 
            onClick={() => setIsExpanded(true)}
            className="text-sm font-semibold text-muted-foreground mt-2 hover:text-foreground transition-colors mb-6"
          >
            {t('readMore')}
          </button>
        )}

        {isExpanded && (
          <button 
            onClick={() => setIsExpanded(false)}
            className="text-sm font-semibold text-muted-foreground mt-2 hover:text-foreground transition-colors mb-6"
          >
            {t('showLess')}
          </button>
        )}
        
        <div className="flex items-center justify-between border-t border-border pt-1 relative">
          <button 
            onClick={() => handleToggleStamp(post.id)}
            className={cn(
              "flex-1 flex items-center justify-center gap-2 py-2 rounded-sm transition-colors",
              stampedPostIds.has(post.id) ? "text-accent" : "text-muted-foreground hover:bg-surface-2 hover:text-accent"
            )}
          >
            <CheckCircle2 size={18} className={cn(stampedPostIds.has(post.id) && "fill-accent text-black")} />
            <div className="flex flex-col items-start">
              <span className="text-sm font-semibold">{stampedPostIds.has(post.id) ? t('stamped') : t('stamp')}</span>
              {(post.likes_count || 0) > 0 && <span className="text-xs opacity-70 font-semibold">{post.likes_count}</span>}
            </div>
          </button>
          
          <div className="flex-1 relative">
            <button 
              onClick={() => setActiveSharePostId(activeSharePostId === post.id ? null : post.id)}
              className="w-full flex items-center justify-center gap-2 py-2 text-muted-foreground hover:text-foreground transition-colors hover:bg-surface-2 rounded-sm"
            >
              <Share2 size={18} />
              <span className="text-sm font-semibold hidden md:inline">{t('share')}</span>
            </button>
            
            <AnimatePresence>
              {activeSharePostId === post.id && (
                <ShareMenu 
                  url={`${window.location.origin}/specialists/${profile.id}?post=${post.id}`}
                  title={post.content.substring(0, 50) + '...'}
                  onClose={() => setActiveSharePostId(null)}
                />
              )}
            </AnimatePresence>
          </div>

          <button 
            onClick={() => handleToggleSave(post.id)}
            className={cn(
              "flex-1 flex items-center justify-center gap-2 py-2 rounded-sm transition-colors",
              savedPostIds.has(post.id) ? "text-accent" : "text-muted-foreground hover:text-foreground hover:bg-surface-2"
            )}
          >
            <Bookmark size={18} className={cn(savedPostIds.has(post.id) && "fill-accent")} />
            <span className="text-sm font-semibold">{savedPostIds.has(post.id) ? t('saved') : t('save')}</span>
          </button>
        </div>
      </div>
    </motion.div>
  );
}

export function BusinessPage({ profile }: { profile: BusinessProfileProps }) {
  // The viewer, as the session already knows them. This page used to find out again on every
  // visit: its own auth listener, two `auth.getUser()` round trips to the Auth server, and two
  // reads of the viewer's own profile (profiles_private for the ads' targeting, profiles for
  // the name on a request) — all of which AuthContext has loaded once, at sign-in.
  const { session, user: viewer, profile: viewerProfile } = useAuth();
  const currentUserId = viewer?.id ?? null;
  const userProfile = viewerProfile ?? null;
  const currentUserProfile = viewerProfile ?? null;

  const [showAllCategories, setShowAllCategories] = useState(false);
  const [ads, setAds] = useState<any[]>([]);
  const [currentAdIndex, setCurrentAdIndex] = useState(0);
  const [activeTab, setActiveTab] = useState<'posts' | 'shorts' | 'services' | 'reviews' | 'appointments' | 'menu'>('posts');
  const [isOwner, setIsOwner] = useState(false);
  const [isCheckingOwnership, setIsCheckingOwnership] = useState(true);
  const [isEditing, setIsEditing] = useState(false);
  const [showEditConfirmation, setShowEditConfirmation] = useState(false);
  const [showMenuEditor, setShowMenuEditor] = useState(false);
  const [isSavingMenu, setIsSavingMenu] = useState(false);
  const [editForm, setEditForm] = useState<{
    business_name: string;
    categories: string[];
    bio: string;
    address: string;
    email: string;
    phone: string;
    logo_url: string;
    cover_url: string;
    cover_background_id: string | null;
    continent_id: string;
    country_id: string;
  }>({
    business_name: '',
    categories: [] as string[],
    bio: '',
    address: '',
    email: '',
    phone: '',
    logo_url: '',
    cover_url: '',
    cover_background_id: null,
    continent_id: '',
    country_id: ''
  });
  const [showCoverCanvasPicker, setShowCoverCanvasPicker] = useState(false);
  const [continents, setContinents] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [showCreatePost, setShowCreatePost] = useState(false);
  const [showCreateService, setShowCreateService] = useState(false);
  const [newPostContent, setNewPostContent] = useState('');
  const [newPostTitle, setNewPostTitle] = useState('');
  const [newPostImage, setNewPostImage] = useState<string | null>(null);
  const [newPostBackgroundId, setNewPostBackgroundId] = useState<string | null>(null);
  const { data: newPostCanvasEntry } = useCanvasEntry(newPostBackgroundId);
  // The specialist page's cover ("cartaz") can be a Canvas photo instead of an
  // upload — one for the live header, one for whatever is being edited right now
  // (they can briefly differ, e.g. mid-edit before Save).
  const { data: coverCanvasEntry } = useCanvasEntry(profile.coverBackgroundId ?? null);
  const { data: editCoverCanvasEntry } = useCanvasEntry(editForm.cover_background_id);
  const [newVideoUrl, setNewVideoUrl] = useState('');
  // Required on a YouTube video post (Paths, owner 2026-10-06); enforced by the database.
  const [videoHashtags, setVideoHashtags] = useState('');
  const [videoRoute, setVideoRoute] = useState('');
  // Set by the first publish attempt: from then on every required field says what is missing.
  const [videoAttempted, setVideoAttempted] = useState(false);
  const videoFormRef = React.useRef<HTMLDivElement>(null);
  const [postType, setPostType] = useState<'image' | 'video'>('image');
  const [newPostSlides, setNewPostSlides] = useState<SlideDraft[]>([]);
  const [activeSlideKey, setActiveSlideKey] = useState<string>(COVER_KEY);
  const [newPostTextAlign, setNewPostTextAlign] = useState<TextAlign>(DEFAULT_TEXT_ALIGN);
  const [newPostVerticalAlign, setNewPostVerticalAlign] = useState<VerticalAlign>(DEFAULT_VERTICAL_ALIGN);
  const [showCoverPicker, setShowCoverPicker] = useState(false);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [allCommunityGroups, setAllCommunityGroups] = useState<any[]>([]);
  const [groupSearchQuery, setGroupSearchQuery] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null);

  // The community groups a post can be shared to. Only the owner's post composer lists them,
  // so they are read when it opens — not on every visit to the page, by every visitor.
  React.useEffect(() => {
    if (!showCreatePost || allCommunityGroups.length > 0) return;
    let cancelled = false;
    supabase.from('community_groups').select('id, name').order('name').then(({ data }) => {
      if (!cancelled && data) setAllCommunityGroups(data);
    });
    return () => { cancelled = true; };
  }, [showCreatePost, allCommunityGroups.length]);

  React.useEffect(() => {
    const youtubeUrl = extractYouTubeUrl(newPostContent);
    if (youtubeUrl && postType !== 'video') {
      setPostType('video');
      setNewVideoUrl(youtubeUrl);
    }
  }, [newPostContent, postType]);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [posts, setPosts] = useState<any[]>([]);
  const postsRef = React.useRef(posts);
  postsRef.current = posts;
  // True from the start: the grid shows its skeleton, not "no posts yet", until the first page answers.
  const [loadingPosts, setLoadingPosts] = useState(true);
  const [loadingMorePosts, setLoadingMorePosts] = useState(false);
  const [hasMorePosts, setHasMorePosts] = useState(false);
  const [reviews, setReviews] = useState<any[]>([]);
  const [loadingReviews, setLoadingReviews] = useState(false);
  const [businessNotifications, setBusinessNotifications] = useState<any[]>([]);
  const [loadingNotifications, setLoadingNotifications] = useState(false);
  const [showReviewModal, setShowReviewModal] = useState(false);
  const [newReview, setNewReview] = useState({ rating: 5, comment: '' });
  const [submittingReview, setSubmittingReview] = useState(false);
  const [savedPostIds, setSavedPostIds] = useState<Set<string>>(new Set());
  const [activeSharePostId, setActiveSharePostId] = useState<string | null>(null);
  const [stampedPostIds, setStampedPostIds] = useState<Set<string>>(new Set());
  const [repostedPostIds, setRepostedPostIds] = useState<Set<string>>(new Set());
  const [isActivating, setIsActivating] = useState(false);
  const [activationRequestSent, setActivationRequestSent] = useState(false);
  const [showRejectedModal, setShowRejectedModal] = useState(false);
  const [newService, setNewService] = useState({
    name: '',
    description: '',
    price: '',
    currency: 'Dólar',
    durationUnit: 'minutes',
    durationValue: '45',
    availableDays: [] as string[],
    availableHours: [] as string[]
  });
  const [bookings, setBookings] = useState<any[]>([]);
  const [showContactModal, setShowContactModal] = useState(false);
  const [contactRecipient, setContactRecipient] = useState<{ id: string; name: string } | null>(null);
  const [contactMessage, setContactMessage] = useState('');
  const [sendingMessage, setSendingMessage] = useState(false);
  const [showLoginModal, setShowLoginModal] = useState(false);
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [selectedProfilePost, setSelectedProfilePost] = useState<any | null>(null);
  const [followerCount, setFollowerCount] = useState<number | null>(null);
  const [suggestedSpecialists, setSuggestedSpecialists] = useState<any[]>([]);
  const [suggestedServices, setSuggestedServices] = useState<any[]>([]);
  const [relatedCommunities, setRelatedCommunities] = useState<any[]>([]);
  const [loadingSuggestions, setLoadingSuggestions] = useState(false);
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const { t, translateValue } = useLanguage();
  const { openBooking } = useBooking();
  const { addToast } = useToast();

  // Whose page this is, decided from the session — again if the session arrives after the page.
  React.useEffect(() => {
    checkOwnership();
  }, [profile.id, viewer?.id]);

  React.useEffect(() => {
    // Handle tab parameter and auto-scroll. The Professional Hub deep-links
    // here (Content -> posts/shorts), so any known tab is honoured, not just
    // 'menu'; only 'menu' gets the scroll-into-view treatment.
    const tabParam = searchParams.get('tab');
    if (tabParam === 'posts' || tabParam === 'shorts' || tabParam === 'services' || tabParam === 'reviews') {
      setActiveTab(tabParam);
    }
    if (tabParam === 'menu') {
      setActiveTab('menu');

      // Give time for content to render then scroll
      setTimeout(() => {
        const menuTabElement = document.getElementById('menu-tab-content');
        const emptyMenuElement = document.getElementById('empty-menu-message');
        const targetElement = menuTabElement || emptyMenuElement;
        
        if (targetElement) {
          targetElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      }, 500);
    }
  }, [profile.id]);

  React.useEffect(() => {
    const fetchSuggestions = async () => {
      try {
        setLoadingSuggestions(true);

        // The whole rail is the same for every viewer of this business, so it is served from
        // the Worker's KV-backed cache when available — one request instead of the four
        // below. worker/cache/businessSuggestions.ts also forces status=eq.active, which the
        // client queries below never did: an owner/admin/staff viewer was being shown
        // inactive businesses and unapproved services among the suggestions.
        if (WORKER_READ_ROUTES_ENABLED) {
          const token = await freshAccessToken();
          if (token) {
            const cached = await fetchBusinessSuggestions(profile.id, token);
            if (cached) {
              setSuggestedSpecialists(cached.specialists as any[]);
              setRelatedCommunities(cached.communities as any[]);
              setSuggestedServices(mapSuggestedServices(cached.specialists, cached.services, {
                id: profile.id,
                name: profile.name,
                avatar: profile.avatar,
                services: profile.services,
              }));
              return;
            }
          }
        }

        // 1. Fetch other specialists
        let specQuery = supabase
          .from('business_profiles')
          .select('*')
          .neq('id', profile.id)
          .limit(4);
        
        if (profile.categories && profile.categories.length > 0) {
          specQuery = specQuery.contains('categories', [profile.categories[0]]);
        }
        
        const { data: specialistsData } = await specQuery;
        
        let finalSpecialists = specialistsData || [];
        if (finalSpecialists.length < 3) {
          const { data: fallbackSpecs } = await supabase
            .from('business_profiles')
            .select('*')
            .neq('id', profile.id)
            .limit(4);
          
          if (fallbackSpecs) {
            const ids = new Set(finalSpecialists.map(s => s.id));
            fallbackSpecs.forEach(s => {
              if (!ids.has(s.id) && finalSpecialists.length < 4) {
                finalSpecialists.push(s);
              }
            });
          }
        }
        setSuggestedSpecialists(finalSpecialists);

        // 2. Fetch communities
        const { data: communitiesData } = await supabase
          .from('community_groups')
          .select('*')
          .limit(4);
        setRelatedCommunities(communitiesData || []);

        // 3. Fetch typical suggested services
        const otherBusinessIds = finalSpecialists.map(s => s.id);
        let finalServices: any[] = [];
        
        if (otherBusinessIds.length > 0) {
          // Services live in their own table keyed by business_id; business_profiles
          // has no `services` column and never did. Asking for one made PostgREST
          // reject the entire request with 42703 ("column business_profiles.services
          // does not exist" — visible in the production postgres logs), so this block
          // silently rendered nothing while still costing a round-trip. Reading the
          // real table also lets the moderation filter apply, which the old shape had
          // no way to express. Name and logo come from the specialists already loaded
          // above, so the extra business_profiles fetch is gone entirely.
          const businessById = new Map(finalSpecialists.map((b: any) => [b.id, b]));
          const { data: servicesData } = await supabase
            .from('services')
            .select('id, business_id, title, price, currency, duration, description')
            .in('business_id', otherBusinessIds.slice(0, 3))
            .eq('status', 'active');

          // Unchanged from the original intent: at most two services per business.
          const takenPerBusiness = new Map<string, number>();
          (servicesData || []).forEach((s: any) => {
            const taken = takenPerBusiness.get(s.business_id) || 0;
            if (taken >= 2) return;
            takenPerBusiness.set(s.business_id, taken + 1);
            const biz: any = businessById.get(s.business_id);
            finalServices.push({
              id: s.id,
              title: s.title,
              price: s.price,
              currency: s.currency || 'EUR',
              duration: s.duration,
              description: s.description,
              businessId: s.business_id,
              businessName: biz?.business_name,
              businessLogo: biz?.logo_url
            });
          });
        }
        
        if (finalServices.length < 3 && profile.services && profile.services.length > 0) {
          profile.services.forEach(s => {
            if (finalServices.length < 4) {
              finalServices.push({
                ...s,
                businessId: profile.id,
                businessName: profile.name,
                businessLogo: profile.avatar
              });
            }
          });
        }
        setSuggestedServices(finalServices);
        
      } catch (err) {
        console.error('Error fetching suggestions:', err);
      } finally {
        setLoadingSuggestions(false);
      }
    };

    fetchSuggestions();
  }, [profile.id, profile.categories]);

  React.useEffect(() => {
    if (userProfile || !currentUserId) {
      const fetchAds = async () => {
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
              if (!userProfile) return true;
              const continentMatch = !ad.target_continent || ad.target_continent === userProfile.continent;
              const countryMatch = !ad.target_country || ad.target_country === userProfile.country;
              return continentMatch && countryMatch;
            });
            setAds(filtered);
          }
        } catch (error) {
          console.error('Error fetching ads:', error);
        }
      };
      fetchAds();
    }
  }, [userProfile, currentUserId]);

  React.useEffect(() => {
    if (ads.length > 1) {
      const timer = setInterval(() => {
        setCurrentAdIndex((prev) => (prev + 1) % ads.length);
      }, 10000);
      return () => clearInterval(timer);
    }
  }, [ads]);

  // Tab-specific data loading
  React.useEffect(() => {
    if (activeTab === 'posts') {
      const cacheKey = `posts_${profile.id}`;
      const cached = businessCache.get<any[]>(cacheKey);
      if (cached) {
        setPosts(cached);
      }
      // Always fetch fresh in background
      fetchPosts();
    } else if (activeTab === 'reviews') {
      const cacheKey = `reviews_${profile.id}`;
      const cached = businessCache.get<any[]>(cacheKey);
      if (cached) {
        setReviews(cached);
      }
      fetchReviews();
    } else if (activeTab === 'appointments' && isOwner) {
      const cachedNotify = businessCache.get<any[]>(`notifications_${profile.id}`);
      const cachedBookings = businessCache.get<any[]>(`bookings_${profile.id}`);
      
      if (cachedNotify) setBusinessNotifications(cachedNotify);
      fetchBusinessNotifications();
      
      if (cachedBookings) setBookings(cachedBookings);
      fetchBookings();
    }
  }, [activeTab, profile.id, isOwner]);

  // Appointments stay current without a Realtime channel (owner's rule, 2026-10-05: Realtime
  // is for chats only). An owner used to hold one here for as long as their page was open —
  // on every tab, appointments or not — and half of it never delivered anything: `bookings`
  // was never in the supabase_realtime publication, so only the notifications half fired.
  // Now the two lists are re-read when the owner comes back to the tab and, while the
  // appointments tab is the one on screen, once a minute. Nothing runs on any other tab.
  useRefreshOnVisible(
    () => {
      // Silent: a background re-read must not swap a list the owner is reading for a spinner.
      fetchBusinessNotifications({ silent: true });
      fetchBookings();
    },
    { enabled: isOwner && activeTab === 'appointments', pollMs: 60_000 },
  );

  const fetchBusinessNotifications = async ({ silent = false }: { silent?: boolean } = {}) => {
    try {
      if (!silent) setLoadingNotifications(true);
      const { data, error } = await supabase
        .from('notifications')
        .select('*')
        .eq('business_id', profile.id)
        .order('created_at', { ascending: false });
      
      if (error) throw error;
      const notifications = data || [];
      setBusinessNotifications(notifications);
      businessCache.set(`notifications_${profile.id}`, notifications);
      
      // Mark as read if tab is active
      if (activeTab === 'appointments' && data && data.some(n => !n.is_read)) {
        await supabase
          .from('notifications')
          .update({ is_read: true })
          .eq('business_id', profile.id)
          .eq('is_read', false);
      }
    } catch (err) {
      console.error('Error fetching business notifications:', err);
    } finally {
      setLoadingNotifications(false);
    }
  };

  const deleteNotification = async (id: string) => {
    try {
      const { error } = await supabase
        .from('notifications')
        .delete()
        .eq('id', id);
      if (error) throw error;
      setBusinessNotifications(prev => prev.filter(n => n.id !== id));
    } catch (err) {
      console.error('Error deleting notification:', err);
    }
  };

  const fetchReviews = async () => {
    try {
      setLoadingReviews(true);
      const { data, error } = await supabase
        .from('reviews')
        .select(`
          *,
          user:profiles(full_name, avatar_url)
        `)
        .eq('business_id', profile.id)
        .order('created_at', { ascending: false });
      
      if (error) throw error;
      const reviewsData = data || [];
      setReviews(reviewsData);
      businessCache.set(`reviews_${profile.id}`, reviewsData);
    } catch (err) {
      console.error('Error fetching reviews:', err);
    } finally {
      setLoadingReviews(false);
    }
  };

  const handleSubmitReview = async () => {
    if (!newReview.comment.trim()) return;
    try {
      setSubmittingReview(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setShowLoginModal(true);
        return;
      }

      const { error } = await supabase
        .from('reviews')
        .insert({
          business_id: profile.id,
          user_id: session.user.id,
          rating: newReview.rating,
          comment: newReview.comment.trim()
        });

      if (error) throw error;

      setNewReview({ rating: 5, comment: '' });
      setShowReviewModal(false);
      fetchReviews();
      addToast(t('reviewSubmitted'), 'success');
    } catch (err) {
      console.error('Error submitting review:', err);
      addToast(t('errorSubmittingReview'), 'error');
    } finally {
      setSubmittingReview(false);
    }
  };

  const averageRating = reviews.length > 0 
    ? (reviews.reduce((acc, rev) => acc + rev.rating, 0) / reviews.length).toFixed(1) 
    : profile.rating;

  const totalReviews = reviews.length > 0 ? reviews.length : profile.reviewsCount;

  const toProfilePost = (post: any) => ({
    id: post.id,
    type: post.type,
    author: {
      id: profile.id,
      name: profile.name,
      handle: profile.name.toLowerCase().replace(/\s+/g, ''),
      avatar: profile.avatar || '',
      isVerified: profile.isVerified || false,
      isBusiness: true,
      public_id: profile.public_id
    },
    content: post.content,
    title: post.title,
    image: post.image_url,
    backgroundId: post.background_id,
    youtube_url: post.youtube_url,
    slides: mapSlideRows(post.slides),
    poll: mapPollRow(post.poll),
    referencedArticle: mapReferencedArticle(post.referenced_article),
    status: post.status,
    moderation_note: pendingModerationNote(post),
    likes: post.likes_count || 0,
    comments: post.comments_count || 0,
    reposts: post.reposts_count || 0,
    shares: post.shares_count || 0,
    saves: post.saves_count || 0,
    timestamp: post.created_at,
    isStamped: stampedPostIds.has(post.id),
    isReposted: repostedPostIds.has(post.id)
  });

  const fetchBookings = async () => {
    try {
      const { data, error } = await supabase
        .from('bookings')
        .select(`
          *,
          user:profiles(full_name, avatar_url),
          service:services(title)
        `)
        .eq('business_id', profile.id)
        .order('booking_date', { ascending: true })
        .order('booking_time', { ascending: true });
      
      if (error) throw error;
      const bookingsData = data || [];
      setBookings(bookingsData);
      businessCache.set(`bookings_${profile.id}`, bookingsData);
    } catch (err) {
      console.error('Error fetching bookings:', err);
    }
  };

  const updateBookingStatus = async (bookingId: string, status: 'approved' | 'rejected' | 'completed' | 'cancelled') => {
    try {
      const { error } = await supabase
        .from('bookings')
        .update({ status })
        .eq('id', bookingId);

      if (error) throw error;
      
      addToast(t(status === 'approved' ? 'bookingApproved' : status === 'rejected' ? 'bookingRejected' : 'bookingCancelled'), 'success');
      fetchBookings();
    } catch (err) {
      console.error('Error updating booking status:', err);
      addToast(t(bookingErrorMessageKey(err, 'errorUpdatingStatus')), 'error');
    }
  };

  /**
   * The business's posts, newest first, BUSINESS_POSTS_PAGE_SIZE at a time ("Ver mais" asks for
   * the next). It used to read every post the business had ever published on each visit.
   */
  const fetchPosts = async (more = false) => {
    try {
      if (more) setLoadingMorePosts(true);
      else setLoadingPosts(true);
      const from = more ? postsRef.current.length : 0;
      const { data, error } = await supabase
        .from('posts')
        .select(`*, ${POST_MODERATION_SELECT}, ${POST_SLIDES_SELECT}, ${POLL_SELECT}, ${POST_REFERENCE_SELECT}`)
        .eq('business_id', profile.id)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + BUSINESS_POSTS_PAGE_SIZE - 1);

      if (error) throw error;
      const page = data || [];
      if (more) {
        setPosts((current) => {
          const listed = new Set(current.map((post) => post.id));
          return [...current, ...page.filter((post) => !listed.has(post.id))];
        });
      } else {
        setPosts(page);
        businessCache.set(`posts_${profile.id}`, page);
      }
      setHasMorePosts(page.length === BUSINESS_POSTS_PAGE_SIZE);
    } catch (err) {
      console.error('Error fetching business posts:', err);
    } finally {
      setLoadingPosts(false);
      setLoadingMorePosts(false);
    }
  };

  /**
   * The viewer's likes, reposts and saves on the posts listed here, asked about those posts
   * only — one read (feed_viewer_overlay, lib/feedOverlayClient.ts). This page used to download
   * every like, repost and save the viewer had ever made, anywhere on the platform, on every
   * visit to any business page.
   */
  const askedInteractionIdsRef = React.useRef<Set<string>>(new Set());
  React.useEffect(() => {
    askedInteractionIdsRef.current = new Set();
  }, [profile.id, viewer?.id]);
  React.useEffect(() => {
    const viewerId = viewer?.id;
    if (!viewerId) return;
    const ask = posts.map((post) => post.id as string).filter((id) => !askedInteractionIdsRef.current.has(id));
    if (ask.length === 0) return;
    ask.forEach((id) => askedInteractionIdsRef.current.add(id));
    fetchFeedOverlay({ viewerId, postIds: ask, authorIds: [], rank: false, storyRank: false })
      .then((answer) => {
        setStampedPostIds((current) => mergeAnsweredIds(current, ask, answer.stamped, true));
        setRepostedPostIds((current) => mergeAnsweredIds(current, ask, answer.reposted, true));
        setSavedPostIds((current) => mergeAnsweredIds(current, ask, answer.saved, true));
      })
      .catch((err) => {
        // Asked again with the next page or the next visit; the buttons stay neutral meanwhile.
        ask.forEach((id) => askedInteractionIdsRef.current.delete(id));
        console.error('Error fetching post interactions:', err);
      });
  }, [posts, viewer?.id]);
  const handleToggleSave = async (postId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setShowLoginModal(true);
        return;
      }

      if (savedPostIds.has(postId)) {
        await socialApi.save(postId, false);
        setSavedPostIds(prev => {
          const next = new Set(prev);
          next.delete(postId);
          return next;
        });
        dismissSavePrompt({ type: 'post', targetId: postId });
      } else {
        await socialApi.save(postId, true);
        setSavedPostIds(prev => new Set(prev).add(postId));
        promptSaveToCollection({ type: 'post', targetId: postId });
      }
    } catch (err) {
      console.error('Error toggling save post:', err);
    }
  };

  const handleToggleStamp = async (postId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setShowLoginModal(true);
        return;
      }

      if (stampedPostIds.has(postId)) {
        await socialApi.stamp(postId, false);
        setStampedPostIds(prev => {
          const next = new Set(prev);
          next.delete(postId);
          return next;
        });
        setPosts(prev => prev.map(p => p.id === postId ? { ...p, likes_count: Math.max(0, (p.likes_count || 0) - 1) } : p));
      } else {
        await socialApi.stamp(postId, true);
        setStampedPostIds(prev => new Set(prev).add(postId));
        setPosts(prev => prev.map(p => p.id === postId ? { ...p, likes_count: (p.likes_count || 0) + 1 } : p));
      }
    } catch (err) {
      console.error('Error toggling stamp post:', err);
    }
  };

  const handleEdit = () => {
    setEditForm({
      business_name: profile.name,
      categories: profile.categories,
      bio: profile.bio,
      address: profile.location,
      email: profile.email || '',
      phone: profile.phone || '',
      logo_url: profile.avatar,
      cover_url: profile.cover,
      cover_background_id: profile.coverBackgroundId ?? null,
      continent_id: profile.continent_id || '',
      country_id: profile.country_id || ''
    });
    setIsEditing(true);
    fetchContinents();
  };

  const fetchContinents = async () => {
    try {
      const data = await fetchContinentsReference();
      setContinents(data);

      if (profile.continent) {
        const continent = data.find(c => c.name === profile.continent);
        if (continent) {
          fetchCountries(continent.id);
        }
      }
    } catch (err) {
      console.error('Error fetching continents:', err);
    }
  };

  const fetchCountries = async (continentId: string) => {
    try {
      setLoadingLocations(true);
      setCountries(await fetchCountriesByContinent(continentId));
    } catch (err) {
      console.error('Error fetching countries:', err);
    } finally {
      setLoadingLocations(false);
    }
  };

  const handleContinentChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    const continentId = e.target.value;
    setEditForm({ ...editForm, continent_id: continentId, country_id: '' });
    if (continentId) {
      // continent ids are uuids — never parseInt them.
      fetchCountries(continentId);
    } else {
      setCountries([]);
    }
  };

  const handleCountryChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
    setEditForm({ ...editForm, country_id: e.target.value });
  };

  const handleSaveProfile = async () => {
    try {
      setIsSaving(true);
      const { error } = await supabase
        .from('business_profiles')
        .update({
          business_name: editForm.business_name,
          categories: editForm.categories,
          bio: editForm.bio,
          address: editForm.address,
          email: editForm.email,
          phone: editForm.phone,
          logo_url: editForm.logo_url,
          cover_url: editForm.cover_url,
          cover_background_id: editForm.cover_background_id,
          continent_id: editForm.continent_id || null,
          country_id: editForm.country_id || null,
          status: 'pending',
          updated_at: new Date().toISOString()
        })
        .eq('id', profile.id);

      if (error) throw error;
      
      setIsEditing(false);
      setShowEditConfirmation(false);
      addToast(t('profileUpdated'), 'success');
      window.location.reload(); // Refresh to show pending status
    } catch (err) {
      console.error('Error updating business profile:', err);
      addToast(t('errorUpdatingProfile'), 'error');
    } finally {
      setIsSaving(false);
    }
  };

  /**
   * The interactive menu now comes from the shared query
   * (lib/interactiveMenuQuery.ts) that Dashboard.tsx also uses, rather than a
   * hand-rolled fetch into `businessCache` + useState. Both were reading the
   * same three tables with the same projection, so they could hold different
   * data for the same business at once with no way to invalidate each other.
   *
   * Kept enabled only while the menu tab is open — matching the old
   * tab-change effect, so visiting a business page still costs nothing extra
   * unless the viewer actually opens that tab.
   */
  const {
    data: interactiveMenu = null,
    isLoading: loadingMenu,
    refetch: refetchInteractiveMenu,
  } = useQuery({
    ...interactiveMenuQueryOptions(profile.id),
    enabled: activeTab === 'menu' && !!profile.id,
  });

  const handleSaveMenu = async (menuData: InteractiveMenuData) => {
    try {
      setIsSavingMenu(true);
      await saveInteractiveMenu(profile.id, menuData);
      await refetchInteractiveMenu(); // Re-fetch all to get new IDs
      setShowMenuEditor(false);
      addToast(t('menuSaved'), 'success');
      setActiveTab('menu');
    } catch (err) {
      console.error('Error saving interactive menu:', err);
      addToast(t('errorSavingMenu'), 'error');
    } finally {
      setIsSavingMenu(false);
    }
  };

  const checkOwnership = () => {
    const isPageOwner = !!viewer && viewer.id === profile.ownerId;
    setIsOwner(isPageOwner);
    if (viewer && isPageOwner) {
      fetchActivationRequestStatus(viewer.id, profile.id);
    }
    setIsCheckingOwnership(false);
  };

  const fetchActivationRequestStatus = async (userId: string, businessId: string) => {
    try {
      const { data, error } = await supabase
        .from('activation_requests')
        .select('status')
        .eq('user_id', userId)
        .eq('business_id', businessId)
        .in('status', ['pending', 'rejected'])
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (data) {
        if (data.status === 'pending') {
          setActivationRequestSent(true);
        } else if (data.status === 'rejected' && profile.status !== 'active') {
          setShowRejectedModal(true);
        }
      }
    } catch (err) {
      console.error('Error fetching activation request status:', err);
    }
  };

  const hasSlideContent = newPostSlides.length > 0 && toSlidePayload(newPostSlides).length > 0;

  const handleCreatePost = async () => {
    // A deck with slides is publishable even if the cover description is empty.
    if (postType === 'image' && !newPostContent.trim() && !hasSlideContent) return;
    if (postType === 'video' && !newVideoUrl.trim()) return;
    if (isSubmitting) return;
    // A video post: every required field is checked at once, and the first one missing is
    // brought into view — each says for itself what it needs (see CreatePostModal).
    const videoId = postType === 'video' ? parseYouTubeLink(newVideoUrl) : null;
    if (postType === 'video') {
      setVideoAttempted(true);
      if (!videoId || !newPostTitle.trim() || hashtagsError(videoHashtags) || routePhraseError(videoRoute)) {
        requestAnimationFrame(() => {
          const field = videoFormRef.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
          field?.scrollIntoView({ block: 'center', behavior: 'smooth' });
          field?.focus({ preventScroll: true });
        });
        return;
      }
    }
    try {
      setIsSubmitting(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      if (postType === 'video' && videoId) {
        const { data: postData, error: postError } = await supabase
          .from('posts')
          .insert({
            author_id: user.id,
            title: newPostTitle.trim(),
            content: newPostContent,
            // One stored form for every video, whatever link was pasted (lib/youtube).
            youtube_url: youtubeWatchUrl(videoId),
            hashtags: parseHashtags(videoHashtags).tags,
            route_phrase: cleanRoutePhrase(videoRoute),
            business_id: profile.id
          })
          .select('id')
          .single();

        if (postError) throw postError;

        // Link to community groups
        if (selectedGroupIds.length > 0) {
          const groupLinks = selectedGroupIds.map(groupId => ({
            post_id: postData.id,
            group_id: groupId
          }));
          await supabase.from('post_community_groups').insert(groupLinks);
        }

        addToast(t('postSentForApproval') || 'Pedido enviado para aprovação da equipa.', 'success');
        setNewVideoUrl('');
        setVideoHashtags('');
        setVideoRoute('');
        setVideoAttempted(false);
        setSelectedGroupIds([]);
      } else {
        const { data: postData, error } = await supabase
          .from('posts')
          .insert({
            author_id: user.id,
            title: newPostTitle,
            content: newPostContent,
            image_url: newPostImage,
            background_id: newPostBackgroundId,
            text_align: newPostTextAlign,
            vertical_align: newPostVerticalAlign,
            business_id: profile.id
          })
          .select('id')
          .single();

        if (error) throw error;

        // Slides go through the RPC — the table is read-only to clients.
        const payload = toSlidePayload(newPostSlides);
        if (postData?.id && payload.length > 0) {
          const { error: slidesError } = await supabase.rpc('save_post_slides', {
            p_post_id: postData.id,
            p_slides: payload,
          });
          if (slidesError) throw slidesError;
        }

        addToast(t('postSentForApproval') || 'Pedido enviado para aprovação da equipa.', 'success');
      }

      setNewPostContent('');
      setNewPostTitle('');
      setNewPostImage(null);
      setNewPostBackgroundId(null);
      setNewPostSlides([]);
      setActiveSlideKey(COVER_KEY);
      setNewPostTextAlign(DEFAULT_TEXT_ALIGN);
      setNewPostVerticalAlign(DEFAULT_VERTICAL_ALIGN);
      setShowCreatePost(false);
      fetchPosts();
    } catch (err) {
      console.error('Error creating post:', err);
      const tagsError = postType === 'video' ? contentTagsErrorFrom(err) : null;
      if (tagsError) {
        const [key, fallback] = CONTENT_TAGS_MESSAGES[tagsError];
        addToast(t(key) || fallback, 'error');
      } else {
        addToast(postType === 'video' ? t('errorSubmittingVideo') : t('errorPosting'), 'error');
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleCreateService = async () => {
    if (!newService.name || !newService.price) return;
    try {
      setIsSubmitting(true);
      const durationLabel = newService.durationUnit === 'minutes' ? t('minutes').toLowerCase() : 
                           newService.durationUnit === 'hours' ? t('hours').toLowerCase() :
                           newService.durationUnit === 'days' ? t('days').toLowerCase() :
                           t('months').toLowerCase();
      
      const duration = `${newService.durationValue} ${durationLabel}`;
      
      const { error } = await supabase
        .from('services')
        .insert({
          business_id: profile.id,
          title: newService.name,
          description: newService.description,
          price: Number(newService.price),
          currency: newService.currency,
          duration: duration,
          available_days: newService.availableDays,
          available_hours: newService.availableHours
        });

      if (error) throw error;
      setShowCreateService(false);
      setNewService({ 
        name: '', 
        description: '', 
        price: '', 
        currency: 'Kwanza', 
        durationUnit: 'minutes', 
        durationValue: '45', 
        availableDays: [], 
        availableHours: [] 
      });
      addToast(t('serviceCreated'), 'success');
      window.location.reload();
    } catch (err) {
      console.error('Error creating service:', err);
      addToast(t('errorCreatingService'), 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleDeleteService = async (serviceId: string) => {
    if (!confirm(t('confirmDeleteService'))) return;
    try {
      const { error } = await supabase
        .from('services')
        .delete()
        .eq('id', serviceId);
      
      if (error) throw error;
      addToast(t('serviceDeleted'), 'success');
      window.location.reload();
    } catch (err) {
      console.error('Error deleting service:', err);
      addToast(t('errorDeletingService'), 'error');
    }
  };

  const handleBookClick = (serviceId?: string) => {
    openBooking(profile.id, serviceId);
  };

  const handleSendMessage = async () => {
    if (!contactMessage.trim()) return;
    try {
      setSendingMessage(true);
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setShowLoginModal(true);
        return;
      }

      await messageApi.sendDirect({
        id: crypto.randomUUID(),
        receiverId: contactRecipient?.id || profile.ownerId,
        text: contactMessage.trim(),
        businessId: profile.id,
      });

      setContactMessage('');
      setContactRecipient(null);
      setShowContactModal(false);
      addToast(t('messageSent'), 'success');
    } catch (err) {
      console.error('Error sending message:', err);
      addToast(t('errorSendingMessage'), 'error');
    } finally {
      setSendingMessage(false);
    }
  };

  const handleRequestActivation = async () => {
    try {
      setIsActivating(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      const { error } = await supabase
        .from('activation_requests')
        .insert({
          user_id: user.id,
          business_id: profile.id,
          status: 'pending',
          reason: 'Owner requested reactivation via business page.'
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

  const isDeactivated = profile.status === 'deactivated';

  if (isDeactivated && !isOwner) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center p-6">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full bg-surface border border-border rounded-2xl p-8 backdrop-blur-sm text-center"
        >
          <AlertTriangle className="text-accent mx-auto mb-6" size={40} />
          <h1 className="text-2xl font-bold text-foreground mb-2">{t('pageUnavailable') || 'Página Indisponível'}</h1>
          <p className="text-muted-foreground mb-8">{t('businessDeactivatedByAdmin') || 'Esta página foi desativada pela administração.'}</p>
          <button 
            onClick={() => navigate('/specialists')}
            className="ui-card ui-card--flush w-full py-3 text-foreground font-bold hover:bg-foreground/20 transition-all active:scale-95"
          >
            {t('backToSpecialists') || 'Voltar para Especialistas'}
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <motion.div
      // Opacity only — never a transform — for the same reason as ProfilePage.tsx: the
      // cartaz is `position: fixed` inside this element, and a transformed ancestor is a
      // fixed descendant's containing block, so a scale spring made the cover open enlarged
      // and shrink to size when motion wrote `transform: none`.
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
      className={cn(
        "contact-profile-page min-h-screen"
      )}
    >
        <div className="contact-profile-layout">
          <div className="contact-profile-columns">

            {/* Main profile column */}
            <main className="min-w-0">

              <ContactProfileHeader
                name={profile.name}
                avatar={profile.avatar}
                backgroundImage={(coverCanvasEntry && resolveCanvasUrl(coverCanvasEntry, 'preview')) || profile.cover || profile.avatar}
                verified={profile.isVerified}
                verifiedLabel={t('verified') || 'Verificado'}
                subtitle={translateValue(profile.categories[0]) || t('specialist')}
                backLabel={t('back') || 'Voltar'}
                optionsLabel={t('userOptions') || 'Opções'}
                onBack={() => navigate(-1)}
                toolbarContent={
                  <div className="contact-profile-metrics contact-profile-metrics-business contact-profile-toolbar-metrics">
                    <button type="button" onClick={() => setActiveTab('posts')}>
                      <span>{posts.length}</span>
                      <span>{t('profilePostsMetric') || 'Posts'}</span>
                    </button>
                    <div>
                      <span>{followerCount ?? '—'}</span>
                      <span>{t('followers')}</span>
                    </div>
                    <button type="button" onClick={() => setActiveTab('services')}>
                      <span>{profile.services?.length || 0}</span>
                      <span>{t('services')}</span>
                    </button>
                    <button type="button" onClick={() => setActiveTab('reviews')}>
                      <span>{averageRating}</span>
                      <span>{t('reviewsLabel')}</span>
                    </button>
                  </div>
                }
                // "Partilhar" lives in the "…" menu, not the row of circles (the owner, 2026-10-10) —
                // so visitors get the menu too.
                options={<>
                  {isOwner && <button type="button" onClick={handleEdit}><Edit3 size={18} />{t('editProfile') || 'Editar perfil'}</button>}
                  <button type="button" onClick={() => setActiveSharePostId('profile')}><Share size={18} />{t('share')}</button>
                </>}
                actions={isOwner ? <>
                  <ContactProfileAction icon={<Plus />} label={t('createPost') || 'Nova publicação'} onClick={() => setShowCreatePost(true)} />
                  <ContactProfileAction icon={<LayoutDashboard />} label={t('hubOpenHub') || 'Hub Profissional'} disabled={isDeactivated} onClick={() => navigate('/dashboard')} />
                  {/* Draws nothing for the owner, but still reads the follower count the toolbar shows. */}
                  <FollowBusinessButton businessId={profile.id} isOwner showCount={false} onCountChange={setFollowerCount} />
                </> : <>
                  {/* One row of round buttons, as on the iOS 26 contact card (the owner, 2026-10-09):
                      "Seguir" is one of them now, not a separate button under the row. */}
                  <ContactProfileAction icon={<Calendar />} label={t('bookNow')} onClick={() => handleBookClick()} />
                  <ContactProfileAction icon={<MessageCircle />} label={t('message')} onClick={() => setShowContactModal(true)} />
                  <FollowBusinessButton businessId={profile.id} showCount={false} onCountChange={setFollowerCount} appearance="contact" />
                </>}
              >
                {/* Below lg only: the sidebar's "Sobre" card isn't rendered there,
                    so this carries the same content. Above lg it would repeat it. */}
                {(profile.bio || profile.location || profile.phone || profile.email) && (
                  <div className="contact-profile-card ui-liquid lg:hidden">
                    {profile.bio && <div><span className="contact-profile-card-label">{t('about') || 'Sobre'}</span><p className="whitespace-pre-line">{profile.bio}</p></div>}
                    {profile.phone && <div className="contact-profile-row"><Phone size={20} /><div><span className="contact-profile-card-label">{t('phone') || 'Telefone'}</span><p>{profile.phone}</p></div></div>}
                    {profile.email && <div className="contact-profile-row"><Mail size={20} /><div><span className="contact-profile-card-label">Email</span><p>{profile.email}</p></div></div>}
                    {profile.location && <div className="contact-profile-row"><MapPin size={20} /><div><span className="contact-profile-card-label">{t('location') || 'Localização'}</span><p>{profile.location}</p></div></div>}
                  </div>
                )}

              </ContactProfileHeader>
              <AnimatePresence>
                {activeSharePostId === 'profile' && <ShareMenu url={window.location.href} title={profile.name} onClose={() => setActiveSharePostId(null)} />}
              </AnimatePresence>

                {/* One line of round glass tabs that stops under the toolbar while the page
                    scrolls (the owner, 2026-10-09) — ContactProfileTabs, contactProfile.css. */}
                <ContactProfileTabs label={t('profileNavigation') || 'Conteúdo do especialista'}>
                    {(['posts', 'shorts', 'services', ...((interactiveMenu || activeTab === 'menu') ? ['menu'] : []), 'reviews', ...(isOwner ? ['appointments'] : [])] as const).map((tab) => {
                      const label = tab === 'reviews' ? t('reviewsLabel') : t(tab);
                      return (
                        <button
                          key={tab}
                          title={label}
                          aria-label={label}
                          aria-current={activeTab === tab ? 'page' : undefined}
                          onClick={() => setActiveTab(tab as any)}
                          className="contact-profile-tab ui-liquid"
                        >
                          {tab === 'posts' && <Grid aria-hidden="true" />}
                          {tab === 'shorts' && <Clapperboard aria-hidden="true" />}
                          {tab === 'services' && <Briefcase aria-hidden="true" />}
                          {tab === 'menu' && <FileText aria-hidden="true" />}
                          {tab === 'reviews' && <Star aria-hidden="true" />}
                          {tab === 'appointments' && <Calendar aria-hidden="true" />}
                          <span className="contact-profile-tab-label">{label}</span>
                          {tab === 'appointments' && (businessNotifications.some(n => !n.is_read) || bookings.some(b => b.status === 'pending')) && (
                            <span className="absolute right-[18%] top-[18%] h-2 w-2 rounded-full bg-accent" />
                          )}
                        </button>
                      );
                    })}
                </ContactProfileTabs>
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
                  <div className="w-full">
                    {isOwner && !showCreatePost && (
                      <div className="border-b border-border px-3 py-3 sm:px-0">
                        <button
                          onClick={() => setShowCreatePost(true)}
                          className="ui-pill w-full"
                        >
                          <PlusCircle size={16} className="text-accent" />
                          {t('createPost') || 'Criar Publicação'}
                        </button>
                      </div>
                    )}
                    {/* The skeleton only stands in for posts not yet known: a refresh of posts
                        already on screen (kept from the last visit) never blanks the grid. */}
                    {loadingPosts && posts.length === 0 ? (
                      <PostGridSkeleton />
                    ) : posts.length === 0 ? (
                      <div className="flex min-h-64 flex-col items-center justify-center border-b border-border px-6 text-center">
                        <span className="mb-4 flex h-16 w-16 items-center justify-center rounded-full border border-border text-foreground">
                          <Grid size={28} />
                        </span>
                        <p className="text-sm font-bold text-foreground">{t('noPostsYet')}</p>
                      </div>
                    ) : (
                      <div className="grid grid-cols-3 gap-[2px] bg-background sm:gap-1">
                        {posts.map((post) => (
                          <button
                            key={post.id}
                            // A poll has no interactive-voting rendering inside the
                            // PostCard-based modal below (see PollDetailView) — go
                            // straight to its permalink instead of opening it there.
                            onClick={() => (post.poll ? navigate(`/post/${post.id}`) : setSelectedProfilePost(post))}
                            aria-label={post.poll?.question || post.title || t('viewPost') || 'Ver publicação'}
                            className="group relative aspect-square overflow-hidden bg-surface-2 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                          >
                            {post.image_url ? (
                              <img
                                src={post.image_url}
                                alt={post.title || t('postAlt')}
                                className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                                loading="lazy"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-surface px-3 text-center">
                                {post.youtube_url ? <Video size={24} className="text-accent" /> : post.poll ? <BarChart3 size={24} className="text-accent" /> : <FileText size={24} className="text-muted-foreground" />}
                                <span className="line-clamp-3 text-xs font-semibold text-foreground">{post.poll?.question || post.title || sanitizeHtml(post.content || '').replace(/<[^>]*>/g, '')}</span>
                              </div>
                            )}
                            {post.youtube_url && (
                              <span className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/65 text-white">
                                <Video size={14} />
                              </span>
                            )}
                            <span className="absolute inset-0 hidden items-center justify-center gap-4 bg-black/55 text-white group-hover:flex">
                              <span className="flex items-center gap-1.5 text-sm font-bold"><CheckCircle2 size={17} />{post.likes_count || 0}</span>
                              <span className="flex items-center gap-1.5 text-sm font-bold"><MessageSquare size={17} />{post.comments_count || 0}</span>
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                    {!loadingPosts && hasMorePosts && (
                      <div className="px-3 py-4 sm:px-0">
                        <button
                          type="button"
                          onClick={() => void fetchPosts(true)}
                          disabled={loadingMorePosts}
                          className="ui-pill ui-pill--keep-label w-full"
                        >
                          {loadingMorePosts && <Loader2 size={14} className="animate-spin shrink-0" />}
                          {t('seeMore') || 'Ver mais'}
                        </button>
                      </div>
                    )}
                  </div>
                )}
            {activeTab === 'shorts' && (
              <div className="flex w-full justify-center">
                <BusinessShortsTab businessPageId={profile.id} isOwner={isOwner} />
              </div>
            )}

            {activeTab === 'services' && (
              // The reference format (/profile/edit): the service's name and description as a
              // row, its duration and price as field rows (label left, value right), the action
              // closing the card — hairlines between rows, 14px between cards.
              <div className="grid grid-cols-1 md:grid-cols-2 gap-[14px]">
                {profile.services.map((service) => (
                  <section key={service.id} className="ui-card ui-card--flush ui-liquid">
                    <div className="ui-row">
                      <div className="min-w-0">
                        <p className="ui-row-title">{service.title}</p>
                        {service.description && <p className="ui-row-desc line-clamp-2">{service.description}</p>}
                      </div>
                    </div>
                    <div className="ui-field">
                      <span className="ui-field-label ui-field-label--inline">{t('duration') || 'Duração'}</span>
                      <p className="ui-row-title">{service.duration}</p>
                    </div>
                    <div className="ui-field">
                      <span className="ui-field-label ui-field-label--inline">{t('price') || 'Preço'}</span>
                      <p className="ui-row-title">{service.price} {service.currency || 'USD'}</p>
                    </div>
                    <div className="ui-row ui-row--actions">
                      {isOwner ? (
                        <button type="button" onClick={() => handleDeleteService(service.id)} className="ui-pill ui-pill--keep-label w-full">
                          {t('deleteService')}
                        </button>
                      ) : (
                        <button type="button" onClick={() => handleBookClick(service.id)} className="ui-pill ui-pill--primary ui-pill--keep-label w-full">
                          <Calendar size={16} className="shrink-0" />
                          <span className="ui-pill-label">{t('bookNow')}</span>
                        </button>
                      )}
                    </div>
                  </section>
                ))}
              </div>
            )}

              {activeTab === 'menu' && interactiveMenu && (
                <div id="menu-tab-content" className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                  <InteractiveMenu 
                    data={interactiveMenu}
                  isOwner={isOwner}
                  currentUserName={currentUserProfile?.full_name}
                  onBookService={(serviceName) => {
                    setContactRecipient(null);
                    setShowContactModal(true);
                    setContactMessage(`Olá! Gostaria de solicitar o serviço: ${serviceName}`);
                  }}
                  onTalkToExpert={() => {
                    setContactRecipient(null);
                    setShowContactModal(true);
                  }}
                  onViewReviews={() => setActiveTab('reviews')}
                  onContactUser={(userId) => {
                    openMessages(navigate, `/messages?id=${userId}&type=user&businessId=${profile.id}`);
                  }}
                />
              </div>
            )}
              {activeTab === 'menu' && !interactiveMenu && (
              // The reference's own empty state. The id stays on a wrapper: the menu scroll above
              // looks this element up by it.
              <div id="empty-menu-message" className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                <UiEmptyState
                  className="ui-card--flush ui-liquid"
                  icon={<AlertCircle size={26} />}
                  title={t('noMenuAvailable')}
                  desc={t('noMenuContactInfo')}
                  action={
                    <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
                      <button type="button" onClick={() => setActiveTab('services')} className="ui-pill ui-pill--keep-label">
                        {t('viewServices')}
                      </button>
                      <button type="button" onClick={() => setShowContactModal(true)} className="ui-pill ui-pill--primary ui-pill--keep-label">
                        {t('contact')}
                      </button>
                    </div>
                  }
                />
              </div>
            )}

            {activeTab === 'appointments' && isOwner && (
              <div className="space-y-8">
                {/* Bookings Section */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between px-2">
                    <p className="ui-row-title">
                      <Calendar size={16} className="text-accent" />
                      {t('appointments')}
                    </p>
                  </div>

                  {bookings.filter(b => b.status === 'pending').length > 0 && (
                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-accent tracking-[0.2em] ml-1 mb-2">{t('pendingRequests')}</p>
                      {/* The reference format: one card, a row per request, a hairline between. */}
                      <section className="ui-card ui-card--flush ui-liquid">
                        {bookings.filter(b => b.status === 'pending').map((booking) => (
                          <div key={booking.id} className="ui-row ui-row--media">
                            <span className="ui-row-thumb ui-row-thumb--round">
                              <Avatar src={booking.user?.avatar_url} className="w-full h-full" />
                            </span>
                            <div className="min-w-0">
                              <p className="ui-row-title truncate">{booking.user?.full_name}</p>
                              <p className="ui-row-desc">{booking.service?.title} • {booking.booking_date} {booking.booking_time}</p>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openMessages(navigate, `/messages?type=user&id=${booking.user_id}&businessId=${profile.id}`)}
                                title={t('message')}
                                aria-label={t('message')}
                                className="ui-control ui-control--liquid"
                              >
                                <MessageSquare size={16} />
                              </button>
                              <button type="button" onClick={() => updateBookingStatus(booking.id, 'approved')} className="ui-pill ui-pill--primary" title={t('approve')}>
                                <Check size={16} /><span className="ui-pill-label">{t('approve')}</span>
                              </button>
                              <button type="button" onClick={() => updateBookingStatus(booking.id, 'rejected')} className="ui-pill" title={t('reject')}>
                                <X size={16} /><span className="ui-pill-label">{t('reject')}</span>
                              </button>
                            </div>
                          </div>
                        ))}
                      </section>
                    </div>
                  )}

                  {bookings.filter(b => b.status === 'approved').length > 0 && (
                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-accent tracking-[0.2em] ml-1 mb-2">{t('confirmedAppointments')}</p>
                      <section className="ui-card ui-card--flush ui-liquid">
                        {bookings.filter(b => b.status === 'approved').reverse().slice(0, 10).map((booking) => (
                          <div key={booking.id} className="ui-row ui-row--media">
                            <span className="ui-row-thumb ui-row-thumb--round">
                              <Avatar src={booking.user?.avatar_url} className="w-full h-full" />
                            </span>
                            <div className="min-w-0">
                              <p className="ui-row-title truncate">{booking.user?.full_name}</p>
                              <p className="ui-row-desc">{booking.service?.title} • {booking.booking_date} {booking.booking_time}</p>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              <span className="ui-chip ui-chip--sm ui-chip--accent"><CheckCircle2 size={12} /> {t('confirmed')}</span>
                              <button
                                type="button"
                                onClick={() => openMessages(navigate, `/messages?type=user&id=${booking.user_id}&businessId=${profile.id}`)}
                                title={t('message')}
                                aria-label={t('message')}
                                className="ui-control ui-control--liquid"
                              >
                                <MessageSquare size={16} />
                              </button>
                              <button
                                type="button"
                                onClick={() => updateBookingStatus(booking.id, 'cancelled')}
                                title={t('cancel')}
                                aria-label={t('cancel')}
                                className="ui-control ui-control--liquid"
                              >
                                <X size={16} />
                              </button>
                            </div>
                          </div>
                        ))}
                      </section>
                    </div>
                  )}

                  {bookings.length === 0 && (
                    <UiEmptyState className="ui-card--flush ui-liquid" icon={<Calendar size={26} />} title={t('noBookingsYet')} />
                  )}
                </div>

                {/* Notifications Section */}
                <div className="space-y-4 pt-8 border-t border-border">
                  <p className="ui-row-title">
                    <Bell size={16} className="text-accent" />
                    {t('notifications')}
                  </p>
                  
                  <div className="space-y-3">
                    {loadingNotifications ? (
                      <div className="flex justify-center p-12">
                        <Loader2 className="animate-spin text-accent" size={24} />
                      </div>
                    ) : businessNotifications.length === 0 ? (
                      <UiEmptyState className="ui-card--flush ui-liquid" icon={<Bell size={26} />} title={t('noNotifications')} />
                    ) : (
                      <section className="ui-card ui-card--flush ui-liquid">
                        {businessNotifications.map((notification) => (
                          <div key={notification.id} className="ui-row">
                            <div className="min-w-0">
                              <p className="ui-row-title flex items-center gap-2">
                                {!notification.is_read && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent" aria-hidden="true" />}
                                <span className="min-w-0">{notification.title}</span>
                              </p>
                              <p className="ui-row-desc">{notification.content || notification.message}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => deleteNotification(notification.id)}
                              title={t('delete') || 'Remover'}
                              aria-label={t('delete') || 'Remover'}
                              className="ui-control ui-control--liquid"
                            >
                              <Trash2 size={16} />
                            </button>
                          </div>
                        ))}
                      </section>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'reviews' && (
              <div className="space-y-6">
                <div className="ui-card ui-card--flush ui-card--padded ui-liquid text-center flex flex-col items-center">
                  <div className="text-5xl font-semibold mb-4 text-foreground">{averageRating}</div>
                  <div className="flex justify-center gap-1.5 mb-4">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Star key={i} size={24} className={i <= Math.round(Number(averageRating)) ? "fill-accent text-accent" : "text-border"} />
                    ))}
                  </div>
                  <p className="text-sm text-muted-foreground font-semibold tracking-[0.2em] mb-8">{t('basedOnVerifiedReviews')} ({totalReviews})</p>
                  {!isOwner && (
                    <button 
                      onClick={() => setShowReviewModal(true)}
                      className="ui-pill ui-pill--primary ui-pill--keep-label"
                    >
                      <Star size={18} /> {t('evaluate')}
                    </button>
                  )}
                </div>

                {/* The reference format: the reviews are rows of one card, not a card each. */}
                {reviews.length > 0 && (
                  <section className="ui-card ui-card--flush ui-liquid">
                    {reviews.map((review) => (
                      <div key={review.id} className="ui-row ui-row--media">
                        <span className="ui-row-thumb ui-row-thumb--round">
                          <Avatar src={review.user?.avatar_url} className="w-full h-full" />
                        </span>
                        <div className="min-w-0">
                          <p className="ui-row-title truncate">{review.user?.full_name || t('user')}</p>
                          <p className="ui-row-desc">{new Date(review.created_at).toLocaleDateString()}</p>
                          {review.comment && <p className="ui-row-title mt-1.5 whitespace-pre-line">{review.comment}</p>}
                        </div>
                        <div className="flex gap-0.5" aria-label={`${review.rating}/5`}>
                          {[1, 2, 3, 4, 5].map((i) => (
                            <Star key={i} size={14} className={i <= review.rating ? "fill-accent text-accent" : "text-border"} />
                          ))}
                        </div>
                      </div>
                    ))}
                  </section>
                )}
              </div>
            )}
              </motion.div>
            </AnimatePresence>
          </div> {/* mt-6 */}
        </main> {/* Main profile column */}

        {/* Right Column: Sidebar Details & Suggestions (4 cols) */}
        {/* Scrolls with the page: it is taller than a screen, so pinned it would hide its last cards. */}
        <aside className="contact-profile-sidebar hidden lg:block lg:self-start space-y-4">
          {/* Intro/About Card */}
          <div className="ui-card ui-card--flush ui-card--padded">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="ui-section-label">{t('intro') || t('about') || 'Sobre'}</h3>
              {!isOwner && (
                <button
                  type="button"
                  onClick={() => setShowContactModal(true)}
                  className="shrink-0 rounded-sm border border-cta bg-cta px-4 py-2 text-xs font-black text-cta-foreground transition-colors hover:bg-cta-hover"
                >
                  {t('message') || 'Mensagem'}
                </button>
              )}
            </div>

            <div className="space-y-4 py-2">
              {profile.bio && (
                <p className="whitespace-pre-line text-sm font-semibold text-foreground">{profile.bio}</p>
              )}

              <div className="flex items-center gap-3 text-sm text-foreground">
                <MapPin size={20} className="text-muted-foreground" />
                <div className="min-w-0">
                  <p className="font-bold text-base">{profile.location}</p>
                </div>
              </div>

              {profile.phone && (
                <div className="flex items-center gap-3 text-sm text-foreground">
                  <Phone size={20} className="text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="font-bold text-base">{profile.phone}</p>
                  </div>
                </div>
              )}

              {profile.email && (
                <div className="flex items-center gap-3 text-sm text-foreground">
                  <Mail size={20} className="text-muted-foreground" />
                  <div className="min-w-0">
                    <p className="font-bold text-base underline hover:text-foreground transition-colors cursor-pointer">{profile.email}</p>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-3 text-sm text-foreground">
                <Star size={20} className="text-accent fill-accent" />
                <div>
                  <p className="font-bold text-base">{averageRating} <span className="text-muted-foreground font-normal ml-1">({totalReviews} {t('reviewsCount')})</span></p>
                </div>
              </div>
            </div>
            
            {isOwner && (
              <div className="pt-6 mt-6 border-t border-border space-y-3">
                <button
                  disabled={isDeactivated}
                  onClick={() => navigate('/dashboard')}
                  className={cn(
                    "w-full py-4 font-semibold rounded-sm transition-all flex items-center justify-center gap-2 text-sm active:scale-95 border",
                    isDeactivated
                      ? "bg-surface-2 text-muted-foreground border-border cursor-not-allowed"
                      : "bg-cta text-cta-foreground border-cta hover:opacity-90"
                  )}
                >
                  <LayoutDashboard size={14} /> {t('hubOpenHub') || 'Hub Profissional'}
                  {isDeactivated && <Shield size={12} className="ml-1 opacity-50" />}
                </button>
              </div>
            )}
          </div>

          {/* 1. Sugestão de Especialistas */}
          <div className="ui-card ui-card--flush ui-card--padded">
            <div className="flex items-center gap-2 mb-4 border-b border-border pb-3">
              <User size={16} className="text-accent" />
              <h3 className="ui-section-label">{t('suggestedSpecialists')}</h3>
            </div>
            
            {loadingSuggestions ? (
              <div className="space-y-4">
                {[1, 2, 3].map(i => (
                  <div key={i} className="flex items-center gap-3 animate-pulse">
                    <div className="w-10 h-10 bg-surface-2 rounded-full" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 bg-surface-2 rounded w-3/4" />
                      <div className="h-2.5 bg-surface-2 rounded w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : suggestedSpecialists.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noSuggestionsAvailable')}</p>
            ) : (
              <div className="space-y-4">
                {suggestedSpecialists.map((spec) => (
                  <div key={spec.id} className="p-4 flex items-center justify-between gap-3 bg-surface-2/30 border-border/50 hover:border-accent/30 transition-all">
                    <Link to={`/specialists/${spec.id}`} className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 border border-border bg-surface-2">
                        <Avatar src={spec.logo_url || spec.avatar} className="w-full h-full" />
                      </div>
                      <div className="min-w-0">
                        <p className="ui-row-title flex items-center gap-1.5">
                          <span className="truncate">{spec.business_name || spec.name}</span>
                          {spec.is_verified && <VerifiedBadge size={15} label={t('verified') || 'Verificado'} />}
                        </p>
                        <p className="text-xs text-muted-foreground truncate font-bold mt-0.5">
                          {spec.categories?.[0] ? translateValue(spec.categories[0]) : 'Especialista'}
                        </p>
                      </div>
                    </Link>
                    <button 
                      onClick={() => navigate(`/specialists/${spec.id}`)}
                      className="px-3 py-1.5 bg-white text-black hover:bg-neutral-200 transition-all rounded-sm font-semibold text-xs shrink-0"
                    >
                      {t('followBtn')}
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. Sugestão de Serviços */}
          <div className="ui-card ui-card--flush ui-card--padded">
            <div className="flex items-center gap-2 mb-4 border-b border-border pb-3">
              <Briefcase size={16} className="text-accent" />
              <h3 className="ui-section-label">{t('suggestedServices')}</h3>
            </div>
            
            {loadingSuggestions ? (
              <div className="space-y-4">
                {[1, 2, 3].map(i => (
                  <div key={i} className="space-y-2 animate-pulse">
                    <div className="h-3 bg-surface-2 rounded w-2/3" />
                    <div className="h-2.5 bg-surface-2 rounded w-full" />
                  </div>
                ))}
              </div>
            ) : suggestedServices.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noSuggestedService')}</p>
            ) : (
              <div className="space-y-3">
                {suggestedServices.slice(0, 3).map((service, idx) => (
                  <div key={idx} className="p-4 bg-surface-2/30 border-border/50 hover:border-accent/30 transition-all flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="text-xs font-semibold text-accent bg-accent/10 px-1.5 py-0.5 rounded-sm">Recomendado</span>
                        <span className="text-xs font-semibold text-muted-foreground">{service.duration}</span>
                      </div>
                      <p className="ui-row-title">{service.title}</p>
                      <p className="text-xs text-muted-foreground font-bold mt-0.5 line-clamp-1">por {service.businessName}</p>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-border/30 flex items-center justify-between">
                      <span className="text-sm font-semibold text-accent">{service.price} {service.currency || 'EUR'}</span>
                      <button 
                        onClick={() => {
                          if (service.businessId === profile.id) {
                            handleBookClick(service.id);
                          } else {
                            navigate(`/specialists/${service.businessId}`);
                          }
                        }}
                        className="ui-chip ui-chip--sm"
                      >
                        {t('scheduleBtn')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. Comunidades Relacionadas */}
          <div className="ui-card ui-card--flush ui-card--padded">
            <div className="flex items-center gap-2 mb-4 border-b border-border pb-3">
              <Globe size={16} className="text-accent" />
              <h3 className="ui-section-label">{t('relatedCommunities')}</h3>
            </div>
            
            {loadingSuggestions ? (
              <div className="space-y-4">
                {[1, 2, 3].map(i => (
                  <div key={i} className="flex items-center gap-3 animate-pulse">
                    <div className="w-8 h-8 bg-surface-2 rounded" />
                    <div className="flex-1 h-3 bg-surface-2 rounded" />
                  </div>
                ))}
              </div>
            ) : relatedCommunities.length === 0 ? (
              <p className="text-sm text-muted-foreground font-semibold">{t('noCommunitiesNow')}</p>
            ) : (
              <div className="space-y-3">
                {relatedCommunities.slice(0, 3).map((group) => (
                  <div key={group.id} className="p-4 flex items-center justify-between gap-3 bg-surface-2/30 border-border/50 hover:border-accent/30 transition-all">
                    <Link to={communityGroupPath(group.id)} state={{ name: group.name }} className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-sm bg-accent/10 text-accent border border-accent/20 flex items-center justify-center shrink-0">
                        <Globe size={14} />
                      </div>
                      <span className="text-sm font-semibold text-foreground truncate">{group.name}</span>
                    </Link>
                    <button 
                      onClick={() => navigate(communityGroupPath(group.id), { state: { name: group.name } })}
                      className="p-1.5 text-muted-foreground hover:text-foreground transition-colors"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

        </aside>
      </div> {/* grid grid-cols-1 lg:grid-cols-12 gap-6 */}
    </div> {/* max-w-7xl */}
      {/* Create Service Modal */}
      <AnimatePresence>
        {showCreateService && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowCreateService(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-lg flex flex-col max-h-[90vh]"
            >
              <div className="p-4 border-b border-border flex items-center justify-between shrink-0">
                <h3 className="ui-section-label">{t('createService')}</h3>
                <button onClick={() => setShowCreateService(false)} className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground">
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-6 overflow-y-auto scrollbar-hide">
                <UiField label={t('serviceName')}>
                  <input 
                    type="text" 
                    value={newService.name}
                    onChange={(e) => setNewService({ ...newService, name: e.target.value })}
                    className="w-full rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 text-[15px] font-medium text-foreground outline-none"
                    placeholder={t('serviceNamePlaceholder')}
                  />
                </UiField>
                <UiField label={t('description')}>
                  <textarea 
                    value={newService.description}
                    onChange={(e) => setNewService({ ...newService, description: e.target.value })}
                    rows={3}
                    className="w-full rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 text-[15px] font-medium text-foreground outline-none resize-none"
                    placeholder={t('serviceDescriptionPlaceholder')}
                  />
                </UiField>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <UiField label={t('price')}>
                    <div className="flex gap-2">
                      <select 
                        value={newService.currency}
                        onChange={(e) => setNewService({ ...newService, currency: e.target.value })}
                        className="w-full rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 text-[15px] font-medium text-foreground outline-none"
                      >
                        <option value="Kwanza">{t('kwanza')}</option>
                        <option value="Dólar">{t('dollar')}</option>
                        <option value="Euro">{t('euro')}</option>
                        <option value="CFA">CFA</option>
                        <option value="Rand">{t('rand')}</option>
                        <option value="Meticais">{t('meticais')}</option>
                      </select>
                      <input 
                        type="text" 
                        value={newService.price}
                        onChange={(e) => setNewService({ ...newService, price: e.target.value })}
                        className="w-full rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 text-[15px] font-medium text-foreground outline-none flex-1"
                        placeholder="0.00"
                      />
                    </div>
                  </UiField>
                  <UiField label={t('duration')}>
                    <div className="flex gap-2">
                      <select 
                        value={newService.durationUnit}
                        onChange={(e) => {
                          const unit = e.target.value;
                          let defaultValue = '45';
                          if (unit === 'hours') defaultValue = '1';
                          if (unit === 'days') defaultValue = '1';
                          if (unit === 'months') defaultValue = '1';
                          setNewService({ ...newService, durationUnit: unit, durationValue: defaultValue });
                        }}
                        className="w-full rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 text-[15px] font-medium text-foreground outline-none"
                      >
                        <option value="minutes">{t('minutes')}</option>
                        <option value="hours">{t('hours')}</option>
                        <option value="days">{t('days')}</option>
                        <option value="months">{t('months')}</option>
                      </select>
                      <select 
                        value={newService.durationValue}
                        onChange={(e) => setNewService({ ...newService, durationValue: e.target.value })}
                        className="w-full rounded-[var(--ui-radius)] border border-border bg-surface-2 px-3.5 py-2.5 text-[15px] font-medium text-foreground outline-none flex-1"
                      >
                        {newService.durationUnit === 'minutes' && Array.from({ length: 16 }, (_, i) => i + 40).map(v => (
                          <option key={v} value={v.toString()}>{v}</option>
                        ))}
                        {newService.durationUnit === 'hours' && Array.from({ length: 6 }, (_, i) => i + 1).map(v => (
                          <option key={v} value={v.toString()}>{v}</option>
                        ))}
                        {newService.durationUnit === 'days' && Array.from({ length: 20 }, (_, i) => i + 1).map(v => (
                          <option key={v} value={v.toString()}>{v}</option>
                        ))}
                        {newService.durationUnit === 'months' && Array.from({ length: 4 }, (_, i) => i + 1).map(v => (
                          <option key={v} value={v.toString()}>{v}</option>
                        ))}
                      </select>
                    </div>
                  </UiField>
                </div>

                <UiField label={t('availableDays')}>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => (
                      <label key={day} className="ui-pill cursor-pointer">
                        <input 
                          type="checkbox" 
                          checked={newService.availableDays.includes(day)}
                          onChange={(e) => {
                            const days = e.target.checked 
                              ? [...newService.availableDays, day]
                              : newService.availableDays.filter(d => d !== day);
                            setNewService({ ...newService, availableDays: days });
                          }}
                          className="w-4 h-4 rounded-sm border-border bg-surface text-accent focus:ring-accent"
                        />
                        <span className="text-xs text-foreground font-semibold">{t(day.toLowerCase())}</span>
                      </label>
                    ))}
                  </div>
                </UiField>

                <UiField label={t('availableHours')}>
                  <div className="grid grid-cols-4 md:grid-cols-6 gap-2 max-h-40 overflow-y-auto pr-2 scrollbar-hide">
                    {Array.from({ length: 24 }).map((_, i) => {
                      const hour = `${i.toString().padStart(2, '0')}:00`;
                      return (
                        <label key={hour} className="ui-pill cursor-pointer">
                          <input 
                            type="checkbox" 
                            checked={newService.availableHours.includes(hour)}
                            onChange={(e) => {
                              const hours = e.target.checked 
                                ? [...newService.availableHours, hour].sort()
                                : newService.availableHours.filter(h => h !== hour);
                              setNewService({ ...newService, availableHours: hours });
                            }}
                            className="w-4 h-4 rounded-sm border-border bg-surface text-accent focus:ring-accent"
                          />
                          <span className="text-sm text-foreground font-semibold">{hour}</span>
                        </label>
                      );
                    })}
                  </div>
                </UiField>
              </div>
              <div className="p-6 flex items-center justify-end gap-3 border-t border-border">
                <button 
                  onClick={() => setShowCreateService(false)}
                  className="px-6 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
                >
                  {t('cancel')}
                </button>
                <button 
                  onClick={handleCreateService}
                  disabled={isSubmitting || !newService.name || !newService.price}
                  className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-50"
                >
                  {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />}
                  {t('create')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Create Post Modal — mirrors ProfilePage's composer exactly: cover
          templates only (no photo upload), written on directly. */}
      {isOwner && showCreatePost && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100] flex items-stretch sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="ui-card ui-card--flush ui-liquid-dialog ui-liquid-dialog--sheet w-full max-w-3xl flex flex-col h-full sm:h-auto sm:max-h-[92vh]"
          >
            {/* Sticky header: title row, then the single formatting toolbar. On a
                phone they stack so neither gets squeezed. pt grows by the
                safe-area inset on mobile only — see CreatePostModal.tsx's
                identical header for the full reasoning (same `items-stretch`
                full-screen-on-mobile pattern). */}
            <div className="shrink-0 px-4 sm:px-6 pt-[calc(1rem+env(safe-area-inset-top))] sm:pt-6 pb-3 border-b border-border">
              <div className="flex items-center justify-between gap-3 mb-3">
                <h3 className="ui-section-label">
                  {t('createPost') || 'Criar Publicação'}
                </h3>
                <button
                  onClick={() => setShowCreatePost(false)}
                  aria-label={t('close') || 'Fechar'}
                  className="w-9 h-9 shrink-0 flex items-center justify-center hover:bg-surface-2 rounded-sm transition-colors"
                >
                  <X size={20} className="text-muted-foreground" />
                </button>
              </div>
              <RichTextToolbar editor={editor} />
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto scrollbar-hide p-4 sm:p-6">
              <div className="flex gap-3 sm:gap-4">
                <div className="hidden sm:flex w-12 h-12 rounded-full bg-surface-2 border border-border items-center justify-center text-foreground font-bold text-lg flex-shrink-0 overflow-hidden">
                  <Avatar src={profile.avatar} className="w-full h-full" />
                </div>
                <div ref={videoFormRef} className="flex-1 min-w-0 space-y-3">
                  {/* Photo posts get their title on the cover itself (see
                      PostCoverEditor). A video post is the same form as the main
                      composer's (CreatePostModal): the video first — recognised and
                      previewed as it is pasted — then its title, description,
                      discovery tags and groups. */}
                  {postType === 'video' ? (
                    <div className="space-y-4">
                      <YouTubeLinkField
                        value={newVideoUrl}
                        onChange={setNewVideoUrl}
                        showError={videoAttempted}
                        disabled={isSubmitting}
                        previewTitle={newPostTitle}
                        inputClassName="w-full bg-surface-2 rounded-[14px] px-3 sm:px-4 py-2.5 text-[15px] text-foreground focus:border-accent outline-none transition-all placeholder:text-muted-foreground/50"
                      />
                      <VideoTitleField
                        value={newPostTitle}
                        onChange={setNewPostTitle}
                        showError={videoAttempted}
                        disabled={isSubmitting}
                        inputClassName="w-full bg-surface-2 rounded-[14px] px-3 sm:px-4 py-2.5 text-[15px] font-medium text-foreground focus:border-accent outline-none transition-all placeholder:font-normal placeholder:text-muted-foreground/50"
                      />

                      <div className="ui-card ui-card--flush ui-card--padded">
                        <p className="text-sm font-semibold text-muted-foreground mb-2">{t('descriptionOptional')}</p>
                        <RichTextEditor
                          content={newPostContent}
                          onChange={setNewPostContent}
                          placeholder={t('whatsOnYourMind')}
                          onEditorReady={setEditor}
                        />
                      </div>

                      <ContentTagFields
                        hashtags={videoHashtags}
                        onHashtagsChange={setVideoHashtags}
                        route={videoRoute}
                        onRouteChange={setVideoRoute}
                        showErrors={videoAttempted}
                        disabled={isSubmitting}
                        inputClassName="w-full bg-surface-2 rounded-[14px] px-3 sm:px-4 py-2.5 text-[15px] font-medium text-foreground focus:border-accent outline-none transition-all placeholder:font-normal placeholder:text-muted-foreground/50"
                      />

                      <div className="ui-card ui-card--flush ui-card--padded">
                        <div className="flex items-center justify-between mb-4">
                          <p className="text-sm font-semibold text-muted-foreground">{t('selectGroups')}</p>
                          <div className="flex items-center gap-2 px-3 py-1">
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
                                  ? "bg-cta text-cta-foreground border-cta"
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
                        image={newPostCanvasEntry ? resolveCanvasUrl(newPostCanvasEntry, 'preview') : newPostImage}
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

                  {/* One footer bar: post type on the left, its one contextual
                      control in the middle, publish on the right. */}
                  <div className="mt-4 pt-4 border-t border-border flex flex-wrap items-center gap-3">
                    <div className="ui-segmented">
                      <button
                        type="button"
                        onClick={() => setPostType('image')}
                        aria-pressed={postType === 'image'}
                        className="flex items-center justify-center gap-2"
                      >
                        <ImageIcon size={16} />
                        {t('photo')}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPostType('video')}
                        aria-pressed={postType === 'video'}
                        className="flex items-center justify-center gap-2"
                      >
                        <Video size={16} />
                        {t('video')}
                      </button>
                    </div>

                    {postType === 'image' ? (
                      /* The cover is the only place an image is allowed, so the
                         upload control is hidden while a slide is selected. */
                      activeSlideKey === COVER_KEY ? (
                        <button
                          onClick={() => setShowCoverPicker(true)}
                          className="ui-pill"
                        >
                          <ImageIcon size={16} className="text-accent" />
                          {t('chooseCover')}
                        </button>
                      ) : (
                        <span className="text-xs font-bold text-muted-foreground">
                          {t('slidesNoImagesHint') || 'Imagens só na capa.'}
                        </span>
                      )
                    ) : null}

                    <button
                      onClick={handleCreatePost}
                      disabled={isSubmitting || (postType === 'image' && !newPostContent.trim() && !hasSlideContent) || (postType === 'video' && !newVideoUrl.trim())}
                      className="ui-pill ui-pill--primary ui-pill--keep-label w-full sm:w-auto sm:ml-auto disabled:opacity-50"
                    >
                      {isSubmitting ? t('posting') : t('publishPost')}
                      <Send size={16} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>

          <CanvasPicker
            open={showCoverPicker}
            value={newPostBackgroundId}
            onSelect={(id) => { setNewPostBackgroundId(id); setNewPostImage(null); }}
            onClose={() => setShowCoverPicker(false)}
            frame="post"
          />
        </div>
      )}

      {/* Contact Modal */}
      <AnimatePresence>
        {showContactModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => {
                setShowContactModal(false);
                setContactRecipient(null);
              }}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-lg"
            >
              <div className="p-4 border-b border-border flex items-center justify-between">
                <p className="ui-row-title">
                  {contactRecipient ? `${t('contact')} ${contactRecipient.name}` : `${t('contact')} ${profile.name}`}
                </p>
                <button 
                  onClick={() => {
                    setShowContactModal(false);
                    setContactRecipient(null);
                  }} 
                  className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div className="p-4 bg-accent/10 border border-accent/20 rounded-sm flex items-start gap-3">
                  <Shield className="text-accent shrink-0" size={20} />
                  <p className="text-sm text-accent font-semibold leading-relaxed">
                    {t('chatSafetyWarning')}
                  </p>
                </div>
                
                <textarea 
                  placeholder={t('typeYourMessage')}
                  className="w-full bg-surface-2 text-sm resize-none h-32 rounded-[14px] px-4 py-3 placeholder:text-muted-foreground outline-none transition-all text-foreground"
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  autoFocus
                />
                
                <div className="flex items-center justify-end gap-3 pt-4 border-t border-border">
                  <button 
                    onClick={() => {
                      setShowContactModal(false);
                      setContactRecipient(null);
                    }}
                    className="px-6 py-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {t('cancel')}
                  </button>
                  <button 
                    onClick={handleSendMessage}
                    disabled={sendingMessage || !contactMessage.trim()}
                    className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-50"
                  >
                    {sendingMessage ? <Loader2 size={18} className="animate-spin" /> : <Send size={18} />}
                    {t('send')}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Review Modal */}
      <AnimatePresence>
        {showReviewModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setShowReviewModal(false)}
              className="absolute inset-0 bg-black/80 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="ui-card ui-card--flush ui-liquid-dialog relative w-full max-w-lg"
            >
              <div className="p-4 border-b border-border flex items-center justify-between">
                <p className="ui-row-title">{t('evaluate')} {profile.name}</p>
                <button onClick={() => setShowReviewModal(false)} className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground">
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-6">
                <UiField label={t('yourRating')}>
                  <div className="flex gap-2">
                    {[1, 2, 3, 4, 5].map((star) => (
                      <button 
                        key={star}
                        onClick={() => setNewReview({ ...newReview, rating: star })}
                        className="p-1 hover:scale-110 transition-transform"
                      >
                        <Star 
                          size={32} 
                          className={cn(
                            "transition-colors",
                            star <= newReview.rating ? "fill-accent text-accent" : "text-border"
                          )} 
                        />
                      </button>
                    ))}
                  </div>
                </UiField>
                
                <UiField label={t('yourComment')}>
                  <textarea 
                    placeholder={t('reviewPlaceholder')}
                    className="w-full bg-surface-2 text-sm resize-none h-32 rounded-[14px] px-4 py-3 placeholder:text-muted-foreground outline-none transition-all text-foreground"
                    value={newReview.comment}
                    onChange={(e) => setNewReview({ ...newReview, comment: e.target.value })}
                  />
                </UiField>
                
                <div className="flex items-center justify-end gap-3 pt-4 border-t border-border">
                  <button 
                    onClick={() => setShowReviewModal(false)}
                    className="px-6 py-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {t('cancel')}
                  </button>
                  <button 
                    onClick={handleSubmitReview}
                    disabled={submittingReview || !newReview.comment.trim()}
                    className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-50"
                  >
                    {submittingReview ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />}
                    {t('submit')}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}
        {/* Business Edit Modal */}
        {isEditing && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="ui-card ui-card--flush ui-liquid-dialog w-full max-w-4xl max-h-[90vh] overflow-y-auto scrollbar-hide"
            >
              <div className="p-4 border-b border-border flex items-center justify-between sticky top-0 backdrop-blur-xl z-10">
                <h2 className="ui-section-label">{t('editBusinessProfile')}</h2>
                <button onClick={() => setIsEditing(false)} className="ui-control" aria-label={t('close')}>
                  <X size={20} />
                </button>
              </div>

              {/* One field per row, label left and control right — the same card the
                  profile editor uses. The icons that used to sit inside each box are
                  gone: the label already says what the field is. */}
              <div className="p-4 space-y-4">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="ui-card">
                    <label className="ui-field">
                      <span className="ui-field-label">{t('businessNameLabel')}</span>
                      <input
                        type="text"
                        value={editForm.business_name}
                        onChange={(e) => setEditForm({ ...editForm, business_name: e.target.value })}
                      />
                    </label>

                    <label className="ui-field">
                      <span className="ui-field-label">{t('continent')}</span>
                      <select
                        value={editForm.continent_id}
                        onChange={handleContinentChange}
                      >
                        <option value="">{t('selectContinent')}</option>
                        {continents.map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </label>

                    <label className="ui-field">
                      <span className="ui-field-label">{t('country')}</span>
                      <select
                        value={editForm.country_id}
                        onChange={handleCountryChange}
                        disabled={!editForm.continent_id || loadingLocations}
                      >
                        <option value="">{t('selectCountry')}</option>
                        {countries.map(c => (
                          <option key={c.id} value={c.id}>{c.name}</option>
                        ))}
                      </select>
                    </label>

                    <label className="ui-field">
                      <span className="ui-field-label">{t('businessAddressLabel')}</span>
                      <input
                        type="text"
                        value={editForm.address}
                        onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                      />
                    </label>

                    <label className="ui-field">
                      <span className="ui-field-label">{t('email')}</span>
                      <input
                        type="email"
                        value={editForm.email}
                        onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                      />
                    </label>

                    <label className="ui-field">
                      <span className="ui-field-label">{t('phone')}</span>
                      <input
                        type="tel"
                        value={editForm.phone}
                        onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                      />
                    </label>
                  </div>

                  <div className="space-y-4">
                    <ImageUpload
                      label={t('businessLogoLabel')}
                      bucket="business_profile_images"
                      isCircular={true}
                      onUpload={(url) => setEditForm({ ...editForm, logo_url: url })}
                    />

                    <ImageUpload
                      label={t('posterImage')}
                      bucket="business_profile_images"
                      preset="poster"
                      onUpload={(url) => setEditForm({ ...editForm, cover_url: url, cover_background_id: null })}
                    />

                    <div className="flex items-center gap-3">
                      {editCoverCanvasEntry && (
                        <div className="relative w-16 aspect-[9/16] rounded-sm overflow-hidden border border-border shrink-0">
                          <img
                            src={resolveCanvasUrl(editCoverCanvasEntry, 'thumb')}
                            alt=""
                            className="h-full w-full object-cover"
                          />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => setShowCoverCanvasPicker(true)}
                        className="ui-pill"
                      >
                        {t('useCanvasBackground')}
                      </button>
                      {editForm.cover_background_id && (
                        <button
                          type="button"
                          onClick={() => setEditForm({ ...editForm, cover_background_id: null })}
                          className="ui-pill"
                        >
                          {t('removeImage')}
                        </button>
                      )}
                    </div>

                    <div className="ui-card">
                      <label className="ui-field">
                        <span className="ui-field-label">{t('bio')}</span>
                        <textarea
                          rows={5}
                          value={editForm.bio}
                          onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
                        />
                      </label>
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-4 border-t border-border">
                  <button
                    onClick={() => setIsEditing(false)}
                    className="ui-pill ui-pill--keep-label"
                  >
                    {t('cancel')}
                  </button>
                  <button
                    onClick={() => setShowEditConfirmation(true)}
                    className="ui-pill ui-pill--primary ui-pill--keep-label"
                  >
                    {t('save')}
                  </button>
                </div>
              </div>
            </motion.div>
          </div>
        )}

        {/* Edit Confirmation Modal */}
        {showEditConfirmation && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-black/90 backdrop-blur-md">
            <motion.div 
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              className="ui-card ui-card--flush ui-card--padded ui-liquid-dialog w-full max-w-md text-center"
            >
              <AlertCircle className="text-accent mx-auto mb-6" size={40} />
              <h2 className="ui-section-label">{t('editConfirmationTitle')}</h2>
              <p className="text-muted-foreground mb-8 leading-relaxed font-semibold text-sm">
                {t('editConfirmationDesc')}
              </p>
              
              <div className="space-y-3">
                <button 
                  onClick={handleSaveProfile}
                  disabled={isSaving}
                  className="w-full py-4 bg-cta text-cta-foreground font-bold rounded-sm hover:bg-cta-hover transition-all flex items-center justify-center gap-2 disabled:opacity-50 text-sm"
                >
                  {isSaving ? <Loader2 size={20} className="animate-spin" /> : <CheckCircle size={20} />}
                  {t('iAgreeUpdate')}
                </button>
                <button 
                  onClick={() => setShowEditConfirmation(false)}
                  className="ui-pill ui-pill--keep-label w-full"
                >
                  {t('cancel')}
                </button>
              </div>
              <p className="text-xs text-muted-foreground mt-6 opacity-50">
                {t('activationTimeWarning')}
              </p>
            </motion.div>
          </div>
        )}
        <LoginRequiredModal isOpen={showLoginModal} onClose={() => setShowLoginModal(false)} />
      </AnimatePresence>

      {/* Menu Editor Modal */}
      <AnimatePresence>
        {showMenuEditor && (
          <InteractiveMenuEditor 
            initialData={interactiveMenu || {
              business_id: profile.id,
              description: 'Sua jornada para um novo país começa aqui. Oferecemos assessoria completa em vistos, cidadania e relocalização.',
              color: '#10b981',
              services: [],
              packages: [
                { id: 'p1', name: 'Consultoria', description: 'Dá a visão e mostra o caminho.', focus: 'Inteligência e Viabilidade', price: 250, currency: 'USD', benefits: ['Análise de Perfil Profissional', 'Teste de Viabilidade de Visto'], type: 'basic' },
                { id: 'p2', name: 'Assessoria', description: 'Faz tudo por ti e executa a burocracia.', focus: 'Operação e Documentação', price: 1500, currency: 'USD', benefits: ['Preenchimento de Formulários Oficiais', 'Gestão de Traduções'], type: 'standard' },
                { id: 'p3', name: 'Mentoria', description: 'Orienta, acompanha e dá o braço.', focus: 'Adaptação e Sucesso', price: 800, currency: 'USD', benefits: ['Currículo no Padrão Local', 'LinkedIn Internacional'], type: 'premium' }
              ],
              checklist: ['Apoio Jurídico', 'Tradução Certificada', 'Seguro Viagem'],
              immigrationFeatures: {
                showTimeline: true,
                requiredDocumentsHelper: true,
                embassyLinks: [
                  { label: 'Portal das Comunidades', url: 'https://portaldascomunidades.mne.gov.pt' },
                  { label: 'VFS Global - Vistos', url: 'https://www.vfsglobal.com' }
                ]
              }
            }}
            isSaving={isSavingMenu}
            onSave={handleSaveMenu}
            onClose={() => setShowMenuEditor(false)}
          />
        )}
      </AnimatePresence>

      {/* Instagram-style profile grid opens the existing full post experience. */}
      <AnimatePresence>
        {selectedProfilePost && (
          <div className="fixed inset-0 z-[190] flex items-center justify-center p-0 sm:p-4">
            <motion.button
              type="button"
              aria-label={t('close')}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedProfilePost(null)}
              className="absolute inset-0 h-full w-full bg-black/90 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              role="dialog"
              aria-modal="true"
              className="ui-card ui-card--flush ui-liquid-dialog relative z-10 flex max-h-[96vh] w-full max-w-2xl flex-col"
            >
              <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
                <span className="truncate text-sm font-bold text-foreground">{profile.name}</span>
                <button
                  onClick={() => setSelectedProfilePost(null)}
                  aria-label={t('close')}
                  className="flex h-9 w-9 items-center justify-center rounded-full text-foreground transition-colors hover:bg-surface-2"
                >
                  <X size={20} />
                </button>
              </div>
              {/* `ui-embed`: the post keeps its own design inside the glass dialog (surface.css). */}
              <div className="ui-embed overflow-y-auto">
                <PostCard
                  post={toProfilePost(selectedProfilePost)}
                  session={session}
                  className="mb-0 border-0"
                />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
      {/* Full Image Modal */}
      <AnimatePresence>
        {selectedImage && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
            <motion.div 
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setSelectedImage(null)}
              className="absolute inset-0 bg-black/95 backdrop-blur-sm"
            />
            <motion.div 
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              className="relative max-w-5xl w-full max-h-[90vh] flex items-center justify-center z-10"
            >
              <img 
                src={selectedImage} 
                alt={t('fullPostContentAlt')} 
                className="max-w-full max-h-full object-contain rounded-lg"
                referrerPolicy="no-referrer"
              />
              <button 
                onClick={() => setSelectedImage(null)}
                className="absolute -top-12 right-0 p-2 text-foreground/70 hover:text-foreground transition-colors"
              >
                <X size={32} />
              </button>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Activation Rejected Modal */}
      <AnimatePresence>
        {showRejectedModal && (
          <div className="fixed inset-0 z-[200] flex items-center justify-center p-4">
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
              className="ui-card ui-card--flush ui-card--padded ui-liquid-dialog relative w-full max-w-md text-center z-10"
              onClick={(e) => e.stopPropagation()}
            >
              <AlertTriangle className="text-accent mx-auto mb-6" size={40} />
              <h3 className="ui-section-label">
                {t('activationRejected')}
              </h3>
              <p className="text-muted-foreground text-sm font-semibold leading-relaxed mb-8 px-4">
                {t('activationRejectedDesc')}
              </p>
              <div className="flex flex-col gap-3">
                <button 
                  onClick={() => {
                    setShowRejectedModal(false);
                    openMessages(navigate);
                  }}
                  className="w-full py-3 bg-cta text-cta-foreground font-semibold text-sm rounded-sm hover:bg-cta transition-all flex items-center justify-center gap-2 active:scale-95"
                >
                  <MessageSquare size={16} />
                  {t('contactSupport')}
                </button>
                <button 
                  onClick={() => setShowRejectedModal(false)}
                  className="ui-pill ui-pill--keep-label w-full"
                >
                  {t('close')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      <CanvasPicker
        open={showCoverCanvasPicker}
        value={editForm.cover_background_id}
        onSelect={(id) => setEditForm({ ...editForm, cover_background_id: id, cover_url: id ? '' : editForm.cover_url })}
        onClose={() => setShowCoverCanvasPicker(false)}
        frame="story"
      />
    </motion.div>
  );
}
