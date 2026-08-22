import { describe, expect, it } from 'vitest';
import {
  CalendarError,
  addMinutes,
  buildGoogleCalendarUrl,
  buildIcs,
  buildIcsFilename,
  buildUid,
  escapeIcsText,
  foldLine,
  parseDateAndTime,
  safeHttpUrl,
  sanitizeText,
  toBookingCalendarEvent,
  toCalendarEvent,
  type CalendarEvent,
} from './index';

// The event pages hand these generators data that originates from user input
// (titles, descriptions, venue names typed by an organizer). These tests are
// mostly about what happens when that input is hostile or malformed, because
// that is where a calendar export can quietly become an injection vector or a
// wrong instant.

const FIXED_NOW = new Date('2026-08-01T10:30:00Z');

const baseEvent: CalendarEvent = {
  id: 'abc-123',
  title: 'IMMIH Community Meeting',
  description: 'Monthly meetup.',
  location: 'Casa da Musica, Porto, Portugal',
  url: 'https://immitrip.com/eventos/abc-123',
  organizer: 'Ana Silva',
  start: { year: 2026, month: 9, day: 5, hour: 18, minute: 0 },
  end: { year: 2026, month: 9, day: 5, hour: 20, minute: 0 },
};

describe('parseDateAndTime', () => {
  it('parses a date and time', () => {
    expect(parseDateAndTime('2026-09-05', '18:00')).toMatchObject({
      year: 2026, month: 9, day: 5, hour: 18, minute: 0, allDay: false,
    });
  });

  it('accepts seconds in the time value', () => {
    expect(parseDateAndTime('2026-09-05', '18:00:00')).toMatchObject({ hour: 18, minute: 0 });
  });

  it('treats a missing time as all-day', () => {
    expect(parseDateAndTime('2026-09-05', null)).toMatchObject({ allDay: true });
  });

  it('rejects malformed values rather than guessing', () => {
    expect(parseDateAndTime('05/09/2026', '18:00')).toBeNull();
    expect(parseDateAndTime('2026-09-05', 'six pm')).toBeNull();
    expect(parseDateAndTime(null, '18:00')).toBeNull();
  });
});

describe('addMinutes', () => {
  it('rolls over midnight into the next day', () => {
    expect(addMinutes({ year: 2026, month: 9, day: 5, hour: 23, minute: 30 }, 60))
      .toMatchObject({ year: 2026, month: 9, day: 6, hour: 0, minute: 30 });
  });

  it('rolls over a month and a year boundary', () => {
    expect(addMinutes({ year: 2026, month: 12, day: 31, hour: 23, minute: 0 }, 120))
      .toMatchObject({ year: 2027, month: 1, day: 1, hour: 1, minute: 0 });
  });

  it('handles a leap day', () => {
    expect(addMinutes({ year: 2028, month: 2, day: 28, hour: 23, minute: 0 }, 60))
      .toMatchObject({ year: 2028, month: 2, day: 29, hour: 0, minute: 0 });
  });
});

describe('sanitizeText', () => {
  it('strips control characters but keeps newlines', () => {
    expect(sanitizeText('a\u0000b\u0007c\nd')).toBe('abc\nd');
  });

  it('strips the Unicode line and paragraph separators', () => {
    expect(sanitizeText('a\u2028b\u2029c')).toBe('abc');
  });

  it('normalizes CRLF to LF', () => {
    expect(sanitizeText('a\r\nb\rc')).toBe('a\nb\nc');
  });

  it('preserves non-ASCII text', () => {
    expect(sanitizeText('Reunião em São Paulo — 日本語 🎉'))
      .toBe('Reunião em São Paulo — 日本語 🎉');
  });

  it('truncates absurdly long values', () => {
    expect(sanitizeText('x'.repeat(10_000)).length).toBeLessThanOrEqual(4000);
  });
});

