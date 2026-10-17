/**
 * Normalized calendar event — the only shape the provider generators accept.
 *
 * Nothing provider-specific lives here, and nothing private does either: this
 * type deliberately has no room for participant lists, QR codes, attendance
 * state, contribution amounts, organizer contact details or database ids
 * beyond the public event id already present in the event's own URL. Anything
 * exported to a third-party calendar has to pass through this shape first,
 * which is what stops a future field from leaking by accident.
 */
export interface CalendarEvent {
  /** Stable public identifier for the event — used to derive a deterministic UID. */
  id: string;
  title: string;
  /** Plain text. Never HTML: both target formats are text-only. */
  description?: string | null;
  /** Human-readable place, e.g. "Hotel Trópico, Luanda, Angola". */
  location?: string | null;
  /** Canonical link back to the event on IMMIH. */
  url?: string | null;
  /** Organizer's display name. No email or phone — see the note above. */
  organizer?: string | null;
  start: CalendarDateTime;
  /** Omitted when the event has no end time; generators then apply a default. */
  end?: CalendarDateTime | null;
}

/**
 * A wall-clock date/time, optionally anchored to an IANA timezone.
 *
 * IMMIH stores `events.event_date` as `date` and `start_time`/`end_time` as
 * `time without time zone`, and there is no timezone column anywhere in the
 * schema (verified against the live database). What the organizer entered is
 * therefore a wall-clock time at the venue, with no recorded offset.
 *
 * So `timezone` is optional on purpose:
 *   - absent  -> the value is exported as FLOATING time, which is exactly what
 *                RFC 5545 defines for "local time with no zone". It makes no
 *                claim about a UTC instant, so it cannot state a wrong one.
 *   - present -> the value is anchored with TZID / Google's `ctz`.
 *
 * The field exists now so that adding an `events.timezone` column later needs
 * no change here at all — only the normalizer would start populating it.
 */
export interface CalendarDateTime {
  /** Calendar year, e.g. 2026. */
  year: number;
  /** 1-12. */
  month: number;
  /** 1-31. */
  day: number;
  /** 0-23. Absent for an all-day event. */
  hour?: number;
  /** 0-59. Absent for an all-day event. */
  minute?: number;
  /** IANA name, e.g. "Europe/Lisbon". Absent means floating time. */
  timezone?: string | null;
  /** True for a date-only (all-day) entry. */
  allDay?: boolean;
  /**
   * True when the fields are the UTC clock of a real instant, which is what a booking is: the
   * database stores its start and end as instants. Written with the Z suffix, so every calendar
   * shows the same moment whatever zone it is opened in, and no zone is needed.
   */
  utc?: true;
}

export type CalendarProvider = 'google' | 'apple';

/** Raised when an event cannot be turned into a valid calendar entry. */
export class CalendarError extends Error {
  readonly reason: 'invalid_date' | 'missing_data';

  constructor(reason: 'invalid_date' | 'missing_data', message: string) {
    super(message);
    this.name = 'CalendarError';
    this.reason = reason;
  }
}
