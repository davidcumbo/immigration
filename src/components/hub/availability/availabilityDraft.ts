import {
  MAX_INTERVALS_PER_DAY, validateTimeOff, validateTimeZone, validateWeeklyRules,
  type Availability, type AvailabilityInput, type BookingRules, type Weekday, type WeeklyRule,
} from '../../../lib/availability';

// The Horário editor's draft: the schedule as the specialist edits it, before it is saved. The
// draft already has the server's shape, so saving sends it unchanged, and every edit below returns
// a new value — the saved schedule the draft is compared with is never touched.

type TimeOffEntry = AvailabilityInput['timeOff'][number];

const MINUTES_PER_DAY = 1440;
/** A day opened for the first time takes 09:00–18:00; a new interval after the last one is an hour. */
const DEFAULT_START = 9 * 60;
const DEFAULT_END = 18 * 60;
const NEW_INTERVAL_MINUTES = 60;

/** The draft of a saved schedule. A business with no zone yet starts from the viewer's zone. */
export function draftFromAvailability(saved: Availability, fallbackTimeZone: string): AvailabilityInput {
  return {
    timeZone: saved.timeZone ?? fallbackTimeZone,
    settings: saved.settings,
    rules: saved.rules,
    timeOff: saved.timeOff.map(({ startsOn, endsOn, note }) => ({ startsOn, endsOn, note })),
  };
}

// ── Weekly hours ───────────────────────────────────────────────────────────────────────────

const byStart = (a: WeeklyRule, b: WeeklyRule) => a.startMinute - b.startMinute || a.endMinute - b.endMinute;

/** One day's intervals in the order the editor shows them. */
export function dayIntervals(rules: readonly WeeklyRule[], day: Weekday): WeeklyRule[] {
  return rules.filter((rule) => rule.weekday === day).sort(byStart);
}

/** The rules with one day's intervals replaced. */
function withDay(rules: readonly WeeklyRule[], day: Weekday, intervals: readonly WeeklyRule[]): WeeklyRule[] {
  return [...rules.filter((rule) => rule.weekday !== day), ...intervals];
}

/** A day is open while it has intervals: closing it removes them all, opening it adds the default one. */
export function setDayOpen(rules: readonly WeeklyRule[], day: Weekday, open: boolean): WeeklyRule[] {
  if (!open) return withDay(rules, day, []);
  if (dayIntervals(rules, day).length > 0) return [...rules];
  return withDay(rules, day, [{ weekday: day, startMinute: DEFAULT_START, endMinute: DEFAULT_END }]);
}

/**
 * A new interval after the day's last one, an hour long and never past midnight. Null when the
 * day is full (12 intervals) or has no room left: the editor disables its add button then.
 */
export function addInterval(rules: readonly WeeklyRule[], day: Weekday): WeeklyRule[] | null {
  const intervals = dayIntervals(rules, day);
  if (intervals.length >= MAX_INTERVALS_PER_DAY) return null;
  const start = intervals.length === 0 ? DEFAULT_START : intervals[intervals.length - 1].endMinute;
  if (start >= MINUTES_PER_DAY) return null;
  const end = Math.min(start + NEW_INTERVAL_MINUTES, MINUTES_PER_DAY);
  return withDay(rules, day, [...intervals, { weekday: day, startMinute: start, endMinute: end }]);
}

/** One interval's start or end changed; `index` is its place in the day's order. */
export function changeInterval(
  rules: readonly WeeklyRule[],
  day: Weekday,
  index: number,
  change: Partial<Pick<WeeklyRule, 'startMinute' | 'endMinute'>>,
): WeeklyRule[] {
  const intervals = dayIntervals(rules, day).map((rule, position) => (position === index ? { ...rule, ...change } : rule));
  return withDay(rules, day, intervals);
}

export function removeInterval(rules: readonly WeeklyRule[], day: Weekday, index: number): WeeklyRule[] {
  return withDay(rules, day, dayIntervals(rules, day).filter((_, position) => position !== index));
}

// ── Days off ───────────────────────────────────────────────────────────────────────────────

export function addTimeOff(timeOff: readonly TimeOffEntry[], entry: TimeOffEntry): TimeOffEntry[] {
  return [...timeOff, entry].sort((a, b) => a.startsOn.localeCompare(b.startsOn) || a.endsOn.localeCompare(b.endsOn));
}