describe('safeHttpUrl', () => {
  it('accepts http and https', () => {
    expect(safeHttpUrl('https://immitrip.com/eventos/1')).toContain('https://immitrip.com');
  });

  it('rejects dangerous schemes', () => {
    expect(safeHttpUrl('javascript:alert(1)')).toBe('');
    expect(safeHttpUrl('data:text/html,<script>')).toBe('');
    expect(safeHttpUrl('not a url')).toBe('');
  });
});

describe('buildGoogleCalendarUrl', () => {
  it('builds a template URL with the event data', () => {
    const url = new URL(buildGoogleCalendarUrl(baseEvent));
    expect(url.origin + url.pathname).toBe('https://calendar.google.com/calendar/render');
    expect(url.searchParams.get('action')).toBe('TEMPLATE');
    expect(url.searchParams.get('text')).toBe('IMMIH Community Meeting');
    expect(url.searchParams.get('dates')).toBe('20260905T180000/20260905T200000');
    expect(url.searchParams.get('location')).toBe('Casa da Musica, Porto, Portugal');
  });

  it('encodes special characters instead of letting them alter the query', () => {
    const url = new URL(buildGoogleCalendarUrl({
      ...baseEvent,
      title: 'Party & Food #1 ?x=1',
    }));
    // Read back through the parser: the value must survive intact and must not
    // have introduced a new parameter.
    expect(url.searchParams.get('text')).toBe('Party & Food #1 ?x=1');
    expect(url.searchParams.get('x')).toBeNull();
    expect(url.toString()).toContain('%26');
  });

  it('cannot be redirected to another host via the title', () => {
    const url = new URL(buildGoogleCalendarUrl({
      ...baseEvent,
      title: 'https://evil.example.com/@evil',
    }));
    expect(url.hostname).toBe('calendar.google.com');
  });

  it('omits ctz when the event has no timezone, and sends it when it does', () => {
    expect(new URL(buildGoogleCalendarUrl(baseEvent)).searchParams.get('ctz')).toBeNull();
    const zoned = new URL(buildGoogleCalendarUrl({
      ...baseEvent,
      start: { ...baseEvent.start, timezone: 'Europe/Lisbon' },
    }));
    expect(zoned.searchParams.get('ctz')).toBe('Europe/Lisbon');
  });

  it('applies a default duration when the event has no end time', () => {
    const url = new URL(buildGoogleCalendarUrl({ ...baseEvent, end: null }));
    expect(url.searchParams.get('dates')).toBe('20260905T180000/20260905T200000');
  });

  it('replaces an end that is not after the start', () => {
    const url = new URL(buildGoogleCalendarUrl({
      ...baseEvent,
      end: { year: 2026, month: 9, day: 5, hour: 17, minute: 0 },
    }));
    expect(url.searchParams.get('dates')).toBe('20260905T180000/20260905T200000');
  });

  it('uses exclusive end dates for an all-day event', () => {
    const url = new URL(buildGoogleCalendarUrl({
      ...baseEvent,
      start: { year: 2026, month: 9, day: 5, allDay: true },
      end: null,
    }));
    expect(url.searchParams.get('dates')).toBe('20260905/20260906');
  });

  it('throws on an impossible date rather than rolling it over', () => {
    expect(() => buildGoogleCalendarUrl({
      ...baseEvent,
      start: { year: 2026, month: 2, day: 30, hour: 10, minute: 0 },
    })).toThrow(CalendarError);
  });
});

describe('escapeIcsText', () => {
  it('escapes the RFC 5545 special characters', () => {
    expect(escapeIcsText('a,b;c\\d\ne')).toBe('a\\,b\\;c\\\\d\\ne');
  });

  it('escapes backslashes before the others, not after', () => {
    // A naive order would turn "\," into "\\\\," and corrupt the value.
    expect(escapeIcsText('\\,')).toBe('\\\\\\,');
  });
});

