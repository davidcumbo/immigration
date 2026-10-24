/**
 * The one owner of zone logic for bookings (A62). An instant travels as an ISO string and is shown
 * in a zone chosen here. Every Intl call that takes a stored zone is guarded: a zone the runtime
 * does not know is read, and labelled, as UTC, so no formatter throws and no clock is shown under a
 * name it does not belong to (A23). Pure: no React, no I/O.
 */

/** Who reads a booking (the same two roles as BookingViewerRole in bookings.ts). Kept here so the Worker can use this file without the browser's whole booking module. */
type BookingViewerRole = 'customer' | 'specialist';

const UTC = 'UTC';
const MINUTE_MS = 60_000;

/**
 * The name rule of public.time_zone_names (A23): UTC, or a region/city name. The posix/ names, Factory
 * and the legacy aliases are refused by the server, so the picker never offers them and the schedule
 * editor (lib/availability.ts) checks a zone against the same rule.
 */
export const TIME_ZONE_NAME = /^(Africa|America|Antarctica|Arctic|Asia|Atlantic|Australia|Europe|Indian|Pacific|Etc)\/[A-Za-z0-9_+-]+(\/[A-Za-z0-9_+-]+)?$/;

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

/** Whether the runtime knows the zone. An older browser can lack a zone the server accepts. */
function knowsZone(timeZone: string): boolean {
  try {
    wallFormatter(timeZone);
    return true;
  } catch {
    return false;
  }
}

/** The zone an instant is actually read in: the zone itself, or UTC when the runtime does not know it. */
function readableZone(timeZone: string): string {
  return knowsZone(timeZone) ? timeZone : UTC;
}

/** The wall clock an instant reads in a zone. An unknown zone reads as UTC; no caller takes that as a fact about the zone. */
function wallClock(ms: number, timeZone: string): WallClock {
  const parts = wallFormatter(readableZone(timeZone)).formatToParts(ms);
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
export function localMidnightIso(day: string, timeZone: string): string {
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
 * One Intl formatter for a stored zone. The zone is the one the clock is really read in (UTC for a
 * zone the runtime does not know), and an unknown locale falls back to the runtime's own.
 */
function formatterIn(timeZone: string, locale: string, options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat | null {
  for (const attemptLocale of [locale, undefined]) {
    try {
      return new Intl.DateTimeFormat(attemptLocale, { ...options, timeZone: readableZone(timeZone) });
    } catch {
      // The next attempt.
    }
  }
  return null;
}

function formatIn(instant: number, timeZone: string, locale: string, options: Intl.DateTimeFormatOptions): string {
  return formatterIn(timeZone, locale, options)?.format(instant) ?? new Date(instant).toISOString();
}

/**
 * The short name a zone has at an instant ("WEST", "GMT+1"). A zone the runtime does not know is
 * labelled UTC, because UTC is the clock formatIn printed for it.
 */
function zoneLabel(instant: number, timeZone: string, locale: string): string {
  const part = formatterIn(timeZone, locale, { timeZoneName: 'short' })
    ?.formatToParts(instant)
    .find((candidate) => candidate.type === 'timeZoneName');
  return part?.value ?? readableZone(timeZone);
}

/**
 * A translated sentence with its {name} placeholders filled, so each language keeps its own word
 * order. Each value goes in through a function: a value holding "$&" or "$'" is written as it is,
 * never expanded the way a replacement string would be. A placeholder with no value stays as written.
 */
export function fillCopy(template: string, values: Readonly<Record<string, string>>): string {
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => (Object.prototype.hasOwnProperty.call(values, name) ? values[name] : whole));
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
 * when it differs at that instant, and always when either zone is unknown to the runtime: its offset
 * cannot be known, so agreement cannot be assumed. A booking whose zone was never set reads as the wall clock it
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
  if (!other) return primary;
  if (knowsZone(home) && knowsZone(other) && offsetMinutesAt(start, home) === offsetMinutesAt(start, other)) return primary;
  const label = t(role === 'customer' ? 'bookingWhenSpecialist' : 'bookingWhenCustomer');
  return `${primary} (${label} ${clockIn(start, other, locale)} ${zoneLabel(start, other, locale)})`;
}
