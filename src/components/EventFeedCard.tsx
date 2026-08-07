import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Calendar, MapPin, Users, Clock, ArrowRight } from 'lucide-react';
import { motion } from 'motion/react';
import { cn, formatRelativeTime } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';

interface EventFeedCardProps {
  event: {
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
  };
  session: any;
  className?: string;
}

export function EventFeedCard({ event, className }: EventFeedCardProps) {
  const navigate = useNavigate();
  const { t, language } = useLanguage();

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      onClick={() => navigate(`/eventos/${event.id}`)}
      className={cn(
        "bg-surface border border-border rounded-sm overflow-hidden mb-4 cursor-pointer hover:border-accent/30 transition-colors",
        className
      )}
    >
      <div className="p-4 flex items-center justify-between border-b border-border">
        <div className="flex items-center gap-2.5">
          <div className="w-8 h-8 rounded-sm bg-accent/10 border border-accent/20 flex items-center justify-center">
            <Calendar size={16} className="text-accent" />
          </div>
          <span className="text-sm font-semibold text-foreground">{t('events')}</span>
        </div>
        <span className="text-xs text-muted-foreground">{formatRelativeTime(event.timestamp, language)}</span>
      </div>

      <div className="p-5">
        <span className="inline-block px-2.5 py-1 bg-accent/10 text-accent border border-accent/20 rounded-sm text-xs font-semibold mb-3">
          {t(`eventCategory_${event.category}`)}
        </span>
        <h3 className="text-base font-semibold text-foreground mb-2 line-clamp-2">{event.title}</h3>
        {event.description && (
          <p className="text-sm text-muted-foreground mb-4 line-clamp-2">{event.description}</p>
        )}
        <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-muted-foreground mb-4">
          <span className="flex items-center gap-1.5"><MapPin size={13} className="text-accent" /> {event.city}{event.country_name ? `, ${event.country_name}` : ''}</span>
          <span className="flex items-center gap-1.5"><Clock size={13} className="text-accent" /> {new Date(event.event_date).toLocaleDateString()} · {event.start_time?.slice(0, 5)}</span>
          <span className="flex items-center gap-1.5"><Users size={13} className="text-accent" /> {event.participant_count}{event.max_participants ? `/${event.max_participants}` : ''}</span>
        </div>
        <button className="w-full py-3 bg-milk text-slate-900 font-semibold rounded-sm text-sm flex items-center justify-center gap-2 hover:opacity-90 transition-all active:scale-95">
          {t('participate')} <ArrowRight size={16} />
        </button>
      </div>
    </motion.div>
  );
}
