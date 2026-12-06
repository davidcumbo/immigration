import React from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin, Users } from 'lucide-react';
import { motion } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { cn, formatRelativeTime } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { feedLocation } from '../lib/feedLocation';
import { FEED_SIDE_INSET_X } from '../lib/feedSideInset';

interface HelpItem {
  id: string;
  title: string;
  /** What the request is for. */
  description?: string | null;
  city: string | null;
  country_name?: string;
  currency: string;
  target_amount: number;
  confirmed_gross: number;
  progress_pct: number;
  timestamp: string;
}

interface CommunityHelpFeedCardProps {
  requests: HelpItem[];
  className?: string;
  priority?: boolean;
}

/**
 * Community Help Home slot — a horizontal rail of separate bordered cards
 * (same swipe pattern as Events / Visitas), not one shell with PostCarousel
 * dots. Financial values are display-only from community_help_public_list.
 */
export function CommunityHelpFeedCard({ requests, className, priority = false }: CommunityHelpFeedCardProps) {
  const reduceMotion = usePlatformReducedMotion();
  const navigate = useNavigate();
  const { t, language } = useLanguage();

  if (!requests || requests.length === 0) return null;

  return (
    <motion.div
      data-motion-reveal="managed"
      layout={reduceMotion ? false : 'position'}
      initial={reduceMotion || priority ? false : { opacity: 0, y: 22, scale: 0.985 }}
      animate={reduceMotion || priority ? { opacity: 1, y: 0, scale: 1 } : undefined}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={reduceMotion ? { duration: 0 } : motionSprings.card}
      className={cn('relative mb-4 w-full min-w-0', className)}
      data-testid="community-help-feed"
    >
      <header className={`mb-3 flex items-center justify-between gap-3 ${FEED_SIDE_INSET_X}`}>
        <h2 className="min-w-0 text-lg font-extrabold leading-tight text-foreground">
          {t('cmHelpFeedLabel')}
        </h2>
      </header>

      <div
        className={`scrollbar-hide flex snap-x snap-mandatory gap-3 overflow-x-auto overscroll-x-contain ${FEED_SIDE_INSET_X} pb-1`}
        style={{ WebkitOverflowScrolling: 'touch', touchAction: 'pan-x pan-y' }}
        data-testid="community-help-rail"
      >
        {requests.map((row) => {
          const reachedGoal = row.progress_pct >= 100;
          return (
            <button
              key={row.id}
              type="button"
              onClick={() => navigate(`/ajuda-comunidade/${row.id}`)}
              className="relative flex w-[min(78vw,300px)] flex-none snap-center flex-col items-center justify-center gap-1.5 rounded-[var(--ui-radius)] border border-border bg-surface p-4 text-center transition-colors hover:bg-surface-2/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              data-testid={`community-help-card-${row.id}`}
            >
              <span className="absolute right-3 top-3 shrink-0 text-xs text-muted-foreground">
                {formatRelativeTime(row.timestamp, language)}
              </span>

              <p className="ui-row-title max-w-full break-words px-6 pt-1">{row.title}</p>
              {row.description?.trim() && (
                <p className="max-w-full break-words px-4 text-xs font-medium leading-relaxed text-muted-foreground line-clamp-3">
                  {row.description.trim()}
                </p>
              )}

              {feedLocation(row) && (
                <div className="flex max-w-full items-start justify-center gap-1 px-6 text-xs text-muted-foreground">
                  <MapPin size={11} className="mt-0.5 shrink-0 text-accent" />
                  <span className="break-words">{feedLocation(row)}</span>
                </div>
              )}

              <div className="mt-1 w-full max-w-[240px] space-y-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                  <div
                    className={cn('h-full rounded-full transition-all', reachedGoal ? 'bg-green-500' : 'bg-accent')}
                    style={{ width: `${Math.min(100, row.progress_pct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-muted-foreground">
                  <Users size={11} className="shrink-0 text-accent" />
                  <span className={reachedGoal ? 'text-green-500' : 'text-accent'}>{row.progress_pct}%</span>
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </motion.div>
  );
}
