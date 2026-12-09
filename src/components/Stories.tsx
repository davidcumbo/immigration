import React, { useState, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { useScrollLock } from '../lib/scrollLock';
import { openSafeExternalUrl } from '../lib/openSafeExternalUrl';
import { safeExternalHref } from '../lib/safeUrl';
import { Plus, X, ChevronLeft, ChevronRight, Camera, Video, MapPin, Globe, User, MessageSquare, Check, Copy, Trash2, Volume2, VolumeX } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { publicSiteUrl } from '../lib/publicSite';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';

import { supabase } from '../lib/supabase';
import { uploadToR2 } from '../lib/storage';
import { useImageCropper } from './useImageCropper';
import { getAdsFromCache, saveAdsToCache } from '../lib/adsCache';
import { mediaSrc } from '../lib/platform';
import { ReflectiveMediaWash } from './media/ReflectiveMediaWash';
import { StorySharpImage, StorySharpVideo } from './media/StorySharpMedia';
import { dataSaverOn } from '../lib/dataUsage';
import { storiesStartWithSound, usePlaybackMuted } from '../lib/playbackPrefs';
import { requestCurrentPosition } from '../lib/permissionAsk';

interface PublicityScreen {
  id: string;
  userId: string;
  userName: string;
  userAvatar: string;
  mediaUrl: string;
  // Free-text column in the DB; consumers compare against 'video' and fall back to image.
  type: string;
  timestamp: string;
  // Not persisted on `publicity_screens` — only ever set client-side, so nearby
  // sorting is a no-op until a location column exists.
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
  const cachedAds = getAdsFromCache();
  const [publicity, setPublicity] = useState<PublicityScreen[]>(cachedAds || []);
  const [selectedPublicity, setSelectedPublicity] = useState<PublicityScreen | null>(null);
  const [isPosting, setIsPosting] = useState(false);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [newPublicityMedia, setNewPublicityMedia] = useState<string | null>(null);
  const [newPublicityFile, setNewPublicityFile] = useState<File | null>(null);
  const { requestCrop, cropper } = useImageCropper();
  const [newPublicityDescription, setNewPublicityDescription] = useState('');
  const [newPublicityLink, setNewPublicityLink] = useState('');
  const [newPublicityPublicId, setNewPublicityPublicId] = useState('');
  const [newPublicityContact, setNewPublicityContact] = useState('');
  const [newPublicityScreen, setNewPublicityScreen] = useState('Turismo');
  const [isUploading, setIsUploading] = useState(false);
  const [copySuccess, setCopySuccess] = useState<string | null>(null);
  const [isMuted, setIsMuted] = usePlaybackMuted(storiesStartWithSound);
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
    // Publicity is the admin full-page manager's data only — the feed renders
    // the stories gallery below and never reads any of it, so fetching it (and
    // asking every visitor for their location) there was pure waste.
    if (!isFullPage) return;

    fetchPublicity(0);

    // Geolocation
    if (navigator.geolocation) {
      requestCurrentPosition(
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

  // Infinite scroll (full-page admin only). Refs keep page/loading/fetch off the
  // dependency list — rebinding on every loading/page flip remounted the observer
  // and chained pages while the sentinel stayed on screen.
  const pageRef = useRef(page);
  pageRef.current = page;
  const loadingRef = useRef(loading);
  loadingRef.current = loading;
  const fetchPublicityRef = useRef(fetchPublicity);
  fetchPublicityRef.current = fetchPublicity;
  useEffect(() => {
    if (!isFullPage || !hasMore) return;
    const node = loaderRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !loadingRef.current) {
          void fetchPublicityRef.current(pageRef.current);
        }
      },
      { threshold: 0.1 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [isFullPage, hasMore]);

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

  const handleFileSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    // Shared by the photo and the video input; requestCrop passes non-images straight
    // through, so a video is never sent to a canvas.
    const file = await requestCrop(picked, 'story');
    if (!file) return;
    setNewPublicityFile(file);
    const reader = new FileReader();
    reader.onloadend = () => {
      setNewPublicityMedia(reader.result as string);
    };
    reader.readAsDataURL(file);
  };

  const handlePost = async () => {
    if (!newPublicityMedia || !newPublicityFile) return;
    
    setIsUploading(true);
    
    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      const { url: publicUrl } = await uploadToR2('publicity-screens', newPublicityFile);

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

  // Full-screen viewer: `no-nav` hides the app bars (index.css); the page itself is held by the
  // platform's counted scroll lock (lib/scrollLock.ts), not by the class.
  useScrollLock(Boolean(selectedPublicity), 'StoriesViewer');
  useEffect(() => {
    if (selectedPublicity) {
      document.body.classList.add('no-nav');
    } else {
      document.body.classList.remove('no-nav');
    }
    return () => document.body.classList.remove('no-nav');
  }, [selectedPublicity]);

  const sortedPublicity = useMemo(() => [...publicity].sort((a, b) => {
    if (!userLocation || !a.location || !b.location) return 0;
    const distA = calculateDistance(userLocation.lat, userLocation.lng, a.location.lat, a.location.lng);
    const distB = calculateDistance(userLocation.lat, userLocation.lng, b.location.lat, b.location.lng);
    return distA - distB;
  }), [publicity, userLocation]);
  const publicityScrollRef = useRef<HTMLDivElement | null>(null);
  // Snap once when the open slide changes — not in the ref callback on every commit
  // (that wrote scrollTop repeatedly and shook the viewer).
  // Snap on the open slide id only — sortedPublicity identity churn (pagination /
  // geolocation sort) must not rewrite scrollTop mid-view.
  const sortedPublicityRef = useRef(sortedPublicity);
  sortedPublicityRef.current = sortedPublicity;
  useLayoutEffect(() => {
    const el = publicityScrollRef.current;
    if (!el || !selectedPublicity) return;
    const currentIndex = sortedPublicityRef.current.findIndex((p) => p.id === selectedPublicity.id);
    if (currentIndex < 0) return;
    el.scrollTop = currentIndex * el.clientHeight;
  }, [selectedPublicity?.id]);

  // This is the admin's full-page publicity manager (AdminPage renders it with isFullPage).
  // The Home feed's stories gallery is StoriesCoverflow, which Feed.tsx imports directly —
  // it no longer passes through here, so this manager's code (uploads, cropper) stays out of
  // the Home download and the gallery's stays out of the admin's.

  return (
    <div className={cn("mb-6 relative group/carousel", isFullPage && "mb-0")}>
      <div
        ref={scrollRef}
        className={cn(
          "flex gap-1.5 overflow-x-auto scrollbar-hide overscroll-x-contain py-2 items-center",
          "pb-2 px-2",
          "grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-4 overflow-visible pb-0"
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
                    "rounded-sm bg-surface border border-border flex flex-col items-center justify-center relative group transition-all hover:bg-surface-2 shrink-0",
                    "w-full h-full gap-3"
                  )}
                >
                  <div className="w-8 h-8 rounded-sm bg-accent/10 flex items-center justify-center border border-accent/20 mb-2">
                    <Plus size={20} className="text-accent" />
                  </div>
                  <div className="text-center px-1">
                    <span className="text-xs sm:text-sm font-semibold text-muted-foreground block leading-tight">{t('postPublicity')}</span>
                  </div>
                </button>
              </div>
            )}

            {/* Publicity List */}
            {sortedPublicity.map((item) => (
                <div
                  key={item.id}
                  className={cn(
                    "flex flex-col items-center gap-1 flex-shrink-0 cursor-pointer group relative overflow-hidden rounded-sm bg-surface border border-border transition-all hover:border-muted-foreground shrink-0",
                    "aspect-square w-full"
                  )}
                  onClick={() => setSelectedPublicity(item)}
                >
                  <div className="absolute inset-0 z-0">
                    {item.type === 'video' ? (
                      <video src={mediaSrc(item.mediaUrl)} muted playsInline preload="metadata" className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" />
                    ) : (
                      <img src={mediaSrc(item.mediaUrl)} alt={t('storyAlt')} className="w-full h-full object-cover transition-transform duration-500 group-hover:scale-110" referrerPolicy="no-referrer" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/60" />
                  </div>

                  {/* Label/Description at the bottom */}
                  <div className="absolute bottom-2 left-2 right-2 z-10">
                    <p className="text-xs font-semibold text-white leading-tight line-clamp-2">
                       {item.targetScreen || t('publicity')}
                    </p>
                  </div>

                  {isAdmin && isFullPage && (
                    <button
                      onClick={(e) => handleDelete(item.id, e)}
                      className="absolute top-2 right-2 p-1.5 bg-cta text-cta-foreground rounded-sm opacity-0 group-hover:opacity-100 transition-opacity z-10"
                    >
                      <Trash2 size={12} />
                    </button>
                  )}
                </div>
            ))}

        {/* Infinite Scroll Loader for full page */}
        {isFullPage && hasMore && (
          <div ref={loaderRef} className="col-span-full py-8 flex justify-center">
            {loading && <div className="w-6 h-6 border-2 border-accent border-t-transparent rounded-full animate-spin" />}
          </div>
        )}
      </div>

      {/* Publicity Viewer Modal - full-screen vertical scrolling */}
      <AnimatePresence>
        {selectedPublicity && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            role="dialog"
            aria-modal="true"
            aria-label={t('publicity')}
            onClick={(event) => event.stopPropagation()}
            onWheel={(event) => event.stopPropagation()}
            data-always-dark
            className="fixed inset-0 z-[100] flex items-center justify-center overscroll-none bg-black p-0 md:p-4"
          >
            <div className="relative w-full max-w-lg h-full overflow-hidden bg-black md:rounded-sm border border-white/5">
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
                ref={publicityScrollRef}
              >
                {sortedPublicity.map((item, idx) => (
                  <div key={item.id} className="h-full w-full snap-start relative bg-black">
                    {/* Media — pixel contain (Safari collapses inset object-contain in story frames). */}
                    <div className="absolute inset-0">
                      {item.type === 'video' ? (
                        <StorySharpVideo
                          src={item.mediaUrl}
                          alt=""
                          videoProps={{
                            autoPlay: selectedPublicity.id === item.id && !dataSaverOn(),
                            loop: true,
                            muted: isMuted,
                            playsInline: true,
                          }}
                        />
                      ) : (
                        <StorySharpImage src={item.mediaUrl} alt="" />
                      )}
                    </div>

                    {/* Content Overlay (Relative to each slide) */}
                    <div className="absolute inset-0 z-10 pointer-events-none">
                      <div className="absolute inset-0 bg-gradient-to-b from-black/40 via-transparent to-black/80" />
                      
                      {/* Interaction Buttons (right-edge column) */}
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
                            className="w-12 h-12 bg-accent/20 text-accent rounded-full flex items-center justify-center border border-accent/20"
                          >
                            <Trash2 size={20} />
                          </button>
                        )}
                      </div>

                      {/* Info & Footer */}
                      <div className="absolute bottom-0 left-0 right-0 p-6 pointer-events-auto bg-gradient-to-t from-black/90 to-transparent">
                         <div className="flex items-center gap-3 mb-4">
                           <div className="bg-accent text-accent-foreground text-sm font-semibold px-2 py-1 rounded-sm">
                             {item.targetScreen || t('publicity')}
                           </div>
                           <span className="text-white/60 text-sm font-bold">{item.timestamp}</span>
                         </div>

                         {item.description && (
                           <p className="text-white text-sm mb-6 font-medium line-clamp-3">
                             {item.description}
                           </p>
                         )}

                         <div className="flex flex-col gap-3">
                            {item.link && (
                              <a 
                                href={safeExternalHref(item.link)}
                                target="_blank" 
                                rel="noopener noreferrer"
                                className="flex items-center justify-center gap-2 text-xs font-semibold text-cta-foreground bg-cta hover:opacity-90 transition-all p-4 rounded-sm"
                              >
                                {t('seeMore')}
                              </a>
                            )}
                            
                            <div className="flex items-center gap-3">
                              {item.publicId && (
                                <button 
                                  onClick={() => {
                                    setSelectedPublicity(null);
                                    openSafeExternalUrl(publicSiteUrl(`/profile/${encodeURIComponent(item.publicId)}`));
                                  }}
                                  className="ui-pill ui-pill--keep-label flex-1 border-white/20 bg-black/50 text-white backdrop-blur-md"
                                >
                                  <User size={14} className="text-accent" /> {item.publicId}
                                </button>
                              )}
                              {item.contact && (
                                <div className="flex-1 flex items-center justify-center gap-2 text-sm font-semibold text-accent bg-accent/20 text-accent p-3 rounded-sm border border-accent/20">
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
                   <h2 className="ui-section-label">{t('publicity')}</h2>
                </div>
                <button 
                  onClick={() => setSelectedPublicity(null)} 
                  className="p-2 text-white bg-black/20 backdrop-blur-md rounded-full border border-white/10 hover:bg-foreground/10 transition-all pointer-events-auto"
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
                 <span className="text-xs text-white/40 font-bold tracking-tighter">{t('scrollHint')}</span>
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
              className="ui-card ui-card--flush ui-liquid-dialog w-full max-w-md"
            >
              <div className="p-4 border-b border-border flex items-center justify-between">
                <h3 className="ui-section-label">{t('postPublicity')}</h3>
                <button onClick={() => setIsPosting(false)} className="p-2 hover:bg-surface-2 rounded-sm transition-colors text-muted-foreground">
                  <X size={20} />
                </button>
              </div>

              <div className="p-8 flex flex-col items-center gap-6 max-h-[60vh] overflow-y-auto custom-scrollbar">
                {newPublicityMedia ? (
                  <div className="w-full space-y-6">
                    <div className="relative w-full aspect-[9/16] overflow-hidden rounded-sm border border-border bg-black">
                      {/* Same pixel contain + wash as the live viewer (not object-cover crop). */}
                      <ReflectiveMediaWash src={newPublicityMedia} />
                      {newPublicityFile?.type.startsWith('video') ? (
                        <StorySharpVideo
                          src={newPublicityMedia}
                          alt={t('previewAlt')}
                          videoProps={{ autoPlay: true, muted: true, loop: true, playsInline: true }}
                        />
                      ) : (
                        <StorySharpImage src={newPublicityMedia} alt={t('previewAlt')} />
                      )}
                      <button
                        type="button"
                        onClick={() => setNewPublicityMedia(null)}
                        className="absolute top-2 right-2 z-10 p-1 bg-black/50 rounded-sm text-white hover:bg-black/70 transition-colors"
                      >
                        <X size={16} />
                      </button>
                    </div>

                    <div className="space-y-4">
                      <div className="space-y-2">
                        <label className="ui-field-label ml-1">{t('targetScreen')}</label>
                        <select
                          className="w-full px-4 py-3 bg-surface-2 rounded-[14px] focus:outline-none transition-colors fs-14 font-medium text-foreground appearance-none"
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
                        <label className="ui-field-label ml-1">{t('shortDescription')}</label>
                        <textarea
                          placeholder={t('descriptionPlaceholder')}
                          className="w-full px-4 py-3 bg-surface-2 rounded-[14px] focus:outline-none transition-colors fs-14 font-medium text-foreground min-h-[80px] resize-none"
                          value={newPublicityDescription}
                          onChange={(e) => setNewPublicityDescription(e.target.value)}
                        />
                      </div>

                      <div className="space-y-2">
                        <label className="ui-field-label ml-1">{t('contact')}</label>
                        <input
                          type="text"
                          placeholder={t('contactPlaceholder')}
                          className="w-full px-4 py-3 bg-surface-2 rounded-[14px] focus:outline-none transition-colors fs-14 font-medium text-foreground"
                          value={newPublicityContact}
                          onChange={(e) => setNewPublicityContact(e.target.value)}
                        />
                      </div>

                      <div className="grid grid-cols-2 gap-4">
                        <div className="space-y-2">
                          <label className="ui-field-label ml-1">{t('link')}</label>
                          <input
                            type="text"
                            placeholder="https://..."
                            className="w-full px-4 py-3 bg-surface-2 rounded-[14px] focus:outline-none transition-colors fs-14 font-medium text-foreground"
                            value={newPublicityLink}
                            onChange={(e) => setNewPublicityLink(e.target.value)}
                          />
                        </div>
                        <div className="space-y-2">
                          <label className="ui-field-label ml-1">{t('publicId')}</label>
                          <input
                            type="text"
                            placeholder="EDX-USR-..."
                            className="w-full px-4 py-3 bg-surface-2 rounded-[14px] focus:outline-none transition-colors fs-14 font-medium text-foreground"
                            value={newPublicityPublicId}
                            onChange={(e) => setNewPublicityPublicId(e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="w-24 h-24 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
                      <Camera size={48} />
                    </div>

                    <div className="text-center">
                      <p className="text-base font-semibold text-foreground mb-2">{t('publicityUpload')}</p>
                      <p className="text-sm font-semibold text-muted-foreground">{t('choosePhotoOrVideo')}</p>
                    </div>

                    <div className="grid grid-cols-2 gap-4 w-full">
                      <label className="ui-card ui-card--flush ui-card--padded flex flex-col items-center gap-3 bg-surface-2 hover:border-accent/30 transition-all cursor-pointer">
                        <Camera className="text-accent" />
                        <span className="text-xs font-bold text-foreground">{t('photo')}</span>
                        <input type="file" accept="image/*" className="hidden" onChange={handleFileSelect} />
                      </label>
                      <label className="ui-card ui-card--flush ui-card--padded flex flex-col items-center gap-3 bg-surface-2 hover:border-accent/30 transition-all cursor-pointer">
                        <Video className="text-accent" />
                        <span className="text-xs font-bold text-foreground">{t('video')}</span>
                        <input type="file" accept="video/*" className="hidden" onChange={handleFileSelect} />
                      </label>
                    </div>
                  </>
                )}
              </div>

              <div className="p-4 border-t border-border flex justify-end gap-3">
                <button
                  onClick={() => {
                    setIsPosting(false);
                    setNewPublicityMedia(null);
                  }}
                  className="px-4 py-2 text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
                  disabled={isUploading}
                >
                  {t('cancel')}
                </button>
                <button
                  onClick={handlePost}
                  disabled={!newPublicityMedia || isUploading}
                  className="ui-pill ui-pill--primary ui-pill--keep-label disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {isUploading ? (
                    <div className="w-4 h-4 border-2 border-white/20 border-t-white rounded-full animate-spin" />
                  ) : null}
                  {t('post')}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
      {cropper}
    </div>
  );
}
