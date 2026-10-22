import { CalendarError, type CalendarDateTime } from './types';

// Date/time helpers shared by the provider generators.
//
// These work on the calendar fields directly rather than going through `Date`,
// because a JS Date is always an instant in some zone and the values here are
// deliberately zone-less (see CalendarDateTime). Round-tripping a wall-clock
// time through `new Date(...)` is what silently shifts an 18:00 event to 17:00
// for a viewer one zone over, so it is avoided on purpose.

const pad2 = (value: number): string => String(value).padStart(2, '0');

/** `YYYYMMDD` — the iCalendar DATE form, also what Google's `dates` param takes. */
export function formatDate(dt: CalendarDateTime): string {
  return `${String(dt.year).padStart(4, '0')}${pad2(dt.month)}${pad2(dt.day)}`;
}

/**
 * `YYYYMMDDTHHMMSS` — iCalendar DATE-TIME, no trailing Z (floating or TZID-anchored). A UTC instant
 * (`utc`) is `YYYYMMDDTHHMMSSZ`, the form both calendar formats read as the same moment everywhere.
 */
export function formatDateTime(dt: CalendarDateTime): string {
  return `${formatDate(dt)}T${pad2(dt.hour ?? 0)}${pad2(dt.minute ?? 0)}00${dt.utc ? 'Z' : ''}`;
}

/**
 * A real instant (an ISO-8601 string with its offset) as its UTC clock, flagged so it is written with
 * the Z suffix. Null for anything that is not an instant: a malformed row never becomes a wrong entry.
 */
export function utcDateTimeOf(iso: string): CalendarDateTime | null {
  const at = new Date(iso);
  if (!Number.isFinite(at.getTime())) return null;
  return {
    year: at.getUTCFullYear(),
    month: at.getUTCMonth() + 1,
    day: at.getUTCDate(),
    hour: at.getUTCHours(),
    minute: at.getUTCMinutes(),
    allDay: false,
    utc: true,
  };
}

/** `YYYYMMDDTHHMMSSZ` — a real UTC instant. Only used for DTSTAMP. */
export function formatUtcStamp(date: Date): string {
  return (
    `${String(date.getUTCFullYear()).padStart(4, '0')}` +
    `${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}T` +
    `${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

function daysInMonth(year: number, month: number): number {
  if (month === 2 && isLeapYear(year)) return 29;
  return DAYS_IN_MONTH[month - 1];
}

/**
 * Validates a CalendarDateTime, throwing rather than letting a malformed value
 * reach a calendar file. Checked field-by-field so an impossible date like
 * 2026-02-30 is rejected instead of being rolled over into March, which is what
 * `new Date(2026, 1, 30)` would quietly do.
 */
export function assertValid(dt: CalendarDateTime, label: string): void {
  const ints = [dt.year, dt.month, dt.day];
  if (dt.hour !== undefined) ints.push(dt.hour);
  if (dt.minute !== undefined) ints.push(dt.minute);
  if (ints.some((n) => !Number.isInteger(n))) {
    throw new CalendarError('invalid_date', `${label}: non-integer date component`);
  }
  if (dt.year < 1970 || dt.year > 9999) {
    throw new CalendarError('invalid_date', `${label}: year out of range`);
  }
  if (dt.month < 1 || dt.month > 12) {
    throw new CalendarError('invalid_date', `${label}: month out of range`);
  }
  if (dt.day < 1 || dt.day > daysInMonth(dt.year, dt.month)) {
    throw new CalendarError('invalid_date', `${label}: day out of range`);
  }
  if (dt.hour !== undefined && (dt.hour < 0 || dt.hour > 23)) {
    throw new CalendarError('invalid_date', `${label}: hour out of range`);
  }
  if (dt.minute !== undefined && (dt.minute < 0 || dt.minute > 59)) {
    throw new CalendarError('invalid_date', `${label}: minute out of range`);
  }
}

/** Minutes since midnight, for ordering two wall-clock times on the same scale. */
function minutesOfDay(dt: CalendarDateTime): number {
  return (dt.hour ?? 0) * 60 + (dt.minute ?? 0);
}

/** Days since epoch for a wall-clock date. Uses UTC purely as a stable counter. */
function dayNumber(dt: CalendarDateTime): number {
  return Math.floor(Date.UTC(dt.year, dt.month - 1, dt.day) / 86_400_000);
}

/** True when `end` is strictly after `start` on the wall clock. */
export function isAfter(start: CalendarDateTime, end: CalendarDateTime): boolean {
  const dayDiff = dayNumber(end) - dayNumber(start);
  if (dayDiff !== 0) return dayDiff > 0;
  return minutesOfDay(end) > minutesOfDay(start);
}

/**
 * Adds whole minutes to a wall-clock time, rolling the date over as needed.
 *
 * Arithmetic is done on the wall clock, NOT on a UTC instant, so a duration
 * that crosses a daylight-saving boundary keeps the intended clock offset
 * (an event ending "2 hours after 18:00" ends at 20:00 on the clock either
 * way). This is the correct reading for a fixed-venue event and matches how
 * both target formats interpret a TZID-anchored or floating time.
 */
export function addMinutes(dt: CalendarDateTime, minutes: number): CalendarDateTime {
  const total = minutesOfDay(dt) + minutes;
  const dayShift = Math.floor(total / 1440);
  const rem = ((total % 1440) + 1440) % 1440;

  let { year, month, day } = dt;
  let remainingDays = dayShift;

  while (remainingDays > 0) {
    const max = daysInMonth(year, month);
    if (day < max) {
      day += 1;
    } else {
      day = 1;
      month += 1;
      if (month > 12) { month = 1; year += 1; }
    }
    remainingDays -= 1;
  }
  while (remainingDays < 0) {
    if (day > 1) {
      day -= 1;
    } else {
      month -= 1;
      if (month < 1) { month = 12; year -= 1; }
      day = daysInMonth(year, month);
    }
    remainingDays += 1;
  }

  return {
    ...dt,
    year,
    month,
    day,
    hour: Math.floor(rem / 60),
    minute: rem % 60,
  };
}

/**
 * Parses a Postgres `date` (`YYYY-MM-DD`) and optional `time` (`HH:MM[:SS]`).
 * Returns null for anything that is not exactly those shapes — callers decide
 * whether that is fatal, so a malformed row can never become a wrong entry.
 */
export function parseDateAndTime(
  dateValue: string | null | undefined,
  timeValue?: string | null,
  timezone?: string | null,
): CalendarDateTime | null {
  if (typeof dateValue !== 'string') return null;
  const dateMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateValue.trim());
  if (!dateMatch) return null;

  const base: CalendarDateTime = {
    year: Number(dateMatch[1]),
    month: Number(dateMatch[2]),
    day: Number(dateMatch[3]),
    timezone: timezone ?? null,
  };

  if (timeValue == null || timeValue === '') {
    return { ...base, allDay: true };
  }
  const timeMatch = /^(\d{2}):(\d{2})(?::\d{2})?$/.exec(String(timeValue).trim());
  if (!timeMatch) return null;

  return {
    ...base,
    hour: Number(timeMatch[1]),
    minute: Number(timeMatch[2]),
    allDay: false,
  };
}
