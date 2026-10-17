import { addMinutes, assertValid, formatDate, formatDateTime, isAfter } from './datetime';
import { DEFAULT_DURATION_MINUTES, buildDescription } from './describe';
import type { CalendarEvent } from './types';

const GOOGLE_TEMPLATE_URL = 'https://calendar.google.com/calendar/render';

/**
 * Builds a Google Calendar "create event" URL from a normalized event.
 *
 * Every value goes through URLSearchParams, so a title containing `&`, `#`,
 * a newline or a stray `%` is percent-encoded rather than terminating the
 * query or injecting extra parameters. Nothing is concatenated into the URL by
 * hand, and the origin is a fixed constant — the caller cannot redirect this
 * anywhere else.
 */
export function buildGoogleCalendarUrl(event: CalendarEvent): string {
  assertValid(event.start, 'start');

  const end = resolveEnd(event);
  assertValid(end, 'end');

  const url = new URL(GOOGLE_TEMPLATE_URL);
  const params = url.searchParams;

  params.set('action', 'TEMPLATE');
  params.set('text', event.title);
  params.set('dates', formatRange(event, end));

  const details = buildDescription(event);
  if (details) params.set('details', details);
  if (event.location) params.set('location', event.location);

  // `ctz` anchors the wall-clock values above to a real zone. It is only sent
  // when the event actually carries one: without it Google reads the times in
  // the viewer's own calendar timezone, which is the correct behaviour for a
  // value the database stores with no offset. Sending a guessed zone here is
  // what would produce a confidently wrong instant.
  if (event.start.timezone) params.set('ctz', event.start.timezone);

  return url.toString();
}

/**
 * Google's `dates` parameter: `start/end`, either `YYYYMMDD` for all-day or
 * `YYYYMMDDTHHMMSS` for timed (with the Z suffix for a UTC instant, a booking).
 * All-day end dates are exclusive in Google's model, so a single-day event ends
 * on the following day.
 */
function formatRange(event: CalendarEvent, end: ReturnType<typeof resolveEnd>): string {
  if (event.start.allDay) {
    const exclusiveEnd = addMinutes({ ...end, hour: 0, minute: 0 }, 24 * 60);
    return `${formatDate(event.start)}/${formatDate(exclusiveEnd)}`;
  }
  return `${formatDateTime(event.start)}/${formatDateTime(end)}`;
}

/**
 * The event's end, or a sensible one when the row has no end time.
 *
 * An end that is not after the start (a bad row, or a time that wrapped past
 * midnight) is replaced rather than exported, because a negative-length event
 * is rejected outright by some calendar clients.
 */
export function resolveEnd(event: CalendarEvent) {
  const fallback = event.start.allDay
    ? { ...event.start }
    : addMinutes(event.start, DEFAULT_DURATION_MINUTES);

  if (!event.end) return fallback;
  assertValid(event.end, 'end');

  if (event.start.allDay) {
    return isAfter(event.start, event.end) || sameDay(event.start, event.end)
      ? event.end
      : fallback;
  }
  return isAfter(event.start, event.end) ? event.end : fallback;
}

function sameDay(a: { year: number; month: number; day: number }, b: { year: number; month: number; day: number }) {
  return a.year === b.year && a.month === b.month && a.day === b.day;
}
