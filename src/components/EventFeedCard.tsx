import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MapPin, Clock } from 'lucide-react';
import { motion } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { cn, formatRelativeTime } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { PostCarousel } from './PostCarousel';
import { feedLocation } from '../lib/feedLocation';

interface EventItem {
  id: string;
  type: string;
  title: string;
  description?: string;
  category: string;
  city: string;
  country_name?: string;
  event_date: string;
  start_time: string;
  participant_count: number;
  max_participants?: number | null;
  timestamp: string;
}

interface EventFeedCardProps {
  events: EventItem[];
  session: any;
  className?: string;
  priority?: boolean;
}

export function EventFeedCard({ events, className, priority = false }: EventFeedCardProps) {
  const reduceMotion = usePlatformReducedMotion();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const [activeIndex, setActiveIndex] = useState(0);

  if (!events || events.length === 0) return null;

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
        {events.map((event) => (
          <div
            key={event.id}
            onClick={() => navigate(`/eventos/${event.id}`)}
            className="relative p-4 flex flex-col items-center justify-center text-center gap-1.5 cursor-pointer hover:bg-surface-2/30 transition-colors"
          >
            <span className="absolute top-3 right-3 text-xs text-muted-foreground shrink-0">
              {formatRelativeTime(event.timestamp, language)}
            </span>

            {/* The card's kind in bold at the top, then the title and the purpose, the whole place and
                the date — no calendar icon (the owner, 2026-10-30; same as the community-help card). */}
            <p className="max-w-full px-8 text-sm font-bold text-foreground">{t('eventFeedLabel')}</p>
            <p className="ui-row-title max-w-full px-8 break-words">{event.title}</p>
            {event.description?.trim() && (
              <p className="max-w-full px-6 text-xs font-medium leading-relaxed text-muted-foreground line-clamp-3 break-words">{event.description.trim()}</p>
            )}

            <div className="flex max-w-full flex-wrap items-start justify-center gap-x-3 gap-y-1 px-8 text-xs text-muted-foreground">
              {feedLocation(event) && (
                <span className="flex items-start gap-1">
                  <MapPin size={11} className="mt-0.5 text-accent shrink-0" />
                  <span className="break-words">{feedLocation(event)}</span>
                </span>
              )}
              <span className="flex items-center gap-1 shrink-0">
                <Clock size={11} className="text-accent" />
                {new Date(event.event_date).toLocaleDateString()}
              </span>
            </div>
          </div>
        ))}
      </PostCarousel>

      {/* Small bottom-right dot trail — PostCarousel's own indicator is sized
          for full-height cards and would crowd this header-height one. */}
      {events.length > 1 && (
        <div className="absolute bottom-1.5 right-3 z-20 flex items-center gap-1 pointer-events-none">
          {events.map((_, i) => (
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
