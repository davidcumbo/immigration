import { MapPin, ThumbsUp } from 'lucide-react';
import { Avatar } from '../Avatar';
import { useLanguage } from '../../lib/LanguageContext';
import type { NearbyGeoPin } from '../../types/geoPin';
import '../ui/listRows.css';
import './spatial.css';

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
 * The AR overlay card: solid accent bubble so it stays legible over an
 * arbitrary camera image, with the distance badge floating above it.
 */
export function PinBubble({ pin, onOpen }: PinBubbleProps) {
  const { t } = useLanguage();

  return (
    <div className="flex flex-col items-start w-52">
      <span className="himmih-chip mb-1 text-white text-xs font-bold">
        {Math.round(pin.distance_meters)}m
      </span>
      <button
        onClick={onOpen}
        className="himmih-bubble w-full rounded-sm bg-accent p-3 text-left text-black transition-transform active:scale-95"
      >
        <div className="flex items-start gap-2">
          {pin.author_avatar_url
            ? <Avatar src={pin.author_avatar_url} alt={pin.author_name || ''} userId={pin.user_id} className="w-8 h-8 rounded-full shrink-0 border border-black/25" />
            : <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-black/20"><MapPin size={14} /></span>}
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold leading-snug line-clamp-3">{pin.message || pin.title}</p>
            <div className="mt-1.5 flex items-center justify-between gap-2">
              <span className="truncate text-xs font-bold opacity-80">
                {pin.author_name || pin.author_username || '—'} • {timeAgo(pin.created_at, t)}
              </span>
              <span className="flex shrink-0 items-center gap-1 text-xs font-bold opacity-90">
                <ThumbsUp size={11} /> {pin.like_count}
              </span>
            </div>
          </div>
        </div>
      </button>
    </div>
  );
}

/** List-row form of a pin (radar/list screens). */
export function PinRow({ pin, onOpen }: PinBubbleProps) {
  const { t } = useLanguage();

  return (
    <button type="button" onClick={onOpen} className="ui-list-row ui-list-row--top">
      <MapPin className="ui-list-icon" aria-hidden />
      <span className="ui-list-main">
        <span className="ui-list-title line-clamp-2">{pin.message || pin.title}</span>
        <span className="ui-list-desc">
          {pin.author_name || pin.author_username || '—'} • {timeAgo(pin.created_at, t)} • {pin.like_count} <ThumbsUp size={11} className="inline align-baseline" aria-hidden="true" />
        </span>
      </span>
      <span className="ui-list-value ui-list-value--quiet">{Math.round(pin.distance_meters)}m</span>
    </button>
  );
}
