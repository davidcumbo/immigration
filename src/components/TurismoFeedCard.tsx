import React, { useEffect, useMemo, useState, useRef } from 'react';
import { Heart, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { Avatar } from './Avatar';
import { useLanguage } from '../lib/LanguageContext';
import { StoryLightbox, type LightboxStory } from './StoryLightbox';

interface TurismoPost {
  id: string;
  user_id: string;
  media_url: string;
  description?: string;
  created_at: string;
  /** See LightboxStory.expires_at — storyExpiry.ts owns the rule. */
  expires_at?: string | null;
  full_name?: string;
  avatar_url?: string;
  reactions_count: number;
  views_count: number;
}

interface TurismoFeedCardProps {
  posts: TurismoPost[];
  session: any;
  className?: string;
}

export function TurismoFeedCard({ posts, session, className }: TurismoFeedCardProps) {
  const { t } = useLanguage();
  const [localReactions, setLocalReactions] = useState<Record<string, number>>({});
  const [reactedPosts, setReactedPosts] = useState<Record<string, boolean>>({});
  const [canScrollLeft, setCanScrollLeft] = useState(false);
  const [canScrollRight, setCanScrollRight] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [originRect, setOriginRect] = useState<DOMRect | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const lightboxStories = useMemo<LightboxStory[]>(() => posts.map((post) => ({
    ...post,
    description: post.description ?? null,
    expires_at: post.expires_at ?? null,
    full_name: post.full_name ?? null,
    avatar_url: post.avatar_url ?? null,
    reactions_count: post.reactions_count ?? 0,
    views_count: post.views_count ?? 0,
  })), [posts]);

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

  const handleReaction = async (postId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    
    if (reactedPosts[postId]) return;

    try {
      const { error } = await supabase.rpc('increment_turismo_reactions', { post_id: postId });
      if (error) throw error;

      setReactedPosts(prev => ({ ...prev, [postId]: true }));
      setLocalReactions(prev => ({
        ...prev,
        [postId]: (prev[postId] || posts.find(p => p.id === postId)?.reactions_count || 0) + 1
      }));
    } catch (err) {
      console.error('Error reacting to turismo post:', err);
    }
  };

  const handleView = (post: TurismoPost, element: HTMLElement) => {
    setOriginRect(element.getBoundingClientRect());
    setOpenId(post.id);
  };

  if (!posts || posts.length === 0) return null;

  return (
    <div 
      className={cn("relative mb-4 overflow-hidden", className)}
    >
      <div className="relative">
        <button type="button" aria-label="Experiências anteriores" disabled={!canScrollLeft} onClick={() => scroll('left')} className="absolute left-2 top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-foreground shadow-lg transition-all hover:border-accent/40 hover:text-accent disabled:pointer-events-none disabled:opacity-0 md:flex"><ChevronLeft size={20}/></button>
        <button type="button" aria-label="Próximas experiências" disabled={!canScrollRight} onClick={() => scroll('right')} className="absolute right-2 top-1/2 z-20 hidden h-10 w-10 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-surface text-foreground shadow-lg transition-all hover:border-accent/40 hover:text-accent disabled:pointer-events-none disabled:opacity-0 md:flex"><ChevronRight size={20}/></button>
        <div
        ref={scrollRef} onScroll={updateScrollState}
        className="scrollbar-hide flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain pb-1"
        // Both axes: this is a horizontal snap carousel, so `pan-y` alone left it
        // un-swipeable by touch (arrows only) while still allowing page scroll.
        // Naming both lets the browser lock to whichever axis the gesture starts along.
        style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}
      >
        {posts.map((post) => (
          <div
            key={post.id}
            // Mobile-only size cut (owner's request, same reduction as the feed's
            // viral Shorts strip — ViralShortsRow.tsx): 142x218 -> 78x120, same
            // aspect ratio. sm: (desktop) is untouched.
            className="group/item relative h-[120px] w-[78px] flex-shrink-0 cursor-pointer snap-start overflow-hidden rounded-sm border border-border bg-surface transition-colors hover:border-muted-foreground sm:h-[236px] sm:w-[154px]"
            onClick={(event) => handleView(post, event.currentTarget)}
          >
            {/* Background Image */}
            <img
              src={post.media_url}
              alt={post.description || 'Turismo'}
              className="h-full w-full object-cover transition-transform duration-500 group-hover/item:scale-105"
              referrerPolicy="no-referrer"
            />

            {/* Overlay */}
            <div className="absolute inset-0 bg-gradient-to-b from-black/35 via-transparent to-black/90" />

            {/* Avatar and Info Overlay (FB Style) */}
            <div className="absolute inset-0 flex flex-col justify-between p-2 sm:p-3.5">
              <div className="flex justify-start">
                <div className="h-5 w-5 overflow-hidden rounded-full border-2 border-accent bg-border shadow-md sm:h-8 sm:w-8">
                  <Avatar src={post.avatar_url} className="w-full h-full" />
                </div>
              </div>

              <div>
                 <p className="m-0 line-clamp-2 text-[11px] font-bold leading-snug text-white sm:text-sm">
                   {post.description || post.full_name || t('anonymous')}
                 </p>
                 <div className="mt-1 flex items-center gap-1 text-[10px] font-bold text-white/90 sm:mt-2 sm:gap-1.5 sm:text-xs">
                   <Heart size={9} className="fill-white sm:hidden" />
                   <Heart size={11} className="hidden fill-white sm:block" />
                   {localReactions[post.id] || post.reactions_count}
                 </div>
              </div>
            </div>

            {/* Reaction Button Overlay. Kept at its current size on mobile too
                (unlike the info overlay above) — it's a tap target, not a label,
                so it stays comfortable to hit even on the smaller card. */}
            <button
              onClick={(e) => handleReaction(post.id, e)}
              className={cn(
                "absolute right-2.5 top-2.5 z-20 flex h-8 w-8 items-center justify-center rounded-full border border-white/15 backdrop-blur-md transition-all",
                reactedPosts[post.id]
                  ? "bg-accent text-accent-foreground scale-110"
                  : "bg-black/40 text-white/80 hover:bg-black/60 hover:text-foreground"
              )}
            >
              <Heart size={14} className={cn(reactedPosts[post.id] && "fill-current")} />
            </button>
          </div>
        ))}
        </div>
      </div>
      <StoryLightbox
        stories={lightboxStories}
        activeId={openId}
        originRect={originRect}
        onActiveIdChange={setOpenId}
        onClose={() => setOpenId(null)}
      />
    </div>
  );
}