describe('foldLine', () => {
  it('leaves short lines alone', () => {
    expect(foldLine('SUMMARY:short')).toBe('SUMMARY:short');
  });

  it('folds long lines with a leading space on continuations', () => {
    const folded = foldLine(`SUMMARY:${'a'.repeat(200)}`);
    expect(folded).toContain('\r\n ');
    for (const segment of folded.split('\r\n')) {
      expect(new TextEncoder().encode(segment).length).toBeLessThanOrEqual(75);
    }
  });

  it('never splits a multi-byte character in half', () => {
    const folded = foldLine(`SUMMARY:${'é'.repeat(120)}`);
    // A broken split would produce a replacement character on re-decode.
    expect(folded).not.toContain('\uFFFD');
    expect(folded.replace(/\r\n /g, '')).toBe(`SUMMARY:${'é'.repeat(120)}`);
  });
});

describe('buildUid', () => {
  it('is deterministic for the same event', () => {
    expect(buildUid('abc-123')).toBe(buildUid('abc-123'));
    expect(buildUid('abc-123')).toBe('abc-123@immitrip.com');
  });

  it('differs between events', () => {
    expect(buildUid('abc-123')).not.toBe(buildUid('abc-124'));
  });

  it('strips characters that would break the field', () => {
    expect(buildUid('a b\nc:d')).toBe('abcd@immitrip.com');
  });
});

describe('buildIcs', () => {
  const ics = () => buildIcs(baseEvent, FIXED_NOW);

  it('emits a well-formed calendar object', () => {
    const out = ics();
    expect(out.startsWith('BEGIN:VCALENDAR\r\n')).toBe(true);
    expect(out.endsWith('END:VCALENDAR\r\n')).toBe(true);
    expect(out).toContain('VERSION:2.0');
    expect(out).toContain('CALSCALE:GREGORIAN');
    expect(out).toContain('PRODID:-//IMMIH//Events//EN');
    expect(out).toContain('BEGIN:VEVENT');
    expect(out).toContain('END:VEVENT');
  });

  it('uses CRLF line endings throughout', () => {
    expect(ics().split('\n').every((line, i, all) => i === all.length - 1 || line.endsWith('\r'))).toBe(true);
  });

  it('writes a deterministic DTSTAMP from the injected clock', () => {
    expect(ics()).toContain('DTSTAMP:20260801T103000Z');
  });

  it('writes floating times when the event has no timezone', () => {
    const out = ics();
    expect(out).toContain('DTSTART:20260905T180000');
    expect(out).toContain('DTEND:20260905T200000');
    // No Z suffix: this must not claim a UTC instant.
    expect(out).not.toContain('DTSTART:20260905T180000Z');
  });

  it('anchors with TZID when the event carries a timezone', () => {
    const out = buildIcs({
      ...baseEvent,
      start: { ...baseEvent.start, timezone: 'Europe/Lisbon' },
      end: { ...baseEvent.end!, timezone: 'Europe/Lisbon' },
    }, FIXED_NOW);
    expect(out).toContain('DTSTART;TZID=Europe/Lisbon:20260905T180000');
    expect(out).toContain('DTEND;TZID=Europe/Lisbon:20260905T200000');
  });

  it('writes DATE values for an all-day event with an exclusive end', () => {
    const out = buildIcs({
      ...baseEvent,
      start: { year: 2026, month: 9, day: 5, allDay: true },
      end: null,
    }, FIXED_NOW);
    expect(out).toContain('DTSTART;VALUE=DATE:20260905');
    expect(out).toContain('DTEND;VALUE=DATE:20260906');
  });

  it('escapes the description and location', () => {
    const out = buildIcs({
      ...baseEvent,
      description: 'Bring: food, drinks; and friends',
      location: 'Rua A, 12; Porto',
    }, FIXED_NOW);
    expect(out).toContain('Bring: food\\, drinks\\; and friends');
    expect(out).toContain('Rua A\\, 12\\; Porto');
  });

  it('neutralizes an ICS injection attempt in the title', () => {
    const out = buildIcs({
      ...baseEvent,
      title: 'Innocent\r\nBEGIN:VALARM\r\nACTION:AUDIO\r\nEND:VALARM',
    }, FIXED_NOW);
    // The payload survives as inert escaped text inside SUMMARY, but must never
    // begin a line — that is what would make it a real iCalendar component.
    expect(out).toContain('\\nBEGIN:VALARM');
    expect(out.match(/^BEGIN:VALARM/m)).toBeNull();
    expect(out.match(/^ACTION:/m)).toBeNull();
    expect(out.match(/BEGIN:VEVENT/g)).toHaveLength(1);
    expect(out.match(/^SUMMARY:/gm)).toHaveLength(1);
  });

  it('does not let a description add its own properties', () => {
    const out = buildIcs({
      ...baseEvent,
      description: 'hello\nSUMMARY:hijacked',
    }, FIXED_NOW);
    expect(out.match(/^SUMMARY:/gm)).toHaveLength(1);
    expect(out).toContain('\\nSUMMARY:hijacked');
  });

  it('omits a URL that is not http(s)', () => {
    const out = buildIcs({ ...baseEvent, url: 'javascript:alert(1)' }, FIXED_NOW);
    expect(out).not.toContain('javascript:');
  });

  it('omits optional fields that are missing', () => {
    const out = buildIcs({
      id: 'x1',
      title: 'Bare event',
      start: { year: 2026, month: 9, day: 5, hour: 9, minute: 0 },
    }, FIXED_NOW);
    expect(out).toContain('SUMMARY:Bare event');
    expect(out).not.toContain('LOCATION:');
    expect(out).not.toContain('URL:');
  });

  it('keeps Unicode intact', () => {
    const out = buildIcs({ ...baseEvent, title: 'Reunião — 日本語 🎉' }, FIXED_NOW);
    expect(out.replace(/\r\n /g, '')).toContain('SUMMARY:Reunião — 日本語 🎉');
  });
});

