import React, { useEffect, useMemo, useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Eye, Heart, MessageCircle, Play, Send } from 'lucide-react';
import { cn, formatRelativeTime } from '../lib/utils';
import { formatCount } from '../lib/formatCount';
import { supabase } from '../lib/supabase';
import { Avatar } from './Avatar';
import { useLanguage } from '../lib/LanguageContext';
import { useNavigate } from 'react-router-dom';
import { StoryLightbox, type LightboxStory } from './StoryLightbox';
import { CommentSection } from './CommentSection';
import { PROFILE_STORIES_LIMIT, fetchProfileStories } from '../lib/profileStoriesClient';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions } from '../lib/queryOptions';
import { recordRecEvent } from '../lib/recommendations/signals';
import { mediaSrc, siteUrl } from '../lib/platform';
import { shareSheet } from '../lib/shareSheet';
import { filterActiveStories } from '../lib/storyExpiry';
import { StorySequenceCreateCard } from './StorySequenceCreateCard';
import { FEED_SIDE_INSET_MX, FEED_SIDE_INSET_X } from '../lib/feedSideInset';

interface TurismoPost {
  id: string;
  user_id: string;
  media_url: string;
  description?: string;
  created_at: string;
  /** See LightboxStory.expires_at â€” storyExpiry.ts owns the rule. */
  expires_at?: string | null;
  full_name?: string;
  avatar_url?: string;
  reactions_count: number;
  views_count: number;
  media_type?: string | null;
  video_path?: string | null;
  duration_seconds?: number | null;
  background_id?: string | null;
  help_request_id?: string | null;
}

interface TurismoFeedCardProps {
  posts: TurismoPost[];
  session: any;
  className?: string;
  priority?: boolean;
}

export function mergeFeedAuthorStories(base: TurismoPost[], extra: Array<Pick<TurismoPost, 'id' | 'user_id' | 'media_url' | 'expires_at' | 'description' | 'media_type'> & { created_at?: string | null }>): TurismoPost[] {
  if (extra.length === 0) return base;
  const seed = base[0];
  const byId = new Map(base.map((story) => [story.id, story]));
  for (const story of extra) {
    if (!story?.id || !story.user_id || !story.media_url || !story.created_at || byId.has(story.id)) continue;
    byId.set(story.id, {
      ...story,
      created_at: story.created_at,
      full_name: seed?.full_name ?? null,
      avatar_url: seed?.avatar_url ?? null,
      reactions_count: 0,
      views_count: 0,
      video_path: null,
      duration_seconds: null,
      background_id: null,
      help_request_id: null,
    });
  }
  return Array.from(byId.values()).sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
}

