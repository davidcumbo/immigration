import React, { useState, useEffect, useRef } from 'react';
import { Plus, X, ChevronLeft, ChevronRight, Camera, Video, MapPin, Globe, User, MessageSquare, Check, Copy, Trash2, Volume2, VolumeX } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';

import { supabase } from '../lib/supabase';
import { getAdsFromCache, saveAdsToCache } from '../lib/adsCache';

interface PublicityScreen {
  id: string;
  userId: string;
  userName: string;
  userAvatar: string;
  mediaUrl: string;
  type: 'image' | 'video';
  timestamp: string;
  location?: { lat: number; lng: number };
  isNearby?: boolean;
  description?: string;
  link?: string;
  publicId?: string;
  contact?: string;
  targetScreen?: string;
}

const INITIAL_PUBLICITY: PublicityScreen[] = [];

// Helper function to calculate distance in km using Haversine formula
function calculateDistance(lat1: number, lon1: number, lat2: number, lon2: number) {
  const R = 6371; // Radius of the earth in km
  const dLat = deg2rad(lat2 - lat1);
  const dLon = deg2rad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  const d = R * c; // Distance in km
  return d;
}

function deg2rad(deg: number) {
  return deg * (Math.PI / 180);
}

export function Stories({ isFullPage = false, isAdmin = false }: { isFullPage?: boolean; isAdmin?: boolean }) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const cachedAds = getAdsFromCache();
  const [publicity, setPublicity] = useState<PublicityScreen[]>(cachedAds || []);
  const [selectedPublicity, setSelectedPublicity] = useState<PublicityScreen | null>(null);
  const [isPosting, setIsPosting] = useState(false);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [newPublicityMedia, setNewPublicityMedia] = useState<string | null>(null);
  const [newPublicityFile, setNewPublicityFile] = useState<File | null>(null);
  const [newPublicityDescription, setNewPublicityDescription] = useState('');
  const [newPublicityLink, setNewPublicityLink] = useState('');
  const [newPublicityPublicId, setNewPublicityPublicId] = useState('');
  const [newPublicityContact, setNewPublicityContact] = useState('');
  const [newPublicityScreen, setNewPublicityScreen] = useState('Turismo');
  const [isUploading, setIsUploading] = useState(false);
  const [copySuccess, setCopySuccess] = useState<string | null>(null);
  const [isMuted, setIsMuted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(true);
  const [page, setPage] = useState(0);
  const scrollRef = useRef<HTMLDivElement>(null);
  const loaderRef = useRef<HTMLDivElement>(null);

  const PAGE_SIZE = 10;

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const { scrollLeft, clientWidth } = scrollRef.current;
      const scrollTo = direction === 'left' ? scrollLeft - clientWidth : scrollLeft + clientWidth;
      scrollRef.current.scrollTo({ left: scrollTo, behavior: 'smooth' });
    }
  };

  const fetchPublicity = async (nextPage: number) => {
    try {
      setLoading(true);
      const { data, error } = await supabase
        .from('publicity_screens')
        .select('*')
        .order('created_at', { ascending: false })
        .range(nextPage * PAGE_SIZE, (nextPage + 1) * PAGE_SIZE - 1);

      if (error) throw error;

      if (data) {
        const formattedPublicity: PublicityScreen[] = data.map(item => ({
          id: item.id,
          userId: item.user_id,
          userName: '',
          userAvatar: '',
          mediaUrl: item.media_url,
          type: item.type,
          timestamp: new Date(item.created_at).toLocaleDateString(),
          location: item.location,
          description: item.description,
          link: item.link,
          publicId: item.public_id,
          contact: item.contact,
          targetScreen: item.target_screen
        }));

        setPublicity(prev => nextPage === 0 ? formattedPublicity : [...prev, ...formattedPublicity]);
        setPage(nextPage + 1);
        if (data.length < PAGE_SIZE) setHasMore(false);
        
        if (nextPage === 0) {
          saveAdsToCache(formattedPublicity);
        }
      }
    } catch (err) {
      console.error('Error fetching publicity:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPublicity(0);

    // Geolocation
    if (navigator.geolocation) {
      navigator.geolocation.getCurrentPosition(
        (position) => {
          const loc = {
            lat: position.coords.latitude,
            lng: position.coords.longitude,
          };
          setUserLocation(loc);
        },
        () => {} // Silent fail
      );
    }
  }, []);

  // Intersection Observer for infinite scroll (only in full page view)
  useEffect(() => {
    if (!isFullPage) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasMore && !loading) {
          fetchPublicity(page);
        }
      },
      { threshold: 0.1 }
    );

    if (loaderRef.current) {
      observer.observe(loaderRef.current);
    }

    return () => observer.disconnect();
  }, [isFullPage, hasMore, loading, page]);

  const videoRef = React.useRef<HTMLVideoElement>(null);

  useEffect(() => {
    if (videoRef.current) {
      videoRef.current.muted = isMuted;
      if (!isMuted) {
        videoRef.current.play().catch(err => {
          console.error('Error playing video with sound:', err);
          // If autoplay with sound fails, we might need to mute it first
          if (videoRef.current) videoRef.current.muted = true;
        });
      }
    }
  }, [isMuted, selectedPublicity]);

  const handleDelete = async (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (!confirm(t('confirmDeletePublicity'))) return;
    
    try {
      const { error } = await supabase
        .from('publicity_screens')
        .delete()
        .eq('id', id);

      if (error) throw error;
      
      setPublicity(prev => prev.filter(p => p.id !== id));
      if (selectedPublicity?.id === id) {
        setSelectedPublicity(null);
      }
      addToast(t('publicityDeleted'), 'success');
    } catch (err) {
      console.error('Error deleting publicity:', err);
      addToast(t('deletePublicityError'), 'error');
    }
  };

  const handleNext = () => {
    if (!selectedPublicity) return;
    const currentIndex = sortedPublicity.findIndex(p => p.id === selectedPublicity.id);
    if (currentIndex < sortedPublicity.length - 1) {
      setSelectedPublicity(sortedPublicity[currentIndex + 1]);
    } else {
      setSelectedPublicity(sortedPublicity[0]); // Loop back to start
    }
  };

  const handlePrev = () => {
    if (!selectedPublicity) return;
    const currentIndex = sortedPublicity.findIndex(p => p.id === selectedPublicity.id);
    if (currentIndex > 0) {
      setSelectedPublicity(sortedPublicity[currentIndex - 1]);
    } else {
      setSelectedPublicity(sortedPublicity[sortedPublicity.length - 1]); // Loop to end
    }
  };
  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number) => {
    const R = 6371; // Radius of the earth in km
    const dLat = deg2rad(lat2 - lat1);
    const dLon = deg2rad(lon2 - lon1);
    const a =
      Math.sin(dLat / 2) * Math.sin(dLat / 2) +
      Math.cos(deg2rad(lat1)) * Math.cos(deg2rad(lat2)) *
      Math.sin(dLon / 2) * Math.sin(dLon / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return R * c;
  };

  const deg2rad = (deg: number) => deg * (Math.PI / 180);

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setNewPublicityFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setNewPublicityMedia(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handlePost = async () => {
    if (!newPublicityMedia || !newPublicityFile) return;
    
    setIsUploading(true);
    
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      const fileExt = newPublicityFile.name.split('.').pop();
      const fileName = `${Math.random()}.${fileExt}`;
      const filePath = `${user.id}/${fileName}`;

      const { error: uploadError } = await supabase.storage
        .from('publicity-screens')
        .upload(filePath, newPublicityFile);

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('publicity-screens')
        .getPublicUrl(filePath);

      const { error: insertError } = await supabase
        .from('publicity_screens')
        .insert({
          user_id: user.id,
          media_url: publicUrl,
          type: newPublicityFile.type.startsWith('video') ? 'video' : 'image',
          description: newPublicityDescription,
          link: newPublicityLink,
          public_id: newPublicityPublicId,
          contact: newPublicityContact,
          target_screen: newPublicityScreen
        });

      if (insertError) throw insertError;

      await fetchPublicity(0);
      setIsPosting(false);
      setNewPublicityMedia(null);
      setNewPublicityFile(null);
      setNewPublicityDescription('');
      setNewPublicityLink('');
      setNewPublicityPublicId('');
      setNewPublicityContact('');
      setNewPublicityScreen('Turismo');
    } catch (error) {
      console.error('Error posting publicity:', error);
    } finally {
      setIsUploading(false);
    }
  };

  const handleCopyPublicId = (id: string) => {
    navigator.clipboard.writeText(id);
    setCopySuccess(id);
    setTimeout(() => setCopySuccess(null), 2000);
  };

  // Handle full-screen modal visibility for TikTok pattern
  useEffect(() => {
    if (selectedPublicity) {
      document.body.classList.add('no-nav');
    } else {
      document.body.classList.remove('no-nav');
    }
    return () => document.body.classList.remove('no-nav');
  }, [selectedPublicity]);

  const sortedPublicity = [...publicity].sort((a, b) => {
    if (!userLocation || !a.location || !b.location) return 0;
    const distA = calculateDistance(userLocation.lat, userLocation.lng, a.location.lat, a.location.lng);
    const distB = calculateDistance(userLocation.lat, userLocation.lng, b.location.lat, b.location.lng);
    return distA - distB;
  });

  return (
    <div className={cn("mb-6 relative group/carousel", isFullPage && "mb-0")}>
      {!isFullPage && (
        <>
          <button 
            onClick={() => scroll('left')}
            className="absolute left-0 top-1/2 -translate-y-1/2 z-10 p-1.5 bg-black/40 backdrop-blur-md border border-white/10 rounded-md text-white opacity-0 group-hover/carousel:opacity-100 transition-opacity hidden md:flex items-center justify-center hover:bg-black/60"
          >
            <ChevronLeft size={16} />
          </button>
          <button 
            onClick={() => scroll('right')}
            className="absolute right-0 top-1/2 -translate-y-1/2 z-10 p-1.5 bg-black/40 backdrop-blur-md border border-white/10 rounded-md text-white opacity-0 group-hover/carousel:opacity-100 transition-opacity hidden md:flex items-center justify-center hover:bg-black/60"
          >
            <ChevronRight size={16} />
          </button>
        </>
      )}

      <div 
        ref={scrollRef}
        className={cn(
          "flex gap-1.5 overflow-x-auto scrollbar-hide overscroll-x-contain py-2 items-center",
          !isFullPage ? "p-0 mb-4 px-2" : "pb-2 px-2",
          isFullPage && "grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4 overflow-visible pb-0"
        )}
        style={{ WebkitOverflowScrolling: 'touch', touchAction: 'auto' }}
      >
        {/* Post Publicity Button - Only for Admin */}
        {isAdmin && (
          <div className={cn(
            "flex flex-col items-center gap-1 flex-shrink-0",
            isFullPage && "aspect-square w-full"
          )}>
            <button 
              onClick={() => setIsPosting(true)}
              className={cn(
                "rounded-sm bg-[#1a1a1b] border border-[#343536] flex flex-col items-center justify-center relative group transition-all hover:bg-[#272729] shrink-0 shadow-sm",
                !isFullPage ? "w-[65px] h-[65px]" : "w-full h-full gap-3"
              )}
            >
              <div className={cn(
                "w-8 h-8 rounded-sm bg-[#1d9bf0]/10 flex items-center justify-center border border-[#1d9bf0]/20",
                !isFullPage ? "w-6 h-6 mb-1" : "mb-2"
              )}>
                <Plus size={!isFullPage ? 16 : 20} className="text-[#1d9bf0]" />
              </div>
              <div className="text-center px-1">
                <span className="text-[8px] sm:text-[10px] font-black uppercase text-[#818384] block italic tracking-widest leading-tight">{t('postPublicity')}</span>
              </div>
            </button>
          </div>
        )}

        {/* Publicity List */}
        {sortedPublicity.map((item) => (
            <div 
              key={item.id} 
              className={cn(
                "flex flex-col items-center gap-1 flex-shrink-0 cursor-pointer group relative overflow-hidden rounded-sm bg-[#1a1a1b] border border-[#343536] transition-all hover:border-[#818384] shrink-0 shadow-sm",
                !isFullPage ? "w-[85px] h-[85px]" : "aspect-square w-full"
              )}
              onClick={() => setSelectedPublicity(item)}
            >
              <div className="absolute inset-0 z-0">
                {item.type === 'video' ? (
                  <video src={item.mediaUrl} className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" />
                ) : (
                  <img src={item.mediaUrl} alt="Story" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" referrerPolicy="no-referrer" />
                )}
                <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/60" />
              </div>

              {/* Label/Description at the bottom */}
              <div className="absolute bottom-2 left-2 right-2 z-10">
                <p className="text-[9px] font-black italic uppercase text-white tracking-widest leading-tight line-clamp-2 drop-shadow-md">
                   {item.targetScreen || t('publicity')}
                </p>
              </div>

              {isAdmin && isFullPage && (
                <button 
                  onClick={(e) => handleDelete(item.id, e)}
                  className="absolute top-2 right-2 p-1.5 bg-[#1d9bf0] text-black rounded-md opacity-0 group-hover:opacity-100 transition-opacity z-10"
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>
        ))}

        {/* Infinite Scroll Loader for full page */}
        {isFullPage && hasMore && (
          <div ref={loaderRef} className="col-span-full py-8 flex justify-center">
            {loading && <div className="w-6 h-6 border-2 border-[#1d9bf0] border-t-transparent rounded-full animate-spin" />}
          </div>
        )}
      </div>

      {/* Publicity Viewer Modal - TikTok Style Vertical Scrolling */}
      <AnimatePresence>
        {selectedPublicity && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black flex items-center justify-center p-0 md:p-4"
          >
            <div className="relative w-full max-w-lg h-full overflow-hidden bg-black md:rounded-3xl border border-white/5 shadow-2xl">
              {/* Vertical Scroll Container */}
              <div 
                className="h-full overflow-y-scroll snap-y snap-mandatory scrollbar-hide"
                onScroll={(e) => {
                  const container = e.currentTarget;
                  const index = Math.round(container.scrollTop / container.clientHeight);
                  if (sortedPublicity[index] && sortedPublicity[index].id !== selectedPublicity.id) {
                    setSelectedPublicity(sortedPublicity[index]);
                  }
                }}
                ref={(el) => {
                  if (el) {
                    const currentIndex = sortedPublicity.findIndex(p => p.id === selectedPublicity.id);
                    const targetScroll = currentIndex * el.clientHeight;
                    // Only scroll if we aren't already at that position (approximate)
                    if (Math.abs(el.scrollTop - targetScroll) > 10) {
                      el.scrollTop = targetScroll;
                    }
                  }
                }}
              >
                {sortedPublicity.map((item, idx) => (
                  <div key={item.id} className="h-full w-full snap-start relative bg-black">
                    {/* Media */}
                    <div className="w-full h-full flex items-center justify-center">
                      {item.type === 'video' ? (
                        <div className="relative w-full h-full">
                          <video 
                            src={item.mediaUrl} 
                            className="w-full h-full object-contain"
                            autoPlay={selectedPublicity.id === item.id} 
                            loop 
                            muted={isMuted} 
                            playsInline
                          />
                        </div>
                      ) : (
                        <img 
                          src={item.mediaUrl} 
                          alt="" 
                          className="w-full h-full object-contain"
                          referrerPolicy="no-referrer"
                        />
                      )}
                    </div>

                    {/* Content Overlay (Relative to each slide) */}
                    <div className="absolute inset-0 z-10 pointer-events-none">
                      <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/80" />
                      
                      {/* Interaction Buttons (Tiktok Style Sidebar) */}
                      <div className="absolute right-4 bottom-32 flex flex-col items-center gap-6 pointer-events-auto">
                        <button 
                          onClick={(e) => { e.stopPropagation(); setIsMuted(!isMuted); }}
                          className="w-12 h-12 bg-black/40 backdrop-blur-md rounded-full flex items-center justify-center text-white border border-white/10"
                        >
                          {isMuted ? <VolumeX size={22} /> : <Volume2 size={22} />}
                        </button>

                        {isAdmin && (
                          <button 
                            onClick={(e) => { e.stopPropagation(); handleDelete(item.id, e); }}
                            className="w-12 h-12 bg-[#1d9bf0]/20 text-[#1d9bf0] rounded-full flex items-center justify-center border border-[#1d9bf0]/20"
                          >
                            <Trash2 size={20} />
                          </button>
                        )}
                      </div>

                      {/* Info & Footer */}
                      <div className="absolute bottom-0 left-0 right-0 p-6 pointer-events-auto bg-gradient-to-t from-black/90 to-transparent">
                         <div className="flex items-center gap-3 mb-4">
                           <div className="bg-[#1d9bf0] text-black text-[10px] font-black px-2 py-1 rounded-md uppercase tracking-wider">
                             {item.targetScreen || t('publicity')}
                           </div>
                           <span className="text-white/60 text-[10px] font-bold uppercase tracking-widest">{item.timestamp}</span>
                         </div>

                         {item.description && (
                           <p className="text-white text-sm mb-6 font-medium line-clamp-3">
                             {item.description}
                           </p>
                         )}

                         <div className="flex flex-col gap-3">
                            {item.link && (
                              <a 
                                href={item.link} 
                                target="_blank" 
                                rel="noopener noreferrer"
                                className="flex items-center justify-center gap-2 text-xs font-black uppercase tracking-widest text-black bg-[#1d9bf0] hover:bg-emerald-700 transition-all p-4 rounded-xl"
                              >
                                {t('seeMore')}
                              </a>
                            )}
                            
                            <div className="flex items-center gap-3">
                              {item.publicId && (
                                <button 
                                  onClick={() => {
                                    setSelectedPublicity(null);
                                    navigate(`/profile/${item.publicId}`);
                                  }}
                                  className="flex-1 flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-widest text-white bg-zinc-800/80 backdrop-blur-md p-3 rounded-xl border border-white/5"
                                >
                                  <User size={14} className="text-[#1d9bf0]" /> {item.publicId}
                                </button>
                              )}
                              {item.contact && (
                                <div className="flex-1 flex items-center justify-center gap-2 text-[10px] font-black uppercase tracking-widest text-white bg-[#1d9bf0]/20 text-[#1d9bf0] p-3 rounded-xl border border-[#1d9bf0]/20">
                                  <MessageSquare size={14} /> {t('contact')}
                                </div>
                              )}
                            </div>
                         </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Static Controls (Top) */}
              <div className="absolute top-6 left-6 right-6 z-20 flex items-center justify-between pointer-events-none">
                <div className="bg-black/20 backdrop-blur-md px-4 py-2 rounded-full border border-white/10 pointer-events-auto">
                   <h2 className="text-white text-xs font-black uppercase tracking-[0.2em]">{t('publicity')}</h2>
                </div>
                <button 
                  onClick={() => setSelectedPublicity(null)} 
                  className="p-2 text-white bg-black/20 backdrop-blur-md rounded-full border border-white/10 hover:bg-white/10 transition-all pointer-events-auto"
                >
                  <X size={24} />
                </button>
              </div>

              {/* Vertical Navigation Hint */}
              <div className="absolute left-1/2 -translate-x-1/2 bottom-32 md:bottom-2 z-10 pointer-events-none opacity-50 flex flex-col items-center gap-1">
                 <div className="w-1 h-8 rounded-full bg-white/20 relative overflow-hidden">
                    <motion.div 
                      animate={{ y: [0, 24, 0] }}
                      transition={{ duration: 2, repeat: Infinity }}
                      className="absolute top-0 left-0 right-0 h-2 bg-white/60"
                    />
                 </div>
                 <span className="text-[8px] text-white/40 font-bold uppercase tracking-tighter">Scroll</span>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Post Publicity Modal */}
      <AnimatePresence>
        {isPosting && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ y: "100%" }}
              animate={{ y: 0 }}
              exit={{ y: "100%" }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="bg-card-blue border border-white/10 rounded-md w-full max-w-md overflow-hidden"
            >
              <div className="p-4 border-b border-white/10 flex items-center justify-between">
                <h3 className="font-bold">{t('postPublicity')}</h3>
                <button onClick={() => setIsPosting(false)} className="p-2 hover:bg-white/5 rounded-md transition-colors">
                  <X size={20} />
                </button>
              </div>
              
              <div className="p-8 flex flex-col items-center gap-6 max-h-[60vh] overflow-y-auto custom-scrollbar">
                {newPublicityMedia ? (
                  <div className="w-full space-y-6">
                    <div className="w-full aspect-[9/16] rounded-md overflow-hidden border border-white/10 relative">
                      {newPublicityFile?.type.startsWith('video') ? (
                        <video src={newPublicityMedia} className="w-full h-full object-cover" autoPlay muted loop playsInline />
                      ) : (
                        <img src={newPublicityMedia} alt="Preview" className="w-full h-full object-cover" />
                      )}
                      <button 
                        onClick={() => setNewPublicityMedia(null)}
                        className="absolute top-2 right-2 p-1 bg-black/50 rounded-md text-white hover:bg-black/70 transition-colors"
                      >
                        <X size={16} />
                      </button>
                    </div>

                    <div className="space-y-4">
                      <div className="space-y-2">
                        <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">{t('targetScreen')}</label>
                        <select 
                          className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-md focus:outline-none focus:border-[#1d9bf0] transition-colors text-sm"
                          value={newPublicityScreen}
                          onChange={(e) => setNewPublicityScreen(e.target.value)}
                        >
                          <option value="Turismo">{t('tourism')}</option>
                          <option value="Dashboard">{t('dashboard')}</option>
                          <option value="Home">{t('home')}</option>
                          <option value="Perfil">{t('profile')}</option>
                        </select>
                      </div>

                      <div className="space-y-2">
                        <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">{t('shortDescription')}</label>
                        <textarea 
                          placeholder={t('descriptionPlaceholder')}
                          className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-md focus:outline-none focus:border-[#1d9bf0] transition-colors text-sm min-h-[80px] resize-none"
                          value={newPublicityDescription}
                          onChange={(e) => setNewPublicityDescription(e.target.value)}
                        />
                      </div>

                      <div className="space-y-2">
                        <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">{t('contact')}</label>
                        <input 
                          type="text" 
                          placeholder={t('contactPlaceholder')}
                          className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-md focus:outline-none focus:border-[#1d9bf0] transition-colors text-sm"
                          value={newPublicityContact}
                          onChange={(e) => setNewPublicityContact(e.target.value)}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">{t('link')}</label>
                          <input 
                            type="text" 
                            placeholder="https://..."
                            className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-md focus:outline-none focus:border-[#1d9bf0] transition-colors text-sm"
                            value={newPublicityLink}
                            onChange={(e) => setNewPublicityLink(e.target.value)}
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground ml-1">{t('publicId')}</label>
                          <input 
                            type="text" 
                            placeholder="EDX-USR-..."
                            className="w-full px-4 py-3 bg-white/5 border border-white/10 rounded-md focus:outline-none focus:border-[#1d9bf0] transition-colors text-sm"
                            value={newPublicityPublicId}
                            onChange={(e) => setNewPublicityPublicId(e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="w-24 h-24 rounded-md bg-[#1d9bf0]/10 flex items-center justify-center text-[#1d9bf0]">
                      <Camera size={48} />
                    </div>
                    
                    <div className="text-center">
                      <p className="text-lg font-bold mb-2">{t('publicityUpload')}</p>
                      <p className="text-sm text-muted-foreground">{t('choosePhotoOrVideo')}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-4 w-full">
                      <label className="flex flex-col items-center gap-3 p-4 bg-white/5 border border-white/10 rounded-md hover:bg-white/10 transition-colors cursor-pointer">
                        <Camera className="text-[#1d9bf0]" />
                        <span className="text-xs font-bold uppercase tracking-wider">{t('photo')}</span>
                        <input type="file" accept="image/*" className="hidden" onChange={handleFileSelect} />
                      </label>
                      <label className="flex flex-col items-center gap-3 p-4 bg-white/5 border border-white/10 rounded-md hover:bg-white/10 transition-colors cursor-pointer">
                        <Video className="text-[#1d9bf0]" />
                        <span className="text-xs font-bold uppercase tracking-wider">{t('video')}</span>
                        <input type="file" accept="video/*" className="hidden" onChange={handleFileSelect} />
                      </label>
                    </div>
                  </>
                )}
              </div>

              <div className="p-4 bg-white/5 flex justify-end gap-3">
                <button 
                  onClick={() => {
                    setIsPosting(false);
                    setNewPublicityMedia(null);
                  }}
                  className="px-4 py-2 text-sm font-bold text-muted-foreground hover:text-white transition-colors"
                  disabled={isUploading}
                >
                  {t('cancel')}
                </button>
                <button 
                  onClick={handlePost}
                  disabled={!newPublicityMedia || isUploading}
                  className="px-6 py-2 bg-[#1d9bf0] text-black font-bold rounded-md text-sm hover:bg-emerald-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2"
                >
                  {isUploading ? (
                    <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-md animate-spin" />
                  ) : null}
                  {t('post')}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