describe('buildIcsFilename', () => {
  it('slugifies the title', () => {
    expect(buildIcsFilename(baseEvent)).toBe('immih-community-meeting.ics');
  });

  it('strips accents and punctuation', () => {
    expect(buildIcsFilename({ ...baseEvent, title: 'Reunião: São Paulo!' }))
      .toBe('reuniao-sao-paulo.ics');
  });

  it('falls back when nothing usable remains', () => {
    expect(buildIcsFilename({ ...baseEvent, title: '日本語' })).toBe('event.ics');
  });
});

describe('toCalendarEvent', () => {
  const row = {
    id: 'evt-1',
    title: 'Jantar da Comunidade',
    description: 'Vamos jantar juntos.',
    city: 'Porto',
    venue_name: 'Casa da Musica',
    address: 'Av. da Boavista',
    event_date: '2026-09-05',
    start_time: '18:00:00',
    end_time: '20:00:00',
    countries: { name: 'Portugal' },
    organizer: { full_name: 'Ana Silva' },
  };

  it('normalizes a full row', () => {
    const event = toCalendarEvent(row, { origin: 'https://immitrip.com' });
    expect(event.title).toBe('Jantar da Comunidade');
    expect(event.location).toBe('Casa da Musica, Av. da Boavista, Porto, Portugal');
    expect(event.url).toBe('https://immitrip.com/eventos/evt-1');
    expect(event.organizer).toBe('Ana Silva');
    expect(event.start).toMatchObject({ year: 2026, month: 9, day: 5, hour: 18, minute: 0 });
    expect(event.end).toMatchObject({ hour: 20, minute: 0 });
  });

  it('carries no field beyond the allowed set', () => {
    const event = toCalendarEvent(
      { ...row, qr_code: 'secret', participant_count: 12 } as never,
      { origin: 'https://immitrip.com' },
    );
    expect(Object.keys(event).sort()).toEqual(
      ['description', 'end', 'id', 'location', 'organizer', 'start', 'title', 'url'],
    );
    expect(JSON.stringify(event)).not.toContain('secret');
  });

  it('throws when the date is unusable', () => {
    expect(() => toCalendarEvent({ ...row, event_date: 'tomorrow' })).toThrow(CalendarError);
  });

  it('throws when the title is missing', () => {
    expect(() => toCalendarEvent({ ...row, title: '   ' })).toThrow(CalendarError);
  });

  it('treats a row with no start time as all-day', () => {
    const event = toCalendarEvent({ ...row, start_time: null, end_time: null });
    expect(event.start.allDay).toBe(true);
  });

  // events.timezone landed in 20260822100000. Rows created before it still have
  // no zone, so both paths have to keep working side by side.
  it('carries a recorded timezone through to both generators', () => {
    const event = toCalendarEvent({ ...row, timezone: 'Africa/Luanda' });
    expect(event.start.timezone).toBe('Africa/Luanda');
    expect(event.end?.timezone).toBe('Africa/Luanda');

    expect(buildIcs(event, new Date('2026-08-01T10:30:00Z')))
      .toContain('DTSTART;TZID=Africa/Luanda:20260905T180000');
    expect(new URL(buildGoogleCalendarUrl(event)).searchParams.get('ctz'))
      .toBe('Africa/Luanda');
  });

  it('stays floating for a row with no timezone', () => {
    const event = toCalendarEvent(row);
    expect(event.start.timezone).toBeNull();
    expect(buildIcs(event, new Date('2026-08-01T10:30:00Z')))
      .toContain('DTSTART:20260905T180000');
    expect(new URL(buildGoogleCalendarUrl(event)).searchParams.get('ctz')).toBeNull();
  });
});