export function TurismoFeedCard({ posts, session, className, priority = false }: TurismoFeedCardProps) {
  const { t, language } = useLanguage();
  const navigate = useNavigate();
  const [localReactions, setLocalReactions] = useState<Record<string, number>>({});
  const [reactedPosts, setReactedPosts] = useState<Record<string, boolean>>({});
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [commentStoryId, setCommentStoryId] = useState<string | null>(null);
  const [originRect, setOriginRect] = useState<DOMRect | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);

  const updateScrollState = () => {
    const element = scrollRef.current;
    if (!element) return;
    setCanScrollLeft(element.scrollLeft > 4);
    setCanScrollRight(element.scrollLeft + element.clientWidth < element.scrollWidth - 4);
  };

  useEffect(() => {
    updateScrollState();
    const element = scrollRef.current;
    if (!element) return;
    const observer = new ResizeObserver(updateScrollState);
    observer.observe(element);
    return () => observer.disconnect();
  }, [posts]);

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const { scrollLeft, clientWidth } = scrollRef.current;
      const scrollTo = direction === 'left' ? scrollLeft - clientWidth * 0.85 : scrollLeft + clientWidth * 0.85;
      scrollRef.current.scrollTo({ left: scrollTo, behavior: 'smooth' });
    }
  };

  const handleReaction = async (storyPosts: TurismoPost[], e: React.MouseEvent) => {
    e.stopPropagation();

    const pendingStories = storyPosts.filter((post) => !reactedPosts[post.id]);
    if (pendingStories.length === 0) return;

    const results = await Promise.allSettled(pendingStories.map(async (post) => {
      const { error } = await supabase.rpc('increment_turismo_reactions', { post_id: post.id });
      if (error) throw error;
      return post;
    }));
    const succeeded = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);

    if (succeeded.length > 0) {
      setReactedPosts((previous) => {
        const next = { ...previous };
        succeeded.forEach((post) => { next[post.id] = true; });
        return next;
      });
      setLocalReactions((previous) => {
        const next = { ...previous };
        succeeded.forEach((post) => {
          next[post.id] = (previous[post.id] ?? post.reactions_count ?? 0) + 1;
        });
        return next;
      });
      succeeded.forEach((post) => {
        recordRecEvent({ type: 'story_reaction', kind: 'story', id: post.id }, 'stories');
      });
    }

    const failed = results.find((result) => result.status === 'rejected');
    if (failed?.status === 'rejected') {
      console.error('Error reacting to active turismo stories:', failed.reason);
    }
  };

  const handleView = (post: TurismoPost, element: HTMLElement) => {
    setOriginRect(element.getBoundingClientRect());
    setOpenId(post.id);
  };

  // Feed guarantees this already; repeat the rule defensively for an old cache.
  const authorId = posts[0]?.user_id ?? '';
  const seededAuthorStories = useMemo(
    () => posts
      .filter((post) => post.user_id === authorId)
      .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime()),
    [posts, authorId],
  );
  const { data: fullAuthorStories = [] } = useQuery({
    ...publicContentQueryOptions(),
    queryKey: queryKeys.profiles.stories(authorId, PROFILE_STORIES_LIMIT),
    queryFn: () => fetchProfileStories(authorId, PROFILE_STORIES_LIMIT),
    enabled: Boolean(authorId) && seededAuthorStories.length < PROFILE_STORIES_LIMIT,
  });
  const authorStories = useMemo(
    () => filterActiveStories(mergeFeedAuthorStories(seededAuthorStories, fullAuthorStories)),
    [seededAuthorStories, fullAuthorStories],
  );
  const lightboxStories = useMemo<LightboxStory[]>(() => authorStories.map((post) => ({
    ...post,
    description: post.description ?? null,
    expires_at: post.expires_at ?? null,
    full_name: post.full_name ?? null,
    avatar_url: post.avatar_url ?? null,
    reactions_count: post.reactions_count ?? 0,
    views_count: post.views_count ?? 0,
  })), [authorStories]);
  if (authorStories.length === 0) return null;
  const author = authorStories[0];
  const totalReactions = authorStories.reduce((total, post) => total + (post.reactions_count || 0), 0);
  const reactionDelta = authorStories.reduce((total, post) => total + Math.max(
    0,
    (localReactions[post.id] ?? post.reactions_count ?? 0) - (post.reactions_count ?? 0),
  ), 0);
  const allStoriesReacted = authorStories.every((post) => reactedPosts[post.id]);
  const totalViews = authorStories.reduce((total, post) => total + (post.views_count || 0), 0);
  const shareStory = async () => {
    const url = siteUrl('/turismo?post=' + author.id);
    const outcome = await shareSheet({ title: author.full_name || t('stories'), text: author.description || undefined, url });
    if (outcome === 'unavailable') await navigator.clipboard?.writeText(url);
  };

  return (
    <article className={cn("relative min-w-0 overflow-hidden", className)}>
      <header className="mx-auto mb-0.5 flex w-fit max-w-full items-center justify-center gap-2 px-2">
        <button
          type="button"
          onClick={() => navigate('/profile/' + author.user_id)}
          className="h-6 w-6 shrink-0 overflow-hidden rounded-full border border-border bg-surface-2"
          aria-label={author.full_name || t('user')}
        >
          <Avatar
            src={author.avatar_url}
            userId={author.user_id}
            className="h-full w-full rounded-full"
            iconClassName="h-3 w-3 text-muted-foreground"
          />
        </button>
        <button
          type="button"
          onClick={() => navigate('/profile/' + author.user_id)}
          className="flex min-w-0 items-center gap-1.5 text-left"
        >
          <span className="truncate fs-15 font-semibold text-foreground hover:underline">
            {author.full_name || t('anonymous')}
          </span>
          <span className="shrink-0 text-xs text-muted-foreground">•</span>
          <span className="shrink-0 text-xs font-medium text-muted-foreground">
            {formatRelativeTime(author.created_at, language)}
          </span>
        </button>
      </header>

      <div className="relative">
        <button type="button" aria-label={t('previous')} disabled={!canScrollLeft} onClick={() => scroll('left')} className="absolute left-2 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-foreground transition-colors hover:text-accent disabled:pointer-events-none disabled:opacity-0 md:flex">
          <ChevronLeft size={18} />
        </button>
        <button type="button" aria-label={t('next')} disabled={!canScrollRight} onClick={() => scroll('right')} className="absolute right-2 top-1/2 z-20 hidden h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-foreground transition-colors hover:text-accent disabled:pointer-events-none disabled:opacity-0 md:flex">
          <ChevronRight size={18} />
        </button>

        <div ref={scrollRef} onScroll={updateScrollState} className={`scrollbar-hide flex snap-x snap-mandatory gap-2 overflow-x-auto overscroll-x-contain ${FEED_SIDE_INSET_X}`} style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}>
          {authorStories.map((post, index) => (
            <button
              type="button"
              key={post.id}
              className="group/story relative aspect-[3/4] w-[44vw] max-w-[168px] flex-none snap-start overflow-hidden rounded-[22px] border border-border bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent sm:w-[180px]"
              onClick={(event) => handleView(post, event.currentTarget)}
              aria-label={post.description || (t('stories') + ' ' + (index + 1))}
            >
              <img src={mediaSrc(post.media_url)} loading={priority && index < 3 ? 'eager' : 'lazy'} fetchPriority={priority && index < 3 ? 'high' : 'auto'} decoding="async" alt={post.description || t('storyAlt')} className="h-full w-full object-cover transition-transform duration-300 group-hover/story:scale-[1.02]" referrerPolicy="no-referrer" />
              {(post as LightboxStory).media_type === 'video' && (
                <span className="absolute right-3 top-3 grid h-8 w-8 place-items-center rounded-full bg-black/65 text-white"><Play size={15} fill="currentColor" /></span>
              )}
              <span className="absolute bottom-3 right-3 rounded-full bg-black/65 px-2 py-1 text-xs font-bold text-white">{index + 1}/{authorStories.length}</span>
            </button>
          ))}
          <StorySequenceCreateCard guide="feed-story-sequence-create" />
        </div>
      </div>

      {author.description && <p className={`${FEED_SIDE_INSET_MX} mt-0.5 truncate text-sm font-semibold text-muted-foreground`}>{author.description}</p>}

      <div className="mt-0.5 flex min-h-6 flex-wrap items-center justify-center gap-0.5 px-1 text-foreground sm:px-2">
        <button type="button" onClick={(event) => void handleReaction(authorStories, event)} className={cn("inline-flex h-6 items-center gap-1.5 rounded-full px-1.5 sm:px-2 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground", allStoriesReacted && "text-accent")} aria-label={t('like')}>
          <Heart size={18} className={cn(allStoriesReacted && "fill-accent")} />
          <span className="fs-13 font-normal tabular-nums">{formatCount(totalReactions + reactionDelta, language)}</span>
        </button>
        <button type="button" onClick={(event) => { event.stopPropagation(); setCommentStoryId(author.id); }} className="inline-flex h-6 w-[38px] items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground" aria-label={t('comment')}>
          <MessageCircle size={18} />
        </button>
        <button type="button" onClick={(event) => handleView(author, event.currentTarget)} className="inline-flex h-6 items-center gap-1.5 rounded-full px-1.5 sm:px-2 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground" aria-label={t('views')}>
          <Eye size={18} /><span className="fs-13 font-normal tabular-nums">{formatCount(totalViews, language)}</span>
        </button>
        <button type="button" onClick={() => void shareStory()} className="inline-flex h-6 w-[38px] items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground" aria-label={t('share')}>
          <Send size={18} />
        </button>
      </div>

      <StoryLightbox stories={lightboxStories.filter((story) => story.user_id === authorId)} activeId={openId} originRect={originRect} onActiveIdChange={setOpenId} endPrompt onClose={() => setOpenId(null)} />

      {commentStoryId && createPortal(
        <CommentSection postId={commentStoryId} session={session} resourceType="story" onClose={() => setCommentStoryId(null)} threadOptions={authorStories.map((story, index) => ({ id: story.id, label: String(index + 1) }))} activeThreadId={commentStoryId} onThreadSelect={setCommentStoryId} />,
        document.body,
      )}
    </article>
  );
}
