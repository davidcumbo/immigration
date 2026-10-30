import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin, Users } from 'lucide-react';
import { motion } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { cn, formatRelativeTime } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { PostCarousel } from './PostCarousel';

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
 * Same visual identity as EventFeedCard — the same surface/border/rounded
 * wrapper, the same centered click-through slide, the same PostCarousel +
 * dot-trail grouping for multiple items in one slot — just one row taller,
 * because a fundraising card needs a progress bar that an event card does
 * not. Financial values are display-only: confirmed_gross/progress_pct come
 * straight from community_help_public_list, never computed here.
 */
/** "Porto, Portugal", "Portugal" or "Porto" — never a leading or trailing comma. */
export function location(row: Pick<HelpItem, 'city' | 'country_name'>): string {
  return [row.city, row.country_name].map((part) => part?.trim()).filter(Boolean).join(', ');
}

export function CommunityHelpFeedCard({ requests, className, priority = false }: CommunityHelpFeedCardProps) {
  const reduceMotion = usePlatformReducedMotion();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const [activeIndex, setActiveIndex] = useState(0);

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
      className={cn(
        "bg-surface border border-border rounded-sm overflow-hidden mb-4 relative",
        className
      )}
    >
      <PostCarousel activeIndex={activeIndex} onIndexChange={setActiveIndex}>
        {requests.map((row) => {
          const reachedGoal = row.progress_pct >= 100;
          return (
            <div
              key={row.id}
              onClick={() => navigate(`/ajuda-comunidade/${row.id}`)}
              className="relative p-4 flex flex-col items-center justify-center text-center gap-1.5 cursor-pointer hover:bg-surface-2/30 transition-colors"
            >
              <span className="absolute top-3 right-3 text-xs text-muted-foreground shrink-0">
                {formatRelativeTime(row.timestamp, language)}
              </span>

              {/* The card's kind, in bold at the top (the owner, 2026-10-30), then the request's title and
                  its purpose — no hands icon. */}
              <p className="max-w-full px-8 text-sm font-bold text-foreground">{t('cmHelpFeedLabel')}</p>
              <p className="ui-row-title max-w-full px-8 break-words">{row.title}</p>
              {/* The purpose, under the title: a few lines, in full on the request's page. */}
              {row.description?.trim() && (
                <p className="max-w-full px-6 text-xs font-medium leading-relaxed text-muted-foreground line-clamp-3 break-words">{row.description.trim()}</p>
              )}

              {/* The whole location, never cut short: the city and the country, with no stray comma
                  when one of them is missing. */}
              {location(row) && (
                <div className="flex max-w-full items-start justify-center gap-1 px-8 text-xs text-muted-foreground">
                  <MapPin size={11} className="mt-0.5 text-accent shrink-0" />
                  <span className="break-words">{location(row)}</span>
                </div>
              )}

              {/* The extra row EventFeedCard doesn't need — a fundraising card's
                  reason to exist is showing how close it is to its target. */}
              <div className="mt-1 w-full max-w-[280px] space-y-1">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                  <div
                    className={cn("h-full rounded-full transition-all", reachedGoal ? "bg-green-500" : "bg-accent")}
                    style={{ width: `${Math.min(100, row.progress_pct)}%` }}
                  />
                </div>
                <div className="flex items-center justify-center gap-1.5 text-xs font-bold text-muted-foreground">
                  <Users size={11} className="text-accent shrink-0" />
                  <span className={reachedGoal ? 'text-green-500' : 'text-accent'}>{row.progress_pct}%</span>
                </div>
              </div>
            </div>
          );
        })}
      </PostCarousel>

      {requests.length > 1 && (
        <div className="absolute bottom-1.5 right-3 z-20 flex items-center gap-1 pointer-events-none">
          {requests.map((_, i) => (
            <span
              key={i}
              className={cn(
                "h-1 rounded-full transition-all",
                i === activeIndex ? "w-3 bg-accent" : "w-1 bg-muted-foreground/40"
              )}
            />
          ))}
        </div>
      )}
    </motion.div>
  );
}