export function removeTimeOff(timeOff: readonly TimeOffEntry[], index: number): TimeOffEntry[] {
  return timeOff.filter((_, position) => position !== index);
}

// ── Booking rules ──────────────────────────────────────────────────────────────────────────

/** Notice presets in minutes (min_notice_minutes). A saved value that is none of them joins the list. */
export const NOTICE_PRESETS: readonly number[] = [0, 60, 120, 240, 480, 720, 1440, 2880, 10080];
/** The gap kept after each session, in minutes (buffer_minutes, a multiple of 5). */
export const BUFFER_PRESETS: readonly number[] = [0, 5, 10, 15, 30, 45, 60, 90, 120];
export const SLOT_STEP_OPTIONS: readonly BookingRules['slotStepMinutes'][] = [15, 30, 60];

/** The presets, plus the current value when the schedule was set with one of them missing. */
export function optionsIncluding(presets: readonly number[], current: number): number[] {
  return presets.includes(current) ? [...presets] : [...presets, current].sort((a, b) => a - b);
}

/**
 * The zones the picker offers: the browser's list, plus the zone the editor opened on when the browser
 * does not list it (Chrome lists Asia/Calcutta, not the Asia/Kolkata the server may hold).
 */
export function zonesIncluding(zones: readonly string[], opened: string): string[] {
  return zones.includes(opened) ? [...zones] : [...zones, opened].sort();
}

// ── Validation ─────────────────────────────────────────────────────────────────────────────

export interface AvailabilityDraftErrors {
  /** i18n key, or null when the zone has a shape the server accepts and this browser can use. */
  timeZone: string | null;
  /** i18n key for "Marcar até N dias" outside 1..365; the other settings come from fixed options. */
  maxAdvanceDays: string | null;
  rules: ReturnType<typeof validateWeeklyRules>;
  /** One i18n key per day-off range, null when the range is valid. */
  timeOff: Array<string | null>;
}

/**
 * The editor's mirror of availability_save's checks. `today` is the business's local date, an input
 * so the rules stay pure.
 */
export function validateAvailabilityDraft(draft: AvailabilityInput, today: string): AvailabilityDraftErrors {
  const { maxAdvanceDays } = draft.settings;
  return {
    timeZone: validateTimeZone(draft.timeZone),
    maxAdvanceDays: Number.isInteger(maxAdvanceDays) && maxAdvanceDays >= 1 && maxAdvanceDays <= 365 ? null : 'availabilityErrorMaxAdvance',
    rules: validateWeeklyRules(draft.rules),
    timeOff: draft.timeOff.map((range) => validateTimeOff(range, today)),
  };
}

/** The page's topics, one tab each, in the order the page shows them: the weekly hours (with the zone they are read in), the days off, the booking rules. */
export const AVAILABILITY_TOPICS = ['weekly', 'daysOff', 'rules'] as const;
export type AvailabilityTopic = (typeof AVAILABILITY_TOPICS)[number];

/** How many things are wrong in each topic, so a tab that is not showing can still say it needs a fix. */
export function topicErrorCounts(errors: AvailabilityDraftErrors): Record<AvailabilityTopic, number> {
  return {
    weekly: (errors.timeZone === null ? 0 : 1) + Object.keys(errors.rules.byDay).length + (errors.rules.total === null ? 0 : 1),
    daysOff: errors.timeOff.filter((error) => error !== null).length,
    rules: errors.maxAdvanceDays === null ? 0 : 1,
  };
}

/** The first topic, in page order, that has something wrong; null when the draft is valid. */
export function firstTopicWithError(errors: AvailabilityDraftErrors): AvailabilityTopic | null {
  const counts = topicErrorCounts(errors);
  return AVAILABILITY_TOPICS.find((topic) => counts[topic] > 0) ?? null;
}

// ── Local calendar ─────────────────────────────────────────────────────────────────────────

/** Today's date in a zone as 'YYYY-MM-DD' — the business's calendar, not the viewer's. Falls back to UTC for a zone Intl refuses. */
export function localDateIn(timeZone: string, now: Date): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  } catch {
    return new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  }
}
