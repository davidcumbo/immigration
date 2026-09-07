import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { MapPin, Briefcase, Star, CheckCircle2, MessageSquare, Calendar, MoreHorizontal, Grid, FileText, StarHalf, X, Clock, DollarSign, Check, PlusCircle, Send, Image as ImageIcon, Loader2, User, Trash2, Shield, Mail, Phone, Bookmark, Share2, Bell, CheckCircle, AlertCircle, AlertTriangle, Edit3, Globe, Zap, Package, Copy, Video, Search, LayoutDashboard, Settings as LucideSettings, Plus, Clapperboard, Megaphone, BarChart3 } from 'lucide-react';
import { Avatar } from './Avatar';
import { motion, AnimatePresence } from 'motion/react';
import { cn, getYouTubeEmbedUrl, extractYouTubeUrl } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { socialApi, messageApi } from '../lib/socialApi';
import { fetchContinents as fetchContinentsReference, fetchCountriesByContinent } from '../lib/referenceGeo';
import { sanitizeHtml } from '../lib/sanitize';
import { useBooking } from '../lib/BookingContext';
import { useToast } from '../lib/ToastContext';
import { businessCache } from '../lib/businessCache';
import { fetchBusinessSuggestions, mapSuggestedServices } from '../lib/businessSuggestionsClient';
import { WORKER_READ_ROUTES_ENABLED } from '../lib/workerReadRoutes';
import { ShareMenu } from './ShareMenu';
import { ImageUpload } from './ImageUpload';
import { LoginRequiredModal } from './LoginRequiredModal';
import { RichTextEditor, RichTextToolbar } from './RichTextEditor';
import { PostSlidesEditor, COVER_KEY } from './PostSlidesEditor';
import { CoverPicker } from './CoverPicker';
import { PostCoverEditor } from './PostCoverEditor';
import { SlideDraft, TextAlign, VerticalAlign, DEFAULT_TEXT_ALIGN, DEFAULT_VERTICAL_ALIGN, toSlidePayload, mapSlideRows, POST_SLIDES_SELECT } from '../lib/postSlides';
import { mapPollRow, POLL_SELECT } from '../lib/pollDraft';
import type { Editor } from '@tiptap/react';
import { useQuery } from '@tanstack/react-query';
import { InteractiveMenu, InteractiveMenuData } from './InteractiveMenu';
import { interactiveMenuQueryOptions } from '../lib/interactiveMenuQuery';
import { InteractiveMenuEditor } from './InteractiveMenuEditor';
import { FollowBusinessButton } from './FollowBusinessButton';
import { AdComposerModal } from './ads/AdComposerModal';

