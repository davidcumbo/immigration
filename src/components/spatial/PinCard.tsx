import React from 'react';
import {
  Info, Lightbulb, AlertTriangle, Briefcase, Home, Globe, Calendar, Shield, Heart, Users, MoreHorizontal,
  ThumbsUp, type LucideIcon,
} from 'lucide-react';
import { Avatar } from '../Avatar';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import { pinCategoryDef, type NearbyGeoPin, type PinCategory } from '../../types/geoPin';
import './spatial.css';

export const PIN_CATEGORY_ICON: Record<PinCategory, LucideIcon> = {
  information: Info,
  tip: Lightbulb,
  alert: AlertTriangle,
  job: Briefcase,
  housing: Home,
  immigration: Globe,
  event: Calendar,
  safety: Shield,
  recommendation: Heart,
  services: Users,
  other: MoreHorizontal,
};

/** "há 2h" / "há 5 min" — matches the mockup's relative timestamps. */
export function timeAgo(iso: string, t: (key: string) => string): string {
  const seconds = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (seconds < 60) return t('pinsJustNow');
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${t('pinsAgoPrefix')} ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${t('pinsAgoPrefix')} ${hours}h`;
  return `${t('pinsAgoPrefix')} ${Math.floor(hours / 24)}d`;
}

interface PinBubbleProps {
  pin: NearbyGeoPin;
  onOpen: () => void;
}

/**
 * The AR overlay card: a solid, category-coloured bubble that has to stay
 * legible over an arbitrary camera image, hence the opaque fill and the
 * distance badge floating above it.
 */
export function PinBubble({ pin, onOpen }: PinBubbleProps) {
  const { t } = useLanguage();
  const category = pinCategoryDef(pin.category);
  const Icon = PIN_CATEGORY_ICON[pin.category] ?? MoreHorizontal;

  return (
    <div className="flex flex-col items-start w-52">
      <span className="himmih-chip mb-1 px-2 py-0.5 rounded-sm text-white text-xs font-bold">
        {Math.round(pin.distance_meters)}m
      </span>
      <button
        onClick={onOpen}
        className={cn(
          'himmih-bubble w-full text-left rounded-sm p-3 transition-transform active:scale-95',
          category.bg, category.fg
        )}
      >
        <div className="flex items-start gap-2">
          {pin.author_avatar_url
            ? <Avatar src={pin.author_avatar_url} alt={pin.author_name || ''} className="w-8 h-8 rounded-full shrink-0 border border-white/25" />
            : <span className="w-8 h-8 rounded-full shrink-0 bg-black/25 flex items-center justify-center"><Icon size={14} /></span>}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-snug line-clamp-3">{pin.message || pin.title}</p>
            <div className="flex items-center justify-between gap-2 mt-1.5">
              <span className="text-xs font-bold opacity-80 truncate">
                {pin.author_name || pin.author_username || '—'} • {timeAgo(pin.created_at, t)}
              </span>
              <span className="flex items-center gap-1 text-xs font-bold opacity-90 shrink-0">
                <ThumbsUp size={11} /> {pin.like_count}
              </span>
            </div>
          </div>
        </div>
      </button>
    </div>
  );
}

/**
 * The list-row form of a pin (radar/list screens), on the app's own surfaces —
 * so it uses the platform tokens, with colour only on the category icon.
 */
export function PinRow({ pin, onOpen }: PinBubbleProps) {
  const { t } = useLanguage();
  const category = pinCategoryDef(pin.category);
  const Icon = PIN_CATEGORY_ICON[pin.category] ?? MoreHorizontal;

  return (
    <button
      onClick={onOpen}
      className="w-full text-left bg-surface border border-border rounded-sm p-4 hover:border-accent/30 transition-all flex items-start gap-3"
    >
      <span className={cn('w-8 h-8 rounded-full shrink-0 flex items-center justify-center', category.bg, category.fg)}>
        <Icon size={14} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-3">
          <p className="text-sm font-semibold text-foreground leading-snug">{pin.message || pin.title}</p>
          <span className="text-xs font-bold text-muted-foreground shrink-0">{Math.round(pin.distance_meters)}m</span>
        </div>
        <div className="flex items-center justify-between gap-3 mt-1">
          <span className="text-xs font-bold text-muted-foreground truncate">
            {pin.author_name || pin.author_username || '—'} • {timeAgo(pin.created_at, t)}
          </span>
          <span className="flex items-center gap-1 text-xs font-bold text-muted-foreground shrink-0">
            <ThumbsUp size={11} /> {pin.like_count}
          </span>
        </div>
      </div>
    </button>
  );
}
