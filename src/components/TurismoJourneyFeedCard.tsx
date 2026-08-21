import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle, Share2, Bookmark, CheckCircle2, Compass, ArrowRight, Repeat2 } from 'lucide-react';
import { Session } from '@supabase/supabase-js';
import { motion, AnimatePresence } from 'motion/react';
import { Avatar } from './Avatar';
import { CommentSection } from './CommentSection';
import { ShareMenu } from './ShareMenu';
import { cn, formatRelativeTime } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useQueryClient } from '@tanstack/react-query';
import { turismoJourneyDetailQueryOptions } from '../lib/turismoJourneyQuery';

interface TurismoJourneyFeedCardProps {
  journey: {
    id: string;
    type: string;
    author: {
      id: string;
      name: string;
      handle: string;
      avatar: string;
      isVerified?: boolean;
    };
    title: string;
    description?: string;
    objective?: string;
    image?: string;
    timestamp: string;
    likes?: number;
    comments?: number;
    reposts?: number;
    isStamped?: boolean;
    isReposted?: boolean;
    isSaved?: boolean;
  };
  session: Session | null;
  className?: string;
}

export function TurismoJourneyFeedCard({ journey, session, className }: TurismoJourneyFeedCardProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { t, language } = useLanguage();
  const [isStamped, setIsStamped] = useState(Boolean(journey.isStamped));
  const [stampsCount, setStampsCount] = useState(journey.likes || 0);
  const [commentsCount, setCommentsCount] = useState(journey.comments || 0);
  const [isReposted, setIsReposted] = useState(Boolean(journey.isReposted));
  const [repostsCount, setRepostsCount] = useState(journey.reposts || 0);
  const [isSaved, setIsSaved] = useState(Boolean(journey.isSaved));
  const [showComments, setShowComments] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);

  useEffect(() => {
    let cancelled = false;

    setStampsCount(journey.likes || 0);
    setCommentsCount(journey.comments || 0);
    setRepostsCount(journey.reposts || 0);
    setIsStamped(Boolean(journey.isStamped));
    setIsReposted(Boolean(journey.isReposted));
    setIsSaved(Boolean(journey.isSaved));

    const loadSocialState = async () => {
      const socialDb = supabase as any;
      const countersRequest = journey.likes === undefined || journey.comments === undefined || journey.reposts === undefined
        ? socialDb
            .from('turismo_journeys')
            .select('likes_count, comments_count, reposts_count')
            .eq('id', journey.id)
            .maybeSingle()
        : Promise.resolve({ data: null });

      const requests: PromiseLike<any>[] = [countersRequest];
      if (session) {
        requests.push(
          socialDb.from('turismo_journey_stamps').select('id').eq('journey_id', journey.id).eq('author_id', session.user.id).maybeSingle(),
          socialDb.from('turismo_journey_reposts').select('id').eq('journey_id', journey.id).eq('author_id', session.user.id).maybeSingle(),
          socialDb.from('saved_items').select('id').eq('journey_id', journey.id).eq('user_id', session.user.id).eq('item_type', 'journey').maybeSingle(),
        );
      }

      const results = await Promise.all(requests);
      if (cancelled) return;

      const counters = results[0]?.data;
      if (counters) {
        setStampsCount(counters.likes_count || 0);
        setCommentsCount(counters.comments_count || 0);
        setRepostsCount(counters.reposts_count || 0);
      }
      if (session) {
        setIsStamped(Boolean(results[1]?.data));
        setIsReposted(Boolean(results[2]?.data));
        setIsSaved(Boolean(results[3]?.data));
      }
    };

    loadSocialState().catch((error) => console.error('Error loading journey engagement:', error));
    return () => { cancelled = true; };
  }, [journey.id, journey.likes, journey.comments, journey.reposts, journey.isStamped, journey.isReposted, journey.isSaved, session]);

  const requireSession = () => {
    if (session) return true;
    navigate('/auth');
    return false;
  };

  const handleStamp = async () => {
    if (!requireSession()) return;
    const wasStamped = isStamped;
    setIsStamped(!wasStamped);
    setStampsCount((count) => Math.max(0, count + (wasStamped ? -1 : 1)));

    try {
      const socialDb = supabase as any;
      const { error } = wasStamped
        ? await socialDb.from('turismo_journey_stamps').delete().eq('journey_id', journey.id).eq('author_id', session!.user.id)
        : await socialDb.from('turismo_journey_stamps').insert({ journey_id: journey.id, author_id: session!.user.id });
      if (error && error.code !== '23505') throw error;
      if (error?.code === '23505') setIsStamped(true);
    } catch (error) {
      console.error('Error stamping journey:', error);
      setIsStamped(wasStamped);
      setStampsCount((count) => Math.max(0, count + (wasStamped ? 1 : -1)));
    }
  };

  const handleRepost = async () => {
    if (!requireSession()) return;
    const wasReposted = isReposted;
    setIsReposted(!wasReposted);
    setRepostsCount((count) => Math.max(0, count + (wasReposted ? -1 : 1)));

    try {
      const socialDb = supabase as any;
      const { error } = wasReposted
        ? await socialDb.from('turismo_journey_reposts').delete().eq('journey_id', journey.id).eq('author_id', session!.user.id)
        : await socialDb.from('turismo_journey_reposts').insert({ journey_id: journey.id, author_id: session!.user.id });
      if (error && error.code !== '23505') throw error;
      if (error?.code === '23505') setIsReposted(true);
    } catch (error) {
      console.error('Error reposting journey:', error);
      setIsReposted(wasReposted);
      setRepostsCount((count) => Math.max(0, count + (wasReposted ? 1 : -1)));
    }
  };

  const handleToggleSave = async () => {
    if (!requireSession()) return;
    const wasSaved = isSaved;
    setIsSaved(!wasSaved);

    try {
      const socialDb = supabase as any;
      const { error } = wasSaved
        ? await socialDb.from('saved_items').delete().eq('journey_id', journey.id).eq('user_id', session!.user.id).eq('item_type', 'journey')
        : await socialDb.from('saved_items').insert({ journey_id: journey.id, user_id: session!.user.id, item_type: 'journey' });
      if (error && error.code !== '23505') throw error;
      if (error?.code === '23505') setIsSaved(true);
    } catch (error) {
      console.error('Error saving journey:', error);
      setIsSaved(wasSaved);
    }
  };

  const prefetchJourney = () => {
    queryClient.prefetchQuery(turismoJourneyDetailQueryOptions(journey.id, session?.user.id));
  };
  const handleCardClick = () => navigate(`/turismo/jornada/${journey.id}`, {
    state: { journeyPreview: journey },
  });
  const handleAuthorClick = (event: React.MouseEvent) => {
    event.stopPropagation();
    navigate(`/profile/${journey.author.id}`);
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      onPointerEnter={prefetchJourney}
      onTouchStart={prefetchJourney}
      className={cn('h-[456px] overflow-hidden rounded-sm border border-border bg-surface flex flex-col group transition-colors hover:border-muted-foreground', className)}
    >
      <div className="flex min-h-0 flex-1 cursor-pointer flex-col" onClick={handleCardClick}>
        <div className="relative min-h-0 flex-1 overflow-hidden border-y border-border/60 bg-background">
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-24 bg-gradient-to-b from-black/70 via-black/25 to-transparent" />

          <div className="absolute inset-x-0 top-0 z-10 flex min-w-0 items-center p-3">
            <button onClick={handleAuthorClick} className="flex min-w-0 items-center gap-2 text-left">
              <span className="relative shrink-0">
                <span className="block h-8 w-8 overflow-hidden rounded-full border border-white/50 bg-surface-2">
                  <Avatar src={journey.author.avatar} className="h-full w-full" iconClassName="text-muted-foreground" />
                </span>
                {journey.author.isVerified && (
                  <span className="absolute -bottom-0.5 -right-0.5 rounded-full bg-surface p-0.5">
                    <CheckCircle2 className="h-3 w-3 fill-accent text-accent stroke-surface stroke-1" />
                  </span>
                )}
              </span>

              <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                <span className="truncate text-sm font-bold text-white drop-shadow-sm hover:underline">
                  {journey.author.name}
                </span>
                <span className="shrink-0 text-sm text-white/70 drop-shadow-sm">·</span>
                <span className="shrink-0 text-sm text-white/70 drop-shadow-sm">
                  {formatRelativeTime(journey.timestamp, language)}
                </span>
                <span className="shrink-0 rounded-sm border border-white/20 bg-black/40 px-1.5 py-0.5 text-xs font-bold text-white">
                  {t('interactiveJourney')}
                </span>
              </span>
            </button>
          </div>

          {journey.image ? (
            <img
              src={journey.image}
              alt={journey.title}
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.01]"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-surface-2">
              <Compass size={72} className="text-muted-foreground/30" />
            </div>
          )}

          <div className="absolute bottom-3 left-3 max-w-[62%] rounded-sm border border-border bg-background/90 p-2.5 text-left backdrop-blur-sm">
            <h3 className="line-clamp-1 text-base font-bold leading-tight text-foreground">
              {journey.title}
            </h3>
            {journey.objective && (
              <div className="mt-1.5 border-t border-border pt-1.5">
                <span className="mb-0.5 block text-xs font-semibold text-accent">{t('mainGoal')}</span>
                <p className="line-clamp-2 text-sm font-bold leading-snug text-foreground">“{journey.objective}”</p>
              </div>
            )}
          </div>

          <button
            onClick={(event) => { event.stopPropagation(); handleCardClick(); }}
            className="absolute bottom-3 right-3 flex h-9 items-center gap-1.5 rounded-sm bg-accent px-3 text-xs font-bold text-black transition-colors hover:bg-accent-hover"
          >
            {t('interact')}
            <ArrowRight size={14} />
          </button>
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1 px-2 py-1">
        <div className="mr-1 flex items-center rounded-sm bg-surface-2">
          <button
            onClick={handleStamp}
            aria-label={t('like') || 'Like'}
            className={cn('rounded-sm p-2 transition-colors hover:bg-border', isStamped ? 'text-accent' : 'text-muted-foreground')}
          >
            <CheckCircle2 size={18} className={cn(isStamped && 'fill-accent text-foreground')} />
          </button>
          <span className="px-1 text-sm font-bold text-foreground">{stampsCount}</span>
        </div>

        <button
          onClick={() => setShowComments(true)}
          className="flex items-center gap-2 rounded-sm p-2 text-muted-foreground transition-colors hover:bg-surface-2"
        >
          <MessageCircle size={18} />
          <span className="whitespace-nowrap text-sm font-bold">
            {commentsCount} <span className="hidden md:inline">{t('comments')}</span>
          </span>
        </button>

        <button
          onClick={handleRepost}
          className={cn('flex items-center gap-2 rounded-sm p-2 transition-colors hover:bg-surface-2', isReposted ? 'text-accent' : 'text-muted-foreground')}
        >
          <Repeat2 size={18} />
          <span className="text-sm font-bold">
            {repostsCount} <span className="hidden md:inline">{t('repost')}</span>
          </span>
        </button>

        <button
          onClick={() => setShowShareMenu(true)}
          className="flex items-center gap-2 rounded-sm p-2 text-muted-foreground transition-colors hover:bg-surface-2"
        >
          <Share2 size={18} />
          <span className="hidden text-sm font-bold md:inline">{t('share')}</span>
        </button>

        <button
          onClick={handleToggleSave}
          aria-label={t('save') || 'Save'}
          className={cn('ml-auto rounded-sm p-2 transition-colors hover:bg-surface-2', isSaved ? 'text-accent' : 'text-muted-foreground')}
        >
          <Bookmark size={18} className={cn(isSaved && 'fill-accent')} />
        </button>
      </div>

      {createPortal(
        <AnimatePresence>
          {showComments && (
            <CommentSection
              postId={journey.id}
              resourceType="journey"
              session={session}
              onClose={() => setShowComments(false)}
              onCommentCountChange={(delta) => setCommentsCount((count) => Math.max(0, count + delta))}
            />
          )}
        </AnimatePresence>,
        document.body,
      )}

      {createPortal(
        <AnimatePresence>
          {showShareMenu && (
            <ShareMenu
              url={`${window.location.origin}/turismo/jornada/${journey.id}`}
              title={journey.title}
              onClose={() => setShowShareMenu(false)}
            />
          )}
        </AnimatePresence>,
        document.body,
      )}
    </motion.div>
  );
}