describe('toBookingCalendarEvent', () => {
  const bookingRow = {
    id: 'bk-1',
    booking_date: '2026-09-10',
    booking_time: '15:00:00',
    service: { title: 'Consulta de Vistos' },
    business: { id: 'biz-1', business_name: 'IMMIH Legal', address: 'Rua A, 12, Lisboa' },
  };

  it('normalizes a confirmed booking into a calendar event', () => {
    const event = toBookingCalendarEvent(bookingRow, { origin: 'https://immitrip.com' });
    expect(event.title).toBe('Consulta de Vistos — IMMIH Legal');
    expect(event.location).toBe('Rua A, 12, Lisboa');
    expect(event.url).toBe('https://immitrip.com/specialists/biz-1');
    expect(event.organizer).toBe('IMMIH Legal');
    expect(event.start).toMatchObject({ year: 2026, month: 9, day: 10, hour: 15, minute: 0 });
    expect(event.end).toBeNull();
  });

  it('falls back to whichever of service/business name is present', () => {
    expect(toBookingCalendarEvent({ ...bookingRow, business: null }).title).toBe('Consulta de Vistos');
    expect(toBookingCalendarEvent({ ...bookingRow, service: null }).title).toBe('IMMIH Legal');
  });

  it('carries no field beyond the allowed set — no owner id, no payment data', () => {
    const event = toBookingCalendarEvent({
      ...bookingRow,
      // @ts-expect-error deliberately passing fields the type does not declare
      status: 'approved',
      user_id: 'user-secret',
    });
    expect(Object.keys(event).sort()).toEqual(
      ['description', 'end', 'id', 'location', 'organizer', 'start', 'title', 'url'],
    );
    expect(JSON.stringify(event)).not.toContain('user-secret');
  });

  it('omits the URL when the business has no id', () => {
    expect(toBookingCalendarEvent({ ...bookingRow, business: { business_name: 'IMMIH Legal' } }).url).toBeNull();
  });

  it('throws when neither a service nor a business name is available', () => {
    expect(() => toBookingCalendarEvent({ ...bookingRow, service: null, business: null }))
      .toThrow(CalendarError);
  });

  it('throws when the booking date is unusable', () => {
    expect(() => toBookingCalendarEvent({ ...bookingRow, booking_date: 'soon' })).toThrow(CalendarError);
  });

  it('produces a floating time, matching the wall-clock-only bookings schema', () => {
    const url = new URL(buildGoogleCalendarUrl(toBookingCalendarEvent(bookingRow)));
    expect(url.searchParams.get('ctz')).toBeNull();
    expect(url.searchParams.get('dates')).toBe('20260910T150000/20260910T170000');
  });
});
