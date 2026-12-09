import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Check, MessageCircle, Share } from 'lucide-react';
import { motion } from 'motion/react';
import { motionSprings } from '../lib/motion';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { formatCount } from '../lib/formatCount';
import { feedLocation } from '../lib/feedLocation';
import {
  eventFeedCanvasCoverDataUrl,
  eventFeedCoverSrc,
} from '../lib/eventFeedCover';
import { mediaSrc, siteUrl } from '../lib/platform';
import { shareSheet } from '../lib/shareSheet';
import { orderEventFeedCards } from '../lib/eventFeedOrder';
import { EventsMeetupCreateCard } from './EventsMeetupCard';
import './eventFeed.css';
import './eventsMeetup.css';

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
  /** Optional faces from the Worker feed payload (when present). */
  participant_avatars?: string[] | null;
  timestamp: string;
}

interface EventFeedCardProps {
  events: EventItem[];
  session: unknown;
  className?: string;
  priority?: boolean;
  /** Events page Em breve — same cards as the feed, without the feed section chrome. */
  hideHeader?: boolean;
  /** When there are no rows, still draw the rail with the create card (Events page). */
  showCreateWhenEmpty?: boolean;
  railTestId?: string;
  createGuide?: string;
}

function parseEventDay(eventDate: string): Date | null {
  const raw = String(eventDate || '').trim();
  if (!raw) return null;
  // Date-only rows are calendar days in local time — avoid UTC midnight shifts.
  const dayOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (dayOnly) {
    const y = Number(dayOnly[1]);
    const m = Number(dayOnly[2]) - 1;
    const d = Number(dayOnly[3]);
    const local = new Date(y, m, d);
    return Number.isNaN(local.getTime()) ? null : local;
  }
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatClock(startTime: string, language: string): string {
  const raw = String(startTime || '').trim();
  const match = /^(\d{1,2}):(\d{2})/.exec(raw);
  if (!match) return raw;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (!Number.isFinite(hours) || !Number.isFinite(minutes)) return raw;
  const stamp = new Date();
  stamp.setHours(hours, minutes, 0, 0);
  try {
    return new Intl.DateTimeFormat(language || 'pt', {
      hour: 'numeric',
      minute: '2-digit',
    }).format(stamp);
  } catch {
    return `${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
  }
}

function daysUntilLabel(
  eventDate: string,
  language: string,
  t: (key: string) => string,
): string {
  const day = parseEventDay(eventDate);
  if (!day) return '';
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = new Date(day);
  target.setHours(0, 0, 0, 0);
  const delta = Math.round((target.getTime() - today.getTime()) / 86_400_000);
  if (delta === 0) return t('eventFeedToday') || 'Today';
  if (delta === 1) return t('eventFeedTomorrow') || 'Tomorrow';
  if (delta > 1 && delta < 60) {
    return (t('eventFeedInDays') || 'In {n}d').replace('{n}', String(delta));
  }
  if (delta < 0) return t('eventFeedPast') || 'Past';
  try {
    return new Intl.DateTimeFormat(language || 'pt', { day: 'numeric', month: 'short' }).format(day);
  } catch {
    return '';
  }
}

function ProofStack({
  urls,
  overflow,
  failed,
  onFail,
  priority,
}: {
  urls: string[];
  overflow: number;
  failed: ReadonlySet<string>;
  onFail: (url: string) => void;
  priority?: boolean;
}) {
  const faces = urls.filter((url) => !failed.has(url));
  if (faces.length === 0 && overflow <= 0) return null;
  return (
    <span className="event-feed-proof-faces" aria-hidden>
      {faces.map((url, index) => (
        <img
          key={url}
          src={mediaSrc(url)}
          alt=""
          loading={priority && index === 0 ? 'eager' : 'lazy'}
          decoding="async"
          referrerPolicy="no-referrer"
          className="event-feed-proof-face"
          onError={() => onFail(url)}
        />
      ))}
      {overflow > 0 && (
        <span className="event-feed-proof-more">
          +{overflow > 99 ? 99 : overflow}
        </span>
      )}
    </span>
  );
}

/**
 * Home feed events — full-bleed photo cards like Visitas "Para si", with a
 * date column and a three-way action strip over the image, plus participant
 * social proof. RSVP stays on the event page (no new browser database write).
 */
export function EventFeedCard({
  events,
  className,
  priority = false,
  hideHeader = false,
  showCreateWhenEmpty = false,
  railTestId,
  createGuide,
}: EventFeedCardProps) {
  const reduceMotion = usePlatformReducedMotion();
  const navigate = useNavigate();
  const { t, language } = useLanguage();
  const [failedAvatars, setFailedAvatars] = useState<Set<string>>(() => new Set());
  /** Preferred network covers that failed — fall back to Canvas location art. */
  const [failedCovers, setFailedCovers] = useState<Set<string>>(() => new Set());

  const rows = useMemo(() => {
    const live = Array.isArray(events) ? events.filter((row) => row && row.id) : [];
    return orderEventFeedCards(live);
  }, [events]);

  const canvasByEvent = useMemo(() => {
    const map = new Map<string, string>();
    for (const event of rows) {
      map.set(
        event.id,
        eventFeedCanvasCoverDataUrl({
          city: event.city,
          countryName: event.country_name,
          category: event.category,
        }),
      );
    }
    return map;
  }, [rows]);

  if (rows.length === 0 && !showCreateWhenEmpty) return null;

  const markAvatarFailed = (url: string) => {
    setFailedAvatars((current) => {
      if (current.has(url)) return current;
      const next = new Set(current);
      next.add(url);
      return next;
    });
  };

  const markCoverFailed = (url: string) => {
    setFailedCovers((current) => {
      if (current.has(url)) return current;
      const next = new Set(current);
      next.add(url);
      return next;
    });
  };

  const openEvent = (id: string) => {
    navigate(`/eventos/${id}`);
  };

  const shareEvent = async (event: EventItem) => {
    const url = siteUrl(`/eventos/${event.id}`);
    const result = await shareSheet({
      title: event.title,
      text: event.title,
      url,
    });
    if (result === 'unavailable' && typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(url);
      } catch {
        /* Clipboard may be blocked; the sheet already reported unavailable. */
      }
    }
  };

  return (
    <motion.div
      data-motion-reveal="managed"
      layout={reduceMotion ? false : 'position'}
      initial={reduceMotion || priority ? false : { opacity: 0, y: 22, scale: 0.985 }}
      animate={reduceMotion || priority ? { opacity: 1, y: 0, scale: 1 } : undefined}
      whileInView={{ opacity: 1, y: 0, scale: 1 }}
      viewport={{ once: true, amount: 0.14 }}
      transition={reduceMotion ? { duration: 0 } : motionSprings.card}
      className={cn('event-feed mb-4 w-full min-w-0', className)}
    >
      {!hideHeader && (
        <div className="event-feed-header">
          <h2 className="event-feed-title">{t('events') || 'Eventos'}</h2>
          <Link
            to="/eventos"
            className="event-feed-see-all"
            data-testid="event-feed-see-all"
          >
            {t('viewAllPlural') || t('seeAll') || 'Ver todos'}
          </Link>
        </div>
      )}

      <div className="event-feed-rail" data-testid={railTestId}>
        {rows.map((event, index) => {
          const day = parseEventDay(event.event_date);
          const month = day
            ? new Intl.DateTimeFormat(language || 'pt', { month: 'short' }).format(day).replace(/\.$/, '')
            : '';
          const dayNum = day ? String(day.getDate()) : '';
          const clock = formatClock(event.start_time, language);
          const when = daysUntilLabel(event.event_date, language, t);
          const place = feedLocation(event);
          const preferred = eventFeedCoverSrc({
            city: event.city,
            countryName: event.country_name,
            category: event.category,
          });
          const canvasCover = canvasByEvent.get(event.id) || '';
          const useCanvas = !preferred
            || preferred.startsWith('data:')
            || failedCovers.has(preferred);
          const cover = useCanvas ? (canvasCover || preferred) : preferred;
          const avatars = (event.participant_avatars || []).filter((url) => typeof url === 'string' && url.trim());
          const liveFaces = avatars.filter((url) => !failedAvatars.has(url)).slice(0, 3);
          const going = Math.max(0, Number(event.participant_count) || 0);
          const overflow = Math.max(0, going - liveFaces.length);
          const goingLabel = going > 0
            ? (t('eventFeedGoing') || '{n} going').replace('{n}', formatCount(going, language))
            : (t('eventFeedBeFirst') || 'Be the first');

          return (
            <article
              key={event.id}
              className="event-feed-card"
              data-event-card={event.id}
            >
              {cover ? (
                <img
                  src={mediaSrc(cover)}
                  alt=""
                  className="event-feed-media"
                  loading={index === 0 && priority ? 'eager' : 'lazy'}
                  decoding="async"
                  referrerPolicy="no-referrer"
                  draggable={false}
                  onError={() => {
                    if (!cover.startsWith('data:')) markCoverFailed(cover);
                  }}
                />
              ) : null}
              <div className="event-feed-scrim" aria-hidden />

              <div className="event-feed-date-rail" aria-hidden>
                <p className="event-feed-month">{month}</p>
                <p className="event-feed-day">{dayNum}</p>
                <p className="event-feed-clock">{clock}</p>
              </div>

              <div className="event-feed-main">
                <div className="event-feed-top">
                  <p className="event-feed-when">{when}</p>
                  <button
                    type="button"
                    className="event-feed-share"
                    aria-label={t('share') || 'Share'}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      void shareEvent(event);
                    }}
                  >
                    <Share size={15} aria-hidden />
                  </button>
                </div>

                <button
                  type="button"
                  className="event-feed-copy"
                  onClick={() => openEvent(event.id)}
                  aria-label={event.title}
                >
                  <p className="event-feed-name !text-white">{event.title}</p>
                  {place ? <p className="event-feed-place">{place}</p> : null}
                  <div className="event-feed-proof">
                    {(liveFaces.length > 0 || overflow > 0) && (
                      <ProofStack
                        urls={liveFaces}
                        overflow={liveFaces.length > 0 ? overflow : 0}
                        failed={failedAvatars}
                        onFail={markAvatarFailed}
                        priority={priority && index === 0}
                      />
                    )}
                    <p className="event-feed-proof-label">{goingLabel}</p>
                  </div>
                </button>

                <div className="event-feed-actions">
                  <button
                    type="button"
                    className="event-feed-action"
                    onClick={(ev) => {
                      ev.stopPropagation();
                      openEvent(event.id);
                    }}
                  >
                    <Check size={15} aria-hidden />
                    <span>{t('eventFeedBeThere') || t('participate') || "I'll be there"}</span>
                  </button>
                  <button
                    type="button"
                    className="event-feed-action"
                    aria-label={t('comments') || 'Comments'}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      openEvent(event.id);
                    }}
                  >
                    <MessageCircle size={15} aria-hidden />
                  </button>
                  <button
                    type="button"
                    className="event-feed-action"
                    aria-label={t('share') || 'Share'}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      void shareEvent(event);
                    }}
                  >
                    <Share size={15} aria-hidden />
                  </button>
                </div>
              </div>
            </article>
          );
        })}
        <EventsMeetupCreateCard guide={createGuide || (hideHeader ? undefined : 'feed-events-create-rail')} />
      </div>
    </motion.div>
  );
}
