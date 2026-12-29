import React from 'react';
import { useNavigate } from 'react-router-dom';
import { BarChart3, Clock, Lock } from 'lucide-react';
import { motion } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { Session } from '@supabase/supabase-js';
import { Avatar } from './Avatar';
import { cn, formatRelativeTime } from '../lib/utils';
import { FEED_SIDE_INSET_MX } from '../lib/feedSideInset';
import { useLanguage } from '../lib/LanguageContext';
import type { PostProps } from './PostCard';

interface PollFeedCardProps {
  post: PostProps;
  session: Session | null;
  className?: string;
  priority?: boolean;
}

/**
 * A poll post's feed-list appearance — a compact preview, same register as
 * EventFeedCard, not the full-height photo/slide/video media card PostCard
 * renders for every other post type. Voting, results, and comments all live
 * on the permalink (PostPage.tsx renders PollDetailView, styled like
 * EventDetailPage, for any post with a poll) — this card's only job is to
 * summarize and link there, the same division EventFeedCard already draws
 * between its feed preview and /eventos/:id.
 */
export function PollFeedCard({ post, session, className, priority = false }: PollFeedCardProps) {
  const reduceMotion = usePlatformReducedMotion();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const poll = post.poll;
  if (!poll) return null;

  return (
    <motion.div
      data-motion-reveal="managed"
      layout={reduceMotion ? false : 'position'}
      initial={reduceMotion || priority ? false : { opacity: 0, y: 22, scale: 0.985 }}
      animate={reduceMotion || priority ? { opacity: 1, y: 0, scale: 1 } : undefined}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={reduceMotion ? { duration: 0 } : motionSprings.card}
      className={cn(
        // Same 4px side inset as Notifications cards / other Home discovery cards.
        `${FEED_SIDE_INSET_MX} bg-surface border border-border rounded-[var(--ui-radius)] overflow-hidden`,
        className
      )}
    >
      {post.status && post.status !== 'approved' && (
        <div className="mx-3 mt-3 px-3 py-2 bg-surface-2 rounded-[14px] flex items-center gap-2">
          <Clock size={14} className="text-accent shrink-0" />
          <span className="text-xs font-bold text-foreground">
            {post.status === 'pending'
              ? (t('postPendingApproval') || 'Aguarda aprovação da equipa — visível só para si.')
              : post.status === 'shadowbanned'
                ? t('postShadowbanned')
                : (t('postRejected') || 'Publicação rejeitada — visível só para si.')}
          </span>
        </div>
      )}

      <div
        onClick={() => navigate(`/post/${post.id}`)}
        className="p-4 flex flex-col gap-2.5 cursor-pointer hover:bg-surface-2/30 transition-colors"
      >
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-6 h-6 rounded-full overflow-hidden border border-border bg-surface-2 shrink-0">
            <Avatar priority={priority} src={post.author.avatar} userId={post.author.id} className="w-full h-full" />
          </div>
          <span className="font-semibold text-sm text-foreground truncate min-w-0">{post.author.name}</span>
          <span className="text-muted-foreground text-xs shrink-0">•</span>
          <span className="text-xs text-muted-foreground shrink-0">{formatRelativeTime(post.timestamp, language)}</span>
        </div>

        <div>
          <div className="flex items-center gap-1.5 mb-1">
            <BarChart3 size={13} className="text-accent shrink-0" />
            <span className="text-xs font-bold uppercase tracking-wide text-accent">
              {t('pollFeedBadge') || 'Sondagem — clica e vota!'}
            </span>
          </div>
          <p className="ui-row-title line-clamp-2">{poll.question}</p>
        </div>

        <div className="flex items-center gap-3 text-xs font-semibold text-muted-foreground">
          <span>{poll.options.length} {t('pollOptionsLabel') || 'Opções'}</span>
          <span>{(t('pollVotesCount') || '{n} votos').replace('{n}', String(poll.totalVotes))}</span>
          {poll.closed && (
            <span className="flex items-center gap-1 text-danger">
              <Lock size={11} />
              {t('pollClosed') || 'Sondagem encerrada'}
            </span>
          )}
        </div>
      </div>
    </motion.div>
  );
}
