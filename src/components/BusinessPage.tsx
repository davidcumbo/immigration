import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { MapPin, ArrowLeft, Briefcase, Star, CheckCircle2, MessageSquare, Calendar, MoreHorizontal, Grid, FileText, StarHalf, X, Clock, DollarSign, Check, PlusCircle, Send, Image as ImageIcon, Loader2, User, Trash2, Shield, Mail, Phone, Bookmark, Share2, Bell, CheckCircle, AlertCircle, AlertTriangle, Edit3, Globe, Zap, Package, Copy, Video, Search, LayoutDashboard, Settings as LucideSettings, Plus } from 'lucide-react';
import { Avatar } from './Avatar';
import { motion, AnimatePresence } from 'motion/react';
import { cn, getYouTubeEmbedUrl, extractYouTubeUrl } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { supabase } from '../lib/supabase';
import { useBooking } from '../lib/BookingContext';
import { useToast } from '../lib/ToastContext';
import { businessCache } from '../lib/businessCache';
import { ShareMenu } from './ShareMenu';
import { ImageUpload } from './ImageUpload';
import { LoginRequiredModal } from './LoginRequiredModal';
import { RichTextEditor, RichTextToolbar } from './RichTextEditor';
import { Editor } from '@tiptap/react';
import { InteractiveMenu, InteractiveMenuData } from './InteractiveMenu';
import { InteractiveMenuEditor } from './InteractiveMenuEditor';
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
  continent_id?: string | number;
  country_id?: string | number;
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
      className="w-full max-w-xl bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden group hover:border-[#444546] transition-all relative shadow-none"
    >
      <div className="absolute top-4 right-6 text-[10px] text-[#818384] font-black uppercase tracking-widest opacity-50 z-10">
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
            alt="Post" 
            className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-700" 
            referrerPolicy="no-referrer" 
          />
        </div>
      )}
      <div className="p-6">
        {post.title && (
          <h3 className="text-base font-black text-white mb-2 tracking-tighter">
            {post.title}
          </h3>
        )}
        <div 
          ref={contentRef}
          className={cn(
            "text-base text-[#d7dadc] leading-relaxed font-medium prose prose-invert max-w-none transition-all",
            !isExpanded && "line-clamp-[7]"
          )}
          dangerouslySetInnerHTML={{ __html: post.content }}
        />

        {isTruncated && !isExpanded && (
          <button 
            onClick={() => setIsExpanded(true)}
            className="text-[10px] font-black text-[#818384] mt-2 hover:text-white transition-colors tracking-widest uppercase mb-6 italic"
          >
            {t('readMore')}
          </button>
        )}

        {isExpanded && (
          <button 
            onClick={() => setIsExpanded(false)}
            className="text-[10px] font-black text-[#818384] mt-2 hover:text-white transition-colors tracking-widest uppercase mb-6 italic"
          >
            {t('showLess')}
          </button>
        )}
        
        <div className="flex items-center justify-between border-t border-[#343536] pt-1 relative">
          <button 
            onClick={() => handleToggleStamp(post.id)}
            className={cn(
              "flex-1 flex items-center justify-center gap-2 py-2 rounded-sm transition-colors",
              stampedPostIds.has(post.id) ? "text-[#1d9bf0]" : "text-[#818384] hover:bg-[#272729] hover:text-[#1d9bf0]"
            )}
          >
            <CheckCircle2 size={18} className={cn(stampedPostIds.has(post.id) && "fill-[#1d9bf0] text-black")} />
            <div className="flex flex-col items-start">
              <span className="text-[10px] font-black uppercase tracking-widest">{stampedPostIds.has(post.id) ? t('stamped') : t('stamp')}</span>
              {(post.likes_count || 0) > 0 && <span className="text-[9px] opacity-70 font-black">{post.likes_count}</span>}
            </div>
          </button>
          
          <div className="flex-1 relative">
            <button 
              onClick={() => setActiveSharePostId(activeSharePostId === post.id ? null : post.id)}
              className="w-full flex items-center justify-center gap-2 py-2 text-[#818384] hover:text-white transition-colors hover:bg-[#272729] rounded-sm"
            >
              <Share2 size={18} />
              <span className="text-[10px] font-black uppercase tracking-widest hidden md:inline">{t('share')}</span>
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
              savedPostIds.has(post.id) ? "text-[#1d9bf0]" : "text-[#818384] hover:text-white hover:bg-[#272729]"
            )}
          >
            <Bookmark size={18} className={cn(savedPostIds.has(post.id) && "fill-[#1d9bf0]")} />
            <span className="text-[10px] font-black uppercase tracking-widest">{savedPostIds.has(post.id) ? t('saved') : t('save')}</span>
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
  const [activeTab, setActiveTab] = useState<'posts' | 'services' | 'reviews' | 'appointments' | 'menu'>('posts');
  const [isOwner, setIsOwner] = useState(false);
  const [isCheckingOwnership, setIsCheckingOwnership] = useState(true);
  const [currentUserProfile, setCurrentUserProfile] = useState<any>(null);
  const [isEditing, setIsEditing] = useState(false);
  const [showEditConfirmation, setShowEditConfirmation] = useState(false);
  const [interactiveMenu, setInteractiveMenu] = useState<InteractiveMenuData | null>(null);
  const [showMenuEditor, setShowMenuEditor] = useState(false);
  const [loadingMenu, setLoadingMenu] = useState(false);
  const [isSavingMenu, setIsSavingMenu] = useState(false);
  const [showProfessionalPanel, setShowProfessionalPanel] = useState(false);
  const [editForm, setEditForm] = useState<{
    business_name: string;
    categories: string[];
    bio: string;
    address: string;
    email: string;
    phone: string;
    logo_url: string;
    cover_url: string;
    continent_id: string | number;
    country_id: string | number;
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
  const [isUploading, setIsUploading] = useState(false);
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
          .from('profiles')
          .select('*')
          .eq('id', user.id)
          .single();
        if (profileData) setUserProfile(profileData);
      }
    });

    checkOwnership();
    fetchSavedPosts();
    fetchStampedPosts();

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
          const { data: servicesData } = await supabase
            .from('business_profiles')
            .select('id, business_name, services, logo_url')
            .in('id', otherBusinessIds.slice(0, 3));
          
          if (servicesData) {
            servicesData.forEach((biz: any) => {
              if (biz.services && Array.isArray(biz.services)) {
                biz.services.slice(0, 2).forEach((s: any) => {
                  finalServices.push({
                    id: s.id || Math.random().toString(),
                    title: s.title,
                    price: s.price,
                    currency: s.currency || 'EUR',
                    duration: s.duration,
                    description: s.description,
                    businessId: biz.id,
                    businessName: biz.business_name,
                    businessLogo: biz.logo_url
                  });
                });
              }
            });
          }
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
    } else if (activeTab === 'menu') {
      const cacheKey = `menu_${profile.id}`;
      const cached = businessCache.get<InteractiveMenuData>(cacheKey);
      if (cached) {
        setInteractiveMenu(cached);
      }
      fetchInteractiveMenu();
    } else if (activeTab === 'appointments' && isOwner) {
      const cachedNotify = businessCache.get<any[]>(`notifications_${profile.id}`);
      const cachedBookings = businessCache.get<any[]>(`bookings_${profile.id}`);
      
      if (cachedNotify) setBusinessNotifications(cachedNotify);
      fetchBusinessNotifications();
      
      if (cachedBookings) setBookings(cachedBookings);
      fetchBookings();
    }
  }, [activeTab, profile.id, isOwner]);

  // Real-time subscriptions only for owners
  React.useEffect(() => {
    if (!isOwner) return;

    const bookingsSubscription = supabase
      .channel(`business_bookings_${profile.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'bookings',
        filter: `business_id=eq.${profile.id}`
      }, () => {
        fetchBookings();
      })
      .subscribe();

    const notificationsSubscription = supabase
      .channel(`business_notifications_${profile.id}`)
      .on('postgres_changes', {
        event: '*',
        schema: 'public',
        table: 'notifications',
        filter: `business_id=eq.${profile.id}`
      }, () => {
        fetchBusinessNotifications();
      })
      .subscribe();

    return () => {
      bookingsSubscription.unsubscribe();
      notificationsSubscription.unsubscribe();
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

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    try {
      setIsUploading(true);
      const fileExt = file.name.split('.').pop();
      const fileName = `${Math.random()}.${fileExt}`;
      const filePath = `${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('posts')
        .upload(filePath, file);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('posts')
        .getPublicUrl(filePath);

      setNewPostImage(publicUrl);
    } catch (error) {
      console.error('Error uploading image:', error);
    } finally {
      setIsUploading(false);
    }
  };

  const fetchPosts = async () => {
    try {
      setLoadingPosts(true);
      const { data, error } = await supabase
        .from('posts')
        .select('*')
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

  const handleToggleSave = async (postId: string) => {
    try {
      const { data: { session } } = await supabase.auth.getSession();
      if (!session) {
        setShowLoginModal(true);
        return;
      }

      if (savedPostIds.has(postId)) {
        const { error } = await supabase
          .from('saved_items')
          .delete()
          .eq('user_id', session.user.id)
          .eq('post_id', postId)
          .eq('item_type', 'post');
        
        if (error) throw error;
        setSavedPostIds(prev => {
          const next = new Set(prev);
          next.delete(postId);
          return next;
        });
      } else {
        const { error } = await supabase
          .from('saved_items')
          .insert({
            user_id: session.user.id,
            post_id: postId,
            item_type: 'post'
          });
        
        if (error) throw error;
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
        const { error } = await supabase
          .from('stamps')
          .delete()
          .eq('author_id', session.user.id)
          .eq('post_id', postId);
        
        if (error) throw error;
        setStampedPostIds(prev => {
          const next = new Set(prev);
          next.delete(postId);
          return next;
        });
        setPosts(prev => prev.map(p => p.id === postId ? { ...p, likes_count: Math.max(0, (p.likes_count || 0) - 1) } : p));
      } else {
        const { error } = await supabase
          .from('stamps')
          .insert({
            author_id: session.user.id,
            post_id: postId
          });
        
        if (error) throw error;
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
      const { data, error } = await supabase
        .from('continents')
        .select('*')
        .order('name');
      if (error) throw error;
      setContinents(data || []);
      
      if (profile.continent) {
        const continent = data?.find(c => c.name === profile.continent);
        if (continent) {
          fetchCountries(continent.id);
        }
      }
    } catch (err) {
      console.error('Error fetching continents:', err);
    }
  };

  const fetchCountries = async (continentId: any) => {
    try {
      setLoadingLocations(true);
      const { data, error } = await supabase
        .from('countries')
        .select('*')
        .eq('continent_id', continentId)
        .order('name');
      if (error) throw error;
      setCountries(data || []);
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
      fetchCountries(parseInt(continentId));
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

  const fetchInteractiveMenu = async () => {
    try {
      setLoadingMenu(true);
      // 1. Fetch main menu config
      const { data: menuData, error: menuError } = await supabase
        .from('interactive_menus')
        .select('*')
        .eq('business_id', profile.id)
        .maybeSingle();

      if (menuError && menuError.code !== 'PGRST116') throw menuError;
      
      if (menuData) {
        // 2. Fetch services and packages in parallel
        const [servicesRes, packagesRes] = await Promise.all([
          supabase.from('menu_services').select('*').eq('menu_id', menuData.id),
          supabase.from('menu_packages').select('*').eq('menu_id', menuData.id)
        ]);

        if (servicesRes.error) throw servicesRes.error;
        if (packagesRes.error) throw packagesRes.error;

        const combinedData: InteractiveMenuData = {
          id: menuData.id,
          business_id: menuData.business_id,
          description: menuData.description,
          color: menuData.color,
          checklist: menuData.checklist || [],
          immigrationFeatures: menuData.immigration_features,
          services: servicesRes.data || [],
          packages: packagesRes.data || []
        };
        setInteractiveMenu(combinedData);
        businessCache.set(`menu_${profile.id}`, combinedData);
      } else {
        setInteractiveMenu(null);
      }
    } catch (err) {
      console.error('Error fetching interactive menu:', err);
    } finally {
      setLoadingMenu(false);
    }
  };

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
      
      await fetchInteractiveMenu(); // Re-fetch all to get new IDs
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

  const handleCreatePost = async () => {
    if (postType === 'image' && !newPostContent.trim()) return;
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

        addToast(t('postCreated'), 'success');
        setNewVideoUrl('');
        setSelectedGroupIds([]);
      } else {
        const { error } = await supabase
          .from('posts')
          .insert({
            author_id: user.id,
            title: newPostTitle,
            content: newPostContent,
            image_url: newPostImage,
            business_id: profile.id
          });

        if (error) throw error;
        addToast(t('postCreated'), 'success');
      }

      setNewPostContent('');
      setNewPostTitle('');
      setNewPostImage(null);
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
          price: newService.price,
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

      const { error } = await supabase
        .from('direct_messages')
        .insert({
          sender_id: session.user.id,
          receiver_id: contactRecipient?.id || profile.ownerId,
          content: contactMessage.trim(),
          business_id: profile.id
        });

      if (error) throw error;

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
      <div className="min-h-screen bg-[#030303] flex items-center justify-center p-6">
        <motion.div 
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          className="max-w-md w-full bg-[#1a1a1b] border border-white/10 rounded-2xl p-8 backdrop-blur-sm text-center"
        >
          <AlertTriangle className="text-[#1d9bf0] mx-auto mb-6" size={40} />
          <h1 className="text-2xl font-bold text-white mb-2">{t('pageUnavailable') || 'Página Indisponível'}</h1>
          <p className="text-slate-400 mb-8">{t('businessDeactivatedByAdmin') || 'Esta página foi desativada pela administração.'}</p>
          <button 
            onClick={() => navigate('/specialists')}
            className="w-full py-3 bg-white/10 text-white font-bold rounded-xl hover:bg-white/20 transition-all shadow-lg active:scale-95 border border-white/10"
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
        "min-h-screen bg-[#030303] text-[#e9edef] overflow-x-hidden",
        showProfessionalPanel ? "p-4 md:p-8" : "overflow-y-auto"
      )}
    >
      {showProfessionalPanel ? (
        <div className="max-w-6xl mx-auto">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12 border-b border-[#343536] pb-8 relative overflow-hidden">
            <div className="absolute top-0 right-0 w-1/4 h-full bg-gradient-to-l from-[#1d9bf0]/5 to-transparent pointer-events-none" />
            <div className="flex items-center gap-5">
              <div className="p-4 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20 shadow-inner">
                <LayoutDashboard size={28} />
              </div>
              <div>
                <h1 className="text-2xl md:text-3xl font-black uppercase tracking-widest text-white italic">Painel Profissional</h1>
                <div className="flex items-center gap-2 mt-2">
                  <div className="w-2 h-2 bg-[#1d9bf0] rounded-full animate-pulse" />
                  <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest opacity-85 italic">{profile.name}</p>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <button 
                onClick={() => navigate('/specialist-settings')}
                className="px-6 py-4 bg-[#1a1a1b] hover:bg-[#272729] text-white rounded-sm font-black text-[10px] uppercase tracking-widest transition-all border border-[#343536] flex items-center gap-2 italic"
              >
                <LucideSettings size={14} /> Configurações
              </button>
              <button 
                onClick={() => setShowProfessionalPanel(false)}
                className="px-8 py-4 bg-white text-black hover:opacity-90 rounded-sm font-black text-[10px] uppercase tracking-widest transition-all shadow-sm active:scale-95 italic"
              >
                Voltar ao Perfil
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-4 gap-6 mb-12">
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 group hover:border-[#1d9bf0]/30 transition-all cursor-pointer">
              <div className="p-3 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20 w-fit mb-6 group-hover:scale-105 transition-transform">
                <Zap size={20} />
              </div>
              <div className="font-sans text-3xl font-black mb-1 italic">{profile.services?.length || 0}</div>
              <div className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic">Serviços Ativos</div>
            </div>
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 group hover:border-[#1d9bf0]/30 transition-all cursor-pointer">
              <div className="p-3 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20 w-fit mb-6 group-hover:scale-105 transition-transform">
                <Calendar size={20} />
              </div>
              <div className="font-sans text-3xl font-black mb-1 italic">{bookings?.length || 0}</div>
              <div className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic">Agendamentos</div>
            </div>
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 group hover:border-[#1d9bf0]/30 transition-all">
              <div className="p-3 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20 w-fit mb-6 group-hover:scale-105 transition-transform">
                <Star size={20} />
              </div>
              <div className="font-sans text-3xl font-black mb-1 italic">{averageRating}</div>
              <div className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic">Média Viral</div>
            </div>
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 group hover:border-[#1d9bf0]/30 transition-all bg-[#1d9bf0]/5">
              <div className="p-3 bg-[#1d9bf0]/20 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/30 w-fit mb-6 group-hover:scale-105 transition-transform">
                <Check size={20} />
              </div>
              <div className="font-sans text-3xl font-black mb-1 italic">{profile.isVerified ? 'VIVO' : 'Pendente'}</div>
              <div className="text-[9px] text-[#818384] uppercase tracking-widest font-black italic">Status Verificação</div>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-8">
              {/* Bookings Management */}
              <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden shadow-2xl">
                <div className="p-6 border-b border-[#343536] flex items-center justify-between bg-[#272729]/30">
                  <div className="flex items-center gap-4">
                    <div className="p-3 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20">
                      <Calendar size={20} />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-white tracking-widest uppercase italic">{t('appointments')}</h3>
                      <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">{t('manageAppointments')}</p>
                    </div>
                  </div>
                </div>
                <div className="p-6 space-y-8">
                  {bookings.filter(b => b.status === 'pending').length > 0 && (
                    <div className="space-y-3">
                      <p className="text-[10px] font-black text-[#1d9bf0] uppercase tracking-[0.2em] ml-1 mb-2 italic">{t('pendingRequests')}</p>
                      {bookings.filter(b => b.status === 'pending').map((booking) => (
                        <div key={booking.id} className="bg-[#272729] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-sm overflow-hidden bg-[#1a1a1b] border border-[#343536]">
                              <Avatar src={booking.user?.avatar_url} className="w-full h-full" />
                            </div>
                            <div className="text-left font-medium">
                              <p className="text-[11px] font-black text-white uppercase tracking-widest italic">{booking.user?.full_name}</p>
                              <p className="text-[9px] text-[#818384] uppercase tracking-widest italic">{booking.service?.title} • {booking.booking_date} {booking.booking_time}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button 
                              onClick={() => navigate(`/messages?type=user&id=${booking.user_id}&businessId=${profile.id}`)}
                              className="p-2.5 text-[#818384] hover:text-[#1d9bf0] hover:bg-white/5 border border-transparent hover:border-[#343536] rounded-sm transition-all"
                              title={t('message')}
                            >
                              <MessageSquare size={16} />
                            </button>
                            <button 
                              onClick={() => updateBookingStatus(booking.id, 'approved')}
                              className="bg-[#1d9bf0] text-black px-4 py-3 rounded-sm text-[9px] font-black uppercase tracking-widest hover:opacity-90 transition-all flex items-center gap-1.5 active:scale-95 border border-[#1d9bf0]/20 italic"
                            >
                              <Check size={14} /> {t('approve')}
                            </button>
                            <button 
                              onClick={() => updateBookingStatus(booking.id, 'rejected')}
                              className="bg-white/5 text-[#818384] border border-[#343536] px-4 py-3 rounded-sm text-[9px] font-black uppercase tracking-widest hover:bg-[#1d9bf0]/10 hover:text-[#1d9bf0] hover:border-[#1d9bf0]/30 transition-all flex items-center gap-1.5 active:scale-95 italic"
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
                      <p className="text-[10px] font-black text-[#1d9bf0] uppercase tracking-[0.2em] ml-1 mb-2 italic">{t('confirmedAppointments')}</p>
                      {bookings.filter(b => b.status === 'approved').reverse().slice(0, 10).map((booking) => (
                        <div key={booking.id} className="bg-[#272729] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 group shadow-sm">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-sm overflow-hidden bg-[#1a1a1b] border border-[#343536]">
                              <Avatar src={booking.user?.avatar_url} className="w-full h-full" />
                            </div>
                            <div className="text-left font-medium">
                              <p className="text-[11px] font-black text-white uppercase tracking-widest italic">{booking.user?.full_name}</p>
                              <div className="flex items-center gap-2 text-[9px] text-[#818384] uppercase tracking-widest italic">
                                <span>{booking.service?.title}</span>
                                <span className="w-1 h-1 bg-[#343536] rounded-full" />
                                <span>{booking.booking_date} {booking.booking_time}</span>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button 
                              onClick={() => navigate(`/messages?type=user&id=${booking.user_id}&businessId=${profile.id}`)}
                              className="p-2.5 text-[#818384] hover:text-[#1d9bf0] hover:bg-white/5 border border-transparent hover:border-[#343536] rounded-sm transition-all"
                              title={t('message')}
                            >
                              <MessageSquare size={16} />
                            </button>
                            <span className="flex items-center gap-1.5 text-[9px] font-black text-[#1d9bf0] bg-[#1d9bf0]/10 px-3 py-1.5 rounded-sm uppercase tracking-widest border border-[#1d9bf0]/20 italic">
                              <CheckCircle2 size={12} /> {t('confirmed')}
                            </span>
                            <button 
                              onClick={() => updateBookingStatus(booking.id, 'cancelled')}
                              className="p-2 text-[#818384] hover:text-[#1d9bf0] transition-colors opacity-0 group-hover:opacity-100"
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
                    <div className="py-20 text-center text-[#818384]">
                      <Calendar size={64} className="mx-auto mb-6 opacity-30 text-[#1d9bf0]" />
                      <p className="text-[10px] font-black uppercase tracking-widest opacity-80 italic">{t('noBookingsYet')}</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Services Management */}
              <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden shadow-2xl">
                <div className="p-6 border-b border-[#343536] flex items-center justify-between bg-[#272729]/30">
                  <div className="flex items-center gap-4">
                    <div className="p-3 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20">
                      <Zap size={20} />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-white tracking-widest uppercase italic">Gerenciar Serviços</h3>
                      <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">Adicione ou edite suas ofertas</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => setShowCreateService(true)}
                    className="px-6 py-4 bg-[#1d9bf0] text-black rounded-sm font-black text-[10px] uppercase tracking-widest hover:opacity-90 transition-all border border-[#1d9bf0]/20 flex items-center gap-2 italic"
                  >
                    <Plus size={16} /> Criar Serviço
                  </button>
                </div>
                <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
                  {profile.services?.map((service) => (
                    <div key={service.id} className="p-6 bg-[#272729]/40 border border-[#343536] rounded-sm group hover:border-[#1d9bf0]/40 transition-all">
                      <div className="flex justify-between items-start mb-4">
                        <h4 className="font-black text-white uppercase tracking-widest text-[12px] italic leading-tight">{service.title}</h4>
                        <div className="flex items-center gap-2">
                           <button className="p-2.5 hover:bg-white/5 border border-transparent hover:border-[#343536] text-[#818384] hover:text-white rounded-sm transition-all"><Edit3 size={14} /></button>
                           <button onClick={() => handleDeleteService(service.id)} className="p-2.5 hover:bg-[#1d9bf0]/10 border border-transparent hover:border-[#1d9bf0]/20 text-[#818384] hover:text-[#1d9bf0] rounded-sm transition-all"><Trash2 size={14} /></button>
                        </div>
                      </div>
                      <div className="flex items-center gap-4 text-[9px] font-black uppercase tracking-widest mb-6 italic">
                        <span className="text-[#1d9bf0] bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 px-2.5 py-1 rounded-sm">{service.price} {service.currency || 'USD'}</span>
                        <span className="text-[#343536]">•</span>
                        <span className="text-[#818384] flex items-center gap-1.5"><Clock size={12} className="text-[#1d9bf0]/60" /> {service.duration}</span>
                      </div>
                      <p className="text-[10px] text-left text-[#818384] font-black uppercase tracking-widest opacity-90 italic leading-relaxed">{service.description}</p>
                    </div>
                  ))}
                  {(!profile.services || profile.services.length === 0) && (
                    <div className="col-span-full py-20 text-center text-[#818384]">
                      <Zap size={64} className="mx-auto mb-6 opacity-30 text-[#1d9bf0]" />
                      <p className="text-[10px] font-black uppercase tracking-widest opacity-80 italic">Nenhum serviço disponível</p>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="space-y-8">
              {/* Menu Creator */}
              <div className="bg-[#272729] border border-[#343536] rounded-sm p-8 relative overflow-hidden group shadow-sm bg-[#272729]">
                <div className="absolute top-0 right-0 w-48 h-48 bg-[#1d9bf0]/5 rounded-full blur-3xl -mr-24 -mt-24 group-hover:bg-[#1d9bf0]/10 transition-all duration-700" />
                <div className="relative z-10">
                  <div className="flex items-center gap-4 mb-8">
                    <div className="p-4 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20 group-hover:scale-105 transition-transform shadow-inner">
                      <FileText size={24} />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-white tracking-widest uppercase italic">Cardápio Interativo</h3>
                      <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">Ferramenta Estratégica</p>
                    </div>
                  </div>
                  <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest leading-relaxed mb-8 opacity-90 italic">
                    Crie um cardápio interativo com planos de assessoria, checklist de imigração e fluxograma de processos para converter mais leads em clientes.
                  </p>
                  <button 
                    onClick={() => setShowMenuEditor(true)}
                    className="w-full py-4.5 bg-[#1d9bf0] text-black border border-[#1d9bf0]/20 font-black rounded-sm text-[10px] uppercase tracking-widest hover:opacity-90 transition-all active:scale-95 shadow-sm flex items-center justify-center gap-2 italic"
                  >
                    <Zap size={14} className="fill-current animate-pulse text-white" /> {interactiveMenu ? t('editMenu') : t('createMenu')}
                  </button>
                  {interactiveMenu && (
                    <div className="mt-8 flex items-center gap-3 justify-center bg-[#1d9bf0]/5 py-3.5 rounded-sm border border-[#1d9bf0]/10">
                       <div className="w-2 h-2 bg-[#1d9bf0] rounded-full animate-pulse shadow-sm" />
                       <span className="text-[9px] font-black text-[#1d9bf0] uppercase tracking-widest italic">Cardápio Estratégico Ativo</span>
                    </div>
                  )}
                </div>
              </div>

              {/* Social Presence */}
              <div className="bg-[#272729] border border-[#343536] rounded-sm p-8 relative overflow-hidden group shadow-sm bg-[#272729]">
                <div className="absolute top-0 right-0 w-48 h-48 bg-[#1d9bf0]/5 rounded-full blur-3xl -mr-24 -mt-24 group-hover:bg-[#1d9bf0]/10 transition-all duration-700" />
                <div className="relative z-10">
                  <div className="flex items-center gap-4 mb-8">
                    <div className="p-4 bg-[#1d9bf0]/10 text-[#1d9bf0] rounded-sm border border-[#1d9bf0]/20 group-hover:scale-105 transition-transform shadow-inner">
                      <ImageIcon size={24} />
                    </div>
                    <div>
                      <h3 className="text-sm font-black text-white tracking-widest uppercase italic">Presença Social</h3>
                      <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">Autoridade Digital</p>
                    </div>
                  </div>
                  <p className="text-[10px] text-[#818384] font-black uppercase tracking-widest leading-relaxed mb-8 opacity-90 italic">
                    Gerencie suas postagens, portfólio de cases de sucesso e depoimentos. Mantenha sua audiência engajada.
                  </p>
                  <button 
                    onClick={() => {
                        setActiveTab('posts');
                        setShowProfessionalPanel(false);
                        setTimeout(() => setShowCreatePost(true), 500);
                    }}
                    className="w-full py-4.5 bg-[#1a1a1b] hover:bg-[#272729] text-white font-black rounded-sm text-[10px] uppercase tracking-widest transition-all active:scale-95 border border-[#343536] italic"
                  >
                    Gerenciar Postagens
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <>
        <div className="max-w-7xl mx-auto px-4 lg:px-8 pt-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pb-20">
            
            {/* Left Column (Banner, Profile Info, Tabs, and Dynamic Content Area) */}
            <div className="lg:col-span-8 space-y-6">
              
              {/* Banner Area */}
              <div className="h-40 md:h-48 w-full transition-colors duration-500 relative bg-[#030303] overflow-hidden rounded-lg shadow-md border border-[#343536]/30">
                {profile.cover ? (
                  <img 
                    src={profile.cover} 
                    alt="Cover" 
                    className="w-full h-full object-cover opacity-60" 
                    referrerPolicy="no-referrer" 
                  />
                ) : (
                  <div className="w-full h-full bg-[#1d9bf0] opacity-20" />
                )}

                <button 
                  onClick={() => navigate('/specialists')}
                  className="absolute top-4 left-4 px-3.5 py-1.5 bg-[#030303]/60 backdrop-blur-md rounded-sm border border-[#343536] text-white hover:bg-[#1a1a1b] transition-all z-20 flex items-center gap-2 text-[10px] uppercase font-black tracking-widest cursor-pointer shadow-lg"
                >
                  <ArrowLeft size={14} />
                  <span>{t('back')}</span>
                </button>
              </div>

              {/* Profile Info & Tabs Container */}
              <div className="bg-transparent mt-4">
                {/* Profile Identity Section */}
                <div className="relative flex flex-col md:flex-row md:items-end gap-6 pb-6 mt-[-40px]">
                  {/* Avatar */}
                  <div className="flex-shrink-0 pl-4 md:pl-6">
                    <div className="relative w-20 h-20 md:w-32 md:h-32">
                      <div className="w-full h-full rounded-full border-4 border-[#1a1a1b] overflow-hidden bg-[#272729] shadow-2xl">
                        <Avatar src={profile.avatar} className="w-full h-full" />
                      </div>
                      {profile.isVerified && (
                        <div className="absolute bottom-1 right-1 md:bottom-2 md:right-2 bg-[#1d9bf0] rounded-full p-1 border-2 border-[#1a1a1b] z-10 flex items-center justify-center">
                          <CheckCircle size={12} className="text-white" />
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Name and Basic Info */}
                  <div className="flex-1 pb-2">
                    <div className="flex flex-col gap-2">
                      <div>
                        <h1 className="text-[15px] font-black uppercase tracking-widest text-white flex items-center gap-2 italic">
                          {profile.name}
                        </h1>
                        <div className="flex items-center gap-2 mt-1">
                          <p className="text-[10px] md:text-xs font-bold text-slate-500 uppercase tracking-widest">
                            s/{profile.public_id || profile.name.toLowerCase().replace(/\s+/g, '')}
                          </p>
                          <span className="text-[10px] md:text-xs font-black text-white/70 uppercase tracking-widest px-2 py-0.5 bg-white/5 rounded-md">
                            {translateValue(profile.categories[0]) || 'ESPECIALISTA'}
                          </span>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Actions Section (Placed "mais abaixo" - below the Profile Identity Section) */}
                <div className="flex flex-wrap items-center gap-3 pb-6 pl-4 md:pl-6">
                  {!isOwner ? (
                    <>
                      <button 
                        onClick={() => handleBookClick()}
                        className="px-5 md:px-8 py-2 md:py-2.5 bg-milk text-slate-900 rounded-sm font-black text-[10px] md:text-xs uppercase tracking-[0.2em] transition-all active:scale-95 shadow-lg hover:opacity-90 border border-white/10 flex items-center justify-center gap-1.5 cursor-pointer"
                      >
                        <Calendar size={14} className="shrink-0" />
                        <span>{t('bookNow')}</span>
                      </button>
                      <button 
                        onClick={() => setShowContactModal(true)}
                        className="p-2.5 bg-[#272729] hover:bg-[#343536] rounded-sm transition-all text-white border border-[#343536] cursor-pointer"
                      >
                        <MessageSquare size={18} />
                      </button>
                    </>
                  ) : (
                    <div className="flex flex-wrap items-center gap-3">
                      <button 
                        onClick={() => setShowProfessionalPanel(true)}
                        className="px-8 py-2 md:py-2.5 bg-[#1d9bf0] text-black border border-[#1d9bf0] rounded-sm font-black text-[10px] md:text-xs uppercase tracking-widest transition-all active:scale-95 hover:opacity-90 shadow-lg shadow-md flex items-center gap-2 cursor-pointer"
                      >
                        <LayoutDashboard size={16} />
                        Painel profissional
                      </button>
                      <button 
                        onClick={handleEdit}
                        className="px-8 py-2 md:py-2.5 bg-[#272729] text-white border border-[#343536] rounded-sm font-black text-[10px] md:text-xs uppercase tracking-widest transition-all active:scale-95 hover:bg-[#343536] cursor-pointer"
                      >
                        {t('editProfile')}
                      </button>
                    </div>
                  )}
                  <button 
                    onClick={() => setActiveSharePostId(activeSharePostId === 'profile' ? null : 'profile')}
                    className="p-2.5 bg-[#272729] hover:bg-[#343536] rounded-sm transition-all text-white border border-[#343536] relative cursor-pointer"
                  >
                    <Share2 size={18} />
                    <AnimatePresence>
                      {activeSharePostId === 'profile' && (
                        <ShareMenu 
                          url={window.location.href}
                          title={profile.name}
                          onClose={() => setActiveSharePostId(null)}
                        />
                      )}
                    </AnimatePresence>
                  </button>
                </div>

                {/* Navigation Tabs */}
                <div className="border-t border-[#343536]">
                  <div className="flex items-center gap-4 overflow-x-auto scrollbar-hide">
                    {(['posts', 'services', ...((interactiveMenu || activeTab === 'menu') ? ['menu'] : []), 'reviews', ...(isOwner ? ['appointments'] : [])] as const).map((tab) => (
                      <button
                        key={tab}
                        onClick={() => setActiveTab(tab as any)}
                        className={cn(
                          "px-4 py-4 text-[10px] font-black uppercase tracking-[0.2em] transition-all relative whitespace-nowrap flex items-center gap-2",
                          activeTab === tab 
                            ? "text-white bg-[#272729] rounded-t-sm" 
                            : "text-[#818384] hover:text-white"
                        )}
                      >
                        {tab === 'posts' && <Grid size={14} />}
                        {tab === 'services' && <Briefcase size={14} />}
                        {tab === 'menu' && <FileText size={14} />}
                        {tab === 'reviews' && <Star size={14} />}
                        {tab === 'appointments' && <Calendar size={14} />}
                        {t(tab)}
                        {tab === 'appointments' && (businessNotifications.some(n => !n.is_read) || bookings.some(b => b.status === 'pending')) && (
                          <span className="w-1.5 h-1.5 bg-[#1d9bf0] rounded-sm" />
                        )}
                        {activeTab === tab && (
                          <motion.div 
                            layoutId="activeTabBusiness"
                            className="absolute bottom-0 left-0 right-0 h-1 bg-[#1d9bf0]" 
                          />
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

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
                  <div className="flex flex-col gap-6">
                {isOwner && showCreatePost && (
                  <div id="create-post-section" className="bg-[#1a1a1b] rounded-sm p-4 shadow-sm border border-[#343536]">
                    <div className="flex items-center gap-3 mb-4">
                      <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 border border-[#343536]">
                        <Avatar src={profile.avatar} className="w-full h-full" />
                      </div>
                      <div className="flex-1 bg-[#272729] rounded-sm px-4 py-2.5 text-[#818384] cursor-pointer hover:bg-[#343536] transition-colors font-medium text-sm">
                        {t('postContentPlaceholder') || 'No que estás a pensar?'}
                      </div>
                    </div>
                    
                    <div className="border-t border-[#343536] pt-4">
                      <input 
                        type="text"
                        placeholder={t('postTitlePlaceholder')}
                        className="w-full bg-transparent border-none focus:ring-0 text-lg font-bold py-2 outline-none mb-2 text-white placeholder:text-slate-500"
                        value={newPostTitle}
                        onChange={(e) => setNewPostTitle(e.target.value)}
                      />

                      {postType === 'video' ? (
                        <div className="space-y-4">
                          <div className="bg-[#1a1a1b] rounded-sm border border-[#343536] p-4">
                            <div className="flex items-center justify-between mb-4">
                              <p className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic">Selecionar Grupos</p>
                              <div className="flex items-center gap-2 bg-[#272729] rounded-sm px-3 py-1 border border-[#343536]">
                                <Search size={14} className="text-[#818384]" />
                                <input
                                  type="text"
                                  placeholder="Filtrar grupos..."
                                  value={groupSearchQuery}
                                  onChange={(e) => setGroupSearchQuery(e.target.value)}
                                  className="bg-transparent border-none text-[10px] text-white focus:outline-none w-24 md:w-56"
                                />
                              </div>
                            </div>

                            <div className="flex flex-wrap gap-2 max-h-[180px] overflow-y-auto p-1 scrollbar-hide">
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
                                    "px-3 py-1.5 rounded-sm text-[10px] font-black uppercase tracking-widest transition-all border flex items-center gap-2 italic",
                                    selectedGroupIds.includes(group.id) 
                                      ? "bg-[#1d9bf0]/20 text-[#1d9bf0] border-[#1d9bf0]/50" 
                                      : "bg-[#272729] text-[#818384] border-[#343536] hover:bg-[#343536]"
                                  )}
                                >
                                  {selectedGroupIds.includes(group.id) && <Check size={12} />}
                                  {group.name}
                                </button>
                              ))}
                            </div>
                            
                            <div className="mt-4 flex items-center justify-between text-[9px] font-black uppercase tracking-widest text-[#818384] bg-[#272729] p-2 rounded-sm italic">
                              <span>Selecionados: {selectedGroupIds.length}</span>
                              {selectedGroupIds.length > 0 && (
                                <button onClick={() => setSelectedGroupIds([])} className="hover:text-white transition-colors cursor-pointer uppercase">Limpar</button>
                              )}
                            </div>
                          </div>

                          <div className="bg-[#1a1a1b] rounded-sm border border-[#343536] p-4">
                            <p className="text-[10px] font-black uppercase tracking-widest text-[#818384] mb-2 italic">Descrição (Opcional)</p>
                            <RichTextEditor 
                              content={newPostContent}
                              onChange={setNewPostContent}
                              placeholder={t('postContentPlaceholder')}
                              onEditorReady={setEditor}
                            />
                          </div>
                        </div>
                      ) : (
                        <>
                          <RichTextEditor 
                            content={newPostContent}
                            onChange={setNewPostContent}
                            placeholder={t('postContentPlaceholder')}
                            onEditorReady={setEditor}
                          />
                          {newPostImage && (
                            <div className="mt-4 relative rounded-sm overflow-hidden border border-[#343536]">
                              <img src={newPostImage} alt="Post preview" className="w-full max-h-[400px] object-cover opacity-80" />
                              <button onClick={() => setNewPostImage(null)} className="absolute top-3 right-3 p-1.5 bg-[#030303]/60 rounded-sm text-white hover:bg-[#1a1a1b] transition-all shadow-lg border border-[#343536]"><X size={18} /></button>
                            </div>
                          )}
                        </>
                      )}
                    </div>
                    <div className="flex items-center justify-between mt-4">
                      <div className="flex items-center gap-4">
                        <button 
                          onClick={() => setPostType('image')}
                          className={cn(
                            "flex items-center gap-2 px-3 py-2 rounded-sm font-black text-[10px] uppercase tracking-widest transition-all italic",
                            postType === 'image' ? "bg-[#272729] text-white" : "text-[#818384] hover:text-white"
                          )}
                        >
                          <ImageIcon size={18} />
                          {t('photo')}
                        </button>
                        <button 
                          onClick={() => setPostType('video')}
                          className={cn(
                            "flex items-center gap-2 px-3 py-2 rounded-sm font-black text-[10px] uppercase tracking-widest transition-all italic",
                            postType === 'video' ? "bg-[#272729] text-white" : "text-[#818384] hover:text-white"
                          )}
                        >
                          <Video size={18} />
                          {t('video')}
                        </button>
                      </div>

                      <div className="flex-1 max-w-md flex items-center justify-end gap-2">
                        {postType === 'image' ? (
                          <label className="flex items-center gap-2 px-3 py-2 hover:bg-[#272729] rounded-sm cursor-pointer text-white font-black text-[10px] uppercase tracking-widest transition-colors italic">
                            <PlusCircle size={16} />
                            {t('uploadPhoto') || 'Upload'}
                            <input type="file" className="hidden" accept="image/*" onChange={handleImageUpload} disabled={isUploading} />
                          </label>
                        ) : (
                          <input 
                            type="text"
                            placeholder="Link do YouTube..."
                            value={newVideoUrl}
                            onChange={(e) => setNewVideoUrl(e.target.value)}
                            className="flex-1 bg-[#272729] border border-[#343536] rounded-sm px-3 py-2 text-[10px] font-black uppercase tracking-widest text-white focus:outline-none focus:border-white/20 italic"
                          />
                        )}
                        
                        <button 
                          onClick={handleCreatePost}
                          disabled={isSubmitting || (postType === 'image' && !newPostContent.trim()) || (postType === 'video' && !newVideoUrl.trim())}
                          className="px-6 py-2 bg-[#1d9bf0] text-black font-black rounded-sm hover:opacity-90 transition-all disabled:opacity-50 shadow-md active:scale-95 text-[10px] uppercase tracking-widest italic"
                        >
                          {isSubmitting ? <Loader2 size={16} className="animate-spin" /> : t('publishPost')}
                        </button>
                      </div>
                    </div>
                  </div>
                )}

                {loadingPosts ? (
                  <div className="space-y-6">
                    <PostSkeleton />
                    <PostSkeleton />
                    <PostSkeleton />
                  </div>
                ) : posts.length === 0 ? (
                  <div className="py-20 text-center text-[#818384] italic bg-[#1a1a1b] rounded-sm border border-dashed border-[#343536] font-black uppercase tracking-widest text-[10px]">
                    {t('noPostsYet')}
                  </div>
                ) : (
                  posts.map((post) => {
                    const postProps = {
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
                      likes: post.likes_count || 0,
                      comments: post.comments_count || 0,
                      shares: post.shares_count || 0,
                      saves: post.saves_count || 0,
                      timestamp: post.created_at,
                      isStamped: stampedPostIds.has(post.id)
                    };

                    return (
                      <PostCard 
                        key={post.id}
                        post={postProps}
                        session={session}
                        className="w-full max-w-xl mx-auto"
                      />
                    );
                  })
                )}
              </div>
            )}

            {activeTab === 'services' && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {profile.services.map((service) => (
                  <div key={service.id} className="p-6 bg-[#1a1a1b] border border-[#343536] rounded-sm flex flex-col justify-between hover:border-[#444546] transition-all group shadow-sm">
                    <div className="mb-4">
                      <h4 className="text-sm font-black mb-2 text-white group-hover:text-[#1d9bf0] transition-colors uppercase tracking-widest italic">{service.title}</h4>
                      <p className="text-sm text-[#d7dadc] line-clamp-2 mb-4 font-medium italic">"{service.description}"</p>
                      <div className="flex flex-wrap gap-2">
                        <div className="flex items-center gap-1.5 text-[10px] font-black text-white/50 bg-[#272729] px-2 py-1 rounded-sm uppercase tracking-widest italic">
                          <Clock size={12} /> {service.duration}
                        </div>
                        <div className="flex items-center gap-1.5 text-[10px] font-black text-[#1d9bf0] bg-[#1d9bf0]/10 px-2 py-1 rounded-sm uppercase tracking-widest italic">
                          <DollarSign size={12} /> {service.price} {service.currency || 'USD'}
                        </div>
                      </div>
                    </div>
                    {isOwner ? (
                      <button 
                        onClick={() => handleDeleteService(service.id)}
                        className="w-full py-2 bg-red-900/10 text-[#1d9bf0] border border-red-900/20 rounded-sm hover:bg-red-900/20 transition-all text-[10px] font-black uppercase tracking-widest italic"
                      >
                        {t('deleteService')}
                      </button>
                    ) : (
                      <button 
                        onClick={() => handleBookClick(service.id)}
                        className="w-full py-3 bg-milk text-slate-900 font-black rounded-sm hover:opacity-90 transition-all flex items-center justify-center gap-2 text-[10px] uppercase tracking-[0.2em] shadow-lg active:scale-95 border border-white/5"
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
              <div id="empty-menu-message" className="py-20 text-center px-4 bg-[#1a1a1b] rounded-sm border border-[#343536] animate-in fade-in slide-in-from-bottom-4 duration-500 shadow-sm">
                <AlertCircle className="text-[#1d9bf0] mx-auto mb-6" size={40} />
                <h3 className="text-xl font-black text-white mb-2 uppercase tracking-widest italic">{t('noMenuAvailable')}</h3>
                <p className="text-[#818384] max-w-md mx-auto font-medium italic">"{t('noMenuContactInfo')}"</p>
                <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-4">
                  <button 
                    onClick={() => setActiveTab('services')}
                    className="px-6 py-2 bg-[#272729] text-white font-black rounded-sm hover:bg-[#343536] transition-all text-[10px] uppercase tracking-widest border border-[#343536] italic"
                  >
                    {t('viewServices')}
                  </button>
                  <button 
                    onClick={() => setShowContactModal(true)}
                    className="px-6 py-2 bg-[#1d9bf0] text-black font-black rounded-sm hover:opacity-90 transition-all text-[10px] uppercase tracking-widest italic"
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
                    <h3 className="font-black text-white uppercase tracking-widest text-[10px] flex items-center gap-2 italic">
                      <Calendar size={16} className="text-[#1d9bf0]" />
                      {t('appointments')}
                    </h3>
                  </div>

                  {bookings.filter(b => b.status === 'pending').length > 0 && (
                    <div className="space-y-3">
                      <p className="text-[10px] font-black text-[#1d9bf0] uppercase tracking-[0.2em] ml-1 mb-2 italic">{t('pendingRequests')}</p>
                      {bookings.filter(b => b.status === 'pending').map((booking) => (
                        <div key={booking.id} className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 shadow-sm">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full overflow-hidden bg-[#272729] border border-[#343536]">
                              <Avatar src={booking.user?.avatar_url} className="w-full h-full" />
                            </div>
                            <div className="text-left font-medium">
                              <p className="text-sm font-black text-white uppercase tracking-tight italic">{booking.user?.full_name}</p>
                              <p className="text-[10px] text-[#818384] uppercase tracking-widest italic">{booking.service?.title} • {booking.booking_date} {booking.booking_time}</p>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button 
                              onClick={() => navigate(`/messages?type=user&id=${booking.user_id}&businessId=${profile.id}`)}
                              className="p-2 text-[#818384] hover:text-white transition-colors"
                              title={t('message')}
                            >
                              <MessageSquare size={16} />
                            </button>
                            <button 
                              onClick={() => updateBookingStatus(booking.id, 'approved')}
                              className="bg-milk text-slate-900 px-4 py-2 rounded-sm text-[10px] font-black uppercase tracking-widest hover:opacity-90 transition-all flex items-center gap-1.5 active:scale-95 shadow-md border border-white/10"
                            >
                              <Check size={14} /> {t('approve')}
                            </button>
                            <button 
                              onClick={() => updateBookingStatus(booking.id, 'rejected')}
                              className="bg-[#272729] text-[#818384] px-4 py-2 rounded-sm text-[10px] font-black uppercase tracking-widest hover:bg-red-900/20 hover:text-[#1d9bf0] transition-all flex items-center gap-1.5 active:scale-95"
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
                      <p className="text-[10px] font-black text-[#1d9bf0] uppercase tracking-[0.2em] ml-1 mb-2 italic">{t('confirmedAppointments')}</p>
                      {bookings.filter(b => b.status === 'approved').reverse().slice(0, 10).map((booking) => (
                        <div key={booking.id} className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 flex flex-col md:flex-row md:items-center justify-between gap-4 group shadow-sm">
                          <div className="flex items-center gap-3">
                            <div className="w-10 h-10 rounded-full overflow-hidden bg-[#272729] border border-[#343536]">
                              <Avatar src={booking.user?.avatar_url} className="w-full h-full" />
                            </div>
                            <div className="text-left font-medium">
                              <p className="text-sm font-black text-white uppercase tracking-tight italic">{booking.user?.full_name}</p>
                              <div className="flex items-center gap-2 text-[10px] text-[#818384] uppercase tracking-widest italic">
                                <span>{booking.service?.title}</span>
                                <span className="w-1 h-1 bg-[#343536] rounded-full" />
                                <span>{booking.booking_date} {booking.booking_time}</span>
                              </div>
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button 
                              onClick={() => navigate(`/messages?type=user&id=${booking.user_id}&businessId=${profile.id}`)}
                              className="p-2 text-[#818384] hover:text-white transition-colors"
                              title={t('message')}
                            >
                              <MessageSquare size={16} />
                            </button>
                            <span className="flex items-center gap-1.5 text-[9px] font-black text-[#1d9bf0] bg-[#1d9bf0]/10 px-2.5 py-1 rounded-sm uppercase tracking-widest border border-[#1d9bf0]/20 italic">
                              <CheckCircle2 size={12} /> {t('confirmed')}
                            </span>
                            <button 
                              onClick={() => updateBookingStatus(booking.id, 'cancelled')}
                              className="p-2 text-[#818384] hover:text-[#1d9bf0] transition-colors opacity-0 group-hover:opacity-100"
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
                    <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-12 text-center text-[#818384] italic text-sm font-medium shadow-sm font-black uppercase tracking-widest text-[10px]">
                      <Calendar size={32} className="mx-auto mb-4 opacity-20" />
                      {t('noBookingsYet')}
                    </div>
                  )}
                </div>

                {/* Notifications Section */}
                <div className="space-y-4 pt-8 border-t border-[#343536]">
                  <h3 className="font-black text-white uppercase tracking-widest text-[10px] flex items-center gap-2 px-2 italic">
                    <Bell size={16} className="text-[#1d9bf0]" />
                    {t('notifications')}
                  </h3>
                  
                  <div className="space-y-3">
                    {loadingNotifications ? (
                      <div className="flex justify-center p-12">
                        <Loader2 className="animate-spin text-[#1d9bf0]" size={24} />
                      </div>
                    ) : businessNotifications.length === 0 ? (
                      <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-12 text-center text-[#818384] italic text-sm font-medium shadow-sm font-black uppercase tracking-widest text-[10px]">
                        <Bell size={32} className="mx-auto mb-4 opacity-20" />
                        {t('noNotifications')}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        {businessNotifications.map((notification) => (
                          <div key={notification.id} className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 flex items-start justify-between gap-4 group shadow-sm">
                            <div className="flex-1 text-left font-medium">
                              <div className="flex items-center gap-2 mb-1">
                                {!notification.is_read && <div className="w-1.5 h-1.5 bg-[#1d9bf0] rounded-full" />}
                                <h4 className="font-black text-white text-sm uppercase tracking-tight italic">{notification.title}</h4>
                              </div>
                              <p className="text-xs text-[#d7dadc] leading-relaxed italic">"{notification.content || notification.message}"</p>
                            </div>
                            <button 
                              onClick={() => deleteNotification(notification.id)}
                              className="p-1 text-[#818384] hover:text-[#1d9bf0] opacity-0 group-hover:opacity-100 transition-all"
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
                <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 text-center flex flex-col items-center shadow-sm">
                  <div className="text-5xl font-black mb-4 text-white tracking-widest italic">{averageRating}</div>
                  <div className="flex justify-center gap-1.5 mb-4">
                    {[1, 2, 3, 4, 5].map((i) => (
                      <Star key={i} size={24} className={i <= Math.round(Number(averageRating)) ? "fill-[#1d9bf0] text-[#1d9bf0]" : "text-[#343536]"} />
                    ))}
                  </div>
                  <p className="text-[10px] text-[#818384] font-black uppercase tracking-[0.2em] mb-8 italic">{t('basedOnVerifiedReviews')} ({totalReviews})</p>
                  {!isOwner && (
                    <button 
                      onClick={() => setShowReviewModal(true)}
                      className="px-8 py-3 bg-milk text-slate-900 font-black rounded-sm hover:opacity-90 transition-all flex items-center gap-2 active:scale-95 shadow-lg text-[10px] uppercase tracking-widest"
                    >
                      <Star size={18} /> {t('evaluate')}
                    </button>
                  )}
                </div>

                <div className="space-y-4">
                  {reviews.map((review) => (
                    <div key={review.id} className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 hover:border-[#444546] transition-colors shadow-sm">
                      <div className="flex items-center justify-between mb-4">
                        <div className="flex items-center gap-3">
                          <div className="w-10 h-10 rounded-full overflow-hidden bg-[#272729] border border-[#343536]">
                            <Avatar src={review.user?.avatar_url} className="w-full h-full" />
                          </div>
                          <div className="text-left font-medium">
                            <p className="text-sm font-black text-white uppercase tracking-tight italic">{review.user?.full_name || t('user')}</p>
                            <p className="text-[10px] text-[#818384] uppercase font-black tracking-widest italic">{new Date(review.created_at).toLocaleDateString()}</p>
                          </div>
                        </div>
                        <div className="flex gap-0.5">
                          {[1, 2, 3, 4, 5].map((i) => (
                            <Star key={i} size={14} className={i <= review.rating ? "fill-[#1d9bf0] text-[#1d9bf0]" : "text-[#343536]"} />
                          ))}
                        </div>
                      </div>
                      <p className="text-sm text-[#d7dadc] leading-relaxed italic text-left font-medium">"{review.comment}"</p>
                    </div>
                  ))}
                </div>
              </div>
            )}
              </motion.div>
            </AnimatePresence>
          </div> {/* mt-6 */}
        </div> {/* lg:col-span-8 space-y-6 */}

        {/* Right Column: Sidebar Details & Suggestions (4 cols) */}
        <div className="lg:col-span-4 space-y-6">
          {/* Intro/About Card */}
          <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-sm">
            <h3 className="text-sm font-black mb-4 text-white uppercase tracking-widest italic">{t('intro') || 'Intro'}</h3>
            
            {profile.bio && (
              <p className="text-sm text-[#d7dadc] leading-relaxed mb-6 italic whitespace-pre-wrap border-l-2 border-[#1d9bf0]/20 pl-4 py-1 font-medium">
                {profile.bio}
              </p>
            )}

            <div className="space-y-4 py-2">
              <div className="flex items-center gap-3 text-sm text-[#d7dadc]">
                <MapPin size={20} className="text-[#818384]" />
                <div className="min-w-0">
                  <p className="font-bold text-[14px]">{profile.location}</p>
                </div>
              </div>

              {profile.phone && (
                <div className="flex items-center gap-3 text-sm text-[#d7dadc]">
                  <Phone size={20} className="text-[#818384]" />
                  <div className="min-w-0">
                    <p className="font-bold text-[14px]">{profile.phone}</p>
                  </div>
                </div>
              )}

              {profile.email && (
                <div className="flex items-center gap-3 text-sm text-[#d7dadc]">
                  <Mail size={20} className="text-[#818384]" />
                  <div className="min-w-0">
                    <p className="font-bold text-[14px] underline hover:text-white transition-colors cursor-pointer">{profile.email}</p>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-3 text-sm text-[#d7dadc]">
                <Star size={20} className="text-[#1d9bf0] fill-[#1d9bf0]" />
                <div>
                  <p className="font-bold text-[14px]">{averageRating} <span className="text-[#818384] font-normal ml-1">({totalReviews} {t('reviewsCount')})</span></p>
                </div>
              </div>
            </div>
            
            {isOwner && (
              <div className="pt-6 mt-6 border-t border-[#343536] space-y-3">
                <button 
                  disabled={isDeactivated}
                  onClick={() => setShowProfessionalPanel(true)}
                  className={cn(
                    "w-full py-4 font-black rounded-sm transition-all flex items-center justify-center gap-2 text-[10px] uppercase tracking-widest shadow-md active:scale-95 border italic",
                    isDeactivated 
                      ? "bg-[#272729] text-[#818384] border-[#343536] cursor-not-allowed" 
                      : "bg-[#1d9bf0] text-black border-[#1d9bf0] hover:opacity-90"
                  )}
                >
                  <LayoutDashboard size={14} /> Painel profissional
                  {isDeactivated && <Shield size={12} className="ml-1 opacity-50" />}
                </button>
              </div>
            )}
          </div>

          {/* 1. Sugestão de Especialistas */}
          <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-4 border-b border-[#343536] pb-3">
              <User size={16} className="text-[#1d9bf0]" />
              <h3 className="text-xs font-black text-white uppercase tracking-widest italic">Especialistas Sugeridos</h3>
            </div>
            
            {loadingSuggestions ? (
              <div className="space-y-4">
                {[1, 2, 3].map(i => (
                  <div key={i} className="flex items-center gap-3 animate-pulse">
                    <div className="w-10 h-10 bg-[#272729] rounded-full" />
                    <div className="flex-1 space-y-2">
                      <div className="h-3 bg-[#272729] rounded w-3/4" />
                      <div className="h-2.5 bg-[#272729] rounded w-1/2" />
                    </div>
                  </div>
                ))}
              </div>
            ) : suggestedSpecialists.length === 0 ? (
              <p className="text-[10px] text-[#818384] uppercase tracking-widest font-black italic">Sem sugestões disponíveis</p>
            ) : (
              <div className="space-y-4">
                {suggestedSpecialists.map((spec) => (
                  <div key={spec.id} className="flex items-center justify-between gap-3 bg-[#272729]/30 p-2.5 rounded-sm border border-[#343536]/50 hover:border-[#1d9bf0]/30 transition-all">
                    <Link to={`/specialists/${spec.id}`} className="flex items-center gap-3 min-w-0 flex-1">
                      <div className="w-10 h-10 rounded-full overflow-hidden shrink-0 border border-[#343536] bg-[#272729]">
                        <Avatar src={spec.logo_url || spec.avatar} className="w-full h-full" />
                      </div>
                      <div className="min-w-0">
                        <h4 className="text-[11px] font-black text-white truncate uppercase tracking-tight italic flex items-center gap-1.5">
                          {spec.business_name || spec.name}
                          {spec.is_verified && <CheckCircle size={10} className="text-[#1d9bf0] fill-current" />}
                        </h4>
                        <p className="text-[9px] text-[#818384] truncate uppercase tracking-widest font-bold mt-0.5">
                          {spec.categories?.[0] ? translateValue(spec.categories[0]) : 'Especialista'}
                        </p>
                      </div>
                    </Link>
                    <button 
                      onClick={() => navigate(`/specialists/${spec.id}`)}
                      className="px-3 py-1.5 bg-white text-black hover:bg-neutral-200 transition-all rounded-sm font-black text-[9px] uppercase tracking-widest shrink-0 italic"
                    >
                      Seguir
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 2. Sugestão de Serviços */}
          <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-4 border-b border-[#343536] pb-3">
              <Briefcase size={16} className="text-[#1d9bf0]" />
              <h3 className="text-xs font-black text-white uppercase tracking-widest italic">Serviços Sugeridos</h3>
            </div>
            
            {loadingSuggestions ? (
              <div className="space-y-4">
                {[1, 2, 3].map(i => (
                  <div key={i} className="space-y-2 animate-pulse">
                    <div className="h-3 bg-[#272729] rounded w-2/3" />
                    <div className="h-2.5 bg-[#272729] rounded w-full" />
                  </div>
                ))}
              </div>
            ) : suggestedServices.length === 0 ? (
              <p className="text-[10px] text-[#818384] uppercase tracking-widest font-black italic">Nenhum serviço sugerido</p>
            ) : (
              <div className="space-y-3">
                {suggestedServices.slice(0, 3).map((service, idx) => (
                  <div key={idx} className="bg-[#272729]/30 p-3 rounded-sm border border-[#343536]/50 hover:border-[#1d9bf0]/30 transition-all flex flex-col justify-between">
                    <div>
                      <div className="flex items-center gap-2 mb-1.5">
                        <span className="text-[8px] font-black text-[#1d9bf0] uppercase tracking-widest bg-[#1d9bf0]/10 px-1.5 py-0.5 rounded-sm">RECOMENDADO</span>
                        <span className="text-[8px] font-black text-[#818384] uppercase tracking-widest">{service.duration}</span>
                      </div>
                      <h4 className="text-[11px] font-black text-white uppercase tracking-tight italic line-clamp-1">{service.title}</h4>
                      <p className="text-[9px] text-[#818384] uppercase tracking-widest font-bold mt-0.5 line-clamp-1">por {service.businessName}</p>
                    </div>
                    <div className="mt-3 pt-2.5 border-t border-[#343536]/30 flex items-center justify-between">
                      <span className="text-[10px] font-black text-[#1d9bf0]">{service.price} {service.currency || 'EUR'}</span>
                      <button 
                        onClick={() => {
                          if (service.businessId === profile.id) {
                            handleBookClick(service.id);
                          } else {
                            navigate(`/specialists/${service.businessId}`);
                          }
                        }}
                        className="px-2.5 py-1 bg-[#272729] hover:bg-[#343536] text-white border border-[#343536] transition-all rounded-sm font-black text-[8px] uppercase tracking-widest italic"
                      >
                        Agendar
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* 3. Comunidades Relacionadas */}
          <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-5 shadow-sm">
            <div className="flex items-center gap-2 mb-4 border-b border-[#343536] pb-3">
              <Globe size={16} className="text-[#1d9bf0]" />
              <h3 className="text-xs font-black text-white uppercase tracking-widest italic">Comunidades Relacionadas</h3>
            </div>
            
            {loadingSuggestions ? (
              <div className="space-y-4">
                {[1, 2, 3].map(i => (
                  <div key={i} className="flex items-center gap-3 animate-pulse">
                    <div className="w-8 h-8 bg-[#272729] rounded" />
                    <div className="flex-1 h-3 bg-[#272729] rounded" />
                  </div>
                ))}
              </div>
            ) : relatedCommunities.length === 0 ? (
              <p className="text-[10px] text-[#818384] uppercase tracking-widest font-black italic">Sem comunidades no momento</p>
            ) : (
              <div className="space-y-3">
                {relatedCommunities.slice(0, 3).map((group) => (
                  <div key={group.id} className="flex items-center justify-between gap-3 bg-[#272729]/30 p-2.5 rounded-sm border border-[#343536]/50 hover:border-[#1d9bf0]/30 transition-all">
                    <Link to={`/groups?id=${group.id}`} className="flex items-center gap-2.5 min-w-0 flex-1">
                      <div className="w-8 h-8 rounded-sm bg-[#1d9bf0]/10 text-[#1d9bf0] border border-[#1d9bf0]/20 flex items-center justify-center shrink-0">
                        <Globe size={14} />
                      </div>
                      <span className="text-[11px] font-black text-[#d7dadc] truncate uppercase tracking-widest italic">{group.name}</span>
                    </Link>
                    <button 
                      onClick={() => navigate(`/groups?id=${group.id}`)}
                      className="p-1.5 text-[#818384] hover:text-white transition-colors"
                    >
                      <Plus size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Featured Section */}
          <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-6 shadow-sm">
            <h3 className="text-sm font-black mb-4 text-white uppercase tracking-widest italic">{t('featured') || 'Destaques'}</h3>
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 3, 4, 5, 6].map(i => (
                <div key={i} className="aspect-square rounded-sm bg-[#272729] overflow-hidden border border-[#343536] flex items-center justify-center">
                  <ImageIcon size={24} className="text-white/10" />
                </div>
              ))}
            </div>
          </div>

        </div> {/* lg:col-span-4 space-y-6 */}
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
              className="relative w-full max-w-lg bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden flex flex-col max-h-[90vh]"
            >
              <div className="p-6 border-b border-[#343536] flex items-center justify-between shrink-0">
                <h3 className="text-sm font-black tracking-widest uppercase italic text-white">{t('createService')}</h3>
                <button onClick={() => setShowCreateService(false)} className="p-2 hover:bg-[#272729] rounded-sm transition-colors text-[#818384]">
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-6 overflow-y-auto scrollbar-hide">
                <div>
                  <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest mb-2 block italic">{t('serviceName')}</label>
                  <input 
                    type="text" 
                    value={newService.name}
                    onChange={(e) => setNewService({ ...newService, name: e.target.value })}
                    className="w-full bg-[#272729] border border-[#343536] rounded-sm p-3 text-sm outline-none focus:border-[#1d9bf0]/50 transition-all text-white italic"
                    placeholder={t('serviceNamePlaceholder')}
                  />
                </div>
                <div>
                  <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest mb-2 block italic">{t('description')}</label>
                  <textarea 
                    value={newService.description}
                    onChange={(e) => setNewService({ ...newService, description: e.target.value })}
                    rows={3}
                    className="w-full bg-[#272729] border border-[#343536] rounded-sm p-3 text-sm outline-none focus:border-[#1d9bf0]/50 transition-all resize-none text-white italic"
                    placeholder={t('serviceDescriptionPlaceholder')}
                  />
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest mb-2 block italic">{t('price')}</label>
                    <div className="flex gap-2">
                      <select 
                        value={newService.currency}
                        onChange={(e) => setNewService({ ...newService, currency: e.target.value })}
                        className="bg-[#272729] border border-[#343536] rounded-sm p-3 text-xs outline-none focus:border-[#1d9bf0]/50 transition-all text-white italic"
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
                        className="flex-1 bg-[#272729] border border-[#343536] rounded-sm p-3 text-sm outline-none focus:border-[#1d9bf0]/50 transition-all text-white italic"
                        placeholder="0.00"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest mb-2 block italic">{t('duration')}</label>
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
                        className="bg-[#272729] border border-[#343536] rounded-sm p-3 text-xs outline-none focus:border-[#1d9bf0]/50 transition-all text-white italic"
                      >
                        <option value="minutes">{t('minutes')}</option>
                        <option value="hours">{t('hours')}</option>
                        <option value="days">{t('days')}</option>
                        <option value="months">{t('months')}</option>
                      </select>
                      <select 
                        value={newService.durationValue}
                        onChange={(e) => setNewService({ ...newService, durationValue: e.target.value })}
                        className="flex-1 bg-[#272729] border border-[#343536] rounded-sm p-3 text-sm outline-none focus:border-[#1d9bf0]/50 transition-all text-white italic"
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
                  <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest mb-2 block italic">{t('availableDays')}</label>
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
                    {['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'].map(day => (
                      <label key={day} className="flex items-center gap-2 p-2 bg-[#272729] border border-[#343536] rounded-sm cursor-pointer hover:border-[#1d9bf0]/50 transition-colors">
                        <input 
                          type="checkbox" 
                          checked={newService.availableDays.includes(day)}
                          onChange={(e) => {
                            const days = e.target.checked 
                              ? [...newService.availableDays, day]
                              : newService.availableDays.filter(d => d !== day);
                            setNewService({ ...newService, availableDays: days });
                          }}
                          className="w-4 h-4 rounded-sm border-[#343536] bg-[#1a1a1b] text-[#1d9bf0] focus:ring-[#1d9bf0]"
                        />
                        <span className="text-xs text-white italic uppercase tracking-widest font-black">{t(day.toLowerCase())}</span>
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest mb-2 block italic">{t('availableHours')}</label>
                  <div className="grid grid-cols-4 md:grid-cols-6 gap-2 max-h-40 overflow-y-auto pr-2 scrollbar-hide italic">
                    {Array.from({ length: 24 }).map((_, i) => {
                      const hour = `${i.toString().padStart(2, '0')}:00`;
                      return (
                        <label key={hour} className="flex items-center gap-2 p-2 bg-[#272729] border border-[#343536] rounded-sm cursor-pointer hover:border-[#1d9bf0]/50 transition-colors">
                          <input 
                            type="checkbox" 
                            checked={newService.availableHours.includes(hour)}
                            onChange={(e) => {
                              const hours = e.target.checked 
                                ? [...newService.availableHours, hour].sort()
                                : newService.availableHours.filter(h => h !== hour);
                              setNewService({ ...newService, availableHours: hours });
                            }}
                            className="w-4 h-4 rounded-sm border-[#343536] bg-[#1a1a1b] text-[#1d9bf0] focus:ring-[#1d9bf0]"
                          />
                          <span className="text-[10px] text-white font-black">{hour}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              </div>
              <div className="p-6 bg-[#272729] flex items-center justify-end gap-3 border-t border-[#343536]">
                <button 
                  onClick={() => setShowCreateService(false)}
                  className="px-6 py-2.5 text-[10px] font-black text-[#818384] hover:text-white transition-colors uppercase tracking-widest italic"
                >
                  {t('cancel')}
                </button>
                <button 
                  onClick={handleCreateService}
                  disabled={isSubmitting || !newService.name || !newService.price}
                  className="px-8 py-2.5 bg-milk text-slate-900 font-black rounded-sm hover:opacity-90 transition-colors flex items-center gap-2 disabled:opacity-50 text-[10px] uppercase tracking-widest italic shadow-lg"
                >
                  {isSubmitting ? <Loader2 size={18} className="animate-spin" /> : <Check size={18} />}
                  {t('create')}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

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
              className="relative w-full max-w-lg bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden"
            >
              <div className="p-6 border-b border-[#343536] flex items-center justify-between shadow-sm">
                <h3 className="text-sm font-black tracking-widest uppercase italic text-white italic">
                  {contactRecipient ? `${t('contact')} ${contactRecipient.name}` : `${t('contact')} ${profile.name}`}
                </h3>
                <button 
                  onClick={() => {
                    setShowContactModal(false);
                    setContactRecipient(null);
                  }} 
                  className="p-2 hover:bg-[#272729] rounded-sm transition-colors text-[#818384]"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-4">
                <div className="p-4 bg-[#1d9bf0]/10 border border-[#1d9bf0]/20 rounded-sm flex items-start gap-3">
                  <Shield className="text-[#1d9bf0] shrink-0" size={20} />
                  <p className="text-[10px] text-[#1d9bf0] font-black uppercase tracking-widest leading-relaxed italic">
                    {t('chatSafetyWarning')}
                  </p>
                </div>
                
                <textarea 
                  placeholder={t('typeYourMessage')}
                  className="w-full bg-[#272729] border border-[#343536] focus:border-[#1d9bf0]/50 text-sm resize-none h-32 rounded-sm px-4 py-3 placeholder:text-[#818384] outline-none transition-all text-white italic"
                  value={contactMessage}
                  onChange={(e) => setContactMessage(e.target.value)}
                  autoFocus
                />
                
                <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#343536]">
                  <button 
                    onClick={() => {
                      setShowContactModal(false);
                      setContactRecipient(null);
                    }}
                    className="px-6 py-2 text-[10px] font-black text-[#818384] hover:text-white transition-colors uppercase tracking-widest italic"
                  >
                    {t('cancel')}
                  </button>
                  <button 
                    onClick={handleSendMessage}
                    disabled={sendingMessage || !contactMessage.trim()}
                    className="px-8 py-2.5 bg-milk text-slate-900 font-black rounded-sm text-[10px] hover:opacity-90 transition-colors flex items-center gap-2 disabled:opacity-50 uppercase tracking-widest shadow-lg italic"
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
              className="relative w-full max-w-lg bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden"
            >
              <div className="p-6 border-b border-[#343536] flex items-center justify-between">
                <h3 className="text-sm font-black tracking-widest uppercase italic text-white">{t('evaluate')} {profile.name}</h3>
                <button onClick={() => setShowReviewModal(false)} className="p-2 hover:bg-[#272729] rounded-sm transition-colors text-[#818384]">
                  <X size={20} />
                </button>
              </div>
              <div className="p-6 space-y-6">
                <div className="flex flex-col items-center gap-4">
                  <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest italic">{t('yourRating')}</label>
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
                            star <= newReview.rating ? "fill-[#1d9bf0] text-[#1d9bf0]" : "text-[#343536]"
                          )} 
                        />
                      </button>
                    ))}
                  </div>
                </div>
                
                <div>
                  <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest mb-2 block italic">{t('yourComment')}</label>
                  <textarea 
                    placeholder={t('reviewPlaceholder')}
                    className="w-full bg-[#272729] border border-[#343536] focus:border-[#1d9bf0]/50 text-sm resize-none h-32 rounded-sm px-4 py-3 placeholder:text-[#818384] outline-none transition-all text-white italic"
                    value={newReview.comment}
                    onChange={(e) => setNewReview({ ...newReview, comment: e.target.value })}
                  />
                </div>
                
                <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#343536]">
                  <button 
                    onClick={() => setShowReviewModal(false)}
                    className="px-6 py-2 text-[10px] font-black text-[#818384] hover:text-white transition-colors uppercase tracking-widest italic"
                  >
                    {t('cancel')}
                  </button>
                  <button 
                    onClick={handleSubmitReview}
                    disabled={submittingReview || !newReview.comment.trim()}
                    className="px-8 py-2.5 bg-milk text-slate-900 font-black rounded-sm text-[10px] hover:opacity-90 transition-colors flex items-center gap-2 disabled:opacity-50 uppercase tracking-widest italic shadow-lg"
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
              className="bg-[#1a1a1b] border border-[#343536] rounded-sm w-full max-w-4xl max-h-[90vh] overflow-y-auto scrollbar-hide"
            >
              <div className="p-6 border-b border-[#343536] flex items-center justify-between sticky top-0 bg-[#1a1a1b] z-10 shadow-sm">
                <h2 className="text-sm font-black tracking-widest uppercase italic text-white">{t('editBusinessProfile')}</h2>
                <button onClick={() => setIsEditing(false)} className="p-2 hover:bg-[#272729] rounded-sm transition-colors text-[#818384]">
                  <X size={20} />
                </button>
              </div>
              
              <div className="p-8 space-y-8">
                <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
                  <div className="space-y-6">
                    <div className="space-y-2">
                      <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest ml-1 italic">{t('businessNameLabel')}</label>
                      <input 
                        type="text"
                        className="w-full px-4 py-3 bg-[#272729] border border-[#343536] rounded-sm focus:outline-none focus:border-[#1d9bf0]/50 transition-colors text-sm text-white italic"
                        value={editForm.business_name}
                        onChange={(e) => setEditForm({ ...editForm, business_name: e.target.value })}
                      />
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest ml-1 italic">{t('continent')}</label>
                        <div className="relative">
                          <Globe className="absolute left-4 top-1/2 -translate-y-1/2 text-[#818384]" size={18} />
                          <select 
                            value={editForm.continent_id}
                            onChange={handleContinentChange}
                            className="w-full pl-12 pr-4 py-3 bg-[#272729] border border-[#343536] rounded-sm focus:outline-none focus:border-[#1d9bf0]/50 transition-colors text-sm appearance-none text-white italic"
                          >
                            <option value="">{t('selectContinent')}</option>
                            {continents.map(c => (
                              <option key={c.id} value={c.id}>{c.name}</option>
                            ))}
                          </select>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest ml-1 italic">{t('country')}</label>
                        <div className="relative">
                          <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-[#818384]" size={18} />
                          <select 
                            value={editForm.country_id}
                            onChange={handleCountryChange}
                            className="w-full pl-12 pr-4 py-3 bg-[#272729] border border-[#343536] rounded-sm focus:outline-none focus:border-[#1d9bf0]/50 transition-colors text-sm appearance-none disabled:opacity-50 text-white italic"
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
                      <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest ml-1 italic">{t('businessAddressLabel')}</label>
                      <div className="relative">
                        <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 text-[#818384]" size={18} />
                        <input 
                          type="text"
                          className="w-full pl-12 pr-4 py-3 bg-[#272729] border border-[#343536] rounded-sm focus:outline-none focus:border-[#1d9bf0]/50 transition-colors text-sm text-white italic"
                          value={editForm.address}
                          onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest ml-1 italic">{t('email')}</label>
                        <div className="relative">
                          <Mail className="absolute left-4 top-1/2 -translate-y-1/2 text-[#818384]" size={18} />
                          <input 
                            type="email"
                            className="w-full pl-12 pr-4 py-3 bg-[#272729] border border-[#343536] rounded-sm focus:outline-none focus:border-[#1d9bf0]/50 transition-colors text-sm text-white italic"
                            value={editForm.email}
                            onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                          />
                        </div>
                      </div>
                      <div className="space-y-2">
                        <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest ml-1 italic">{t('phone')}</label>
                        <div className="relative">
                          <Phone className="absolute left-4 top-1/2 -translate-y-1/2 text-[#818384]" size={18} />
                          <input 
                            type="tel"
                            className="w-full pl-12 pr-4 py-3 bg-[#272729] border border-[#343536] rounded-sm focus:outline-none focus:border-[#1d9bf0]/50 transition-colors text-sm text-white italic"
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
                      <label className="text-[10px] font-black text-[#818384] uppercase tracking-widest ml-1 italic">{t('bio')}</label>
                      <textarea 
                        className="w-full px-4 py-3 bg-[#272729] border border-[#343536] rounded-sm focus:outline-none focus:border-[#1d9bf0]/50 transition-colors text-sm h-32 resize-none text-white italic"
                        value={editForm.bio}
                        onChange={(e) => setEditForm({ ...editForm, bio: e.target.value })}
                      />
                    </div>
                  </div>
                </div>

                <div className="flex items-center justify-end gap-3 pt-6 border-t border-[#343536]">
                  <button 
                    onClick={() => setIsEditing(false)}
                    className="px-6 py-2 text-[10px] font-black text-[#818384] hover:text-white transition-colors uppercase tracking-widest italic"
                  >
                    {t('cancel')}
                  </button>
                  <button 
                    onClick={() => setShowEditConfirmation(true)}
                    className="px-8 py-2.5 bg-[#1d9bf0] text-black font-black rounded-sm text-[10px] hover:opacity-90 transition-colors uppercase tracking-widest italic shadow-lg"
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
              className="bg-[#1a1a1b] border border-[#343536] rounded-sm w-full max-w-md p-8 text-center"
            >
              <AlertCircle className="text-[#1d9bf0] mx-auto mb-6" size={40} />
              <h2 className="text-xl font-black mb-4 uppercase tracking-widest italic text-white">{t('editConfirmationTitle')}</h2>
              <p className="text-[#818384] mb-8 leading-relaxed italic uppercase font-black text-[10px] tracking-widest">
                {t('editConfirmationDesc')}
              </p>
              
              <div className="space-y-3">
                <button 
                  onClick={handleSaveProfile}
                  disabled={isSaving}
                  className="w-full py-4 bg-milk text-slate-900 font-black rounded-sm hover:opacity-90 transition-all flex items-center justify-center gap-2 disabled:opacity-50 text-[10px] uppercase tracking-widest italic shadow-lg"
                >
                  {isSaving ? <Loader2 size={20} className="animate-spin" /> : <CheckCircle size={20} />}
                  {t('iAgreeUpdate')}
                </button>
                <button 
                  onClick={() => setShowEditConfirmation(false)}
                  className="w-full py-4 bg-[#272729] text-white font-black rounded-sm hover:bg-[#343536] transition-all text-[10px] uppercase tracking-widest italic border border-[#343536]"
                >
                  {t('cancel')}
                </button>
              </div>
              <p className="text-[9px] text-[#818384] mt-6 uppercase tracking-widest opacity-50 italic">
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
                alt="Full post content" 
                className="max-w-full max-h-full object-contain rounded-lg shadow-2xl"
                referrerPolicy="no-referrer"
              />
              <button 
                onClick={() => setSelectedImage(null)}
                className="absolute -top-12 right-0 p-2 text-white/70 hover:text-white transition-colors"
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
              className="relative w-full max-w-md bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 shadow-2xl text-center z-10"
              onClick={(e) => e.stopPropagation()}
            >
              <AlertTriangle className="text-[#1d9bf0] mx-auto mb-6" size={40} />
              <h3 className="text-sm font-black text-white mb-3 tracking-widest uppercase italic">
                {t('activationRejected')}
              </h3>
              <p className="text-[#818384] text-[10px] font-black uppercase tracking-widest italic leading-relaxed mb-8 px-4">
                {t('activationRejectedDesc')}
              </p>
              <div className="flex flex-col gap-3">
                <button 
                  onClick={() => {
                    setShowRejectedModal(false);
                    navigate('/messages');
                  }}
                  className="w-full py-3 bg-[#1d9bf0] text-black font-black uppercase tracking-widest text-[10px] rounded-sm hover:bg-[#1d9bf0] transition-all flex items-center justify-center gap-2 shadow-lg active:scale-95 italic"
                >
                  <MessageSquare size={16} />
                  {t('contactSupport')}
                </button>
                <button 
                  onClick={() => setShowRejectedModal(false)}
                  className="w-full py-3 bg-[#272729] text-[#818384] font-black uppercase tracking-widest text-[10px] rounded-sm hover:bg-[#343536] hover:text-white transition-all active:scale-95 italic border border-[#343536]"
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
