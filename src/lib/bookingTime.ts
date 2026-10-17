/**
 * The one owner of zone logic for bookings (A62). An instant travels as an ISO string and is shown
 * in a zone chosen here. Every Intl call that takes a stored zone is guarded: a zone the runtime
 * does not know formats the same clock in UTC and shows the raw zone name, so no formatter throws
 * (A23). Pure: no React, no I/O.
 */
import type { BookingViewerRole } from './bookings';

const UTC = 'UTC';
const MINUTE_MS = 60_000;

/**
 * Mirrors public.is_supported_time_zone (A23): UTC, or a region/city name. The posix/ names, Factory
 * and the legacy aliases are refused by the server, so the picker never offers them.
 */
const TIME_ZONE_NAME = /^(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+)?$/;

/** The device's zone. UTC when the runtime cannot say; the server then stores no customer zone, which is not an error. */
export function viewerTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || UTC;
  } catch {
    return UTC;
  }
}

/** The zones the picker offers: the browser's list, filtered by the server's name rule, so no offered name is refused. */
export function supportedTimeZones(): string[] {
  let names: string[] = [];
  try {
    if (typeof Intl.supportedValuesOf === 'function') names = Intl.supportedValuesOf('timeZone');
  } catch {
    names = [];
  }
  const zones = names.filter((name) => name === UTC || TIME_ZONE_NAME.test(name));
  return zones.includes(UTC) ? zones : [UTC, ...zones];
}

// ── Wall clocks ─────────────────────────────────────────────────────────────────────────────

interface WallClock {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
}

const wallFormatters = new Map<string, Intl.DateTimeFormat>();

/** The date parts of an instant in a zone. Built once per zone: a week of slots reads the same zones again and again. */
function wallFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = wallFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
    wallFormatters.set(timeZone, formatter);
  }
  return formatter;
}

/** The wall clock an instant reads in a zone. An unknown zone reads as UTC; no caller takes that as a fact about the zone. */
function wallClock(ms: number, timeZone: string): WallClock {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = wallFormatter(timeZone);
  } catch {
    formatter = wallFormatter(UTC);
  }
  const parts = formatter.formatToParts(ms);
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value);
  return {
    year: value('year'),
    month: value('month'),
    day: value('day'),
    hour: value('hour') % 24,
    minute: value('minute'),
    second: value('second'),
  };
}

/** The zone's offset from UTC at that instant, in minutes. Compared as offsets, never as zone names: Africa/Lagos and Africa/Luanda agree. */
function offsetMinutesAt(ms: number, timeZone: string): number {
  const wall = wallClock(ms, timeZone);
  const asUtc = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
  return Math.round((asUtc - Math.floor(ms / 1000) * 1000) / MINUTE_MS);
}

/** Whether two zones have the same clock at that instant, which is the only comparison that matters to a reader. */
export function sameOffsetAt(iso: string, tzA: string, tzB: string): boolean {
  const ms = Date.parse(iso);
  return offsetMinutesAt(ms, tzA) === offsetMinutesAt(ms, tzB);
}

// ── Calendar days ───────────────────────────────────────────────────────────────────────────

function isoDay(year: number, month: number, day: number): string {
  return new Date(Date.UTC(year, month - 1, day)).toISOString().slice(0, 10);
}

/** The calendar day ('YYYY-MM-DD') an instant falls on in a zone. */
export function localDayOf(instant: number | string | Date, timeZone: string): string {
  const wall = wallClock(new Date(instant).getTime(), timeZone);
  return isoDay(wall.year, wall.month, wall.day);
}

/** The calendar day `count` days after `day`. Days are counted, never milliseconds, so a DST change cannot move them. */
export function addLocalDays(day: string, count: number): string {
  const [year, month, dayOfMonth] = day.split('-').map(Number);
  return isoDay(year, month, dayOfMonth + count);
}

/**
 * Slots or bookings grouped by their local day. Days ascend, and the items keep the order they came
 * in, so a list the server already sorted stays sorted within each day.
 */
export function groupByLocalDay<T>(
  items: readonly T[],
  timeZone: string,
  at: (item: T) => string,
): Array<{ day: string; items: T[] }> {
  const groups = new Map<string, T[]>();
  for (const item of items) {
    const day = localDayOf(at(item), timeZone);
    const group = groups.get(day);
    if (group) group.push(item);
    else groups.set(day, [item]);
  }
  return [...groups]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([day, group]) => ({ day, items: group }));
}

/** The instant at which a zone's local midnight falls on a calendar day. */
function localMidnightIso(day: string, timeZone: string): string {
  const naive = Date.parse(`${day}T00:00:00Z`);
  // Settled twice: the offset at the naive reading can differ from the offset at the instant it names
  // when a DST change falls inside the day.
  const first = naive - offsetMinutesAt(naive, timeZone) * MINUTE_MS;
  return new Date(naive - offsetMinutesAt(first, timeZone) * MINUTE_MS).toISOString();
}

/**
 * The local week that holds the anchor: Monday 00:00 up to the next Monday 00:00 in the zone, as
 * instants. A DST week is at most 169 hours, inside the slots route's 8-day limit.
 */
