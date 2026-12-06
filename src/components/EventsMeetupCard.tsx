import React from 'react';
import { Link } from 'react-router-dom';
import {
  Briefcase,
  Coffee,
  GraduationCap,
  Heart,
  Music,
  PartyPopper,
  Tent,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { formatCount } from '../lib/formatCount';
import { mediaSrc } from '../lib/platform';
import { placeFeedCoverSrc } from '../lib/placeFeedCover';
import { CreateCirclePlus } from './ui/CreateCirclePlus';
import './eventsMeetup.css';

export type EventsMeetupRow = {
  id: string;
  title: string;
  category: string;
  city: string;
  event_date: string;
  start_time: string;
  end_time: string | null;
  max_participants: number | null;
  participant_count: number;
  countries: { name: string } | null;
  organizer?: { full_name: string | null; avatar_url: string | null } | null;
};

function parseEventDay(eventDate: string): Date | null {
  const raw = String(eventDate || '').trim();
  const dayOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (dayOnly) {
    const local = new Date(Number(dayOnly[1]), Number(dayOnly[2]) - 1, Number(dayOnly[3]));
    return Number.isNaN(local.getTime()) ? null : local;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatClock(startTime: string, language: string): string {
  const match = /^(\d{1,2}):(\d{2})/.exec(String(startTime || '').trim());
  if (!match) return String(startTime || '').slice(0, 5);
  const stamp = new Date();
  stamp.setHours(Number(match[1]), Number(match[2]), 0, 0);
  try {
    return new Intl.DateTimeFormat(language || 'pt', { hour: 'numeric', minute: '2-digit' }).format(stamp);
  } catch {
    return `${match[1].padStart(2, '0')}:${match[2]}`;
  }
}

function categoryIcon(category: string): LucideIcon {
  switch (category) {
    case 'community_coffee':
      return Coffee;
    case 'community_dinner':
    case 'cultural_party':
      return PartyPopper;
    case 'culture_tradition':
    case 'music':
      return Music;
    case 'workshop':
    case 'training':
    case 'conference':
      return GraduationCap;
    case 'career':
    case 'entrepreneurship':
    case 'networking':
      return Briefcase;
    case 'hiking':
    case 'excursion':
    case 'tourism':
    case 'sports':
      return Tent;
    case 'family':
    case 'kids_family':
    case 'women':
    case 'men':
      return Heart;
    default:
      return Users;
  }
}

type EventsMeetupCardProps = {
  event: EventsMeetupRow;
  wide?: boolean;
  priority?: boolean;
};

export function EventsMeetupCard({ event, wide = false, priority = false }: EventsMeetupCardProps) {
  const { t, language } = useLanguage();
  const day = parseEventDay(event.event_date);
  const month = day
    ? new Intl.DateTimeFormat(language || 'pt', { month: 'short' }).format(day).replace(/\.$/, '').toUpperCase()
    : '';
  const dayNum = day ? String(day.getDate()) : '';
  const clock = formatClock(event.start_time, language);
  const weekdayLong = day
    ? new Intl.DateTimeFormat(language || 'pt', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }).format(day)
    : '';
  const host = event.organizer?.full_name?.trim() || '';
  const meta = host
    ? `${weekdayLong} · ${(t('eventsHostedBy') || 'Hosted by {name}').replace('{name}', host)}`
    : weekdayLong;
  const cover = placeFeedCoverSrc(
    `${event.id}:${event.city || ''}:${event.countries?.name || ''}:${event.category || ''}`,
  );
  const going = Math.max(0, Number(event.participant_count) || 0);
  const max = event.max_participants != null && event.max_participants > 0
    ? Number(event.max_participants)
    : null;
  const spotsLeft = max != null ? Math.max(0, max - going) : null;
  const goingLabel = going > 0
    ? (t('eventFeedGoing') || '{n} going').replace('{n}', formatCount(going, language))
    : (t('eventFeedBeFirst') || 'Be the first');
  const Icon = categoryIcon(event.category);
  const hostAvatar = event.organizer?.avatar_url?.trim() || '';

  return (
    <Link
      to={`/eventos/${event.id}`}
      className={wide ? 'events-meetup-card events-meetup-card--wide' : 'events-meetup-card'}
      data-testid="events-meetup-card"
      aria-label={event.title}
    >
      <div className="events-meetup-media-wrap">
        <img
          src={mediaSrc(cover)}
          alt=""
          className="events-meetup-media"
          loading={priority ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          draggable={false}
        />
        <div className="events-meetup-media-scrim" aria-hidden />
        <p className="events-meetup-date">
          <span className="events-meetup-date-month">{month}</span>
          <span className="events-meetup-date-day">{dayNum}</span>
          <span className="events-meetup-date-time">{clock}</span>
        </p>
        <span className="events-meetup-cat" aria-hidden>
          <Icon size={16} />
        </span>
      </div>
      <div className="events-meetup-body">
        <h3 className="events-meetup-title">{event.title}</h3>
        {meta ? <p className="events-meetup-meta">{meta}</p> : null}
        <div className="events-meetup-footer">
          <span className="events-meetup-going">
            {hostAvatar ? (
              <span className="events-meetup-going-faces" aria-hidden>
                <img src={mediaSrc(hostAvatar)} alt="" className="events-meetup-going-face" />
              </span>
            ) : null}
            <span>{goingLabel}</span>
          </span>
          {spotsLeft != null ? (
            <span className="events-meetup-spots">
              {(t('eventsSpotsLeft') || '{n} spots left').replace('{n}', formatCount(spotsLeft, language))}
            </span>
          ) : null}
        </div>
      </div>
    </Link>
  );
}

/** Last card in the Em breve / feed rail — always invite creating a meetup. */
export function EventsMeetupCreateCard({ guide = 'events-create-rail' }: { guide?: string }) {
  const { t } = useLanguage();
  return (
    <Link
      to="/eventos/criar"
      className="events-meetup-create-card"
      data-testid="events-meetup-create-card"
      data-guide={guide}
    >
      <span className="events-meetup-create-card-icon" aria-hidden>
        <CreateCirclePlus />
      </span>
      <span>
        <p className="events-meetup-create-card-title">{t('eventsCreateOwnTitle')}</p>
        <p className="events-meetup-create-card-desc">{t('eventsCreateOwnDesc')}</p>
      </span>
    </Link>
  );
}
