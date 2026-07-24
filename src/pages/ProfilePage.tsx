import React, { useState, useEffect } from 'react';
import { User, Users, MapPin, Calendar, Settings, Edit3, Grid, MessageSquare, Share2, CheckCircle2, CheckCircle, Shield, MoreHorizontal, Copy, Check, Loader2, Briefcase, AlertCircle, Clock, PlusCircle, Send, Image as ImageIcon, X, Plane, MessageCircle, Trash2, Bookmark, Video, Smile, ShoppingBag, Zap, Save, Ticket, Search, Sparkles, Wallet, BookOpen, LayoutDashboard, Compass } from 'lucide-react';
import { Avatar } from '../components/Avatar';
import { motion, AnimatePresence } from 'motion/react';
import { cn, extractYouTubeUrl } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { businessCache } from '../lib/businessCache';
import { Skeleton, PostSkeleton, ProfileSkeleton } from '../components/ui/Skeleton';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { Editor } from '@tiptap/react';
import { PostCard } from '../components/PostCard';
import { RichTextEditor, RichTextToolbar } from '../components/RichTextEditor';
import { TurismoJourneyFeedCard } from '../components/TurismoJourneyFeedCard';

export function ProfilePage() {
  const { id: profileId } = useParams();
  const { t, setLanguage } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [copied, setCopied] = useState(false);
  const [session, setSession] = useState<any>(null);
  const [geminiKey, setGeminiKey] = useState(localStorage.getItem('GEMINI_API_KEY') || '');
  const [showCreatePost, setShowCreatePost] = useState(false);
  const [newPostContent, setNewPostContent] = useState('');
  const [newPostTitle, setNewPostTitle] = useState('');
  const [newPostImage, setNewPostImage] = useState<string | null>(null);
  const [newPostVideoUrl, setNewPostVideoUrl] = useState('');
  const [postType, setPostType] = useState<'image' | 'video'>('image');
  const [editor, setEditor] = useState<Editor | null>(null);
  const [selectedGroupIds, setSelectedGroupIds] = useState<string[]>([]);
  const [allCommunityGroups, setAllCommunityGroups] = useState<any[]>([]);
  const [groupSearchQuery, setGroupSearchQuery] = useState('');

  const [activeTab, setActiveTab] = useState<'posts' | 'reservations' | 'saved' | 'journey'>('posts');
  const [isActivating, setIsActivating] = useState(false);
  const [activationRequestSent, setActivationRequestSent] = useState(false);
  const [showRejectedModal, setShowRejectedModal] = useState(false);
  const [isUploading, setIsUploading] = useState(false);
  const [ads, setAds] = useState<any[]>([]);
  const [currentAdIndex, setCurrentAdIndex] = useState(0);

  useEffect(() => {
    const fetchGroups = async () => {
      const { data } = await supabase.from('community_groups').select('id, name').order('name');
      if (data) setAllCommunityGroups(data);
    };
    fetchGroups();
  }, []);

  useEffect(() => {
    const youtubeUrl = extractYouTubeUrl(newPostContent);
    if (youtubeUrl && postType !== 'video') {
      setPostType('video');
      setNewPostVideoUrl(youtubeUrl);
    }
  }, [newPostContent, postType]);

  useEffect(() => {
    supabase.auth.getSession().then(({ data: { session } }) => {
      setSession(session || null);
      if (!profileId || profileId === session?.user?.id) {
        setActiveTab('journey');
      }
    });
  }, [profileId]);

  const sessionUser = session?.user;
  const effectiveId = profileId || sessionUser?.id;
  const isOwnProfile = !profileId || profileId === sessionUser?.id;

  const { data: profile, isLoading: loadingProfile } = useQuery({
    queryKey: ['profile', effectiveId],
    queryFn: async () => {
      if (!effectiveId) return null;
      const { data, error } = await supabase
        .from('profiles')
        .select('*')
        .eq('id', effectiveId)
        .single();
      if (error) throw error;
      return data;
    },
    enabled: !!effectiveId,
    staleTime: 1000 * 60 * 5,
  });

  useEffect(() => {
    if (profile) {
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
              const continentMatch = !ad.target_continent || ad.target_continent === profile.continent;
              const countryMatch = !ad.target_country || ad.target_country === profile.country;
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
  }, [profile]);

  useEffect(() => {
    if (ads.length > 1) {
      const timer = setInterval(() => {
        setCurrentAdIndex((prev) => (prev + 1) % ads.length);
      }, 10000);
      return () => clearInterval(timer);
    }
  }, [ads]);

  const { data: businessProfile } = useQuery({
    queryKey: ['business-profile', effectiveId],
    queryFn: async () => {
      if (!effectiveId) return null;
      const { data, error } = await supabase
        .from('business_profiles')
        .select('*')
        .eq('owner_id', effectiveId)
        .single();
      if (error && error.code !== 'PGRST116') throw error;
      return data;
    },
    enabled: !!effectiveId,
    staleTime: 1000 * 60 * 10,
  });

  const { data: activationRequest } = useQuery({
    queryKey: ['activation-request', businessProfile?.id],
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

  const { data: savedItems, isLoading: loadingSaved } = useQuery({
    queryKey: ['saved-items', effectiveId],
    queryFn: async () => {
      if (!effectiveId) return [];
      const { data, error } = await supabase
        .from('saved_items')
        .select(`
          *,
          post:posts(
            *,
            business:business_profiles(id, business_name, logo_url)
          ),
          job:jobs(
            *,
            author:profiles(full_name, avatar_url)
          ),
          accommodation:accommodations(
            *,
            profiles:owner_id(full_name, avatar_url)
          ),
          message:messages(
            *,
            sender:sender_id(full_name, avatar_url)
          ),
          direct_message:direct_messages(
            *,
            sender:sender_id(full_name, avatar_url)
          )
        `)
        .eq('user_id', effectiveId)
        .order('created_at', { ascending: false });
      if (error) throw error;
      return data;
    },
    enabled: !!effectiveId,
  });

  const { data: userPosts, isLoading: loadingPosts } = useQuery({
    queryKey: ['user-posts', effectiveId],
    queryFn: async () => {
      if (!effectiveId) return [];
      const { data, error } = await supabase
        .from('posts')
        .select(`
          *,
          author:profiles(name:full_name, avatar:avatar_url, role),
          business:business_profiles(id, name:business_name, avatar:logo_url, is_verified),
          stamps:stamps(author_id),
          comments:comments(id)
        `)
        .eq('author_id', effectiveId)
        .is('business_id', null)
        .order('created_at', { ascending: false });
      
      if (error) throw error;

      return data.map((post: any) => {
        const isBusinessPost = !!post.business_id && !!post.business;
        const authorName = isBusinessPost ? post.business.name : (post.author?.name || t('anonymous'));
        const handle = `@${(authorName || 'anonymous').toLowerCase().replace(/\s+/g, '')}`;
        const isStamped = sessionUser ? post.stamps?.some((s: any) => s.author_id === sessionUser.id) : false;
        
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
          likes: post.stamps?.length || 0,
          comments: post.comments?.length || 0,
          timestamp: post.created_at,
          isStamped: isStamped,
        };
      });
    },
    enabled: !!effectiveId,
    staleTime: 1000 * 60 * 5,
  });

  const { data: userJourneys, isLoading: loadingJourneys } = useQuery({
    queryKey: ['user-journeys', effectiveId],
    queryFn: async () => {
      if (!effectiveId) return [];
      const { data, error } = await supabase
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
        .order('created_at', { ascending: false });
      
      if (error) throw error;
      return (data || []).map((j: any) => {
        const authorName = j.profiles?.full_name || t('anonymous') || 'Usuário';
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

  const { data: userBookings, isLoading: loadingBookings } = useQuery({
    queryKey: ['user-bookings', effectiveId],
    queryFn: async () => {
      if (!effectiveId) return [];
      const { data, error } = await supabase
        .from('bookings')
        .select(`
          *,
          business:business_profiles(id, business_name, logo_url, owner_id),
          service:services(id, title, price, currency)
        `)
        .eq('user_id', effectiveId)
        .order('booking_date', { ascending: false });
      if (error) throw error;
      return data;
    },
    enabled: !!effectiveId,
  });

  const { data: userJoinedGroups } = useQuery({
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

  const createPostMutation = useMutation({
    mutationFn: async ({ title, content, image }: { title: string; content: string; image: string | null }) => {
      if (!sessionUser) return;
      const { error } = await supabase
        .from('posts')
        .insert({
          author_id: sessionUser.id,
          title: title,
          content: content,
          image_url: image
        });
      if (error) throw error;
    },
    onSuccess: () => {
      setNewPostContent('');
      setNewPostTitle('');
      setNewPostImage(null);
      setShowCreatePost(false);
      queryClient.invalidateQueries({ queryKey: ['posts'] });
      if (sessionUser) {
        queryClient.invalidateQueries({ queryKey: ['user-posts', sessionUser.id] });
      }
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
      queryClient.invalidateQueries({ queryKey: ['user-bookings'] });
    },
  });

  const handleCreatePost = async () => {
    if (postType === 'image' && !newPostContent.trim()) return;
    if (postType === 'video' && !newPostVideoUrl.trim()) return;
    
    if (postType === 'video') {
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
        
        addToast(t('postCreated'), 'success');
        setNewPostContent('');
        setNewPostTitle('');
        setNewPostVideoUrl('');
        setSelectedGroupIds([]);
        setShowCreatePost(false);
        queryClient.invalidateQueries({ queryKey: ['user-posts', effectiveId] });
      } catch (err) {
        console.error('Error submitting video post:', err);
        addToast(t('errorPosting'), 'error');
      }
    } else {
      createPostMutation.mutate({ title: newPostTitle, content: newPostContent, image: newPostImage });
    }
  };

  const handlePostImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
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
      console.error('Error uploading post image:', error);
      addToast(t('errorUploadingImage'), 'error');
    } finally {
      setIsUploading(false);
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

  if (loadingProfile) {
    return (
      <div className="min-h-screen bg-[#0a0a0b] text-white p-4">
        <div className="max-w-5xl mx-auto space-y-8">
          <ProfileSkeleton />
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
            <div className="lg:col-span-4">
              <div className="bg-[#1a1a1b] p-6 rounded-xl space-y-4">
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
      <div className="min-h-screen bg-[#0a0a0b] flex items-center justify-center text-white">
        <p>{t('profileNotFound')}</p>
      </div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.95 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: "spring", stiffness: 260, damping: 20 }}
      className="min-h-screen bg-[#0a0a0b] text-[#e9edef] overflow-y-auto overflow-x-hidden"
    >
      <div className="max-w-7xl mx-auto px-4 lg:px-8 pt-4">
        {/* Main Content (Split Layout starting from top) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 pb-20">
          
          {/* Left Column (Banner, Profile Info, Navigation Tabs, and Dynamic Content) */}
          <div className="lg:col-span-8 space-y-6">
            
            {/* Banner Area - Flat Sleek Dark bg */}
            <div className="h-40 md:h-56 w-full relative overflow-hidden bg-[#272729] border border-[#343536] rounded-lg shadow-md">
              
              {ads.length > 0 && (
                <AnimatePresence mode="wait">
                  <motion.div
                    key={currentAdIndex}
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 1 }}
                    className="w-full h-full relative"
                  >
                    {ads[currentAdIndex].type === 'image' ? (
                      <img 
                        src={ads[currentAdIndex].image_url} 
                        alt="Ad" 
                        className="w-full h-full object-cover"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-full h-full flex flex-col items-center justify-center bg-[#001f3f]/80 text-center p-4">
                        <h2 className="text-xl md:text-2xl font-black text-white mb-1 tracking-tighter uppercase line-clamp-1">{ads[currentAdIndex].title}</h2>
                        <p className="max-w-2xl text-white/80 text-xs font-medium mb-2 leading-relaxed line-clamp-1 md:line-clamp-2">{ads[currentAdIndex].content}</p>
                      </div>
                    )}
                    <div className="absolute top-2 right-2 bg-black/40 backdrop-blur-md text-[8px] font-black uppercase tracking-[0.2em] text-white/40 px-2 py-0.5 rounded-full border border-white/5 z-10">
                      {t('sponsored')}
                    </div>
                  </motion.div>
                </AnimatePresence>
              )}

              <button 
                onClick={() => navigate(-1)}
                className="absolute top-4 left-4 p-2 bg-black/40 backdrop-blur-md rounded-full text-white hover:bg-black/60 transition-all z-20"
              >
                <Plane size={18} />
              </button>
            </div>

            {/* Profile Info & Tabs Container */}
            <div className="bg-transparent">
              {/* Profile Identity Section */}
              <div className="relative flex flex-col md:flex-row md:items-end gap-6 pb-6 mt-[-40px]">
                {/* Avatar */}
                <div className="relative flex-shrink-0">
                  <div className="w-20 h-20 rounded-full border-4 border-[#1a1a1b] overflow-hidden bg-[#272729] shadow-2xl">
                    <Avatar src={profile.avatar_url} className="w-full h-full object-cover" />
                  </div>
                  {profile.role === 'admin' && (
                    <div className="absolute bottom-0 right-0 bg-[#1d9bf0] rounded-full p-1 border-2 border-[#1a1a1b]">
                      <CheckCircle2 size={12} className="text-white fill-[#1d9bf0]" />
                    </div>
                  )}
                </div>

                {/* Name and Actions */}
                <div className="flex-1 pb-2">
                  <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
                    <div className="space-y-2">
                      <h1 className="text-[15px] font-black uppercase tracking-widest text-white italic">
                        {profile.full_name || 'DAVID CUMBO'}
                      </h1>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="bg-[#1d9bf0] text-black text-[10px] font-bold px-2 py-0.5 rounded uppercase">
                          Cidadão Tier 2
                        </span>
                        <span className="text-[#818384] text-[12px] font-medium uppercase tracking-wider">
                          u/{profile.full_name?.toLowerCase().replace(/\s+/g, '_') || 'david_uniao'}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isOwnProfile ? (
                        <>
                          <button 
                            onClick={() => navigate('/settings')}
                            className="bg-white text-black px-6 py-2 rounded-sm font-bold text-xs uppercase tracking-wider hover:bg-gray-200 transition-colors"
                          >
                            {t('editProfile') || 'Editar Perfil'}
                          </button>
                          <button 
                            onClick={() => navigate('/settings')}
                            className="p-2 bg-[#272729] text-[#818384] rounded-sm hover:text-white transition-colors border border-[#343536]"
                          >
                            <Settings size={20} />
                          </button>
                        </>
                      ) : (
                        <button 
                          onClick={() => navigate(`/messages?type=user&id=${profile.id}`)}
                          className="bg-[#1d9bf0] text-black px-8 py-2 rounded-sm font-black text-xs uppercase tracking-widest hover:opacity-90 transition-all border border-[#1d9bf0]/20 italic"
                        >
                          {t('message')}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Navigation Tabs */}
              <div className="border-t border-[#343536]">
                <div className="flex items-center justify-center gap-4 overflow-x-auto scrollbar-hide">
                  {[
                    { id: 'posts', label: t('posts') || 'Posts' },
                    { id: 'journey', label: t('journey') || 'Jornada' },
                    isOwnProfile && { id: 'saved', label: t('saved') || 'Salvos' },
                    isOwnProfile && { id: 'reservations', label: t('reservations') || 'Reservas' }
                  ].filter((tab): tab is { id: string; label: string } => !!tab).map((tab) => (
                    <button
                      key={tab.id}
                      onClick={() => setActiveTab(tab.id as any)}
                      className={cn(
                        "px-4 py-4 text-[10px] font-black uppercase tracking-[0.2em] transition-all relative whitespace-nowrap",
                        activeTab === tab.id 
                          ? "text-white bg-[#272729] rounded-t-sm" 
                          : "text-[#818384] hover:text-white"
                      )}
                    >
                      {tab.label}
                      {activeTab === tab.id && (
                        <motion.div 
                          layoutId="activeTabProfile"
                          className="absolute bottom-0 left-0 right-0 h-1 bg-[#1d9bf0]" 
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* Active Content Body */}
            <div className="mt-6">
              <AnimatePresence mode="wait">
                {activeTab === 'posts' && (
                  <motion.div 
                    key="posts"
                    exit={{ opacity: 0, y: 10 }}
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="space-y-6"
                  >
                    {isOwnProfile && (
                      <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-3">
                         <button 
                          onClick={() => setShowCreatePost(true)}
                          className="w-full p-2 bg-[#272729] hover:bg-[#343536] border border-[#343536] rounded-sm flex items-center gap-3 transition-colors group"
                        >
                          <div className="w-8 h-8 rounded-full bg-[#1a1a1b] border border-[#343536] flex items-center justify-center overflow-hidden">
                             <Avatar src={profile.avatar_url} className="w-full h-full" />
                          </div>
                          <span className="text-slate-500 text-xs font-medium">Crie um post...</span>
                        </button>
                      </div>
                    )}

                    {loadingPosts ? (
                      <div className="space-y-6">
                        <PostSkeleton />
                        <PostSkeleton />
                      </div>
                    ) : userPosts && userPosts.length > 0 ? (
                      <div className="space-y-4">
                        {userPosts.map((post: any) => (
                          <PostCard key={post.id} post={post} session={session} />
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-20 bg-[#1a1a1b] border border-[#343536] rounded-sm text-[#818384] italic">
                        {t('nadaParaMostrar') || 'Nada para mostrar aqui ainda...'}
                      </div>
                    )}
                  </motion.div>
                )}
                {activeTab === 'journey' && (
                  <motion.div 
                    key="journey"
                    exit={{ opacity: 0, scale: 0.98 }}
                    layout
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ type: 'spring', damping: 25, stiffness: 200 }}
                    className="space-y-6"
                  >
                    {isOwnProfile && (
                      <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-10 text-center relative overflow-hidden group shadow-xl shadow-black/20">
                        <div className="absolute top-0 right-0 p-4 opacity-10 group-hover:opacity-20 transition-opacity text-[#1d9bf0]">
                          <Sparkles size={120} className="-rotate-12" />
                        </div>
                        
                        <div className="relative z-10">
                          <div className="w-16 h-16 bg-[#030303] rounded-sm flex items-center justify-center mx-auto mb-8 border border-[#343536] group-hover:border-[#1d9bf0]/30 transition-all">
                            <MapPin className="text-[#1d9bf0]" size={28} />
                          </div>
                          
                          <h3 className="text-xs font-black text-white mb-2 uppercase tracking-widest italic">
                            {t('myJourney')}
                          </h3>
                          
                          <p className="text-[#818384] text-[9px] mb-10 max-w-sm mx-auto font-black uppercase tracking-widest italic leading-relaxed">
                            {t('roadmapRelocation')}
                          </p>
                          
                          <div className="flex flex-col sm:flex-row items-center justify-center gap-4">
                            <button 
                              onClick={() => navigate('/my-journey')}
                              className="w-full sm:w-auto px-8 py-3 bg-[#1d9bf0] border border-[#1d9bf0]/20 text-black rounded-sm font-black uppercase tracking-widest text-[9px] hover:opacity-90 transition-all flex items-center justify-center gap-2.5 italic"
                            >
                              <Zap size={14} />
                              {t('manageJourney')}
                            </button>
                            
                            <button 
                              onClick={() => navigate('/process')}
                              className="w-full sm:w-auto px-8 py-3 bg-[#030303] border border-[#343536] text-white rounded-sm font-black uppercase tracking-widest text-[9px] hover:opacity-85 transition-all flex items-center justify-center gap-2.5 italic"
                            >
                              <BookOpen size={14} />
                              {t('viewGuide')}
                            </button>
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Journeys List */}
                    <div className="space-y-4">
                      <div className="flex items-center justify-between border-b border-[#343536] pb-3">
                        <h3 className="text-[10px] font-black uppercase tracking-widest text-[#818384] italic flex items-center gap-1.5">
                          <Compass size={14} className="text-[#1d9bf0]" />
                          {isOwnProfile ? 'As Minhas Teias Interativas' : 'Teias Interativas / Experiências'}
                        </h3>
                        <span className="text-[10px] text-[#818384] font-bold">
                          {filteredJourneys.length} {filteredJourneys.length === 1 ? 'Jornada' : 'Jornadas'}
                        </span>
                      </div>

                      {loadingJourneys ? (
                        <div className="space-y-4">
                          <Skeleton className="h-40 w-full rounded-sm" />
                          <Skeleton className="h-40 w-full rounded-sm" />
                        </div>
                      ) : filteredJourneys.length > 0 ? (
                        <div className="space-y-4">
                          {filteredJourneys.map((journey: any) => (
                            <div key={journey.id} className="relative">
                              {isOwnProfile && journey.status === 'draft' && (
                                <div className="absolute top-2.5 right-2.5 z-20 bg-amber-500/10 border border-amber-500/20 text-amber-500 text-[8px] font-black uppercase tracking-wider px-2 py-0.5 rounded-sm italic">
                                  Rascunho
                                </div>
                              )}
                              <TurismoJourneyFeedCard journey={journey} session={session} />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div className="text-center py-16 bg-[#1a1a1b] border border-[#343536] rounded-sm text-[#818384] italic text-xs">
                          {isOwnProfile 
                            ? 'Ainda não publicou nenhuma teia interativa ou experiência.' 
                            : 'Este usuário ainda não publicou nenhuma teia interativa ou experiência.'}
                        </div>
                      )}
                    </div>
                  </motion.div>
                )}
                {activeTab === 'reservations' && isOwnProfile && (
                  <motion.div 
                    key="reservations"
                    exit={{ opacity: 0, scale: 0.98 }}
                    layout
                    initial={{ opacity: 0, scale: 0.98 }}
                    animate={{ opacity: 1, scale: 1 }}
                    className="space-y-4"
                  >
                  {loadingBookings ? (
                    <div className="space-y-4">
                      <Skeleton className="h-32 w-full rounded-sm" />
                      <Skeleton className="h-32 w-full rounded-sm" />
                    </div>
                  ) : userBookings.length === 0 ? (
                    <div className="py-20 text-center text-[#818384] italic bg-[#1a1a1b] border border-[#343536] rounded-sm">
                      {t('noReservationsYet')}
                    </div>
                  ) : (
                    <div className="space-y-4">
                      {userBookings.map((booking: any) => (
                          <div key={booking.id} className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-5 hover:border-[#818384] transition-all group">
                            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                              <div className="flex items-center gap-4">
                                <div className="w-14 h-14 rounded-sm bg-[#272729] border border-[#343536] overflow-hidden shrink-0">
                                  <Avatar src={booking.business?.logo_url} className="w-full h-full" />
                                </div>
                                <div>
                                  <h4 className="font-bold text-white text-sm uppercase tracking-tight">{booking.business?.business_name}</h4>
                                  <p className="text-[9px] text-[#1d9bf0] font-black uppercase tracking-widest mt-0.5 italic">{booking.service?.title}</p>
                                  <div className="flex items-center gap-2 mt-2">
                                    <span className={cn(
                                      "text-[8px] uppercase tracking-widest px-2 py-0.5 rounded-sm font-black border",
                                      booking.status === 'approved' && "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20",
                                      booking.status === 'pending' && "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20",
                                      booking.status === 'rejected' && "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
                                    )}>
                                      {booking.status === 'approved' ? t('confirmed') : 
                                       booking.status === 'rejected' ? t('rejected') : t('pending')}
                                    </span>
                                  </div>
                                </div>
                              </div>
                              
                              <div className="flex flex-col items-end gap-3 text-right">
                                <div className="flex items-center gap-3 text-[10px] font-black text-[#818384] bg-black/40 px-3 py-1.5 rounded-sm border border-[#343536] uppercase tracking-widest">
                                  <span className="text-white">{booking.booking_date}</span>
                                  <span className="opacity-30">|</span>
                                  <span className="text-white">{booking.booking_time}</span>
                                </div>
                                
                                <div className="flex items-center gap-2">
                                  {booking.status === 'approved' && (
                                    <Link 
                                      to={`/messages?type=user&id=${booking.business?.owner_id}`}
                                      className="px-4 py-2 bg-[#1d9bf0] border border-[#1d9bf0]/20 hover:opacity-90 text-black rounded-sm text-[9px] font-black uppercase tracking-widest transition-all italic"
                                    >
                                      {t('messageBusiness')}
                                    </Link>
                                  )}
                                  <button 
                                    onClick={() => {
                                      if(window.confirm(t('confirmDeleteBooking'))) {
                                        supabase.from('bookings').delete().eq('id', booking.id).then(() => {
                                          queryClient.invalidateQueries({ queryKey: ['user-bookings'] });
                                        });
                                      }
                                    }}
                                    className="p-2 text-[#818384] hover:text-[#1d9bf0] hover:bg-[#1d9bf0]/10 rounded-sm transition-all"
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                </div>
                              </div>
                            </div>
                          </div>
                      ))}
                    </div>
                  )}
                </motion.div>
              )}
              {activeTab === 'saved' && isOwnProfile && (
                <motion.div 
                  key="saved"
                  exit={{ opacity: 0 }}
                  layout
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  className="grid grid-cols-1 md:grid-cols-2 gap-4"
                >
                  {loadingSaved ? (
                    <Skeleton className="h-24 w-full" />
                  ) : savedItems?.length === 0 ? (
                    <div className="col-span-full py-20 text-center text-[#818384] italic bg-[#1a1a1b] border border-[#343536] rounded-sm">
                      {t('noSavedItems')}
                    </div>
                  ) : (
                    savedItems?.map((saved: any) => (
                      <div key={saved.id} className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 hover:border-[#818384] transition-colors group relative">
                        <div className="flex items-center justify-between mb-3">
                          <span className="text-[8px] font-black text-[#1d9bf0] uppercase tracking-widest px-2 py-0.5 bg-[#1d9bf0]/10 rounded-sm border border-[#1d9bf0]/20 italic">
                            {saved.item_type}
                          </span>
                          <button 
                            onClick={async () => {
                              const { error } = await supabase.from('saved_items').delete().eq('id', saved.id);
                              if (!error) queryClient.invalidateQueries({ queryKey: ['saved-items'] });
                            }}
                            className="p-1.5 hover:bg-[#1d9bf0]/10 text-[#818384] hover:text-[#1d9bf0] rounded-full transition-all"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                        <p className="text-sm text-[#d7dadc] line-clamp-2 font-bold uppercase tracking-tight italic">
                          {saved.item_type === 'post' ? saved.post?.title : t('savedItem')}
                        </p>
                        <Link 
                          to={saved.item_type === 'post' ? `/specialists/${saved.post?.business_id}?post=${saved.item_id}` : '#'} 
                          className="mt-4 inline-flex items-center gap-1 text-[#1d9bf0] text-[9px] font-black uppercase tracking-widest hover:underline italic"
                        >
                          {t('viewDetails')}
                        </Link>
                      </div>
                    ))
                  )}
                </motion.div>
              )}
              </AnimatePresence>
            </div>

          </div>

          {/* Right Sidebar */}
          <div className="lg:col-span-4 space-y-6">
            {/* Community Card */}
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden">
              <div className="h-12 bg-[#1d9bf0] relative font-[Inter]">
                <div className="absolute -bottom-4 left-4 w-10 h-10 bg-[#1d9bf0] rounded-sm border-2 border-[#1a1a1b] flex items-center justify-center font-black text-black text-xl italic shadow-xl">
                  †
                </div>
              </div>
              <div className="p-4 pt-6">
                <h3 className="text-lg font-black text-white italic tracking-tighter">r/UnitedAfrica</h3>
                <p className="text-[#818384] text-xs font-semibold mt-1 leading-tight">
                  Central de união dos 54 Estados Federados. Uma rede soberana para o progresso continental.
                </p>
                
                <div className="grid grid-cols-2 gap-4 mt-6">
                  <div>
                    <p className="text-xl font-black text-[#1d9bf0] tracking-tighter italic">54</p>
                    <p className="text-[10px] font-black text-[#818384] uppercase tracking-widest">Estados</p>
                  </div>
                  <div>
                    <p className="text-xl font-black text-[#1d9bf0] tracking-tighter italic">45.2M</p>
                    <p className="text-[10px] font-black text-[#818384] uppercase tracking-widest">Cidadãos</p>
                  </div>
                </div>

                <Link to="/countries" className="block w-full mt-6 py-2 bg-white text-center text-black font-black uppercase text-[10px] tracking-widest rounded-sm hover:bg-gray-200 transition-colors">
                  Unir-se ao estado
                </Link>
              </div>
            </div>

            {/* Marketplace Card */}
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden font-[Inter]">
              <div className="p-3 border-b border-[#343536] flex items-center justify-between bg-[#1d1d1e]">
                <h3 className="text-[10px] font-black text-[#1d9bf0] uppercase tracking-widest italic">{t('mercadoAfro') || 'Mercado de Emigrantes'}</h3>
                <Link to="/market" className="text-[10px] font-black text-[#818384] uppercase hover:text-white transition-colors">{t('verGanhos') || 'Ver Ganhos'}</Link>
              </div>
              <div className="p-2 space-y-2">
                {[
                  { name: 'Guia de Emigração para Portugal', price: 'E 45.0', img: 'https://images.unsplash.com/photo-1456513080510-7bf3a84b82f8?q=80&w=150' },
                  { name: 'Consultoria de Visto Individual', price: 'E 150.0', img: 'https://images.unsplash.com/photo-1521791136064-7986c2920216?q=80&w=150' }
                ].map((item, i) => (
                  <div key={i} className="flex gap-3 p-2 bg-[#272729] rounded-sm border border-[#343536] hover:border-[#818384] transition-colors group">
                    <div className="w-12 h-12 bg-[#1a1a1b] rounded-sm overflow-hidden border border-[#343536]">
                      <img src={item.img} alt={item.name} className="w-full h-full object-cover opacity-80 group-hover:opacity-100 transition-opacity" />
                    </div>
                    <div className="flex-1">
                      <h4 className="text-[11px] font-black text-[#d7dadc] uppercase leading-tight line-clamp-1 italic">{item.name}</h4>
                      <p className="text-[11px] font-black text-[#1d9bf0] mt-0.5">{item.price}</p>
                    </div>
                  </div>
                ))}
              </div>
              <div className="p-3 bg-[#151516] flex gap-2 border-t border-[#343536]">
                <button className="flex-1 py-1.5 px-2 border border-[#1d9bf0] text-[#1d9bf0] text-[8px] font-black uppercase rounded-sm hover:bg-[#1d9bf0]/10 transition-colors italic">
                   Guias Digitais
                </button>
                <button className="flex-1 py-1.5 px-2 border border-[#343536] text-[#818384] text-[8px] font-black uppercase rounded-sm hover:bg-white/5 transition-colors italic">
                   Consultorias
                </button>
              </div>
            </div>

            {/* My Groups Card */}
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden font-[Inter] shadow-xl shadow-black/20">
              <div className="p-3 border-b border-[#343536] flex items-center justify-between bg-[#1d1d1e]">
                <h3 className="text-[10px] font-black text-[#1d9bf0] uppercase tracking-widest italic flex items-center gap-2">
                  <Users size={12} className="text-[#1d9bf0]" />
                  {t('myGroups')}
                </h3>
                <Link to="/my-groups" className="text-[9px] font-black text-[#818384] uppercase hover:text-white transition-colors italic">
                  Ver Todos
                </Link>
              </div>
              <div className="p-2 space-y-1.5">
                {!userJoinedGroups || userJoinedGroups.length === 0 ? (
                  <div className="p-4 text-center bg-[#030303]/20 border border-[#343536] rounded-sm">
                    <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">Nenhum grupo encontrado</p>
                  </div>
                ) : (
                  userJoinedGroups.map((group: any) => (
                    <Link 
                      key={group.id}
                      to={`/chat-group/${group.id}`}
                      className="flex items-center gap-3 p-2 bg-[#272729] rounded-sm border border-[#343536] hover:border-[#818384] transition-colors group"
                    >
                      <div className="w-8 h-8 rounded-sm bg-[#1a1a1b] border border-[#343536] flex items-center justify-center text-sm font-bold text-[#d7dadc]">
                        {group.flag ? group.flag : group.name?.charAt(0).toUpperCase()}
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="text-[11px] font-black truncate text-[#d7dadc] uppercase tracking-wider italic">r/{group.name?.replace(/\s+/g, '')}</h4>
                        <span className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">Comunidade Ativa</span>
                      </div>
                    </Link>
                  ))
                )}
              </div>
            </div>

            {/* My Hired Services (Bookings) */}
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm overflow-hidden font-[Inter] shadow-xl shadow-black/20">
              <div className="p-3 border-b border-[#343536] flex items-center justify-between bg-[#1d1d1e]">
                <h3 className="text-[10px] font-black text-[#1d9bf0] uppercase tracking-widest italic flex items-center gap-2">
                  <Briefcase size={12} className="text-[#1d9bf0]" />
                  {t('services')}
                </h3>
              </div>
              <div className="p-2 space-y-1.5">
                {!userBookings || userBookings.length === 0 ? (
                  <div className="p-4 text-center bg-[#030303]/20 border border-[#343536] rounded-sm">
                    <p className="text-[9px] text-[#818384] font-black uppercase tracking-widest italic">Nenhum serviço contratado</p>
                  </div>
                ) : (
                  userBookings.slice(0, 5).map((booking: any) => (
                    <div 
                      key={booking.id}
                      className="flex items-center gap-3 p-2 bg-[#272729] rounded-sm border border-[#343536] hover:border-[#818384] transition-colors group"
                    >
                      <div className="w-8 h-8 rounded-sm bg-[#1a1a1b] border border-[#343536] overflow-hidden flex items-center justify-center">
                        <img 
                          src={booking.business?.logo_url || 'https://images.unsplash.com/photo-1454165804606-c3d57bc86b40?q=80&w=150'} 
                          alt={booking.business?.business_name} 
                          className="w-full h-full object-cover opacity-80"
                        />
                      </div>
                      <div className="flex-1 min-w-0">
                        <h4 className="text-[11px] font-black truncate text-[#d7dadc] uppercase leading-tight italic">{booking.service?.title}</h4>
                        <p className="text-[9px] text-[#1d9bf0] font-black uppercase tracking-widest mt-0.5 italic">{booking.business?.business_name}</p>
                      </div>
                      <span className={cn(
                        "text-[8px] uppercase tracking-widest px-1.5 py-0.5 rounded-sm font-black border",
                        booking.status === 'approved' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" : 
                        booking.status === 'pending' ? "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20" : 
                        "bg-[#1d9bf0]/10 text-[#1d9bf0] border-[#1d9bf0]/20"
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
            <div className="bg-[#1a1a1b] border border-[#343536] rounded-sm p-4 font-[Inter]">
               <h3 className="text-[10px] font-black text-[#818384] uppercase tracking-widest mb-4 italic">Sobre o Cidadão</h3>
               <div className="space-y-4">
                 <div className="flex items-center gap-3">
                   <div className="p-2 bg-[#272729] rounded-sm border border-[#343536]">
                     <MapPin size={14} className="text-[#818384]" />
                   </div>
                   <span className="text-xs font-bold text-[#d7dadc]">{profile.country || 'Estados Federados'}</span>
                 </div>
                 <div className="flex items-center gap-3">
                   <div className="p-2 bg-[#272729] rounded-sm border border-[#343536]">
                     <Calendar size={14} className="text-[#818384]" />
                   </div>
                   <span className="text-xs font-bold text-[#d7dadc]">{t('joinedIn')} {new Date(profile.created_at).toLocaleDateString()}</span>
                 </div>
                 
                 {isOwnProfile && businessProfile && (
                    <div className="pt-4 border-t border-[#343536] space-y-2">
                      <button 
                        onClick={() => navigate('/dashboard')}
                        className="w-full py-3 bg-[#1d9bf0] text-black text-[10px] font-black uppercase rounded-sm hover:bg-[#008f45] transition-colors tracking-widest italic"
                      >
                         Dashboard Especialista
                      </button>
                      <button 
                        onClick={() => navigate(`/specialists/${businessProfile.id}`)}
                        className="w-full py-3 bg-[#1a1a1b] border border-[#343536] text-[#818384] hover:text-white text-[10px] font-black uppercase rounded-sm hover:bg-[#272729] transition-colors tracking-widest italic"
                      >
                         Ver Perfil de Negócio
                      </button>
                    </div>
                 )}

                 {isOwnProfile && !businessProfile && (
                    <div className="pt-4 border-t border-[#343536]">
                      <button 
                        onClick={() => navigate('/register-business')}
                        className="w-full py-3 bg-white text-black text-[10px] font-black uppercase rounded-sm hover:bg-gray-200 transition-colors tracking-widest italic"
                      >
                         Tornar-se Especialista
                      </button>
                    </div>
                 )}
               </div>
            </div>
          </div>

        </div>
      </div>

      {/* Create Post Modal */}
      {showCreatePost && (
        <div className="fixed inset-0 bg-black/80 backdrop-blur-sm z-[100] flex items-center justify-center p-4">
          <motion.div 
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-[#1a1a1b] border border-[#343536] rounded-sm w-full max-w-lg p-6 shadow-2xl"
          >
            <div className="flex items-center justify-between mb-6">
              <div className="flex items-center gap-6">
                <h3 className="text-lg font-bold text-white">{t('createPost')}</h3>
                <RichTextToolbar editor={editor} />
              </div>
              <button onClick={() => setShowCreatePost(false)} className="p-2 hover:bg-white/5 rounded-full transition-colors">
                <X size={20} className="text-muted-foreground" />
              </button>
            </div>

            <div className="bg-[#030303] rounded-sm p-4 mb-6">
              <div className="flex gap-4">
                <div className="w-12 h-12 rounded-full bg-[#272729] border border-[#343536] flex items-center justify-center text-white font-bold text-lg flex-shrink-0 overflow-hidden">
                  <Avatar src={profile.avatar_url} className="w-full h-full" />
                </div>
                <div className="flex-1 space-y-3">
                  <input 
                    type="text"
                    placeholder={t('postTitlePlaceholder')}
                    className="w-full bg-transparent border-b border-white/10 focus:border-[#1d9bf0] focus:ring-0 text-lg font-bold py-2 outline-none placeholder:text-muted-foreground/50"
                    value={newPostTitle}
                    onChange={(e) => setNewPostTitle(e.target.value)}
                  />

                  {postType === 'video' ? (
                    <div className="space-y-4">
                      <div className="bg-[#272729] rounded-sm border border-[#343536] p-4">
                        <div className="flex items-center justify-between mb-4">
                          <p className="text-[10px] font-black uppercase tracking-widest text-[#818384]">Selecionar Grupos</p>
                          <div className="flex items-center gap-2 bg-[#1a1a1b] rounded-sm px-3 py-1 border border-[#343536]">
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
                                "px-3 py-1.5 rounded-sm text-[10px] font-bold uppercase tracking-widest transition-all border flex items-center gap-2",
                                selectedGroupIds.includes(group.id) 
                                  ? "bg-[#1d9bf0] text-black border-[#1d9bf0]" 
                                  : "bg-[#1a1a1b] text-[#818384] border-[#343536] hover:bg-[#272729]"
                              )}
                            >
                              {selectedGroupIds.includes(group.id) && <Check size={12} />}
                              {group.name}
                            </button>
                          ))}
                        </div>
                        
                        <div className="mt-4 flex items-center justify-between text-[9px] font-bold uppercase tracking-widest text-[#818384] bg-black/20 p-2 rounded-sm">
                          <span>Selecionados: {selectedGroupIds.length}</span>
                          {selectedGroupIds.length > 0 && (
                            <button onClick={() => setSelectedGroupIds([])} className="hover:text-white transition-colors cursor-pointer">Limpar</button>
                          )}
                        </div>
                      </div>

                      <div className="bg-[#272729] rounded-sm border border-[#343536] p-4">
                        <p className="text-[10px] font-black uppercase tracking-widest text-[#818384] mb-2">Descrição (Opcional)</p>
                        <RichTextEditor 
                          content={newPostContent}
                          onChange={setNewPostContent}
                          placeholder={t('whatsOnYourMind')}
                          onEditorReady={setEditor}
                        />
                      </div>
                    </div>
                  ) : (
                    <>
                      <RichTextEditor 
                        content={newPostContent}
                        onChange={setNewPostContent}
                        placeholder={t('whatsOnYourMind')}
                        onEditorReady={setEditor}
                      />
                      {newPostImage && (
                        <div className="mt-4 relative rounded-sm overflow-hidden border border-[#343536]">
                          <img src={newPostImage} alt="Post preview" className="w-full h-48 object-cover" />
                          <button 
                            onClick={() => setNewPostImage(null)}
                            className="absolute top-2 right-2 p-1 bg-black/50 rounded-full hover:bg-black/70 transition-colors"
                          >
                            <X size={16} />
                          </button>
                        </div>
                      )}
                    </>
                  )}
                  
                  <div className="mt-4 pt-4 border-t border-[#343536] flex items-center gap-4">
                    <button 
                      onClick={() => setPostType('image')}
                      className={cn(
                        "p-2 rounded-sm flex items-center gap-2 transition-all",
                        postType === 'image' ? "bg-[#1d9bf0]/10 text-[#1d9bf0]" : "hover:bg-[#272729] text-[#818384]"
                      )}
                    >
                      <ImageIcon size={22} />
                      <span className="text-[10px] font-black uppercase tracking-widest">{t('photo')}</span>
                    </button>
                    <button 
                      onClick={() => setPostType('video')}
                      className={cn(
                        "p-2 rounded-sm flex items-center gap-2 transition-all",
                        postType === 'video' ? "bg-[#1d9bf0]/10 text-[#1d9bf0]" : "hover:bg-[#272729] text-[#818384]"
                      )}
                    >
                      <Video size={22} />
                      <span className="text-[10px] font-black uppercase tracking-widest">{t('video')}</span>
                    </button>
                  </div>

                  <div className="flex items-center gap-4 mt-4">
                    {postType === 'image' ? (
                      <label className="flex-1 max-w-[120px] flex items-center gap-2 px-3 py-2 bg-[#272729] hover:bg-[#343536] rounded-sm cursor-pointer text-[#1d9bf0] font-bold text-[10px] uppercase tracking-widest transition-colors border border-[#343536]">
                        <ImageIcon size={16} />
                        {t('photo') || 'Upload'}
                        <input type="file" className="hidden" accept="image/*" onChange={handlePostImageUpload} disabled={isUploading} />
                      </label>
                    ) : (
                      <input 
                        type="text"
                        placeholder="Link do YouTube..."
                        value={newPostVideoUrl}
                        onChange={(e) => setNewPostVideoUrl(e.target.value)}
                        className="flex-1 bg-[#1a1a1b] border border-[#343536] rounded-sm px-4 py-2 text-sm focus:border-[#1d9bf0] outline-none transition-all"
                      />
                    )}
                    
                    <button 
                      onClick={handleCreatePost}
                      disabled={createPostMutation.isPending || (postType === 'image' && !newPostContent.trim()) || (postType === 'video' && !newPostVideoUrl.trim())}
                      className="px-8 py-2 bg-white text-black font-black rounded-sm hover:bg-gray-200 transition-all flex items-center justify-center gap-2 disabled:opacity-50 text-[10px] uppercase tracking-widest"
                    >
                      {createPostMutation.isPending ? t('posting') : t('postNow')}
                      <Send size={16} />
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      )}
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
            className="relative w-full max-w-md bg-[#1a1a1b] border border-[#343536] rounded-sm p-8 shadow-2xl text-center z-10"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-16 h-16 bg-[#272729] rounded-sm border border-[#343536] flex items-center justify-center mx-auto mb-6">
              <AlertCircle className="text-[#1d9bf0]" size={32} />
            </div>
            <h3 className="text-xl font-black text-white mb-3 tracking-tight italic uppercase">
              {t('activationRejected')}
            </h3>
            <p className="text-[#818384] text-sm leading-relaxed mb-8 px-4 font-semibold">
              {t('activationRejectedDesc')}
            </p>
            <div className="flex flex-col gap-3">
              <button 
                onClick={() => {
                  setShowRejectedModal(false);
                  navigate('/messages');
                }}
                className="w-full py-3 bg-[#1d9bf0] text-black font-black uppercase tracking-widest text-[10px] rounded-sm hover:bg-red-700 transition-all flex items-center justify-center gap-2 shadow-lg shadow-red-500/10 active:scale-95 italic"
              >
                <MessageSquare size={16} />
                {t('contactSupport')}
              </button>
              <button 
                onClick={() => setShowRejectedModal(false)}
                className="w-full py-3 bg-[#272729] text-[#818384] border border-[#343536] font-black uppercase tracking-widest text-[10px] rounded-sm hover:text-white transition-all active:scale-95"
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
