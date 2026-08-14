import React, { useState, useEffect, useRef } from 'react';
import { Plus, X, ChevronLeft, ChevronRight, Camera, Trash2, Globe, User, Clock, Loader2, AlertCircle } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { Avatar } from './Avatar';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { uploadToR2 } from '../lib/storage';
import { captureStoryPosition } from '../lib/turismoStoriesClient';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';

import { getReelsFromCache, saveReelsToCache } from '../lib/reelsCache';
import { TurismoGridSkeleton } from './ui/Skeleton';

interface TurismoPost {
  id: string;
  userId: string;
  mediaUrl: string;
  description?: string;
  createdAt: string;
  expiresAt: string;
  userName?: string;
  userAvatar?: string;
  reactionsCount: number;
  viewsCount: number;
}

export function TurismoStories({ isPostingExternal, onClosePosting }: { isPostingExternal?: boolean; onClosePosting?: () => void }) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const cachedReels = getReelsFromCache();
  const [selectedPost, setSelectedPost] = useState<TurismoPost | null>(null);
  const [isPostingInternal, setIsPostingInternal] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const postIdFromUrl = searchParams.get('post');
  const hasInitializedFromUrl = useRef(false);

  const [newMedia, setNewMedia] = useState<string | null>(null);
  const [newFile, setNewFile] = useState<File | null>(null);
  const [newDescription, setNewDescription] = useState('');
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [flyingHearts, setFlyingHearts] = useState<{ id: number; x: number; y: number; scale: number; delay: number }[]>([]);
  const [customAlert, setCustomAlert] = useState<{ message: string; type: 'info' | 'error' | 'confirm'; onConfirm?: () => void } | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  const isPosting = isPostingExternal !== undefined ? isPostingExternal : isPostingInternal;

  // Handle full-screen modal visibility for immersive patterns
  useEffect(() => {
    if (selectedPost || isPosting) {
      document.body.classList.add('no-nav');
    } else {
      document.body.classList.remove('no-nav');
    }
    return () => document.body.classList.remove('no-nav');
  }, [selectedPost, isPosting]);

  useEffect(() => {
    getCurrentUser();
  }, []);

  const getCurrentUser = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (user) setCurrentUserId(user.id);
  };

  // Infinite Query for Posts
  const {
    data,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isLoading,
    isError
  } = useInfiniteQuery({
    queryKey: ['turismo-posts'],
    queryFn: async ({ pageParam }) => {
      const { data, error } = await supabase.rpc('get_paginated_turismo_posts', {
        p_cursor: pageParam,
        p_limit: 10 // Reduced from 15 for better incremental loading
      });
      if (error) {
        console.error('Error fetching turismo posts:', error);
        throw error;
      }
      
      // Save the first page to cache
      if (pageParam === null && data && data.length > 0) {
        saveReelsToCache(data);
      }
      
      return data as any[];
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => {
      if (!lastPage || lastPage.length < 10) return undefined;
      return lastPage[lastPage.length - 1].created_at;
    },
    initialData: cachedReels ? {
      pages: [cachedReels],
      pageParams: [null]
    } : undefined
  });

  const posts = data?.pages.flat() || [];

  // Intersection Observer for Infinite Scroll
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0].isIntersecting && hasNextPage && !isFetchingNextPage) {
          fetchNextPage();
        }
      },
      { threshold: 0.1 }
    );

    if (loadMoreRef.current) {
      observer.observe(loadMoreRef.current);
    }

    return () => observer.disconnect();
  }, [hasNextPage, isFetchingNextPage, fetchNextPage]);

  // Mutations
  const reactionMutation = useMutation({
    mutationFn: async (postId: string) => {
      const { error } = await supabase.rpc('increment_turismo_reactions', { post_id: postId });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['turismo-posts'] });
    }
  });

  const viewMutation = useMutation({
    mutationFn: async (postId: string) => {
      const { error } = await supabase.rpc('increment_turismo_views', { post_id: postId });
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['turismo-posts'] });
    }
  });

  const uploadMutation = useMutation({
    mutationFn: async ({ file, description }: { file: File, description: string }) => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error('Not authenticated');

      const { url: publicUrl } = await uploadToR2('publicity-screens', file);

      // Tags the story so it can surface as an avatar pin on the HIMMIH map.
      // Resolves to null when location is refused or unavailable — the story is
      // still published, it just never appears on the map.
      const position = await captureStoryPosition();

      const { error: insertError } = await supabase
        .from('turismo_posts')
        .insert({
          user_id: user.id,
          media_url: publicUrl,
          description: description,
          latitude: position?.latitude ?? null,
          longitude: position?.longitude ?? null
        });

      if (insertError) throw insertError;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['turismo-posts'] });
      if (onClosePosting) onClosePosting();
      else setIsPostingInternal(false);
      setNewMedia(null);
      setNewFile(null);
      setNewDescription('');
    },
    onError: (error) => {
      console.error('Error posting tourism photo:', error);
      setCustomAlert({ message: t('errorPostingTourismPhoto'), type: 'error' });
    }
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase
        .from('turismo_posts')
        .delete()
        .eq('id', id);
      if (error) throw error;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['turismo-posts'] });
      setSelectedPost(null);
      setCustomAlert(null);
    },
    onError: (err) => {
      console.error('Error deleting post:', err);
      setCustomAlert({ message: t('errorDeletingPost'), type: 'error' });
    }
  });

  useEffect(() => {
    if (!postIdFromUrl || hasInitializedFromUrl.current) return;

    const loaded = posts.find((p: any) => p.id === postIdFromUrl);
    if (loaded) {
      handlePostSelect(loaded);
      hasInitializedFromUrl.current = true;
      return;
    }

    // Not in the pages fetched so far. That is the normal case when arriving
    // from a story pin on the map, which can point at any story in the radius
    // rather than only the ten most recent — so fetch that one row directly
    // instead of leaving the link doing nothing. The author's name/avatar live
    // on `profiles`, which has no FK from turismo_posts to embed through.
    if (isLoading) return;
    let cancelled = false;

    (async () => {
      const { data: post } = await supabase
        .from('turismo_posts')
        .select('*')
        .eq('id', postIdFromUrl)
        .maybeSingle();
      if (cancelled || !post) return;

      const { data: author } = await supabase
        .from('profiles')
        .select('full_name, avatar_url')
        .eq('id', post.user_id)
        .maybeSingle();
      if (cancelled) return;

      hasInitializedFromUrl.current = true;
      handlePostSelect({ ...post, full_name: author?.full_name, avatar_url: author?.avatar_url });
    })();

    return () => { cancelled = true; };
  }, [postIdFromUrl, posts, isLoading]);

  const handlePostSelect = (post: any) => {
    // When a post is selected, set the 'post' param in URL for better UX and sharing
    setSearchParams({ post: post.id }, { replace: true });

    setSelectedPost({
      id: post.id,
      userId: post.user_id,
      mediaUrl: post.media_url,
      description: post.description,
      createdAt: post.created_at,
      expiresAt: post.expires_at,
      userName: post.full_name || t('user'),
      userAvatar: post.avatar_url,
      reactionsCount: post.reactions_count || 0,
      viewsCount: post.views_count || 0
    });

    // If owner is viewing, trigger celebration hearts based on reactions
    if (currentUserId === post.user_id && post.reactions_count > 0) {
      const count = Math.min(post.reactions_count, 50); // Cap at 50 for performance
      const celebrationHearts = Array.from({ length: count }).map((_, i) => ({
        id: Date.now() + i + 1000,
        x: Math.random() * 80 - 40,
        y: Math.random() * 60 - 30,
        delay: Math.random() * 2,
        scale: 0.3 + Math.random() * 0.7
      }));
      
      setFlyingHearts(prev => [...prev, ...celebrationHearts]);
      setTimeout(() => {
        setFlyingHearts(prev => prev.filter(h => !celebrationHearts.find(ch => ch.id === h.id)));
      }, 4000);
    }

    viewMutation.mutate(post.id);
  };

  const handleReaction = (e: React.MouseEvent) => {
    if (!selectedPost) return;
    e.stopPropagation();

    if (!currentUserId) {
      setCustomAlert({ message: t('needLoginToReact'), type: 'info' });
      return;
    }

    // Add multiple flying hearts animation from the center
    const newHearts = Array.from({ length: 6 }).map((_, i) => ({
      id: Date.now() + i,
      x: Math.random() * 60 - 30,
      y: Math.random() * 40 - 20,
      delay: i * 0.1,
      scale: 0.5 + Math.random()
    }));

    setFlyingHearts(prev => [...prev, ...newHearts]);
    
    setTimeout(() => {
      setFlyingHearts(prev => prev.filter(h => !newHearts.find(nh => nh.id === h.id)));
    }, 1500);

    reactionMutation.mutate(selectedPost.id);
  };

  const handleFileSelect = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      setNewFile(file);
      const reader = new FileReader();
      reader.onloadend = () => {
        setNewMedia(reader.result as string);
      };
      reader.readAsDataURL(file);
    }
  };

  const handlePost = () => {
    if (!newMedia || !newFile) return;
    uploadMutation.mutate({ file: newFile, description: newDescription });
  };

  const handleDelete = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    
    setCustomAlert({
      message: t('deletePostConfirm'),
      type: 'confirm',
      onConfirm: () => deleteMutation.mutate(id)
    });
  };

  const handleNext = () => {
    if (!selectedPost) return;
    const currentIndex = posts.findIndex(p => p.id === selectedPost.id);
    if (currentIndex < posts.length - 1) {
      const nextPost = posts[currentIndex + 1];
      setSelectedPost({
        id: nextPost.id,
        userId: nextPost.user_id,
        mediaUrl: nextPost.media_url,
        description: nextPost.description,
        createdAt: nextPost.created_at,
        expiresAt: nextPost.expires_at,
        userName: nextPost.full_name || t('user'),
        userAvatar: nextPost.avatar_url,
        reactionsCount: nextPost.reactions_count || 0,
        viewsCount: nextPost.views_count || 0
      });
      setSearchParams({ post: nextPost.id }, { replace: true });
    } else if (hasNextPage && !isFetchingNextPage) {
      // Fetch next page and set current post to the first one of the next page after it loads
      // This is slightly tricky with react-query as we need to wait for the data
      fetchNextPage().then((result) => {
        if (result.data) {
          const allPosts = result.data.pages.flat();
          if (allPosts.length > posts.length) {
            setSelectedPost(allPosts[posts.length]);
          }
        }
      });
    } else {
      setSelectedPost(posts[0]);
    }
  };

  const handlePrev = () => {
    if (!selectedPost) return;
    const currentIndex = posts.findIndex(p => p.id === selectedPost.id);
    if (currentIndex > 0) {
      const prevPost = posts[currentIndex - 1];
      setSelectedPost({
        id: prevPost.id,
        userId: prevPost.user_id,
        mediaUrl: prevPost.media_url,
        description: prevPost.description,
        createdAt: prevPost.created_at,
        expiresAt: prevPost.expires_at,
        userName: prevPost.full_name || t('user'),
        userAvatar: prevPost.avatar_url,
        reactionsCount: prevPost.reactions_count || 0,
        viewsCount: prevPost.views_count || 0
      });
      setSearchParams({ post: prevPost.id }, { replace: true });
    } else {
      const lastPost = posts[posts.length - 1];
      setSelectedPost({
        id: lastPost.id,
        userId: lastPost.user_id,
        mediaUrl: lastPost.media_url,
        description: lastPost.description,
        createdAt: lastPost.created_at,
        expiresAt: lastPost.expires_at,
        userName: lastPost.full_name || t('user'),
        userAvatar: lastPost.avatar_url,
        reactionsCount: lastPost.reactions_count || 0,
        viewsCount: lastPost.views_count || 0
      });
      setSearchParams({ post: lastPost.id }, { replace: true });
    }
  };

  return (
    <div className="bg-background">
      {/* Grid of Posts */}
      {isLoading ? (
        <TurismoGridSkeleton />
      ) : isError ? (
        <div className="text-center py-20 px-4">
          <p className="text-muted-foreground text-sm font-semibold">{t('errorLoadingTourismPosts')}</p>
          <button 
            onClick={() => queryClient.invalidateQueries({ queryKey: ['turismo-posts'] })}
            className="mt-4 px-4 py-2 bg-surface border border-border text-accent text-sm font-semibold rounded-sm hover:bg-surface-2 transition-colors"
          >
            {t('tryAgain')}
          </button>
        </div>
      ) : posts.length === 0 ? (
        <div className="text-center py-40">
          <div className="w-16 h-16 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center mx-auto mb-6 text-accent">
            <Camera size={24} />
          </div>
          <p className="text-sm text-muted-foreground font-semibold opacity-85">{t('noPostsYet')}</p>
        </div>
      ) : (
        <div className="grid grid-cols-2 xs:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8 gap-4 bg-transparent p-4">
          {posts.map((post: any) => (
            <div 
              key={post.id} 
              className="aspect-square w-full overflow-hidden relative group cursor-pointer bg-surface border border-border hover:border-accent/30 rounded-sm transition-all"
              onClick={() => handlePostSelect(post)}
            >
              <img 
                src={post.media_url} 
                alt="" 
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" 
                referrerPolicy="no-referrer" 
              />
              
              {currentUserId === post.user_id && (
                <button 
                  onClick={(e) => handleDelete(post.id, e)}
                  className="absolute top-2 right-2 p-1.5 bg-surface/90 text-accent rounded-sm border border-border opacity-0 group-hover:opacity-100 transition-opacity z-10"
                >
                  <Trash2 size={12} />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* Load More Trigger */}
      <div ref={loadMoreRef} className="h-20 flex items-center justify-center">
        {isFetchingNextPage && (
          <Loader2 className="animate-spin text-accent" size={20} />
        )}
      </div>

      {/* Viewer Modal - TikTok Vertical Pattern */}
      <AnimatePresence>
        {selectedPost && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/90 backdrop-blur-sm flex items-center justify-center p-0 md:p-4"
          >
            <div className="relative w-full max-w-md h-full md:max-h-[90vh] overflow-hidden bg-background md:rounded-sm border border-border">
              {/* Vertical Scroll Container */}
              <div 
                className="h-full overflow-y-scroll snap-y snap-mandatory scrollbar-hide"
                onScroll={(e) => {
                  const container = e.currentTarget;
                  const index = Math.round(container.scrollTop / container.clientHeight);
                  const postAtIdx = posts[index];
                  if (postAtIdx && postAtIdx.id !== selectedPost.id) {
                    setSelectedPost({
                      id: postAtIdx.id,
                      userId: postAtIdx.user_id,
                      mediaUrl: postAtIdx.media_url,
                      description: postAtIdx.description,
                      createdAt: postAtIdx.created_at,
                      expiresAt: postAtIdx.expires_at,
                      userName: postAtIdx.full_name || t('user'),
                      userAvatar: postAtIdx.avatar_url,
                      reactionsCount: postAtIdx.reactions_count || 0,
                      viewsCount: postAtIdx.views_count || 0
                    });
                  }
                }}
                ref={(el) => {
                  if (el) {
                    const currentIndex = posts.findIndex(p => p.id === selectedPost.id);
                    const targetScroll = currentIndex * el.clientHeight;
                    if (Math.abs(el.scrollTop - targetScroll) > 10) {
                       el.scrollTop = targetScroll;
                    }
                  }
                }}
              >
                {posts.map((post: any) => (
                  <div key={post.id} className="h-full w-full snap-start relative bg-background">
                    {/* Media */}
                    <div className="w-full h-full flex items-center justify-center bg-background">
                      <img 
                        src={post.media_url} 
                        alt="" 
                        className="w-full h-full object-contain"
                        referrerPolicy="no-referrer"
                      />
                    </div>

                    {/* Flying Hearts Container (Local to slide) */}
                    <AnimatePresence>
                      {selectedPost?.id === post.id && flyingHearts.map(heart => (
                        <motion.div
                          key={heart.id}
                          initial={{ opacity: 0, scale: 0, x: 0, y: 0 }}
                          animate={{ 
                            opacity: [0, 1, 1, 0], 
                            scale: [0, heart.scale, heart.scale * 1.5, heart.scale * 2],
                            x: heart.x * 5,
                            y: -200 + (heart.y * 2)
                          }}
                          exit={{ opacity: 0 }}
                          transition={{ 
                            duration: 1.5, 
                            ease: "easeOut",
                            delay: heart.delay || 0
                          }}
                          className="absolute inset-0 m-auto flex items-center justify-center pointer-events-none z-30"
                        >
                          <span className="text-6xl filter-[0_0_15px_rgba(239,68,68,0.8)]">❤️</span>
                        </motion.div>
                      ))}
                    </AnimatePresence>

                    {/* Footer Content */}
                    <div className="absolute inset-0 z-10 pointer-events-none">
                      <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-black/95" />
                      
                      {/* Sidebar Actions */}
                      <div className="absolute right-4 bottom-32 flex flex-col items-center gap-4 pointer-events-auto">
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            if (!currentUserId) {
                              setCustomAlert({ message: t('needLoginToReact'), type: 'info' });
                              return;
                            }
                            // Add hearts
                            const newHearts = Array.from({ length: 6 }).map((_, i) => ({
                              id: Date.now() + i,
                              x: Math.random() * 60 - 30,
                              y: Math.random() * 40 - 20,
                              delay: i * 0.1,
                              scale: 0.5 + Math.random()
                            }));
                            setFlyingHearts(prev => [...prev, ...newHearts]);
                            setTimeout(() => {
                              setFlyingHearts(prev => prev.filter(h => !newHearts.find(nh => nh.id === h.id)));
                            }, 1500);
                            reactionMutation.mutate(post.id);
                          }}
                          className="w-11 h-11 bg-surface/95 border border-border/80 hover:bg-surface-2 rounded-sm flex items-center justify-center transition-all active:scale-95 group"
                        >
                          <span className="text-lg group-hover:scale-110 transition-transform">❤️</span>
                        </button>

                        {currentUserId === post.user_id && (
                          <button 
                            onClick={(e) => handleDelete(post.id, e)}
                            className="w-11 h-11 bg-accent/10 hover:bg-accent/20 text-accent border border-accent/20 rounded-sm flex items-center justify-center transition-all active:scale-95"
                          >
                            <Trash2 size={16} />
                          </button>
                        )}
                      </div>

                      {/* Header Info (Per Slide) */}
                      <div className="absolute top-6 left-6 pointer-events-auto">
                        <div className="flex items-center gap-3 bg-surface/95 border border-border px-4 py-2 rounded-sm">
                          <div className="w-8 h-8 rounded-sm overflow-hidden border border-border">
                            <Avatar src={post.avatar_url} className="w-full h-full object-cover" />
                          </div>
                          <div>
                            <p className="text-xs font-semibold text-foreground">{post.full_name || t('anonymous')}</p>
                            <p className="text-xs text-accent font-semibold">{t('recommended')}</p>
                          </div>
                        </div>
                      </div>

                      {/* Footer Info */}
                      <div className="absolute bottom-0 left-0 right-0 p-6 pt-16 bg-background/90 border-t border-border/40 pointer-events-auto">
                        <div className="flex items-center gap-4 mb-3 text-foreground">
                          <div className="flex items-center gap-1.5 p-1 px-2.5 bg-surface/95 border border-border rounded-sm text-xs font-semibold">
                            <span className="text-xs">❤️</span>
                            <span>{post.reactions_count || 0}</span>
                          </div>
                          <div className="flex items-center gap-1.5 p-1 px-2.5 bg-surface/95 border border-border rounded-sm text-xs font-semibold">
                             <Globe size={11} className="text-accent" />
                             <span>{post.views_count || 0} {t('views') || 'views'}</span>
                          </div>
                        </div>

                        {post.description && (
                          <p className="text-white text-xs leading-relaxed font-semibold bg-black/40 p-2.5 rounded-sm border border-border/40 select-text max-h-[120px] overflow-y-auto custom-scrollbar">
                            {post.description}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              {/* Static Controls (Global) */}
              <button 
                onClick={() => {
                  setSelectedPost(null);
                  setSearchParams({}, { replace: true });
                }} 
                className="absolute top-6 right-6 p-3 bg-surface border border-border hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-foreground transition-colors z-20"
              >
                <X size={14} />
              </button>

              {/* Scroll Hint */}
              <div className="absolute left-1/2 -translate-x-1/2 bottom-4 z-10 pointer-events-none flex flex-col items-center gap-1 opacity-40">
                <div className="w-[1px] h-10 bg-white/30 relative overflow-hidden">
                  <motion.div animate={{ y: [0, 40, 0] }} transition={{ duration: 2, repeat: Infinity }} className="absolute top-0 w-full h-4 bg-white" />
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Post Modal - iPhone Gallery Style */}
      <AnimatePresence>
        {isPosting && (
          <motion.div 
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-4"
          >
            <motion.div 
              initial={{ opacity: 0, scale: 0.95, y: 20 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.95, y: 20 }}
              transition={{ type: 'spring', damping: 25, stiffness: 300 }}
              className="bg-surface border border-border w-full max-w-md rounded-sm overflow-hidden flex flex-col text-left"
            >
              <div className="p-5 border-b border-border flex items-center justify-between bg-surface shrink-0">
                <button 
                  onClick={() => {
                    if (onClosePosting) onClosePosting();
                    else setIsPostingInternal(false);
                    setNewMedia(null);
                  }} 
                  className="px-3.5 py-2 bg-surface border border-border hover:bg-surface-2 rounded-sm text-sm font-semibold text-muted-foreground hover:text-foreground transition-colors"
                >
                  {t('cancel')}
                </button>
                <h3 className="text-sm font-semibold text-foreground">{t('postOnTurismo')}</h3>
                <button 
                  onClick={handlePost}
                  disabled={!newMedia || uploadMutation.isPending}
                  className="px-3.5 py-2 bg-accent border border-accent/20 rounded-sm text-sm font-semibold text-accent-foreground hover:opacity-90 disabled:opacity-30 transition-all flex items-center gap-1.5"
                >
                  {uploadMutation.isPending ? <Loader2 size={11} className="animate-spin text-foreground" /> : t('postNow')}
                </button>
              </div>
              
              <div className="p-6 space-y-6 overflow-y-auto max-h-[75vh] custom-scrollbar bg-background text-foreground">
                {newMedia ? (
                  <div className="space-y-4">
                    <div className="w-full aspect-[3/4] rounded-sm overflow-hidden relative border border-border">
                      <img src={newMedia} alt={t('previewAlt')} className="w-full h-full object-cover" />
                      <button 
                        onClick={() => setNewMedia(null)}
                        className="absolute top-3 right-3 p-2 bg-surface/80 border border-border backdrop-blur-md rounded-sm text-muted-foreground hover:text-foreground transition-colors"
                      >
                        <X size={14} />
                      </button>
                    </div>

                    <div className="space-y-1.5">
                      <label className="text-sm font-semibold text-muted-foreground ml-1">{t('whereIsThisPlace') || 'Onde é este lugar?'}</label>
                      <textarea 
                        placeholder={t('whereIsThisPlace')}
                        className="w-full bg-surface border border-border rounded-sm p-3.5 text-xs text-foreground placeholder-muted-foreground/50 outline-accent/50 focus:border-accent/50 focus:ring-0 transition-all font-semibold min-h-[100px] resize-none"
                        value={newDescription}
                        onChange={(e) => setNewDescription(e.target.value)}
                      />
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center p-6 py-10 gap-6 text-center">
                    <div className="w-16 h-16 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center text-accent">
                      <Camera size={24} />
                    </div>
                    <div>
                      <h4 className="text-sm font-semibold text-foreground mb-2">{t('shareYourMoment')}</h4>
                      <p className="text-sm text-muted-foreground font-semibold opacity-85">{t('photoVisible48h')}</p>
                    </div>
                    <label className="w-full max-w-sm flex items-center justify-center gap-2 py-4 bg-accent border border-accent/20 text-accent-foreground rounded-sm hover:opacity-90 transition-all cursor-pointer text-sm font-semibold active:scale-95">
                      <Plus size={12} />
                      <span>{t('selectPhoto')}</span>
                      <input type="file" accept="image/*" className="hidden" onChange={handleFileSelect} />
                    </label>
                  </div>
                )}
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Custom Glass Alert Popup */}
      <AnimatePresence>
        {customAlert && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-[200] flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm"
          >
            <motion.div
              initial={{ scale: 0.95, y: 20 }}
              animate={{ scale: 1, y: 0 }}
              exit={{ scale: 0.95, y: 20 }}
              className="bg-surface border border-border rounded-sm p-6 max-w-xs w-full text-left"
            >
              <div className={cn(
                "w-12 h-12 rounded-sm mb-4 flex items-center justify-center border",
                customAlert.type === 'error' ? "bg-accent/10 border-accent/20 text-accent" : 
                customAlert.type === 'confirm' ? "bg-amber-500/10 border-amber-500/20 text-amber-500" : "bg-accent/10 border-accent/20 text-accent"
              )}>
                {customAlert.type === 'error' ? <X size={20} /> : 
                 customAlert.type === 'confirm' ? <Trash2 size={20} /> : <User size={20} />}
              </div>
              
              <h3 className="text-sm font-semibold text-foreground mb-2">
                {customAlert.type === 'error' ? t('error') : 
                 customAlert.type === 'confirm' ? t('confirm') : t('warning')}
              </h3>
              <p className="text-sm text-muted-foreground font-semibold opacity-85 leading-relaxed mb-6">
                {customAlert.message}
              </p>
              
              <div className="flex gap-3">
                {customAlert.type === 'confirm' && (
                  <button
                    onClick={() => setCustomAlert(null)}
                    className="flex-1 px-4 py-3 rounded-sm bg-surface border border-border hover:bg-surface-2 text-foreground text-sm font-semibold transition-colors"
                  >
                    {t('cancel')}
                  </button>
                )}
                <button
                  onClick={() => {
                    if (customAlert.onConfirm) {
                      customAlert.onConfirm();
                    } else {
                      setCustomAlert(null);
                    }
                  }}
                  className={cn(
                    "flex-1 px-4 py-3 rounded-sm text-sm font-semibold transition-all border",
                    customAlert.type === 'error' ? "bg-accent border-red-600/20 text-accent-foreground hover:bg-red-700" :
                    customAlert.type === 'confirm' ? "bg-accent border-red-600/20 text-accent-foreground hover:bg-red-700" : "bg-accent border-accent/20 text-accent-foreground hover:opacity-90"
                  )}
                >
                  {customAlert.type === 'confirm' ? t('delete') : t('understood')}
                </button>
              </div>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