/** One of this page's own advertising submissions, as shown in the professional panel. */
interface BusinessAdRow {
  id: string;
  title: string | null;
  placement: string | null;
  status: string | null;
  review_note: string | null;
  expires_at: string | null;
  created_at: string | null;
}
import { BusinessShortsTab } from './shorts/BusinessShortsTab';
import { PostSkeleton } from './ui/Skeleton';
import { PostCard } from './PostCard';
import { Session } from '@supabase/supabase-js';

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

  const youtubeUrl = post.youtube_url || extractYouTubeUrl(post.content);
  const embedUrl = getYouTubeEmbedUrl(youtubeUrl || '');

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
      className="w-full max-w-xl bg-surface border border-border rounded-sm overflow-hidden group hover:border-[#444546] transition-all relative"
    >
      <div className="absolute top-4 right-6 text-sm text-muted-foreground font-semibold opacity-50 z-10">
        {new Date(post.created_at).toLocaleDateString()}
      </div>
      
      {embedUrl ? (
        <div className="aspect-video w-full bg-black relative overflow-hidden">
          <iframe
            src={embedUrl}
            className="w-full h-full absolute inset-0 border-0"
            allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
            allowFullScreen
          />
        </div>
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
          <h3 className="text-base font-semibold text-foreground mb-2 tracking-tighter">
            {post.title}
          </h3>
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
  const [session, setSession] = useState<Session | null>(null);

  React.useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      setSession(session);
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  const [showAllCategories, setShowAllCategories] = useState(false);
  const [ads, setAds] = useState<any[]>([]);
  const [currentAdIndex, setCurrentAdIndex] = useState(0);
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [userProfile, setUserProfile] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'posts' | 'shorts' | 'services' | 'reviews' | 'appointments' | 'menu'>('posts');
  const [isOwner, setIsOwner] = useState(false);
  const [isCheckingOwnership, setIsCheckingOwnership] = useState(true);
  const [currentUserProfile, setCurrentUserProfile] = useState<any>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [showEditConfirmation, setShowEditConfirmation] = useState(false);
  const [showMenuEditor, setShowMenuEditor] = useState(false);
  const [isSavingMenu, setIsSavingMenu] = useState(false);
  const [showProfessionalPanel, setShowProfessionalPanel] = useState(false);
  // Sponsored advertising, submitted from the panel and approved by the administration.
  const [showAdComposer, setShowAdComposer] = useState(false);
  const [myAds, setMyAds] = useState<BusinessAdRow[]>([]);
  const [editForm, setEditForm] = useState<{
    business_name: string;
    categories: string[];
    bio: string;
    address: string;
    email: string;
    phone: string;
    logo_url: string;
    cover_url: string;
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
    continent_id: '',
    country_id: ''
  });
  const [continents, setContinents] = useState<any[]>([]);
  const [countries, setCountries] = useState<any[]>([]);
  const [loadingLocations, setLoadingLocations] = useState(false);
  const [showCreatePost, setShowCreatePost] = useState(false);
  const [showCreateService, setShowCreateService] = useState(false);
  const [newPostContent, setNewPostContent] = useState('');
  const [newPostTitle, setNewPostTitle] = useState('');
  const [newPostImage, setNewPostImage] = useState<string | null>(null);
  const [newVideoUrl, setNewVideoUrl] = useState('');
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

  React.useEffect(() => {
    // Fetch all community groups
    const fetchGroups = async () => {
      const { data } = await supabase.from('community_groups').select('id, name').order('name');
      if (data) setAllCommunityGroups(data);
    };
    fetchGroups();
  }, []);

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
  const [loadingPosts, setLoadingPosts] = useState(false);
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

  React.useEffect(() => {
    supabase.auth.getUser().then(async ({ data: { user } }) => {
      setCurrentUserId(user?.id || null);
      if (user?.id) {
        const { data: profileData } = await supabase
          .from('profiles_private')
          .select('*')
          .eq('id', user.id)
          .single();
        if (profileData) setUserProfile(profileData);
      }
    });

    checkOwnership();
    fetchSavedPosts();
    fetchStampedPosts();
    fetchRepostedPosts();

    // Handle tab parameter and auto-scroll
    const tabParam = searchParams.get('tab');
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
          const { data: { session } } = await supabase.auth.getSession();
          if (session?.access_token) {
            const cached = await fetchBusinessSuggestions(profile.id, session.access_token);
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

  /**
   * This page's own advertising submissions. Only fetched once the owner actually opens the
   * professional panel — the panel is where they are shown, and a visitor browsing the
   * public profile has no reason to pay for this query.
   *
   * RLS returns a page's pending and rejected rows only to its owner (and to admins); this
   * query does not filter on status for that reason — it cannot see anybody else's.
   */
  const fetchMyAds = React.useCallback(async () => {
    const { data } = await supabase
      .from('advertisements')
      .select('id, title, placement, status, review_note, expires_at, created_at')
      .eq('business_page_id', profile.id)
      .order('created_at', { ascending: false })
      .limit(20);
    setMyAds((data ?? []) as BusinessAdRow[]);
  }, [profile.id]);

  React.useEffect(() => {
    if (!isOwner || !showProfessionalPanel) return;
    void fetchMyAds();
  }, [isOwner, showProfessionalPanel, fetchMyAds]);

  // Real-time subscriptions only for owners
  React.useEffect(() => {
    if (!isOwner) return;

    // One channel, both tables. Two channels meant two Realtime subscriptions
    // per owner, and Realtime re-evaluates the table's RLS policies once per
    // WAL record per subscription — the dominant cost on this instance.
    // `bookings` is not in the supabase_realtime publication, so that half only
    // starts delivering if it is added there; the handler is harmless until then.
    const businessSubscription = supabase
      .channel(`business_${profile.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'bookings',
        filter: `business_id=eq.${profile.id}`
      }, () => {
        fetchBookings();
      })
      .on('postgres_changes', {
        event: 'INSERT',
        schema: 'public',
        table: 'notifications',
        filter: `business_id=eq.${profile.id}`
      }, () => {
        fetchBusinessNotifications();
      })
      .subscribe();

    return () => {
      // removeChannel deregisters the channel as well as closing it; plain
      // unsubscribe() left one dead channel per visited business page.
      void supabase.removeChannel(businessSubscription);
    };
  }, [isOwner, profile.id]);

  const fetchBusinessNotifications = async () => {
    try {
      setLoadingNotifications(true);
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
    youtube_url: post.youtube_url,
    slides: mapSlideRows(post.slides),
    poll: mapPollRow(post.poll),
    status: post.status,
    moderation_note: post.moderation_note,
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
      addToast(t('errorUpdatingStatus'), 'error');
    }
  };

  const fetchPosts = async () => {
    try {
      setLoadingPosts(true);
      const { data, error } = await supabase
        .from('posts')
        .select(`*, ${POST_SLIDES_SELECT}, ${POLL_SELECT}`)
        .eq('business_id', profile.id)
        .order('created_at', { ascending: false });
      
      if (error) throw error;
      const postsData = data || [];
      setPosts(postsData);
      businessCache.set(`posts_${profile.id}`, postsData);
    } catch (err) {
      console.error('Error fetching business posts:', err);
    } finally {
      setLoadingPosts(false);
    }
  };

  const fetchSavedPosts = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { data, error } = await supabase
        .from('saved_items')
        .select('post_id')
        .eq('user_id', session.user.id)
        .eq('item_type', 'post');
      
      if (error) throw error;
      setSavedPostIds(new Set(data?.map(s => s.post_id) || []));
    } catch (err) {
      console.error('Error fetching saved posts:', err);
    }
  };

  const fetchStampedPosts = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { data, error } = await supabase
        .from('stamps')
        .select('post_id')
        .eq('author_id', session.user.id);
      
      if (error) throw error;
      setStampedPostIds(new Set(data?.map(s => s.post_id) || []));
    } catch (err) {
      console.error('Error fetching stamped posts:', err);
    }
  };

  const fetchRepostedPosts = async () => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) return;

      const { data, error } = await supabase
        .from('reposts')
        .select('post_id')
        .eq('author_id', session.user.id);

      if (error) throw error;
      setRepostedPostIds(new Set(data?.map(r => r.post_id) || []));
    } catch (err) {
      console.error('Error fetching reposted posts:', err);
    }
  };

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
      } else {
        await socialApi.save(postId, true);
        setSavedPostIds(prev => new Set(prev).add(postId));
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
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      // 1. Save or Update the main menu config
      const { data: savedMenu, error: menuError } = await supabase
        .from('interactive_menus')
        .upsert({
          business_id: profile.id,
          description: menuData.description,
          color: menuData.color,
          checklist: menuData.checklist,
          immigration_features: menuData.immigrationFeatures,
          updated_at: new Date().toISOString()
        }, { onConflict: 'business_id' })
        .select()
        .single();

      if (menuError) throw menuError;

      // 2. Synchronize Services (Update existing, Insert new, Delete removed)
      const currentServiceIds = menuData.services.map(s => s.id).filter(id => id.length > 10); // Simple UUID check
      
      // Delete removed services
      if (currentServiceIds.length > 0) {
        await supabase.from('menu_services').delete().eq('menu_id', savedMenu.id).not('id', 'in', `(${currentServiceIds.join(',')})`);
      } else {
        await supabase.from('menu_services').delete().eq('menu_id', savedMenu.id);
      }

      const servicesToUpsert = menuData.services.map(s => ({
        ...(s.id.length > 10 ? { id: s.id } : {}), // Keep ID if it's a real UUID
        menu_id: savedMenu.id,
        name: s.name,
        price: s.price,
        currency: s.currency,
        description: s.description,
        includes: s.includes,
        steps: s.steps,
        time: s.time,
        requirements: s.requirements,
        urgency_level: s.urgencyLevel || 'standard'
      }));

      // 3. Synchronize Packages
      const currentPackageIds = menuData.packages.map(p => p.id).filter(id => id.length > 10);
      
      if (currentPackageIds.length > 0) {
        await supabase.from('menu_packages').delete().eq('menu_id', savedMenu.id).not('id', 'in', `(${currentPackageIds.join(',')})`);
      } else {
        await supabase.from('menu_packages').delete().eq('menu_id', savedMenu.id);
      }

      const packagesToUpsert = menuData.packages.map(p => ({
        ...(p.id.length > 10 ? { id: p.id } : {}),
        menu_id: savedMenu.id,
        name: p.name,
        price: p.price,
        currency: p.currency,
        benefits: p.benefits,
        type: p.type,
        description: p.description,
        focus: p.focus
      }));

      if (servicesToUpsert.length > 0) {
        const { error: sError } = await supabase.from('menu_services').upsert(servicesToUpsert);
        if (sError) throw sError;
      }

      if (packagesToUpsert.length > 0) {
        const { error: pError } = await supabase.from('menu_packages').upsert(packagesToUpsert);
        if (pError) throw pError;
      }
      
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

  const checkOwnership = async () => {
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        const isPageOwner = user.id === profile.ownerId;
        setIsOwner(isPageOwner);
        
        // Fetch current user's profile for requests
        const { data: profileData } = await supabase
          .from('profiles')
          .select('full_name')
          .eq('id', user.id)
          .single();
        
        if (profileData) {
          setCurrentUserProfile(profileData);
        }

        if (isPageOwner) {
          fetchActivationRequestStatus(user.id, profile.id);
        }
      }
    } catch (err) {
      console.error('Error checking ownership:', err);
    } finally {
      setIsCheckingOwnership(false);
    }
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
    try {
      setIsSubmitting(true);
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;

      if (postType === 'video') {
        if (!newVideoUrl.trim()) {
          addToast(t('enterVideoUrl'), 'error');
          return;
        }

        const { data: postData, error: postError } = await supabase
          .from('posts')
          .insert({
            author_id: user.id,
            title: newPostTitle,
            content: newPostContent,
            youtube_url: newVideoUrl,
            business_id: profile.id
          })
          .select()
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
        setSelectedGroupIds([]);
      } else {
        const { data: postData, error } = await supabase
          .from('posts')
          .insert({
            author_id: user.id,
            title: newPostTitle,
            content: newPostContent,
            image_url: newPostImage,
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
      setNewPostSlides([]);
      setActiveSlideKey(COVER_KEY);
      setNewPostTextAlign(DEFAULT_TEXT_ALIGN);
      setNewPostVerticalAlign(DEFAULT_VERTICAL_ALIGN);
      setShowCreatePost(false);
      fetchPosts();
    } catch (err) {
      console.error('Error creating post:', err);
      addToast(postType === 'video' ? t('errorSubmittingVideo') : t('errorPosting'), 'error');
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
            className="w-full py-3 bg-surface-2 text-foreground font-bold rounded-xl hover:bg-foreground/20 transition-all active:scale-95 border border-border"
          >
            {t('backToSpecialists') || 'Voltar para Especialistas'}
          </button>
        </motion.div>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 20 }}
      className={cn(
        "min-h-screen bg-background text-foreground overflow-x-hidden",
        showProfessionalPanel ? "p-4 md:p-8" : "overflow-y-auto"
      )}
    >
      {showProfessionalPanel ? (
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12 border-b border-border pb-8 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-1/4 h-full bg-gradient-to-l from-accent/5 to-transparent pointer-events-none" />
            <div className="flex items-center gap-5">
              <div className="p-4 bg-accent/10 text-accent rounded-sm border border-accent/20">
                <LayoutDashboard size={28} />
              </div>
              <div>
                <h1 className="text-2xl md:text-3xl font-semibold text-foreground">{t('professionalPanel')}</h1>
                <div className="flex items-center gap-2 mt-2">
                  <div className="w-2 h-2 bg-accent rounded-full animate-pulse" />
                  <p className="text-sm text-muted-foreground font-semibold opacity-85">{profile.name}</p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button 
                onClick={() => navigate('/specialist-settings')}
                className="px-6 py-4 bg-surface hover:bg-surface-2 text-foreground rounded-sm font-semibold text-sm transition-all border border-border flex items-center gap-2"
              >
                <LucideSettings size={14} /> {t('settingsLabel')}
              </button>
              <button 
                onClick={() => setShowProfessionalPanel(false)}
                className="px-8 py-4 bg-white text-black hover:opacity-90 rounded-sm font-semibold text-sm transition-all active:scale-95"
              >
                {t('backToProfile')}
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-6 mb-12">
            <div className="bg-surface border border-border rounded-sm p-6 group hover:border-accent/30 transition-all cursor-pointer">
              <div className="p-3 bg-accent/10 text-accent rounded-sm border border-accent/20 w-fit mb-6 group-hover:scale-105 transition-transform">
                <Zap size={20} />
              </div>
              <div className="font-sans text-3xl font-semibold mb-1">{profile.services?.length || 0}</div>
              <div className="text-xs text-muted-foreground font-semibold">{t('activeServices')}</div>
            </div>
            <div className="bg-surface border border-border rounded-sm p-6 group hover:border-accent/30 transition-all cursor-pointer">
              <div className="p-3 bg-accent/10 text-accent rounded-sm border border-accent/20 w-fit mb-6 group-hover:scale-105 transition-transform">
                <Calendar size={20} />
              </div>
              <div className="font-sans text-3xl font-semibold mb-1">{bookings?.length || 0}</div>
              <div className="text-xs text-muted-foreground font-semibold">{t('appointmentsLabel')}</div>
            </div>
            <div className="bg-surface border border-border rounded-sm p-6 group hover:border-accent/30 transition-all">
              <div className="p-3 bg-accent/10 text-accent rounded-sm border border-accent/20 w-fit mb-6 group-hover:scale-105 transition-transform">
                <Star size={20} />
              </div>
              <div className="font-sans text-3xl font-semibold mb-1">{averageRating}</div>
              <div className="text-xs text-muted-foreground font-semibold">{t('viralAverage')}</div>
            </div>
            <div className="bg-surface border border-border rounded-sm p-6 group hover:border-accent/30 transition-all bg-accent/5">
              <div className="p-3 bg-accent/20 text-accent rounded-sm border border-accent/30 w-fit mb-6 group-hover:scale-105 transition-transform">
                <Check size={20} />
              </div>
              <div className="font-sans text-3xl font-semibold mb-1">{profile.isVerified ? 'VIVO' : 'Pendente'}</div>
              <div className="text-xs text-muted-foreground font-semibold">{t('verificationStatusShort')}</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-8">
              {/* Bookings Management */}
              <div className="bg-surface border border-border rounded-sm overflow-hidden">
                <div className="p-6 border-b border-border flex items-center justify-between bg-surface-2/30">
                  <div className="flex items-center gap-4">
                    <div className="p-3 bg-accent/10 text-accent rounded-sm border border-accent/20">
                      <Calendar size={20} />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">{t('appointments')}</h3>
                      <p className="text-xs text-muted-foreground font-semibold">{t('manageAppointments')}</p>
                    </div>
                  </div>
                </div>
                <div className="p-6 space-y-8">
                  {bookings.filter(b => b.status === 'pending').length > 0 && (
                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-accent tracking-[0.2em] ml-1 mb-2">{t('pendingRequests')}</p>
                      {bookings.filter(b => b.status === 'pending').map((booking) => (
                        <div key={booking.id} className="bg-surface-2 border border-border rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-sm overflow-hidden bg-surface border border-border">
                              <Avatar src={booking.user?.avatar_url} className="w-full h-full" />
                            </div>
                            <div className="text-left font-medium">
                              <p className="text-sm font-semibold text-foreground">{booking.user?.full_name}</p>
                              <p className="text-xs text-muted-foreground">{booking.service?.title} • {booking.booking_date} {booking.booking_time}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button 
                              onClick={() => navigate(`/messages?type=user&id=${booking.user_id}&businessId=${profile.id}`)}
                              className="p-2.5 text-muted-foreground hover:text-accent hover:bg-foreground/5 border border-transparent hover:border-border rounded-sm transition-all"
                              title={t('message')}
                            >
                              <MessageSquare size={16} />
                            </button>
                            <button 
                              onClick={() => updateBookingStatus(booking.id, 'approved')}
                              className="bg-cta text-cta-foreground px-4 py-3 rounded-sm text-xs font-semibold hover:opacity-90 transition-all flex items-center gap-1.5 active:scale-95 border border-accent/20"
                            >
                              <Check size={14} /> {t('approve')}
                            </button>
                            <button 
                              onClick={() => updateBookingStatus(booking.id, 'rejected')}
                              className="bg-surface-2 text-muted-foreground border border-border px-4 py-3 rounded-sm text-xs font-semibold hover:bg-accent/10 hover:text-accent hover:border-accent/30 transition-all flex items-center gap-1.5 active:scale-95"
                            >
                              <X size={14} /> {t('reject')}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {bookings.filter(b => b.status === 'approved').length > 0 && (
                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-accent tracking-[0.2em] ml-1 mb-2">{t('confirmedAppointments')}</p>
                      {bookings.filter(b => b.status === 'approved').reverse().slice(0, 10).map((booking) => (
                        <div key={booking.id} className="bg-surface-2 border border-border rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 group">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-sm overflow-hidden bg-surface border border-border">
                              <Avatar src={booking.user?.avatar_url} className="w-full h-full" />
                            </div>
                            <div className="text-left font-medium">
                              <p className="text-sm font-semibold text-foreground">{booking.user?.full_name}</p>
                              <div className="flex items-center gap-2 text-xs text-muted-foreground">
                                <span>{booking.service?.title}</span>
                                <span className="w-1 h-1 bg-border rounded-full" />
                                <span>{booking.booking_date} {booking.booking_time}</span>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button 
                              onClick={() => navigate(`/messages?type=user&id=${booking.user_id}&businessId=${profile.id}`)}
                              className="p-2.5 text-muted-foreground hover:text-accent hover:bg-foreground/5 border border-transparent hover:border-border rounded-sm transition-all"
                              title={t('message')}
                            >
                              <MessageSquare size={16} />
                            </button>
                            <span className="flex items-center gap-1.5 text-xs font-semibold text-accent bg-accent/10 px-3 py-1.5 rounded-sm border border-accent/20">
                              <CheckCircle2 size={12} /> {t('confirmed')}
                            </span>
                            <button 
                              onClick={() => updateBookingStatus(booking.id, 'cancelled')}
                              className="p-2 text-muted-foreground hover:text-accent transition-colors opacity-0 group-hover:opacity-100"
                              title={t('cancel')}
                            >
                              <X size={16} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {bookings.length === 0 && (
                    <div className="py-20 text-center text-muted-foreground">
                      <Calendar size={64} className="mx-auto mb-6 opacity-30 text-accent" />
                      <p className="text-sm font-semibold opacity-80">{t('noBookingsYet')}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Services Management */}
              <div className="bg-surface border border-border rounded-sm overflow-hidden">
                <div className="p-6 border-b border-border flex items-center justify-between bg-surface-2/30">
                  <div className="flex items-center gap-4">
                    <div className="p-3 bg-accent/10 text-accent rounded-sm border border-accent/20">
                      <Zap size={20} />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">{t('manageServicesBtn')}</h3>
                      <p className="text-xs text-muted-foreground font-semibold">{t('addOrEditOffers')}</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setShowCreateService(true)}
                    className="px-6 py-4 bg-cta text-cta-foreground rounded-sm font-semibold text-sm hover:opacity-90 transition-all border border-accent/20 flex items-center gap-2"
                  >
                    <Plus size={16} /> {t('createServiceBtn')}
                  </button>
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                  {profile.services?.map((service) => (
                    <div key={service.id} className="p-6 bg-surface-2/40 border border-border rounded-sm group hover:border-accent/40 transition-all">
                      <div className="flex justify-between items-start mb-4">
                        <h4 className="font-semibold text-foreground text-sm leading-tight">{service.title}</h4>
                        <div className="flex items-center gap-2">
                           <button className="p-2.5 hover:bg-foreground/5 border border-transparent hover:border-border text-muted-foreground hover:text-foreground rounded-sm transition-all"><Edit3 size={14} /></button>
                           <button onClick={() => handleDeleteService(service.id)} className="p-2.5 hover:bg-accent/10 border border-transparent hover:border-accent/20 text-muted-foreground hover:text-accent rounded-sm transition-all"><Trash2 size={14} /></button>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-xs font-semibold mb-6">
                        <span className="text-accent bg-accent/10 border border-accent/20 px-2.5 py-1 rounded-sm">{service.price} {service.currency || 'USD'}</span>
                        <span className="text-border">•</span>
                        <span className="text-muted-foreground flex items-center gap-1.5"><Clock size={12} className="text-accent/60" /> {service.duration}</span>
                      </div>
                      <p className="text-sm text-left text-muted-foreground font-semibold opacity-90 leading-relaxed">{service.description}</p>
                    </div>
                  ))}
                  {(!profile.services || profile.services.length === 0) && (
                    <div className="col-span-full py-20 text-center text-muted-foreground">
                      <Zap size={64} className="mx-auto mb-6 opacity-30 text-accent" />
                      <p className="text-sm font-semibold opacity-80">{t('noServiceAvailable')}</p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-8">
              {/* Menu Creator */}
              <div className="bg-surface-2 border border-border rounded-sm p-8 relative overflow-hidden group bg-surface-2">
                <div className="absolute top-0 right-0 w-48 h-48 bg-accent/5 rounded-full blur-3xl -mr-24 -mt-24 group-hover:bg-accent/10 transition-all duration-700" />
                <div className="relative z-10">
                  <div className="flex items-center gap-4 mb-8">
                    <div className="p-4 bg-accent/10 text-accent rounded-sm border border-accent/20 group-hover:scale-105 transition-transform">
                      <FileText size={24} />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">{t('interactiveMenuLabel')}</h3>
                      <p className="text-xs text-muted-foreground font-semibold">{t('strategicTool')}</p>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground font-semibold leading-relaxed mb-8 opacity-90">
                    {t('interactiveMenuPitch')}
                  </p>
                  <button 
                    onClick={() => setShowMenuEditor(true)}
                    className="w-full py-4.5 bg-cta text-cta-foreground border border-accent/20 font-semibold rounded-sm text-sm hover:opacity-90 transition-all active:scale-95 flex items-center justify-center gap-2"
                  >
                    <Zap size={14} className="fill-current animate-pulse text-foreground" /> {interactiveMenu ? t('editMenu') : t('createMenu')}
                  </button>
                  {interactiveMenu && (
                    <div className="mt-8 flex items-center gap-3 justify-center bg-accent/5 py-3.5 rounded-sm border border-accent/10">
                       <div className="w-2 h-2 bg-accent rounded-full animate-pulse" />
                       <span className="text-xs font-semibold text-accent">{t('strategicMenuActive')}</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Sponsored advertising. The page composes the ad here, but it only reaches
                  the feed once the administration approves and sponsors it — the wording and
                  the status list below both say so, so nobody is left waiting for something
                  they think already published. */}
              <div className="bg-surface-2 border border-border rounded-sm p-8 relative overflow-hidden group">
                <div className="absolute top-0 right-0 w-48 h-48 bg-accent/5 rounded-full blur-3xl -mr-24 -mt-24 group-hover:bg-accent/10 transition-all duration-700" />
                <div className="relative z-10">
                  <div className="flex items-center gap-4 mb-8">
                    <div className="p-4 bg-accent/10 text-accent rounded-sm border border-accent/20 group-hover:scale-105 transition-transform">
                      <Megaphone size={24} />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">{t('sponsorMyPage')}</h3>
                      <p className="text-xs text-muted-foreground font-semibold">{t('adPlanLabel')}</p>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground font-semibold leading-relaxed mb-8 opacity-90">
                    {t('sponsoredAdsPitch')}
                  </p>
                  <button
                    onClick={() => setShowAdComposer(true)}
                    className="w-full py-4.5 bg-cta text-cta-foreground border border-accent/20 font-semibold rounded-sm text-sm hover:opacity-90 transition-all active:scale-95 flex items-center justify-center gap-2"
                  >
                    <Megaphone size={14} /> {t('sponsorMyPage')}
                  </button>

                  {myAds.length > 0 && (
                    <div className="mt-8 space-y-2">
                      <h4 className="text-xs font-semibold text-foreground mb-3">{t('myAdsTitle')}</h4>
                      {myAds.map((row) => (
                        <div key={row.id} className="flex items-start justify-between gap-3 rounded-sm border border-border bg-surface p-3">
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-foreground">
                              {row.title?.trim() || t('sponsored')}
                            </p>
                            <p className="mt-0.5 text-[11px] font-bold text-muted-foreground">
                              {row.placement === 'cover' ? t('profileCover') : row.placement === 'feed' ? t('feedPlacement') : t('shortsPlacement')}
                            </p>
                            {/* The admin's reason is the only useful thing to show on a
                                rejection — without it the page has no idea what to fix. */}
                            {row.status === 'rejected' && row.review_note && (
                              <p className="mt-1 text-[11px] font-semibold text-muted-foreground opacity-80">{row.review_note}</p>
                            )}
                          </div>
                          <span className={cn(
                            "shrink-0 rounded-sm border px-2 py-0.5 text-[10px] font-bold",
                            row.status === 'active' ? "border-accent/30 bg-accent/10 text-accent"
                              : row.status === 'rejected' ? "border-border bg-surface-2 text-muted-foreground"
                              : "border-border bg-surface-2 text-foreground"
                          )}>
                            {row.status === 'active' ? t('adStatusActive') : row.status === 'rejected' ? t('adStatusRejected') : t('adStatusPending')}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              {/* Social Presence */}
              <div className="bg-surface-2 border border-border rounded-sm p-8 relative overflow-hidden group bg-surface-2">
                <div className="absolute top-0 right-0 w-48 h-48 bg-accent/5 rounded-full blur-3xl -mr-24 -mt-24 group-hover:bg-accent/10 transition-all duration-700" />
                <div className="relative z-10">
                  <div className="flex items-center gap-4 mb-8">
                    <div className="p-4 bg-accent/10 text-accent rounded-sm border border-accent/20 group-hover:scale-105 transition-transform">
                      <ImageIcon size={24} />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-foreground">{t('socialPresence')}</h3>
                      <p className="text-xs text-muted-foreground font-semibold">{t('digitalAuthority')}</p>
                    </div>
                  </div>
                  <p className="text-sm text-muted-foreground font-semibold leading-relaxed mb-8 opacity-90">
                    {t('digitalAuthorityDesc')}
                  </p>
                  <button 
                    onClick={() => {
                        setActiveTab('posts');
                        setShowProfessionalPanel(false);
                        setTimeout(() => setShowCreatePost(true), 500);
                    }}
                    className="w-full py-4.5 bg-surface hover:bg-surface-2 text-foreground font-semibold rounded-sm text-sm transition-all active:scale-95 border border-border"
                  >
                    {t('managePosts')}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
        <div className="max-w-5xl mx-auto px-1 sm:px-4 lg:px-8 pt-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pb-20">

            {/* Main profile column */}
            <main className="lg:col-span-8 min-w-0">
              {/* The platform keeps its cover, while the information below follows
                  the compact hierarchy users expect from an Instagram profile. */}
              {/* Mobile: the cover is full-bleed. `-mx-1 -mt-4` cancel the wrapper's
                  own `px-1 pt-4` (and the 0.25rem `platform-mobile-card-gutter`
                  override, which resolves to the same 4px), so it reaches both screen
                  edges and its top edge meets the fixed 32px navbar with no seam —
                  hence `border-b` rather than `border-y` under sm. From sm up the
                  card keeps its full border and radius.
                  `h-32 md:h-48` is the group banner's height (ChatGroupPage), so every
                  cover on the platform is the same size. */}
              <section className="relative -mx-1 -mt-4 h-32 border-b sm:mx-0 sm:mt-0 sm:rounded-sm sm:border md:h-48 overflow-hidden bg-surface-2 border-border">
                {profile.cover ? (
                  <img
                    src={profile.cover}
                    alt={t('coverAlt')}
                    className="h-full w-full object-cover"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="h-full w-full bg-surface-2" />
                )}
                <div className="absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-black/20" />
                {/* The round back button that used to sit at the cover's top-left was
                    removed at the owner's request, same as on ProfilePage — on mobile
                    the fixed navbar already carries a back arrow for internal routes. */}
                {isOwner && (
                  <button
                    onClick={handleEdit}
                    title={t('editProfile') || 'Editar Perfil'}
                    aria-label={t('editProfile') || 'Editar Perfil'}
                    className="absolute right-3 top-3 z-20 hidden h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-black/55 text-white backdrop-blur-md transition-colors hover:bg-black/75 md:flex"
                  >
                    <Edit3 size={19} />
                  </button>
                )}
              </section>

              <section className="border-b border-border bg-background px-4 pb-0 sm:px-6">
                <div className="flex items-end gap-4 sm:gap-6">
                  <div className="relative -mt-10 shrink-0 sm:-mt-12">
                    <div className="h-24 w-24 overflow-hidden rounded-full border-4 border-background bg-surface-2 sm:h-28 sm:w-28">
                      <Avatar src={profile.avatar} className="h-full w-full object-cover" />
                    </div>
                    {profile.isVerified && (
                      <span className="absolute bottom-1 right-1 flex h-6 w-6 items-center justify-center rounded-full border-2 border-background bg-accent text-accent-foreground">
                        <Check size={14} strokeWidth={3} />
                      </span>
                    )}
                  </div>

                  <div className="grid min-w-0 flex-1 grid-cols-4 gap-x-1 pb-2 text-center sm:gap-x-2 sm:pb-6">
                    <button onClick={() => setActiveTab('posts')} className="min-w-0 px-1 py-2 transition-opacity hover:opacity-75">
                      <span className="block text-base font-bold text-foreground">{posts.length}</span>
                      <span className="block truncate text-[11px] text-muted-foreground sm:text-xs">{t('profilePostsMetric') || 'Posts'}</span>
                    </button>
                    <div className="min-w-0 px-1 py-2">
                      <span className="block text-base font-bold text-foreground">{followerCount ?? '—'}</span>
                      <span className="block truncate text-[11px] text-muted-foreground sm:text-xs">{t('followers')}</span>
                    </div>
                    <button onClick={() => setActiveTab('services')} className="min-w-0 px-1 py-2 transition-opacity hover:opacity-75">
                      <span className="block text-base font-bold text-foreground">{profile.services?.length || 0}</span>
                      <span className="block truncate text-[11px] text-muted-foreground sm:text-xs">{t('services')}</span>
                    </button>
                    <button onClick={() => setActiveTab('reviews')} className="min-w-0 px-1 py-2 transition-opacity hover:opacity-75">
                      <span className="block text-base font-bold text-foreground">{averageRating}</span>
                      <span className="block truncate text-[11px] text-muted-foreground sm:text-xs">{t('reviewsLabel')}</span>
                    </button>
                  </div>
                </div>

                <div className="pt-3">
                  <div className="flex min-w-0 items-center gap-2">
                    <h1 className="truncate text-lg font-bold leading-none text-foreground sm:text-xl">{profile.name}</h1>
                  </div>
                  <p className="-mt-4 text-sm font-medium leading-none text-muted-foreground">
                    {translateValue(profile.categories[0]) || t('specialist')}
                  </p>
                  {profile.bio && (
                    <p className="mt-0 max-w-2xl whitespace-pre-line text-sm font-normal leading-5 text-foreground">
                      {profile.bio}
                    </p>
                  )}
                  {profile.location && (
                    <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                      <MapPin size={13} className="text-accent" />
                      {profile.location}
                    </p>
                  )}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-2.5">
                  {!isOwner ? (
                    <>
                      {/* Icon-only on mobile — "just the symbol", the same fixed h-9 w-10
                          shape as the Share/Message icon buttons rather than a flex-1 pill,
                          so it takes no more room than any other icon button and never
                          crowds Acompanhar/Share off the row. Text + normal pill shape
                          return from sm up. */}
                      <button
                        onClick={() => handleBookClick()}
                        aria-label={t('bookNow')}
                        className="flex h-9 w-10 shrink-0 items-center justify-center rounded-sm bg-cta text-cta-foreground transition-colors hover:bg-cta-hover sm:h-auto sm:w-auto sm:min-w-[132px] sm:flex-none sm:gap-1.5 sm:px-4 sm:py-2 sm:text-xs sm:font-black"
                      >
                        <Calendar size={17} className="shrink-0 sm:hidden" />
                        <span className="hidden sm:inline">{t('bookNow')}</span>
                      </button>
                      <FollowBusinessButton businessId={profile.id} showCount={false} onCountChange={setFollowerCount} className="min-w-0 flex-1 sm:flex-none" />
                      {/* True mobile already has a Send icon for this in the page header
                          (Navigation.tsx, viewedSpecialistId branch) — this stays only for
                          the md-lg gap where that header icon is hidden, same fix as
                          ProfilePage's own Mensagem button. */}
                      <button
                        onClick={() => setShowContactModal(true)}
                        aria-label={t('message')}
                        className="hidden h-9 w-10 items-center justify-center rounded-sm border border-border bg-surface-2 text-foreground transition-colors hover:bg-border md:flex lg:hidden"
                      >
                        <MessageSquare size={17} />
                      </button>
                    </>
                  ) : (
                    <>
                      <button
                        onClick={() => setShowProfessionalPanel(true)}
                        className="min-w-[150px] flex-1 rounded-sm bg-cta px-4 py-2 text-xs font-black text-cta-foreground transition-colors hover:bg-cta-hover sm:flex-none"
                      >
                        {t('professionalPanelLower')}
                      </button>

                      <FollowBusinessButton businessId={profile.id} isOwner showCount={false} onCountChange={setFollowerCount} />
                    </>
                  )}
                  <button
                    onClick={() => setActiveSharePostId(activeSharePostId === 'profile' ? null : 'profile')}
                    aria-label={t('share')}
                    className="relative flex h-9 w-10 items-center justify-center rounded-sm border border-border bg-surface-2 text-foreground transition-colors hover:bg-border"
                  >
                    <Share2 size={17} />
                    <AnimatePresence>
                      {activeSharePostId === 'profile' && (
                        <ShareMenu url={window.location.href} title={profile.name} onClose={() => setActiveSharePostId(null)} />
                      )}
                    </AnimatePresence>
                  </button>
                </div>

                <nav aria-label={t('profileNavigation') || 'Conteúdo do especialista'} className="mt-5 border-t border-border">
                  <div className="flex items-center overflow-x-auto scrollbar-hide">
                    {(['posts', 'shorts', 'services', ...((interactiveMenu || activeTab === 'menu') ? ['menu'] : []), 'reviews', ...(isOwner ? ['appointments'] : [])] as const).map((tab) => (
                      <button
                        key={tab}
                        onClick={() => setActiveTab(tab as any)}
                        className={cn(
                          "relative flex min-w-[64px] flex-1 shrink-0 items-center justify-center gap-1.5 px-2 py-3 text-xs font-semibold transition-colors sm:gap-2",
                          activeTab === tab ? "text-foreground" : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {tab === 'posts' && <Grid size={16} />}
                        {tab === 'shorts' && <Clapperboard size={16} />}
                        {tab === 'services' && <Briefcase size={16} />}
                        {tab === 'menu' && <FileText size={16} />}
                        {tab === 'reviews' && <Star size={16} />}
                        {tab === 'appointments' && <Calendar size={16} />}
                        <span className="hidden sm:inline">{tab === 'reviews' ? t('reviewsLabel') : t(tab)}</span>
                        {tab === 'appointments' && (businessNotifications.some(n => !n.is_read) || bookings.some(b => b.status === 'pending')) && (
                          <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-accent" />
                        )}
                        {activeTab === tab && <span className="absolute inset-x-0 bottom-0 h-0.5 bg-accent" />}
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
                  <div className="w-full">
                    {isOwner && !showCreatePost && (
                      <div className="border-b border-border px-3 py-3 sm:px-0">
                        <button
                          onClick={() => setShowCreatePost(true)}
                          className="flex w-full items-center justify-center gap-2 rounded-sm border border-border bg-surface px-4 py-2.5 text-sm font-bold text-foreground transition-colors hover:bg-surface-2"
                        >
                          <PlusCircle size={16} className="text-accent" />
                          {t('createPost') || 'Criar Publicação'}
                        </button>
                      </div>
                    )}
                    {loadingPosts ? (
                      <div className="grid grid-cols-3 gap-[2px] bg-background sm:gap-1">
                        {Array.from({ length: 9 }).map((_, index) => (
                          <div key={index} className="aspect-square animate-pulse bg-surface-2" />
                        ))}
                      </div>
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
                  </div>
                )}
            {activeTab === 'shorts' && (
              <div className="mx-auto flex w-full max-w-2xl justify-center">
                <BusinessShortsTab businessPageId={profile.id} isOwner={isOwner} />
              </div>
            )}

            {activeTab === 'services' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {profile.services.map((service) => (
                  <div key={service.id} className="p-6 bg-surface border border-border rounded-sm flex flex-col justify-between hover:border-[#444546] transition-all group">
                    <div className="mb-4">
                      <h4 className="text-sm font-semibold mb-2 text-foreground group-hover:text-accent transition-colors">{service.title}</h4>
                      <p className="text-sm text-foreground line-clamp-2 mb-4 font-medium">"{service.description}"</p>
                      <div className="flex flex-wrap gap-2">
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground/50 bg-surface-2 px-2 py-1 rounded-sm">
                          <Clock size={12} /> {service.duration}
                        </div>
                        <div className="flex items-center gap-1.5 text-sm font-semibold text-accent bg-accent/10 px-2 py-1 rounded-sm">
                          <DollarSign size={12} /> {service.price} {service.currency || 'USD'}
                        </div>
                      </div>
                    </div>
                    {isOwner ? (
                      <button 
                        onClick={() => handleDeleteService(service.id)}
                        className="w-full py-2 bg-surface-2 text-muted-foreground border border-border rounded-sm hover:text-foreground transition-all text-sm font-semibold"
                      >
                        {t('deleteService')}
                      </button>
                    ) : (
                      <button 
                        onClick={() => handleBookClick(service.id)}
                        className="w-full py-3 bg-cta text-cta-foreground font-bold rounded-sm hover:bg-cta-hover transition-all flex items-center justify-center gap-2 text-sm tracking-[0.2em] active:scale-95 border border-cta"
                      >
                        <Calendar size={14} className="shrink-0" />
                        <span className="hidden md:inline">{t('bookNow')}</span>
                      </button>
                    )}
                  </div>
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
                    navigate(`/messages?id=${userId}&type=user&businessId=${profile.id}`);
                  }}
                />
              </div>
            )}
              {activeTab === 'menu' && !interactiveMenu && (
              <div id="empty-menu-message" className="py-20 text-center px-4 bg-surface rounded-sm border border-border animate-in fade-in slide-in-from-bottom-4 duration-500">
                <AlertCircle className="text-accent mx-auto mb-6" size={40} />
                <h3 className="text-xl font-semibold text-foreground mb-2">{t('noMenuAvailable')}</h3>
                <p className="text-muted-foreground max-w-md mx-auto font-medium">"{t('noMenuContactInfo')}"</p>
                <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
                  <button 
                    onClick={() => setActiveTab('services')}
                    className="px-6 py-2 bg-surface-2 text-foreground font-semibold rounded-sm hover:bg-border transition-all text-sm border border-border"
                  >
                    {t('viewServices')}
                  </button>
                  <button 
                    onClick={() => setShowContactModal(true)}
                    className="px-6 py-2 bg-cta text-cta-foreground font-semibold rounded-sm hover:opacity-90 transition-all text-sm"
                  >
                    {t('contact')}
                  </button>
                </div>
              </div>
            )}

            {activeTab === 'appointments' && isOwner && (
              <div className="space-y-8">
                {/* Bookings Section */}
                <div className="space-y-4">
                  <div className="flex items-center justify-between px-2">
                    <h3 className="font-semibold text-foreground text-sm flex items-center gap-2">
                      <Calendar size={16} className="text-accent" />
                      {t('appointments')}
                    </h3>
                  </div>

                  {bookings.filter(b => b.status === 'pending').length > 0 && (
                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-accent tracking-[0.2em] ml-1 mb-2">{t('pendingRequests')}</p>
                      {bookings.filter(b => b.status === 'pending').map((booking) => (
                        <div key={booking.id} className="bg-surface border border-border rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full overflow-hidden bg-surface-2 border border-border">
                              <Avatar src={booking.user?.avatar_url} className="w-full h-full" />
                            </div>
                            <div className="text-left font-medium">
                              <p className="text-sm font-semibold text-foreground tracking-tight">{booking.user?.full_name}</p>
                              <p className="text-sm text-muted-foreground">{booking.service?.title} • {booking.booking_date} {booking.booking_time}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button 
                              onClick={() => navigate(`/messages?type=user&id=${booking.user_id}&businessId=${profile.id}`)}
                              className="p-2 text-muted-foreground hover:text-foreground transition-colors"
                              title={t('message')}
                            >
                              <MessageSquare size={16} />
                            </button>
                            <button 
                              onClick={() => updateBookingStatus(booking.id, 'approved')}
                              className="bg-cta text-cta-foreground px-4 py-2 rounded-sm text-sm font-bold hover:bg-cta-hover transition-all flex items-center gap-1.5 active:scale-95 border border-cta"
                            >
                              <Check size={14} /> {t('approve')}
                            </button>
                            <button 
                              onClick={() => updateBookingStatus(booking.id, 'rejected')}
                              className="bg-surface-2 text-muted-foreground px-4 py-2 rounded-sm text-sm font-semibold hover:bg-background hover:text-foreground transition-all flex items-center gap-1.5 active:scale-95"
                            >
                              <X size={14} /> {t('reject')}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {bookings.filter(b => b.status === 'approved').length > 0 && (
                    <div className="space-y-3">
                      <p className="text-sm font-semibold text-accent tracking-[0.2em] ml-1 mb-2">{t('confirmedAppointments')}</p>
                      {bookings.filter(b => b.status === 'approved').reverse().slice(0, 10).map((booking) => (
                        <div key={booking.id} className="bg-surface border border-border rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 group">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full overflow-hidden bg-surface-2 border border-border">
                              <Avatar src={booking.user?.avatar_url} className="w-full h-full" />
                            </div>
                            <div className="text-left font-medium">
                              <p className="text-sm font-semibold text-foreground tracking-tight">{booking.user?.full_name}</p>
                              <div className="flex items-center gap-2 text-sm text-muted-foreground">
                                <span>{booking.service?.title}</span>
                                <span className="w-1 h-1 bg-border rounded-full" />
                                <span>{booking.booking_date} {booking.booking_time}</span>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button 
                              onClick={() => navigate(`/messages?type=user&id=${booking.user_id}&businessId=${profile.id}`)}
                              className="p-2 text-muted-foreground hover:text-foreground transition-colors"
                              title={t('message')}
                            >
                              <MessageSquare size={16} />
                            </button>
                            <span className="flex items-center gap-1.5 text-xs font-semibold text-accent bg-accent/10 px-2.5 py-1 rounded-sm border border-accent/20">
                              <CheckCircle2 size={12} /> {t('confirmed')}
                            </span>
                            <button 
                              onClick={() => updateBookingStatus(booking.id, 'cancelled')}
                              className="p-2 text-muted-foreground hover:text-accent transition-colors opacity-0 group-hover:opacity-100"
                              title={t('cancel')}
                            >
                              <X size={16} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}

                  {bookings.length === 0 && (
                    <div className="bg-surface border border-border rounded-sm p-12 text-center text-muted-foreground text-sm font-medium font-semibold text-sm">
                      <Calendar size={32} className="mx-auto mb-4 opacity-20" />
                      {t('noBookingsYet')}
                    </div>
                  )}
                </div>

                {/* Notifications Section */}
                <div className="space-y-4 pt-8 border-t border-border">
                  <h3 className="font-semibold text-foreground text-sm flex items-center gap-2 px-2">
                    <Bell size={16} className="text-accent" />
                    {t('notifications')}
                  </h3>
                  
                  <div className="space-y-3">
                    {loadingNotifications ? (
                      <div className="flex justify-center p-12">
                        <Loader2 className="animate-spin text-accent" size={24} />
                      </div>
                    ) : businessNotifications.length === 0 ? (
                      <div className="bg-surface border border-border rounded-sm p-12 text-center text-muted-foreground text-sm font-medium font-semibold text-sm">
                        <Bell size={32} className="mx-auto mb-4 opacity-20" />
                        {t('noNotifications')}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {businessNotifications.map((notification) => (
                          <div key={notification.id} className="bg-surface border border-border rounded-sm p-4 flex items-start justify-between gap-4 group">
                            <div className="flex-1 text-left font-medium">
                              <div className="flex items-center gap-2 mb-1">
                                {!notification.is_read && <div className="w-1.5 h-1.5 bg-accent rounded-full" />}
                                <h4 className="font-semibold text-foreground text-sm tracking-tight">{notification.title}</h4>
                              </div>
                              <p className="text-xs text-foreground leading-relaxed">"{notification.content || notification.message}"</p>
                            </div>
                            <button 
                              onClick={() => deleteNotification(notification.id)}
                              className="p-1 text-muted-foreground hover:text-accent opacity-0 group-hover:opacity-100 transition-all"
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'reviews' && (
              <div className="space-y-6">
                <div className="bg-surface border border-border rounded-sm p-8 text-center flex flex-col items-center">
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
                      className="px-8 py-3 bg-cta text-cta-foreground font-bold rounded-sm hover:bg-cta-hover transition-all flex items-center gap-2 active:scale-95 text-sm"
                    >
                      <Star size={18} /> {t('evaluate')}
                    </button>
                  )}
                </div>

                <div className="space-y-4">
                  {reviews.map((review) => (
                    <div key={review.id} className="bg-surface border border-border rounded-sm p-6 hover:border-[#444546] transition-colors">
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full overflow-hidden bg-surface-2 border border-border">
                            <Avatar src={review.user?.avatar_url} className="w-full h-full" />
                          </div>
                          <div className="text-left font-medium">
                            <p className="text-sm font-semibold text-foreground tracking-tight">{review.user?.full_name || t('user')}</p>
                            <p className="text-sm text-muted-foreground font-semibold">{new Date(review.created_at).toLocaleDateString()}</p>
                          </div>
                        </div>
                        <div className="flex gap-0.5">
                          {[1, 2, 3, 4, 5].map((i) => (
                            <Star key={i} size={14} className={i <= review.rating ? "fill-accent text-accent" : "text-border"} />
                          ))}
                        </div>
                      </div>
                      <p className="text-sm text-foreground leading-relaxed text-left font-medium">"{review.comment}"</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
              </motion.div>
            </AnimatePresence>
          </div> {/* mt-6 */}
        </main> {/* Main profile column */}

        {/* Right Column: Sidebar Details & Suggestions (4 cols) */}
        <aside className="hidden lg:col-span-4 lg:block lg:self-start lg:sticky lg:top-4 space-y-4">
          {/* Intro/About Card */}
          <div className="bg-surface border border-border rounded-sm p-6">
            <div className="mb-4 flex items-center justify-between gap-3">
              <h3 className="text-sm font-semibold text-foreground">{t('intro') || t('about') || 'Sobre'}</h3>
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
                  onClick={() => setShowProfessionalPanel(true)}
                  className={cn(
                    "w-full py-4 font-semibold rounded-sm transition-all flex items-center justify-center gap-2 text-sm active:scale-95 border",
                    isDeactivated 
                      ? "bg-surface-2 text-muted-foreground border-border cursor-not-allowed" 
                      : "bg-cta text-cta-foreground border-cta hover:opacity-90"
                  )}
                >
                  <LayoutDashboard size={14} /> Painel profissional
                  {isDeactivated && <Shield size={12} className="ml-1 opacity-50" />}
                </button>
              </div>
            )}
          </div>

          {/* 1. Sugestão de Especialistas */}
          <div className="bg-surface border border-border rounded-sm p-5">
            <div className="flex items-center gap-2 mb-4 border-b border-border pb-3">
              <User size={16} className="text-accent" />
              <h3 className="text-xs font-semibold text-foreground">{t('suggestedSpecialists')}</h3>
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
                  <div key={spec.id} className="flex items-center justify-between gap-3 bg-surface-2/30 p-2.5 rounded-sm border border-border/50 hover:border-accent/30 transition-all">
                    <Link to={`/specialists/${spec.id}`} className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 border border-border bg-surface-2">
                        <Avatar src={spec.logo_url || spec.avatar} className="w-full h-full" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-sm font-semibold text-foreground truncate tracking-tight flex items-center gap-1.5">
                          {spec.business_name || spec.name}
                          {spec.is_verified && <CheckCircle size={10} className="text-accent fill-current" />}
                        </h4>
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
          <div className="bg-surface border border-border rounded-sm p-5">
            <div className="flex items-center gap-2 mb-4 border-b border-border pb-3">
              <Briefcase size={16} className="text-accent" />
              <h3 className="text-xs font-semibold text-foreground">{t('suggestedServices')}</h3>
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
                  <div key={idx} className="bg-surface-2/30 p-3 rounded-sm border border-border/50 hover:border-accent/30 transition-all flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="text-xs font-semibold text-accent bg-accent/10 px-1.5 py-0.5 rounded-sm">Recomendado</span>
                        <span className="text-xs font-semibold text-muted-foreground">{service.duration}</span>
                      </div>
                      <h4 className="text-sm font-semibold text-foreground tracking-tight line-clamp-1">{service.title}</h4>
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
                        className="px-2.5 py-1 bg-surface-2 hover:bg-border text-foreground border border-border transition-all rounded-sm font-semibold text-xs"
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
          <div className="bg-surface border border-border rounded-sm p-5">
            <div className="flex items-center gap-2 mb-4 border-b border-border pb-3">
              <Globe size={16} className="text-accent" />
              <h3 className="text-xs font-semibold text-foreground">{t('relatedCommunities')}</h3>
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
                  <div key={group.id} className="flex items-center justify-between gap-3 bg-surface-2/30 p-2.5 rounded-sm border border-border/50 hover:border-accent/30 transition-all">
                    <Link to={`/groups?id=${group.id}`} className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-sm bg-accent/10 text-accent border border-accent/20 flex items-center justify-center shrink-0">
                        <Globe size={14} />
                      </div>
                      <span className="text-sm font-semibold text-foreground truncate">{group.name}</span>
                    </Link>
                    <button 
                      onClick={() => navigate(`/community-groups?id=${group.id}`)}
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
  </>
  )}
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
              className="relative w-full max-w-lg bg-surface border border-border rounded-sm overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-6 border-b border-border flex items-center justify-between shrink-0">
                <h3 className="text-sm font-semibold text-foreground">{t('createService')}</h3>
                <button onClick={() => setShowCreateService(false)} className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground">
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-6 overflow-y-auto scrollbar-hide">
                <div>
                  <label className="text-sm font-semibold text-muted-foreground mb-2 block">{t('serviceName')}</label>
                  <input 
                    type="text" 
                    value={newService.name}
                    onChange={(e) => setNewService({ ...newService, name: e.target.value })}
                    className="w-full bg-surface-2 border border-border rounded-sm p-3 text-sm outline-none focus:border-accent/50 transition-all text-foreground"
                    placeholder={t('serviceNamePlaceholder')}
                  />
                </div>
                <div>
                  <label className="text-sm font-semibold text-muted-foreground mb-2 block">{t('description')}</label>
                  <textarea 
                    value={newService.description}
                    onChange={(e) => setNewService({ ...newService, description: e.target.value })}
                    rows={3}
                    className="w-full bg-surface-2 border border-border rounded-sm p-3 text-sm outline-none focus:border-accent/50 transition-all resize-none text-foreground"
                    placeholder={t('serviceDescriptionPlaceholder')}
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground mb-2 block">{t('price')}</label>
                    <div className="flex gap-2">
                      <select 
                        value={newService.currency}
                        onChange={(e) => setNewService({ ...newService, currency: e.target.value })}
                        className="bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-all text-foreground"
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
                        className="flex-1 bg-surface-2 border border-border rounded-sm p-3 text-sm outline-none focus:border-accent/50 transition-all text-foreground"
                        placeholder="0.00"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-sm font-semibold text-muted-foreground mb-2 block">{t('duration')}</label>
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
                        className="bg-surface-2 border border-border rounded-sm p-3 text-xs outline-none focus:border-accent/50 transition-all text-foreground"
                      >
                        <option value="minutes">{t('minutes')}</option>
                        <option value="hours">{t('hours')}</option>
                        <option value="days">{t('days')}</option>
                        <option value="months">{t('months')}</option>
                      </select>
                      <select 
                        value={newService.durationValue}
                        onChange={(e) => setNewService({ ...newService, durationValue: e.target.value })}
                        className="flex-1 bg-surface-2 border border-border rounded-sm p-3 text-sm outline-none focus:border-accent/50 transition-all text-foreground"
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
                  </div>
                </div>

                <div>
                  <label className="text-sm font-semibold text-muted-foreground mb-2 block">{t('availableDays')}</label>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => (
                      <label key={day} className="flex items-center gap-2 p-2 bg-surface-2 border border-border rounded-sm cursor-pointer hover:border-accent/50 transition-colors">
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
                </div>

                <div>
                  <label className="text-sm font-semibold text-muted-foreground mb-2 block">{t('availableHours')}</label>
                  <div className="grid grid-cols-4 md:grid-cols-6 gap-2 max-h-40 overflow-y-auto pr-2 scrollbar-hide">
                    {Array.from({ length: 24 }).map((_, i) => {
                      const hour = `${i.toString().padStart(2, '0')}:00`;
                      return (
                        <label key={hour} className="flex items-center gap-2 p-2 bg-surface-2 border border-border rounded-sm cursor-pointer hover:border-accent/50 transition-colors">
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
                </div>
              </div>
              <div className="p-6 bg-surface-2 flex items-center justify-end gap-3 border-t border-border">
                <button 
                  onClick={() => setShowCreateService(false)}
                  className="px-6 py-2.5 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
                >
                  {t('cancel')}
                </button>
                <button 
                  onClick={handleCreateService}
                  disabled={isSubmitting || !newService.name || !newService.price}
                  className="px-8 py-2.5 bg-cta text-cta-foreground font-bold rounded-sm hover:bg-cta-hover transition-colors flex items-center gap-2 disabled:opacity-50 text-sm"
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
            className="bg-surface border-0 sm:border border-border sm:rounded-sm w-full max-w-3xl flex flex-col h-full sm:h-auto sm:max-h-[92vh] overflow-hidden"
          >
            {/* Sticky header: title row, then the single formatting toolbar. On a
                phone they stack so neither gets squeezed. */}
            <div className="shrink-0 px-4 sm:px-6 pt-4 sm:pt-6 pb-3 border-b border-border">
              <div className="flex items-center justify-between gap-3 mb-3">
                <h3 className="text-base font-semibold text-foreground truncate">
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
                <div className="flex-1 min-w-0 space-y-3">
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

                  {/* One footer bar: post type on the left, its one contextual
                      control in the middle, publish on the right. */}
                  <div className="mt-4 pt-4 border-t border-border flex flex-wrap items-center gap-3">
                    <div className="flex items-center gap-1 p-0.5 bg-surface-2 border border-border rounded-sm">
                      <button
                        onClick={() => setPostType('image')}
                        className={cn(
                          "px-3 py-1.5 rounded-sm flex items-center gap-2 text-sm font-semibold transition-all",
                          postType === 'image' ? "bg-cta text-cta-foreground" : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <ImageIcon size={16} />
                        {t('photo')}
                      </button>
                      <button
                        onClick={() => setPostType('video')}
                        className={cn(
                          "px-3 py-1.5 rounded-sm flex items-center gap-2 text-sm font-semibold transition-all",
                          postType === 'video' ? "bg-cta text-cta-foreground" : "text-muted-foreground hover:text-foreground"
                        )}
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
                        value={newVideoUrl}
                        onChange={(e) => setNewVideoUrl(e.target.value)}
                        className="w-full sm:flex-1 sm:w-auto min-w-0 bg-surface border border-border rounded-sm px-4 py-2 text-sm text-foreground focus:border-accent outline-none transition-all"
                      />
                    )}

                    <button
                      onClick={handleCreatePost}
                      disabled={isSubmitting || (postType === 'image' && !newPostContent.trim() && !hasSlideContent) || (postType === 'video' && !newVideoUrl.trim())}
                      className="w-full sm:w-auto sm:ml-auto px-6 py-2.5 sm:py-2 bg-cta text-cta-foreground border border-cta font-semibold rounded-sm hover:opacity-90 transition-all flex items-center justify-center gap-2 disabled:opacity-50 active:scale-95 text-sm"
                    >
                      {isSubmitting ? t('posting') : t('publishPost')}
                      <Send size={16} />
                    </button>
                  </div>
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
              className="relative w-full max-w-lg bg-surface border border-border rounded-sm overflow-hidden"
            >
              <div className="p-6 border-b border-border flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">
                  {contactRecipient ? `${t('contact')} ${contactRecipient.name}` : `${t('contact')} ${profile.name}`}
                </h3>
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
                  className="w-full bg-surface-2 border border-border focus:border-accent/50 text-sm resize-none h-32 rounded-sm px-4 py-3 placeholder:text-muted-foreground outline-none transition-all text-foreground"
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
                    className="px-8 py-2.5 bg-cta text-cta-foreground font-bold rounded-sm text-sm hover:bg-cta-hover transition-colors flex items-center gap-2 disabled:opacity-50"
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
              className="relative w-full max-w-lg bg-surface border border-border rounded-sm overflow-hidden"
            >
              <div className="p-6 border-b border-border flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">{t('evaluate')} {profile.name}</h3>
                <button onClick={() => setShowReviewModal(false)} className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground">
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-6">
                <div className="flex flex-col items-center gap-4">
                  <label className="text-sm font-semibold text-muted-foreground">{t('yourRating')}</label>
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
                </div>
                
                <div>
                  <label className="text-sm font-semibold text-muted-foreground mb-2 block">{t('yourComment')}</label>
                  <textarea 
                    placeholder={t('reviewPlaceholder')}
                    className="w-full bg-surface-2 border border-border focus:border-accent/50 text-sm resize-none h-32 rounded-sm px-4 py-3 placeholder:text-muted-foreground outline-none transition-all text-foreground"
                    value={newReview.comment}
                    onChange={(e) => setNewReview({ ...newReview, comment: e.target.value })}
                  />
                </div>
                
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
                    className="px-8 py-2.5 bg-cta text-cta-foreground font-bold rounded-sm text-sm hover:bg-cta-hover transition-colors flex items-center gap-2 disabled:opacity-50"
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
              className="bg-surface border border-border rounded-sm w-full max-w-4xl max-h-[90vh] overflow-y-auto scrollbar-hide"
            >
              <div className="p-6 border-b border-border flex items-center justify-between sticky top-0 bg-surface z-10">
                <h2 className="text-sm font-semibold text-foreground">{t('editBusinessProfile')}</h2>
                <button onClick={() => setIsEditing(false)} className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground">
                  <X size={20} />
                </button>
              </div>
              
              <div className="p-8 space-y-8">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-muted-foreground ml-1">{t('businessNameLabel')}</label>
                      <input 
                        type="text"
                        className="w-full px-4 py-3 bg-surface-2 border border-border rounded-sm focus:outline-none focus:border-accent/50 transition-colors text-sm text-foreground"
                        value={editForm.business_name}
                        onChange={(e) => setEditForm({ ...editForm, business_name: e.target.value })}
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-muted-foreground ml-1">{t('continent')}</label>
                        <div className="relative">
                          <Globe className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                          <select 
                            value={editForm.continent_id}
                            onChange={handleContinentChange}
                            className="w-full pl-12 pr-4 py-3 bg-surface-2 border border-border rounded-sm focus:outline-none focus:border-accent/50 transition-colors text-sm appearance-none text-foreground"
                          >
                            <option value="">{t('selectContinent')}</option>
                            {continents.map(c => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-muted-foreground ml-1">{t('country')}</label>
                        <div className="relative">
                          <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                          <select 
                            value={editForm.country_id}
                            onChange={handleCountryChange}
                            className="w-full pl-12 pr-4 py-3 bg-surface-2 border border-border rounded-sm focus:outline-none focus:border-accent/50 transition-colors text-sm appearance-none disabled:opacity-50 text-foreground"
                            disabled={!editForm.continent_id || loadingLocations}
                          >
                            <option value="">{t('selectCountry')}</option>
                            {countries.map(c => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-muted-foreground ml-1">{t('businessAddressLabel')}</label>
                      <div className="relative">
                        <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                        <input 
                          type="text"
                          className="w-full pl-12 pr-4 py-3 bg-surface-2 border border-border rounded-sm focus:outline-none focus:border-accent/50 transition-colors text-sm text-foreground"
                          value={editForm.address}
                          onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-muted-foreground ml-1">{t('email')}</label>
                        <div className="relative">
                          <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                          <input 
                            type="email"
                            className="w-full pl-12 pr-4 py-3 bg-surface-2 border border-border rounded-sm focus:outline-none focus:border-accent/50 transition-colors text-sm text-foreground"
                            value={editForm.email}
                            onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                          />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-muted-foreground ml-1">{t('phone')}</label>
                        <div className="relative">
                          <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground" size={18} />
                          <input 
                            type="tel"
                            className="w-full pl-12 pr-4 py-3 bg-surface-2 border border-border rounded-sm focus:outline-none focus:border-accent/50 transition-colors text-sm text-foreground"
                            value={editForm.phone}
                            onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-6">
                    <ImageUpload 
                      label={t('businessLogoLabel')}
                      bucket="business_profile_images"
                      isCircular={true}
                      onUpload={(url) => setEditForm({ ...editForm, logo_url: url })}
                    />
                    
                    <ImageUpload 
                      label={t('businessCoverLabel')}
                      bucket="business_profile_images"
                      onUpload={(url) => setEditForm({ ...editForm, cover_url: url })}
                    />

                    <div className="space-y-2">
                      <label className="text-sm font-semibold text-muted-foreground ml-1">{t('bio')}</label>
                      <textarea 
                        className="w-full px-4 py-3 bg-surface-2 border border-border rounded-sm focus:outline-none focus:border-accent/50 transition-colors text-sm h-32 resize-none text-foreground"
                        value={editForm.bio}
                        onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-6 border-t border-border">
                  <button 
                    onClick={() => setIsEditing(false)}
                    className="px-6 py-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
                  >
                    {t('cancel')}
                  </button>
                  <button 
                    onClick={() => setShowEditConfirmation(true)}
                    className="px-8 py-2.5 bg-cta text-cta-foreground font-semibold rounded-sm text-sm hover:opacity-90 transition-colors"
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
              className="bg-surface border border-border rounded-sm w-full max-w-md p-8 text-center"
            >
              <AlertCircle className="text-accent mx-auto mb-6" size={40} />
              <h2 className="text-xl font-semibold mb-4 text-foreground">{t('editConfirmationTitle')}</h2>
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
                  className="w-full py-4 bg-surface-2 text-foreground font-semibold rounded-sm hover:bg-border transition-all text-sm border border-border"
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

      {/* Sponsored ad composer — the same component the admin dashboard uses, in the mode
          that submits for approval instead of publishing live. */}
      <AnimatePresence>
        {showAdComposer && (
          <AdComposerModal
            mode="business"
            businessPageId={profile.id}
            onClose={() => setShowAdComposer(false)}
            onCreated={fetchMyAds}
          />
        )}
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
              className="relative z-10 flex max-h-[96vh] w-full max-w-2xl flex-col overflow-hidden bg-background sm:rounded-sm sm:border sm:border-border"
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
              <div className="overflow-y-auto">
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
              className="relative w-full max-w-md bg-surface border border-border rounded-sm p-8 text-center z-10"
              onClick={(e) => e.stopPropagation()}
            >
              <AlertTriangle className="text-accent mx-auto mb-6" size={40} />
              <h3 className="text-sm font-semibold text-foreground mb-3">
                {t('activationRejected')}
              </h3>
              <p className="text-muted-foreground text-sm font-semibold leading-relaxed mb-8 px-4">
                {t('activationRejectedDesc')}
              </p>
              <div className="flex flex-col gap-3">
                <button 
                  onClick={() => {
                    setShowRejectedModal(false);
                    navigate('/messages');
                  }}
                  className="w-full py-3 bg-cta text-cta-foreground font-semibold text-sm rounded-sm hover:bg-cta transition-all flex items-center justify-center gap-2 active:scale-95"
                >
                  <MessageSquare size={16} />
                  {t('contactSupport')}
                </button>
                <button 
                  onClick={() => setShowRejectedModal(false)}
                  className="w-full py-3 bg-surface-2 text-muted-foreground font-semibold text-sm rounded-sm hover:bg-border hover:text-foreground transition-all active:scale-95 border border-border"
                >
                  {t('close')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
