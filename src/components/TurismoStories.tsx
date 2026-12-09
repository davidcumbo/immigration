import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useScrollLock } from '../lib/scrollLock';
import { X, Camera, Trash2, Loader2, Play, Type } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { useSearchParams } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { getReelsFromCache, saveReelsToCache } from '../lib/reelsCache';
import { INFINITE_QUERY_MAX_PAGES } from '../lib/queryPolicy';
import { filterActiveStories } from '../lib/storyExpiry';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchBlockedAmong } from '../lib/recommendations/blocking';
import { fetchStoryById } from '../lib/storyById';
import { TurismoGridSkeleton } from './ui/Skeleton';
import { UiEmptyState } from './ui/Surface';
import { StoryComposer } from './StoryComposer';
import { StoryLightbox, type LightboxStory } from './StoryLightbox';
import { mediaSrc } from '../lib/platform';

export function TurismoStories({ isPostingExternal, onClosePosting }: { isPostingExternal?: boolean; onClosePosting?: () => void }) {
  const { t } = useLanguage();
  const queryClient = useQueryClient();
  const cachedReels = getReelsFromCache() as LightboxStory[] | null;
  const [isPostingInternal, setIsPostingInternal] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const postIdFromUrl = searchParams.get('post');
  const [currentUserId, setCurrentUserId] = useState<string | null>(null);
  const [customAlert, setCustomAlert] = useState<{ message: string; type: 'error' | 'confirm'; onConfirm?: () => void } | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  // The story being read, in the platform's one story viewer — StoryLightbox, the same the Home
  // stories open — growing out of the tile that was tapped.
  const [openId, setOpenId] = useState<string | null>(null);
  const [originRect, setOriginRect] = useState<DOMRect | null>(null);
  // A `?post=` story the pages loaded so far do not hold (a map pin can point at any story in its
  // radius): read on its own and put first in the list the viewer pages through.
  const [linkedStory, setLinkedStory] = useState<LightboxStory | null>(null);

  const isPosting = isPostingExternal !== undefined ? isPostingExternal : isPostingInternal;

  // Full-screen composer: `no-nav` hides the app bars (index.css); the page itself is held
  // by the platform's counted scroll lock (lib/scrollLock.ts), not by the class. The viewer
  // needs neither — it is a fixed full-viewport layer of its own (see StoryLightbox).
  useScrollLock(isPosting, 'TurismoStoriesComposer');
  useEffect(() => {
    if (isPosting) {
      document.body.classList.add('no-nav');
    } else {
      document.body.classList.remove('no-nav');
    }
    return () => document.body.classList.remove('no-nav');
  }, [isPosting]);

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

      return (data ?? []) as LightboxStory[];
    },
    initialPageParam: null as string | null,
    getNextPageParam: (lastPage) => {
      if (!lastPage || lastPage.length < 10) return undefined;
      return lastPage[lastPage.length - 1].created_at;
    },
    initialData: cachedReels ? {
      pages: [cachedReels],
      pageParams: [null]
    } : undefined,
    // Forward-only pagination, so the built-in trim (drop the oldest page past
    // this ceiling) needs no getPreviousPageParam to work correctly.
    maxPages: INFINITE_QUERY_MAX_PAGES.stories,
  });

  // Expired stories dropped here rather than in the queryFn: this query is
  // persisted (`turismo-posts` is on the allowlist) and the RPC behind it
  // applies no expiry predicate of its own, so filtering at read time is what
  // covers both a restored snapshot and a fresh response. See storyExpiry.ts.
  const activeOnly = useMemo(() => filterActiveStories(data?.pages.flat() || []), [data]);

  // Same reasoning, for blocking instead of expiry: get_paginated_turismo_posts is a
  // shared, viewer-agnostic RPC on purpose (see 20260829090000's header) and must stay
  // that way, so a block in either direction is filtered here at read time instead —
  // this is the platform's full-grid story view, so it must never show a blocked
  // account's stories, or its own to a viewer who blocked it.
  const authorIds = useMemo(() => Array.from(new Set(activeOnly.map((post) => post.user_id))).sort(), [activeOnly]);
  const { data: blockedAuthorIds } = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.recommendations.blockedAmong(currentUserId, 'turismo-grid', authorIds),
    queryFn: () => fetchBlockedAmong(authorIds),
    enabled: Boolean(currentUserId) && authorIds.length > 0,
  });
  const posts = useMemo(
    () => (blockedAuthorIds && blockedAuthorIds.size > 0
      ? activeOnly.filter((post) => !blockedAuthorIds.has(post.user_id))
      : activeOnly),
    [activeOnly, blockedAuthorIds],
  );

  // What the viewer pages through: the grid's own stories, in the grid's order.
  const viewerStories = useMemo(
    () => (linkedStory && !posts.some((post) => post.id === linkedStory.id) ? [linkedStory, ...posts] : posts),
    [linkedStory, posts],
  );

  // Infinite scroll — keep the observer on hasNextPage only. Rebinding on every
  // isFetchingNextPage flip remounted it after each page and chained loads while
  // the sentinel stayed on screen (same open-thrash class as Home / lists).
  const fetchNextPageRef = useRef(fetchNextPage);
  fetchNextPageRef.current = fetchNextPage;
  const fetchingNextRef = useRef(isFetchingNextPage);
  fetchingNextRef.current = isFetchingNextPage;
  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || !hasNextPage || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting && !fetchingNextRef.current) {
          void fetchNextPageRef.current();
        }
      },
      { threshold: 0.1 },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasNextPage]);

  // One quiet continue when a fetch ends and the sentinel is still on screen.
  const wasFetchingNextRef = useRef(false);
  useEffect(() => {
    if (isFetchingNextPage) {
      wasFetchingNextRef.current = true;
      return;
    }
    if (!wasFetchingNextRef.current || !hasNextPage) return;
    wasFetchingNextRef.current = false;
    const node = loadMoreRef.current;
    if (!node) return;
    const rect = node.getBoundingClientRect();
    if (rect.top < window.innerHeight + 200) void fetchNextPageRef.current();
  }, [isFetchingNextPage, hasNextPage]);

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
      setCustomAlert(null);
    },
    onError: (err) => {
      console.error('Error deleting post:', err);
      setCustomAlert({ message: t('errorDeletingPost'), type: 'error' });
    }
  });

  // A `?post=` link (a story pin on the map) opens that story in the viewer, once.
  const linkedLoaded = postIdFromUrl !== null && posts.some((post) => post.id === postIdFromUrl);
  const handledLink = useRef<string | null>(null);
  useEffect(() => {
    if (!postIdFromUrl) {
      handledLink.current = null;
      return;
    }
    if (handledLink.current === postIdFromUrl) return;
    if (linkedLoaded) {
      handledLink.current = postIdFromUrl;
      setOpenId(postIdFromUrl);
      return;
    }
    // Not in the pages fetched so far: read that one story (lib/storyById.ts — ready, not expired,
    // and neither side blocking the other, all decided by the database).
    if (isLoading) return;
    handledLink.current = postIdFromUrl;
    let cancelled = false;
    fetchStoryById(postIdFromUrl).then((story) => {
      if (cancelled || !story) return;
      setLinkedStory(story);
      setOpenId(story.id);
    }, (error) => console.error('Error opening linked story:', error));
    return () => { cancelled = true; };
  }, [postIdFromUrl, linkedLoaded, isLoading]);

  const closeViewer = () => {
    setOpenId(null);
    setLinkedStory(null);
    // A link's story read and closed: the address no longer names it, so a reload stays on the grid.
    if (postIdFromUrl) {
      setSearchParams((params) => {
        params.delete('post');
        return params;
      }, { replace: true });
    }
  };

  const handleDelete = (id: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();

    setCustomAlert({
      message: t('deletePostConfirm'),
      type: 'confirm',
      onConfirm: () => deleteMutation.mutate(id)
    });
  };

  return (
    <div className="bg-background">
      {/* Grid of Posts */}
      {isLoading ? (
        <TurismoGridSkeleton />
      ) : isError ? (
        <UiEmptyState
          icon={<Camera size={26} />}
          title={<span className="text-error">{t('errorLoadingTourismPosts')}</span>}
          action={(
            <button
              type="button"
              onClick={() => queryClient.invalidateQueries({ queryKey: ['turismo-posts'] })}
              className="ui-pill"
            >
              {t('tryAgain')}
            </button>
          )}
        />
      ) : posts.length === 0 ? (
        <UiEmptyState icon={<Camera size={26} />} title={t('noPostsYet')} />
      ) : (
        <div className="grid grid-cols-2 xs:grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 xl:grid-cols-8 gap-4">
          {posts.map((post) => (
            <div
              key={post.id}
              className="ui-card ui-card--flush aspect-square w-full relative group cursor-pointer"
              onClick={(event) => {
                setOriginRect(event.currentTarget.getBoundingClientRect());
                setOpenId(post.id);
              }}
            >
              <img
                src={mediaSrc(post.media_url)}
                loading="lazy"
                decoding="async"
                alt=""
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                referrerPolicy="no-referrer"
              />

              {/* A video story's media_url IS its poster, so the tile above renders it with
                  no special case. This badge is the only thing that tells the two apart. */}
              {post.media_type === 'video' && (
                <span
                  aria-hidden
                  className="absolute bottom-2 left-2 flex h-6 w-6 items-center justify-center rounded-sm bg-black/55 text-white backdrop-blur-md"
                >
                  <Play size={12} className="fill-current" />
                </span>
              )}
              {post.media_type === 'text' && (
                <span
                  aria-hidden
                  className="absolute bottom-2 left-2 flex h-6 w-6 items-center justify-center rounded-sm bg-black/55 text-white backdrop-blur-md"
                >
                  <Type size={12} />
                </span>
              )}

              {currentUserId === post.user_id && (
                <button
                  onClick={(e) => handleDelete(post.id, e)}
                  className="ui-control absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity z-10"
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

      {/* The one story viewer (the Home stories' own): it counts the view, reacts, comments,
          plays a video through its playback tokens, and lets the author delete. */}
      <StoryLightbox
        stories={viewerStories}
        activeId={openId}
        originRect={originRect}
        onActiveIdChange={setOpenId}
        endPrompt
        onClose={closeViewer}
      />

      {/* The composer now lives in StoryComposer, shared with the feed's + so
          there is one implementation of "post a story", not two. `onError` keeps
          this page's own alert popup rather than switching it to a toast. */}
      <StoryComposer
        open={isPosting}
        onClose={() => {
          if (onClosePosting) onClosePosting();
          else setIsPostingInternal(false);
        }}
        onError={(message) => setCustomAlert({ message, type: 'error' })}
      />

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
              className="ui-card ui-card--flush ui-liquid-dialog p-6 max-w-xs w-full text-left"
            >
              {/* One mark for every kind of alert: the platform has no amber (AGENTS.md). */}
              <div className="w-12 h-12 rounded-sm mb-4 flex items-center justify-center border bg-accent/10 border-accent/20 text-accent">
                {customAlert.type === 'error' ? <X size={20} /> : <Trash2 size={20} />}
              </div>

              <h3 className="ui-section-label">
                {customAlert.type === 'error' ? t('error') : t('confirm')}
              </h3>
              <p className="text-sm text-muted-foreground font-semibold opacity-85 leading-relaxed mb-6">
                {customAlert.message}
              </p>

              <div className="flex gap-3">
                {customAlert.type === 'confirm' && (
                  <button
                    onClick={() => setCustomAlert(null)}
                    className="ui-pill flex-1"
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
                  // A delete is the destructive pill (the call-to-action inside a dialog, no red);
                  // "understood" is the primary.
                  className={cn(
                    'ui-pill ui-pill--keep-label flex-1',
                    customAlert.type === 'confirm' ? 'ui-pill--danger' : 'ui-pill--primary',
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
