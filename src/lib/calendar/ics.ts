import { assertValid, formatDate, formatDateTime, formatUtcStamp } from './datetime';
import { MAX_FIELD_LENGTH, buildDescription, safeHttpUrl, sanitizeText } from './describe';
import { resolveEnd } from './google';
import { addMinutes } from './datetime';
import type { CalendarEvent } from './types';

// iCalendar (RFC 5545) writer for a single VEVENT.
//
// Only what Apple Calendar and other iCalendar clients actually need for a
// one-off event. No VTIMEZONE component is emitted, which is deliberate: this
// writer never produces a TZID-anchored time unless the event carries a real
// IANA zone, and IMMIH does not store one for its events today (see
// CalendarDateTime). A booking is a UTC instant, written with the Z suffix,
// which needs no VTIMEZONE either.

const CRLF = '\r\n';
const PRODID = '-//IMMIH//Events//EN';

/**
 * Escapes a value for an iCalendar TEXT property, per RFC 5545 section 3.3.11.
 *
 * Backslash first — escaping it after the others would double-escape the
 * backslashes this function itself introduces.
 */
export function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/;/g, '\\;')
    .replace(/,/g, '\\,')
    .replace(/\n/g, '\\n');
}

/**
 * Folds a content line to 75 octets, per RFC 5545 section 3.1.
 *
 * Measured in UTF-8 bytes rather than JS characters, and never split inside a
 * multi-byte sequence or a surrogate pair — cutting an accented character in
 * half is a classic way to produce a file a client refuses to parse.
 */
export function foldLine(line: string): string {
  const encoder = new TextEncoder();
  if (encoder.encode(line).length <= 75) return line;

  const out: string[] = [];
  let current = '';
  let currentBytes = 0;
  // The continuation line begins with a space, which costs one of the 75.
  let limit = 75;

  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (currentBytes + size > limit) {
      out.push(current);
      current = ch;
      currentBytes = size;
      limit = 74;
    } else {
      current += ch;
      currentBytes += size;
    }
  }
  if (current) out.push(current);

  return out.join(`${CRLF} `);
}

function property(name: string, value: string): string {
  return foldLine(`${name}:${value}`);
}

/**
 * A stable UID for an event.
 *
 * Derived from the event's own id so that re-downloading the same event
 * updates the existing entry in the user's calendar instead of creating a
 * duplicate. The id is sanitized because it lands in a structured field.
 */
export function buildUid(eventId: string): string {
  const safe = sanitizeText(eventId, 200).replace(/[^A-Za-z0-9._-]/g, '');
  return `${safe || 'event'}@immitrip.com`;
}

/**
 * Serializes one event as a complete .ics document.
 *
 * @param now Injectable clock, so DTSTAMP is deterministic under test.
 */
export function buildIcs(event: CalendarEvent, now: Date = new Date()): string {
  assertValid(event.start, 'start');
  const end = resolveEnd(event);
  assertValid(end, 'end');

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    property('PRODID', PRODID),
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    property('UID', buildUid(event.id)),
    property('DTSTAMP', formatUtcStamp(now)),
  ];

  if (event.start.allDay) {
    // All-day entries use DATE values, and DTEND is exclusive.
    const exclusiveEnd = addMinutes({ ...end, hour: 0, minute: 0 }, 24 * 60);
    lines.push(`DTSTART;VALUE=DATE:${formatDate(event.start)}`);
    lines.push(`DTEND;VALUE=DATE:${formatDate(exclusiveEnd)}`);
  } else if (event.start.timezone) {
    // Anchored to a real zone. Only reached once IMMIH records one.
    const tzid = sanitizeText(event.start.timezone, 100).replace(/[^A-Za-z0-9/_+-]/g, '');
    lines.push(`DTSTART;TZID=${tzid}:${formatDateTime(event.start)}`);
    lines.push(`DTEND;TZID=${tzid}:${formatDateTime(end)}`);
  } else {
    // Floating local time (RFC 5545 section 3.3.5, form one): no Z, no TZID.
    // This is the honest encoding of a wall-clock value stored without an
    // offset — it asserts no UTC instant, so it cannot assert a wrong one.
    // A UTC instant (a booking) gets its Z from formatDateTime, so it lands here too.
    lines.push(property('DTSTART', formatDateTime(event.start)));
    lines.push(property('DTEND', formatDateTime(end)));
  }

  lines.push(property('SUMMARY', escapeIcsText(sanitizeText(event.title, 500) || 'Event')));

  const description = buildDescription(event);
  if (description) lines.push(property('DESCRIPTION', escapeIcsText(description)));

  const location = sanitizeText(event.location, 500);
  if (location) lines.push(property('LOCATION', escapeIcsText(location)));

  const url = safeHttpUrl(event.url);
  // URL is a URI property, not TEXT — it takes no backslash escaping, and
  // safeHttpUrl has already rejected anything that is not http(s).
  if (url) lines.push(property('URL', url.slice(0, MAX_FIELD_LENGTH)));

  lines.push('END:VEVENT', 'END:VCALENDAR');

  // Trailing CRLF: RFC 5545 requires every content line to be terminated.
  return `${lines.join(CRLF)}${CRLF}`;
}

/** A filesystem-safe download name derived from the event title. */
export function buildIcsFilename(event: CalendarEvent): string {
  const base = sanitizeText(event.title, 60)
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase();
  return `${base || 'event'}.ics`;
}
