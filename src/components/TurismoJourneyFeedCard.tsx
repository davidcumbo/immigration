import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { MessageCircle, Share2, Bookmark, CheckCircle2, Compass, ArrowRight, Repeat2 } from 'lucide-react';
import { Session } from '@supabase/supabase-js';
import { motion, AnimatePresence } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { Avatar } from './Avatar';
import { CommentSection } from './CommentSection';
import { ShareMenu } from './ShareMenu';
import { cn, formatRelativeTime } from '../lib/utils';
import { supabase } from '../lib/supabase';
import { dismissSavePrompt, promptSaveToCollection } from '../lib/savePrompt';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useQueryClient } from '@tanstack/react-query';
import { turismoJourneyDetailQueryOptions } from '../lib/turismoJourneyQuery';
import { writeJourneyState, type JourneyCounts } from '../lib/journeyViewerState';
import { VerifiedBadge } from './VerifiedBadge';
import { ReactionIcon } from './ui/ReactionIcon';
import { mediaSrc, siteUrl } from '../lib/platform';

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
  priority?: boolean;
}

export function TurismoJourneyFeedCard({ journey, session, className, priority = false }: TurismoJourneyFeedCardProps) {
  const reduceMotion = usePlatformReducedMotion();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { t, language } = useLanguage();
  const viewerId = session?.user.id ?? null;
  const [isStamped, setIsStamped] = useState(Boolean(journey.isStamped));
  const [stampsCount, setStampsCount] = useState(journey.likes || 0);
  const [commentsCount, setCommentsCount] = useState(journey.comments || 0);
  const [isReposted, setIsReposted] = useState(Boolean(journey.isReposted));
  const [repostsCount, setRepostsCount] = useState(journey.reposts || 0);
  const [isSaved, setIsSaved] = useState(Boolean(journey.isSaved));
  const [showComments, setShowComments] = useState(false);
  const [showShareMenu, setShowShareMenu] = useState(false);

  // The card draws what its page hands it and asks for nothing. The viewer's stamp/repost/save and
  // the live counters come with the PAGE (lib/journeyViewerState.ts): one request for every journey
  // card on it, or none at all on a Home the aggregator served. Each card used to make three reads
  // of its own on mount — four on a profile — which is what this replaced.
  useEffect(() => {
    setStampsCount(journey.likes || 0);
    setCommentsCount(journey.comments || 0);
    setRepostsCount(journey.reposts || 0);
    setIsStamped(Boolean(journey.isStamped));
    setIsReposted(Boolean(journey.isReposted));
    setIsSaved(Boolean(journey.isSaved));
  }, [journey.id, journey.likes, journey.comments, journey.reposts, journey.isStamped, journey.isReposted, journey.isSaved]);

  const requireSession = () => {
    if (session) return true;
    navigate('/auth');
    return false;
  };

  const countsNow = (): JourneyCounts => ({ likes: stampsCount, comments: commentsCount, reposts: repostsCount });

  const handleStamp = async () => {
    if (!requireSession()) return;
    const wasStamped = isStamped;
    const before = countsNow();
    const after = { ...before, likes: Math.max(0, before.likes + (wasStamped ? -1 : 1)) };
    setIsStamped(!wasStamped);
    setStampsCount(after.likes);
    // Back into the page's state, so this card drawn again later shows the stamp.
    writeJourneyState(queryClient, viewerId, journey.id, { stamped: !wasStamped, counts: after });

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
      setStampsCount(before.likes);
      writeJourneyState(queryClient, viewerId, journey.id, { stamped: wasStamped, counts: before });
    }
  };

  const handleRepost = async () => {
    if (!requireSession()) return;
    const wasReposted = isReposted;
    const before = countsNow();
    const after = { ...before, reposts: Math.max(0, before.reposts + (wasReposted ? -1 : 1)) };
    setIsReposted(!wasReposted);
    setRepostsCount(after.reposts);
    writeJourneyState(queryClient, viewerId, journey.id, { reposted: !wasReposted, counts: after });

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
      setRepostsCount(before.reposts);
      writeJourneyState(queryClient, viewerId, journey.id, { reposted: wasReposted, counts: before });
    }
  };

  const handleToggleSave = async () => {
    if (!requireSession()) return;
    const wasSaved = isSaved;
    setIsSaved(!wasSaved);
    writeJourneyState(queryClient, viewerId, journey.id, { saved: !wasSaved });

    try {
      const socialDb = supabase as any;
      const { error } = wasSaved
        ? await socialDb.from('saved_items').delete().eq('journey_id', journey.id).eq('user_id', session!.user.id).eq('item_type', 'journey')
        : await socialDb.from('saved_items').insert({ journey_id: journey.id, user_id: session!.user.id, item_type: 'journey' });
      if (error && error.code !== '23505') throw error;
      if (error?.code === '23505') setIsSaved(true);
      if (wasSaved) dismissSavePrompt({ type: 'journey', targetId: journey.id });
      else promptSaveToCollection({ type: 'journey', targetId: journey.id });
    } catch (error) {
      console.error('Error saving journey:', error);
      setIsSaved(wasSaved);
      writeJourneyState(queryClient, viewerId, journey.id, { saved: wasSaved });
    }
  };

  const prefetchJourney = () => {
    queryClient.prefetchQuery(turismoJourneyDetailQueryOptions(journey.id, session?.user.id));
  };
  const handleCardClick = () => navigate(`/turismo/jornada/${journey.id}`, {
    state: { journeyPreview: journey },
  });
  // No stopPropagation wrapper needed — unlike the old design, nothing above
  // this handler's callers captures clicks any more (see the header CTA
  // below), matching how PostCard's own handleAuthorClick is wired.
  const handleAuthorClick = () => navigate(`/profile/${journey.author.id}`);

  // The same card as a general post (PostCard; the owner, 2026-10-30: "deve ser como card post
  // geral do feed"): the author above, the image in a 4:5 card with the journey's title and goal
  // over it, and the actions below the card, on the feed's own background. "Interact" keeps the
  // header slot where a post has its menu.
  return (
    <motion.div
      data-motion-reveal="managed"
      layout={reduceMotion ? false : 'position'}
      initial={reduceMotion || priority ? false : { opacity: 0, y: 22, scale: 0.985 }}
      animate={reduceMotion || priority ? { opacity: 1, y: 0, scale: 1 } : undefined}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={reduceMotion ? { duration: 0 } : motionSprings.card}
      onPointerEnter={prefetchJourney}
      onTouchStart={prefetchJourney}
      className={cn('w-full min-w-0 lg:max-w-[480px] lg:mx-auto group', className)}
    >
      <div className="min-w-0">
        <div className="mx-auto mb-0.5 flex w-fit max-w-full items-center justify-center gap-2 px-2">
          <div className="flex h-6 min-w-0 items-center gap-2 overflow-hidden">
            <div className="relative h-6 w-6 shrink-0 self-center">
              <div
                className="h-6 w-6 overflow-hidden rounded-full border border-border bg-surface-2 cursor-pointer"
                onClick={handleAuthorClick}
              >
                <Avatar src={journey.author.avatar} userId={journey.author.id} className="w-full h-full rounded-full" iconClassName="w-3 h-3 text-muted-foreground" />
              </div>
            </div>
            <div className="flex h-6 min-w-0 items-center gap-1.5 leading-none">
              <span
                className="inline-flex h-6 items-center truncate fs-15 font-semibold leading-none text-foreground cursor-pointer hover:underline"
                onClick={handleAuthorClick}
              >
                {journey.author.name}
              </span>
              {journey.author.isVerified && <VerifiedBadge size={15} label={t('verified')} />}
              <span className="text-muted-foreground text-xs shrink-0">•</span>
              <span className="text-xs font-medium text-muted-foreground shrink-0">
                {formatRelativeTime(journey.timestamp, language)}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); handleCardClick(); }}
              className="inline-flex h-6 items-center justify-center gap-1 rounded-full bg-cta px-3 text-xs font-bold text-cta-foreground transition-colors hover:bg-cta-hover active:scale-95"
            >
              {t('interact')}
              <ArrowRight size={12} className="shrink-0" />
            </button>
          </div>
        </div>

        <div className="ui-card ui-card--flush aspect-[4/5] flex flex-col relative isolate">
          <div className="relative flex-1 min-h-0 overflow-hidden cursor-pointer" onClick={handleCardClick}>
            {journey.image ? (
              <img
                src={mediaSrc(journey.image)}
                alt={journey.title}
                loading={priority ? 'eager' : 'lazy'}
                fetchPriority={priority ? 'high' : 'auto'}
                decoding="async"
                className="h-full w-full object-cover"
                referrerPolicy="no-referrer"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center bg-surface-2">
                <Compass size={72} className="text-muted-foreground/30" />
              </div>
            )}

            {/* Title + objective, centred over the image — the journey's own equivalent of a post's
                caption: it has no separate caption slot, so both stay together in one panel.
                A frosted dark panel with white words in every look, like a post cover's title: it
                sits on the photo, which does not change with Claro or Pink. Not a `.ui-card` — a
                card inside a card loses its background (surface.css), which left the words on the
                bare photo, dark in Claro. */}
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-6">
              <div data-always-dark className="pointer-events-auto max-w-[80%] rounded-[var(--ui-radius)] border border-white/15 bg-black/55 p-[14px] text-center text-white backdrop-blur-sm sm:max-w-md">
                <p className="ui-row-title !text-white line-clamp-1 font-semibold leading-tight">
                  {journey.title}
                </p>
                {journey.objective && (
                  <div className="mt-2 border-t border-white/20 pt-2">
                    <span className="mb-1 block text-xs font-semibold text-white/80">{t('mainGoal')}</span>
                    <p className="line-clamp-2 text-sm font-bold leading-snug text-white">“{journey.objective}”</p>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Actions stay directly on the feed background, below the card — as on a post. */}
        <div className="mt-0.5 flex min-h-6 flex-wrap items-center justify-center gap-0.5 px-1 text-foreground sm:px-2">
          <button
            type="button"
            onClick={handleStamp}
            title={t('like')}
            className={cn(
              "inline-flex h-6 items-center gap-1.5 rounded-full px-1.5 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:px-2",
              isStamped && "text-accent"
            )}
          >
            <ReactionIcon kind="like" active={isStamped}><CheckCircle2 size={18} className={cn(isStamped && "fill-accent text-black")} /></ReactionIcon>
            <span className="fs-13 font-semibold tabular-nums">{stampsCount}</span>
          </button>

          <button
            type="button"
            onClick={() => setShowComments(true)}
            title={t('comments')}
            className="inline-flex h-6 items-center gap-1.5 rounded-full px-1.5 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:px-2"
          >
            <MessageCircle size={18} />
            <span className="fs-13 font-semibold tabular-nums">{commentsCount}</span>
          </button>

          <button
            type="button"
            onClick={handleRepost}
            title={t('repost')}
            className={cn(
              "inline-flex h-6 items-center gap-1.5 rounded-full px-1.5 text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground sm:px-2",
              isReposted && "text-accent"
            )}
          >
            <ReactionIcon kind="repost" active={isReposted}><Repeat2 size={18} /></ReactionIcon>
            <span className="fs-13 font-semibold tabular-nums">{repostsCount}</span>
          </button>

          <div className="flex min-w-0 items-center gap-0.5">
            <button
              type="button"
              onClick={() => setShowShareMenu(true)}
              title={t('share')}
              className="inline-flex h-6 w-[38px] items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
            >
              <Share2 size={18} />
            </button>

            <button
              type="button"
              onClick={handleToggleSave}
              title={t('save')}
              className={cn(
                "inline-flex h-6 w-[38px] items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground",
                isSaved && "text-accent"
              )}
            >
              <ReactionIcon kind="save" active={isSaved}><Bookmark size={18} className={cn(isSaved && "fill-accent")} /></ReactionIcon>
            </button>
          </div>
        </div>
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
              url={siteUrl(`/turismo/jornada/${journey.id}`)}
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