export function weekRange(anchor: number | string | Date, timeZone: string): { fromIso: string; toIso: string } {
  const day = localDayOf(anchor, timeZone);
  const [year, month, dayOfMonth] = day.split('-').map(Number);
  const sundayFirst = new Date(Date.UTC(year, month - 1, dayOfMonth)).getUTCDay();
  const monday = addLocalDays(day, -((sundayFirst + 6) % 7));
  return {
    fromIso: localMidnightIso(monday, timeZone),
    toIso: localMidnightIso(addLocalDays(monday, 7), timeZone),
  };
}

/** The instant `minutes` after `iso`: a session ends this long after it starts, counted as elapsed time. */
export function addMinutesToInstant(iso: string, minutes: number): string {
  return new Date(Date.parse(iso) + minutes * MINUTE_MS).toISOString();
}

/** The seven calendar days of the local week that starts at `fromIso`, Monday first. */
export function weekDays(fromIso: string, timeZone: string): string[] {
  const first = localDayOf(fromIso, timeZone);
  return Array.from({ length: 7 }, (_, index) => addLocalDays(first, index));
}

/** The local week `weeks` away from the one that starts at `fromIso`. */
export function shiftWeek(fromIso: string, timeZone: string, weeks: number): { fromIso: string; toIso: string } {
  return weekRange(localMidnightIso(addLocalDays(localDayOf(fromIso, timeZone), weeks * 7), timeZone), timeZone);
}

// ── Words and clocks ────────────────────────────────────────────────────────────────────────

/**
 * One Intl call for a stored zone. An unknown zone formats the same clock in UTC, and an unknown
 * locale formats with the runtime's own: the attempts run from the most to the least specific.
 */
function formatIn(instant: number, timeZone: string, locale: string, options: Intl.DateTimeFormatOptions): string {
  const attempts: Array<[string | undefined, string]> = [[locale, timeZone], [locale, UTC], [undefined, UTC]];
  for (const [attemptLocale, attemptZone] of attempts) {
    try {
      return new Intl.DateTimeFormat(attemptLocale, { ...options, timeZone: attemptZone }).format(instant);
    } catch {
      // The next attempt.
    }
  }
  return new Date(instant).toISOString();
}

/** The short name a zone has at an instant ("WEST", "GMT+1"); the raw zone name when the runtime does not know the zone. */
function zoneLabel(instant: number, timeZone: string, locale: string): string {
  try {
    const part = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'short' })
      .formatToParts(instant)
      .find((candidate) => candidate.type === 'timeZoneName');
    return part?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}

const CLOCK_OPTIONS: Intl.DateTimeFormatOptions = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
const DAY_OPTIONS: Intl.DateTimeFormatOptions = { weekday: 'long', day: 'numeric', month: 'long' };

function clockIn(instant: number, timeZone: string, locale: string): string {
  return formatIn(instant, timeZone, locale, CLOCK_OPTIONS);
}

/** The local HH:MM of an instant in a zone. */
export function formatSlotTime(iso: string, tz: string, locale: string): string {
  return clockIn(Date.parse(iso), tz, locale);
}

/**
 * A calendar day ('YYYY-MM-DD') in words. It is formatted at noon UTC, so no reader's zone can move
 * it to a neighbouring day.
 */
export function formatLocalDay(day: string, locale: string, options: Intl.DateTimeFormatOptions): string {
  const [year, month, dayOfMonth] = day.split('-').map(Number);
  return formatIn(Date.UTC(year, month - 1, dayOfMonth, 12), UTC, locale, options);
}

/** The part of a booking that decides its time: the instants, the business zone and, when the zone was never set, the placeholder flag (A18). */
export interface BookingWhen {
  startsAt: string;
  endsAt: string;
  timeZone: string;
  customerTimeZone?: string | null;
  zoneAssumed?: boolean;
}

/**
 * A booking's time as one line: "terça-feira, 21 de outubro, 09:30–10:30 WEST". The customer reads it
 * in their own zone and the specialist in the business's. The other party's clock is added in brackets
 * only when it differs at that instant. A booking whose zone was never set reads as the wall clock it
 * was agreed for, with no zone, and says it still has to be confirmed (A18).
 */
export function formatBookingWhen(
  item: BookingWhen,
  role: BookingViewerRole,
  viewerTz: string,
  locale: string,
  t: (key: string) => string,
): string {
  const start = Date.parse(item.startsAt);
  const end = Date.parse(item.endsAt);
  if (item.zoneAssumed) {
    const range = `${clockIn(start, UTC, locale)}–${clockIn(end, UTC, locale)}`;
    return `${formatIn(start, UTC, locale, DAY_OPTIONS)}, ${range} · ${t('bookingTimeToConfirm')}`;
  }
  const home = role === 'customer' ? viewerTz : item.timeZone;
  const primary = `${formatIn(start, home, locale, DAY_OPTIONS)}, ${clockIn(start, home, locale)}–${clockIn(end, home, locale)} ${zoneLabel(start, home, locale)}`;
  const other = role === 'customer' ? item.timeZone : item.customerTimeZone;
  if (!other || offsetMinutesAt(start, home) === offsetMinutesAt(start, other)) return primary;
  const label = t(role === 'customer' ? 'bookingWhenSpecialist' : 'bookingWhenCustomer');
  return `${primary} (${label} ${clockIn(start, other, locale)} ${zoneLabel(start, other, locale)})`;
}
