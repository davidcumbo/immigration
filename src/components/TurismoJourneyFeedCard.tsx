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

  // Mobile-only height reduction below (owner's request, matching PostCard's
  // own) — md:h-[600px] is untouched. Safe to shrink: the header/footer
  // overlays are absolutely positioned over the media, the only flexible part
  // of this fixed-height box, so it just shows less image, nothing clips.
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
      className={cn('h-[480px] md:h-[600px] bg-surface border border-border rounded-sm overflow-hidden mb-4 flex flex-col group hover:border-muted-foreground transition-colors', className)}
    >
      <div className="flex-1 min-h-0 min-w-0 flex flex-col">
        {/* Media Content — same fixed-height, overlaid-chrome treatment as
            PostCard's non-slide, non-video cover. */}
        <div className="relative flex-1 min-h-0 overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 z-10"
            style={{
              backgroundColor: 'rgba(0, 0, 0, 0.06)',
              boxShadow: [
                'inset 0 92px 58px -46px rgba(0, 0, 0, 0.92)',
                'inset 0 -108px 66px -50px rgba(0, 0, 0, 0.94)',
              ].join(', '),
            }}
          />
          <div className="absolute inset-x-0 top-0 z-10 p-3 flex items-center justify-between">
            <div className="flex items-center gap-2 min-w-0">
              <div className="relative shrink-0">
                <div
                  className="w-8 h-8 rounded-full overflow-hidden border border-white/50 cursor-pointer bg-surface-2 shadow-[0_2px_8px_rgba(0,0,0,0.75)]"
                  onClick={handleAuthorClick}
                >
                  <Avatar src={journey.author.avatar} className="w-full h-full" iconClassName="text-muted-foreground" />
                </div>
              </div>
              <div className="min-w-0 flex items-center gap-1.5 flex-wrap">
                <span
                  className="font-bold text-sm text-white hover:underline cursor-pointer truncate drop-shadow-sm"
                  onClick={handleAuthorClick}
                >
                  {journey.author.name}
                </span>
                {journey.author.isVerified && <VerifiedBadge size={15} label={t('verified') || 'Verificado'} />}
                <span className="text-white/70 text-sm shrink-0">•</span>
                <span className="text-sm text-white/70 shrink-0 drop-shadow-sm">
                  {formatRelativeTime(journey.timestamp, language)}
                </span>
              </div>
            </div>

            {/* Same header slot PostCard reserves for its "bookNow" business
                pill — a journey's own equivalent CTA lives here now instead of
                the big floating button that used to sit over the bottom-right
                of the image. Unlike bookNow, the label never hides on mobile:
                this is the only control in the slot, so there's no crowding
                to save space from. */}
            <div className="flex items-center gap-1 shrink-0">
              <button
                onClick={(e) => { e.stopPropagation(); handleCardClick(); }}
                className="px-2.5 md:px-4 py-1.5 md:py-1 bg-cta text-cta-foreground font-bold rounded-full text-sm hover:bg-cta-hover transition-colors flex items-center justify-center gap-1 active:scale-95 transition-all shadow-[0_2px_8px_rgba(0,0,0,0.65)]"
              >
                {t('interact')}
                <ArrowRight size={14} className="shrink-0" />
              </button>
            </div>
          </div>

          {journey.image ? (
            <img
              src={journey.image}
              alt={journey.title}
              loading={priority ? 'eager' : 'lazy'}
              fetchPriority={priority ? 'high' : 'auto'}
              decoding="async"
              className="h-full w-full object-cover transition-transform duration-500 group-hover:scale-[1.01]"
              referrerPolicy="no-referrer"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-surface-2">
              <Compass size={72} className="text-muted-foreground/30" />
            </div>
          )}

          {/* Title + objective, centred over the image — the journey's own
              equivalent of a post's caption. A post's title sits above the
              media instead, but a journey has no separate caption slot to put
              the objective in, so both stay together here as a single
              centred panel rather than being split across two places. */}
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-6">
            <div className="ui-card ui-card--flush ui-card--padded pointer-events-auto max-w-[80%] bg-background/90 text-center backdrop-blur-sm sm:max-w-md">
              <p className="ui-row-title line-clamp-1 font-semibold leading-tight">
                {journey.title}
              </p>
              {journey.objective && (
                <div className="mt-2 border-t border-border pt-2">
                  <span className="mb-1 block text-xs font-semibold text-accent">{t('mainGoal')}</span>
                  <p className="line-clamp-2 text-sm font-bold leading-snug text-foreground">“{journey.objective}”</p>
                </div>
              )}
            </div>
          </div>

          {/* One compact social bar over the media — identical markup to
              PostCard's, minus the slide-dot indicator (a journey card is
              never a carousel). */}
          <div className="absolute inset-x-0 bottom-0 z-30 flex h-12 items-center gap-0.5 px-1 text-white sm:px-2">
            <button
              type="button"
              onClick={handleStamp}
              title={t('like') || 'Gostar'}
              className={cn(
                "inline-flex h-[38px] items-center gap-1.5 rounded-full px-1.5 text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:px-2 drop-shadow-sm",
                isStamped && "text-accent"
              )}
            >
              <CheckCircle2 size={18} className={cn(isStamped && "fill-accent text-black")} />
              <span className="text-sm font-bold tabular-nums">{stampsCount}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowComments(true)}
              title={t('comments') || 'Comentários'}
              className="inline-flex h-[38px] items-center gap-1.5 rounded-full px-1.5 text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:px-2 drop-shadow-sm"
            >
              <MessageCircle size={18} />
              <span className="text-sm font-bold tabular-nums">{commentsCount}</span>
            </button>

            <button
              type="button"
              onClick={handleRepost}
              title={t('repost') || 'Repostar'}
              className={cn(
                "inline-flex h-[38px] items-center gap-1.5 rounded-full px-1.5 text-white/80 transition-colors hover:bg-white/10 hover:text-white sm:px-2 drop-shadow-sm",
                isReposted && "text-accent"
              )}
            >
              <Repeat2 size={18} />
              <span className="text-sm font-bold tabular-nums">{repostsCount}</span>
            </button>

            <div className="ml-auto flex min-w-0 items-center gap-0.5">
              <button
                type="button"
                onClick={() => setShowShareMenu(true)}
                title={t('share') || 'Partilhar'}
                className="inline-flex h-9 w-9 items-center justify-center rounded-sm text-white/80 transition-colors hover:bg-white/10 hover:text-white drop-shadow-sm"
              >
                <Share2 size={18} />
              </button>

              <button
                type="button"
                onClick={handleToggleSave}
                title={t('save') || 'Guardar'}
                className={cn(
                  "inline-flex h-9 w-9 items-center justify-center rounded-sm text-white/80 transition-colors hover:bg-white/10 hover:text-white drop-shadow-sm",
                  isSaved && "text-accent"
                )}
              >
                <Bookmark size={18} className={cn(isSaved && "fill-accent")} />
              </button>
            </div>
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
