import { bookingTitle, type BookingItem } from '../bookings';
import { parseDateAndTime, utcDateTimeOf } from './datetime';
import { sanitizeText } from './describe';
import { CalendarError, type CalendarEvent } from './types';

/**
 * The subset of an events row this layer is allowed to see.
 *
 * Written as an explicit structural type rather than the generated Row type so
 * that a column added to `events` later — a participant list, an internal
 * flag, an attendance secret — cannot flow into a calendar export just by
 * existing. Anything exported has to be added here deliberately.
 */
export interface EventRowForCalendar {
  id: string;
  title: string | null;
  description?: string | null;
  city?: string | null;
  venue_name?: string | null;
  address?: string | null;
  event_date: string | null;
  start_time?: string | null;
  end_time?: string | null;
  /** Present once IMMIH records one; see CalendarDateTime for why it is optional. */
  timezone?: string | null;
  countries?: { name?: string | null } | null;
  organizer?: { full_name?: string | null } | null;
}

/**
 * Turns an events row into the normalized shape the generators accept.
 *
 * Throws CalendarError rather than returning a half-built event, so a bad row
 * surfaces as a handled, localized message instead of a malformed calendar
 * entry the user only discovers is wrong later.
 */
export function toCalendarEvent(
  row: EventRowForCalendar,
  options: { origin?: string } = {},
): CalendarEvent {
  const title = sanitizeText(row.title, 500);
  if (!row.id || !title) {
    throw new CalendarError('missing_data', 'Event is missing an id or title');
  }

  const start = parseDateAndTime(row.event_date, row.start_time, row.timezone);
  if (!start) {
    throw new CalendarError('invalid_date', 'Event has no usable start date');
  }

  // An end time without a date belongs to the same day. A time earlier than
  // the start is left as-is here and resolved by the generators, which is the
  // single place that decision is made.
  const end = row.end_time
    ? parseDateAndTime(row.event_date, row.end_time, row.timezone)
    : null;

  const location = [row.venue_name, row.address, row.city, row.countries?.name]
    .map((part) => sanitizeText(part, 200))
    .filter(Boolean)
    .join(', ');

  return {
    id: row.id,
    title,
    description: sanitizeText(row.description),
    location: location || null,
    url: buildEventUrl(row.id, options.origin),
    organizer: sanitizeText(row.organizer?.full_name, 200) || null,
    start,
    end,
  };
}

/** Resolves the origin to build a canonical link against — the running
 *  origin so previews and local development link to themselves, falling back
 *  to the public domain when there is no window (tests, any server-side use). */
function resolveOrigin(origin?: string): string {
  return origin || (typeof window !== 'undefined' && window.location?.origin) || 'https://immitrip.com';
}

function buildAppUrl(path: string, origin?: string): string {
  const base = resolveOrigin(origin);
  try {
    return new URL(path, base).toString();
  } catch {
    return `https://immitrip.com${path}`;
  }
}

/** Canonical link back to the event. */
export function buildEventUrl(eventId: string, origin?: string): string {
  return buildAppUrl(`/eventos/${encodeURIComponent(eventId)}`, origin);
}

/**
 * A booking as a normalized CalendarEvent, like any other "thing happening at a time": the
 * generators do not need to know a booking produced it. Both ends are real instants (UTC), so every
 * calendar shows the same moment. A video booking links to its session page and names the place; a
 * standard one links to the booking list. Nothing else leaves the app: no note, no price.
 *
 * The words are the viewer's language: the caller hands in its translator, so this module stays
 * free of React and of any one language. The event is named as the booking card names the booking
 * (bookingTitle): a booking Panfilo.ai negotiated carries its request's title instead of a service's.
 */
export function toBookingCalendarEvent(
  item: BookingItem,
  options: { origin?: string; t: (key: string) => string },
): CalendarEvent {
  const serviceTitle = sanitizeText(bookingTitle(item), 200);
  const businessName = sanitizeText(item.business.name, 200);
  const title = serviceTitle && businessName
    ? `${serviceTitle} — ${businessName}`
    : serviceTitle || businessName;

  if (!item.id || !title) {
    throw new CalendarError('missing_data', 'Booking is missing an id or a service/business name');
  }

  const start = utcDateTimeOf(item.startsAt);
  const end = utcDateTimeOf(item.endsAt);
  if (!start || !end) {
    throw new CalendarError('invalid_date', 'Booking has no usable start or end');
  }

  const video = item.mode === 'video';
  return {
    id: item.id,
    title,
    description: options.t('bookingCalendarDescription'),
    location: video ? options.t('bookingCalendarVideoPlace') : null,
    url: buildAppUrl(video ? `/session/${encodeURIComponent(item.id)}` : '/reservations', options.origin),
    organizer: businessName || null,
    start,
    end,
  };
}
