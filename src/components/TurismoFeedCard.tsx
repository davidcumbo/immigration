import React, { useState, useRef } from 'react';
import { Heart, User, ChevronLeft, ChevronRight, Globe } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { cn } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { Avatar } from './Avatar';
import { useLanguage } from '../lib/LanguageContext';

interface TurismoPost {
  id: string;
  user_id: string;
  media_url: string;
  description?: string;
  created_at: string;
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
  const navigate = useNavigate();
  const [localReactions, setLocalReactions] = useState<Record<string, number>>({});
  const [reactedPosts, setReactedPosts] = useState<Record<string, boolean>>({});
  const scrollRef = useRef<HTMLDivElement>(null);

  const scroll = (direction: 'left' | 'right') => {
    if (scrollRef.current) {
      const { scrollLeft, clientWidth } = scrollRef.current;
      const scrollTo = direction === 'left' ? scrollLeft - clientWidth : scrollLeft + clientWidth;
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

  const handleView = async (post: TurismoPost) => {
    navigate(`/turismo?post=${post.id}`);
  };

  if (!posts || posts.length === 0) return null;

  return (
    <div 
      className={cn("border border-border rounded-xl overflow-hidden mb-4 p-4 relative group/carousel bg-surface backdrop-blur-md", className)}
    >
      <div className="flex items-center justify-between mb-4 relative z-10">
        <h3 className="text-lg font-bold text-foreground flex items-center gap-2">
          <Globe size={18} className="text-accent" />
          {t('recommendedExperiences')}
        </h3>
        <button 
          onClick={() => navigate('/turismo')}
          className="text-base font-semibold text-accent hover:underline"
        >
          {t('seeAll')}
        </button>
      </div>

      {/* Navigation Arrows */}
      <button 
        onClick={() => scroll('left')}
        className="absolute left-6 top-1/2 -translate-y-1/2 z-20 p-2.5 bg-border border border-border rounded-full text-foreground opacity-0 group-hover/carousel:opacity-100 transition-all hidden md:flex items-center justify-center hover:bg-surface-2 sticky"
        style={{ position: 'absolute' }}
      >
        <ChevronLeft size={20} />
      </button>
      <button 
        onClick={() => scroll('right')}
        className="absolute right-6 top-1/2 -translate-y-1/2 z-20 p-2.5 bg-border border border-border rounded-full text-foreground opacity-0 group-hover/carousel:opacity-100 transition-all hidden md:flex items-center justify-center hover:bg-surface-2 sticky"
        style={{ position: 'absolute' }}
      >
        <ChevronRight size={20} />
      </button>

      <div 
        ref={scrollRef}
        className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-hide snap-x overscroll-x-contain"
        // Both axes: this is a horizontal snap carousel, so `pan-y` alone left it
        // un-swipeable by touch (arrows only) while still allowing page scroll.
        // Naming both lets the browser lock to whichever axis the gesture starts along.
        style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}
      >
        {posts.map((post) => (
          <div 
            key={post.id}
            className="relative flex-shrink-0 w-[110px] h-[175px] rounded-xl overflow-hidden cursor-pointer group/item snap-start border border-border bg-surface backdrop-blur-sm"
            onClick={() => handleView(post)}
          >
            {/* Background Image */}
            <img 
              src={post.media_url} 
              alt={post.description || 'Turismo'} 
              className="w-full h-full object-cover transition-transform duration-500 group-hover/item:scale-110"
              referrerPolicy="no-referrer"
            />
            
            {/* Overlay */}
            <div className="absolute inset-0 bg-gradient-to-b from-black/20 via-transparent to-black/80" />

            {/* Avatar and Info Overlay (FB Style) */}
            <div className="absolute inset-0 p-3 flex flex-col justify-between">
              <div className="flex justify-start">
                <div className="w-7 h-7 rounded-full border-2 border-accent overflow-hidden bg-border">
                  <Avatar src={post.avatar_url} className="w-full h-full" />
                </div>
              </div>

              <div>
                 <p className="text-sm font-bold text-foreground line-clamp-2 leading-tight">
                   {post.description || post.full_name || t('anonymous')}
                 </p>
                 <div className="flex items-center gap-1 mt-1 text-sm text-foreground/90 font-bold">
                   <Heart size={10} className="fill-white" />
                   {localReactions[post.id] || post.reactions_count}
                 </div>
              </div>
            </div>
            
            {/* Reaction Button Overlay */}
            <button 
              onClick={(e) => handleReaction(post.id, e)}
              className={cn(
                "absolute top-2 right-2 p-1.5 rounded-full backdrop-blur-md transition-all z-20",
                reactedPosts[post.id] 
                  ? "bg-accent text-accent-foreground scale-110" 
                  : "bg-black/40 text-white/80 hover:bg-black/60 hover:text-foreground"
              )}
            >
              <Heart size={12} className={cn(reactedPosts[post.id] && "fill-current")} />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
