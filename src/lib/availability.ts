import { supabase } from './supabase';
import { rpcRefusal } from './rpcFallback';
import { sharedSchedulingErrorKey } from './serviceCatalog';

// A specialist's ONE weekly schedule (owner decision 3): the business time zone, the booking
// rules, the weekly hours and the days off. Every service books inside it with its own session
// length. Read with availability_get and saved whole with availability_save — the owner-only
// RPCs; the browser has no access to the tables behind them.

export type Weekday = 1 | 2 | 3 | 4 | 5 | 6 | 7;
/** Minutes from local midnight, both multiples of 15; endMinute may be 1440 (24:00). */
export interface WeeklyRule { weekday: Weekday; startMinute: number; endMinute: number }
/** Whole days in the business's own calendar ('YYYY-MM-DD'); id is null until saved. */
export interface TimeOff { id: string | null; startsOn: string; endsOn: string; note: string | null }
export interface BookingRules { minNoticeMinutes: number; maxAdvanceDays: number; bufferMinutes: number; slotStepMinutes: 15 | 30 | 60 }
export interface Availability { timeZone: string | null; ready: boolean; settings: BookingRules; rules: WeeklyRule[]; timeOff: TimeOff[] }
export interface AvailabilityInput { timeZone: string; settings: BookingRules; rules: WeeklyRule[]; timeOff: Array<Pick<TimeOff, 'startsOn' | 'endsOn' | 'note'>> }
export interface AvailabilityConflict { bookingId: string; startsAt: string; status: 'pending' | 'approved' }
export interface AvailabilitySaveResult { availability: Availability; conflicts: AvailabilityConflict[] }

export const WEEKDAYS: readonly Weekday[] = [1, 2, 3, 4, 5, 6, 7];
/** A day holds at most 12 intervals and the week 84 (A15): the editor's add button stops there too. */
export const MAX_INTERVALS_PER_DAY = 12;
const MAX_RULES = 84;
const TIME_OFF_NOTE_MAX = 120;
const TIME_OFF_MAX_DAYS = 366;
const DAY_MS = 86_400_000;

/** Each booking rule and the settings key the database names it by. */
const SETTINGS_KEYS: ReadonlyArray<[keyof BookingRules, string]> = [
  ['minNoticeMinutes', 'min_notice_minutes'],
  ['maxAdvanceDays', 'max_advance_days'],
  ['bufferMinutes', 'buffer_minutes'],
  ['slotStepMinutes', 'slot_step_minutes'],
];

// ── Parsers ────────────────────────────────────────────────────────────────────────────────

type Row = Record<string, unknown>;

function isRow(raw: unknown): raw is Row {
  return typeof raw === 'object' && raw !== null && !Array.isArray(raw);
}

function shapeError(parser: string, key: string): Error {
  return new Error(`${parser}: unexpected ${key}`);
}

function isWeekday(raw: unknown): raw is Weekday {
  return WEEKDAYS.some((day) => day === raw);
}

function isSlotStep(raw: unknown): raw is BookingRules['slotStepMinutes'] {
  return raw === 15 || raw === 30 || raw === 60;
}

function isInteger(raw: unknown): raw is number {
  return typeof raw === 'number' && Number.isInteger(raw);
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

function parseRules(raw: unknown): WeeklyRule {
  if (!isRow(raw) || !isWeekday(raw.weekday) || !isInteger(raw.start_minute) || !isInteger(raw.end_minute)) {
    throw shapeError('parseAvailability', 'rules');
  }
  return { weekday: raw.weekday, startMinute: raw.start_minute, endMinute: raw.end_minute };
}

function parseTimeOff(raw: unknown): TimeOff {
  if (!isRow(raw)) throw shapeError('parseAvailability', 'time_off');
  const { id, starts_on: startsOn, ends_on: endsOn, note } = raw;
  if (typeof id !== 'string' || typeof startsOn !== 'string' || !ISO_DATE.test(startsOn)
      || typeof endsOn !== 'string' || !ISO_DATE.test(endsOn) || !(note === null || typeof note === 'string')) {
    throw shapeError('parseAvailability', 'time_off');
  }
  return { id, startsOn, endsOn, note };
}

export function parseAvailability(raw: unknown): Availability {
  const name = 'parseAvailability';
  if (!isRow(raw)) throw shapeError(name, 'row');
  const { time_zone: timeZone, ready, settings, rules, time_off: timeOff } = raw;
  if (!(timeZone === null || typeof timeZone === 'string')) throw shapeError(name, 'time_zone');
  if (typeof ready !== 'boolean') throw shapeError(name, 'ready');
  if (!isRow(settings) || !isInteger(settings.min_notice_minutes) || !isInteger(settings.max_advance_days)
      || !isInteger(settings.buffer_minutes) || !isSlotStep(settings.slot_step_minutes)) throw shapeError(name, 'settings');
  if (!Array.isArray(rules)) throw shapeError(name, 'rules');
  if (!Array.isArray(timeOff)) throw shapeError(name, 'time_off');
  return {
    timeZone,
    ready,
    settings: {
      minNoticeMinutes: settings.min_notice_minutes,
      maxAdvanceDays: settings.max_advance_days,
      bufferMinutes: settings.buffer_minutes,
      slotStepMinutes: settings.slot_step_minutes,
    },
    rules: rules.map(parseRules),
    timeOff: timeOff.map(parseTimeOff),
  };
}

function parseConflict(raw: unknown): AvailabilityConflict {
  if (!isRow(raw) || typeof raw.booking_id !== 'string' || typeof raw.starts_at !== 'string'
      || !(raw.status === 'pending' || raw.status === 'approved')) {
    throw shapeError('saveAvailability', 'conflicts');
  }
  return { bookingId: raw.booking_id, startsAt: raw.starts_at, status: raw.status };
}

// ── API ────────────────────────────────────────────────────────────────────────────────────

export async function fetchAvailability(): Promise<Availability> {
  const { data, error } = await supabase.rpc('availability_get');
  if (error) throw error;
  return parseAvailability(data);
}

/**
 * Saves the whole schedule. The answer carries the bookings that now fall outside it (a day off
 * over an approved session, hours taken away): they are kept, and listed for the specialist.
 */
export async function saveAvailability(input: AvailabilityInput): Promise<AvailabilitySaveResult> {
  const { data, error } = await supabase.rpc('availability_save', {
    p_payload: {
      time_zone: input.timeZone,
      settings: {
        min_notice_minutes: input.settings.minNoticeMinutes,
        max_advance_days: input.settings.maxAdvanceDays,
        buffer_minutes: input.settings.bufferMinutes,
        slot_step_minutes: input.settings.slotStepMinutes,
      },
      rules: input.rules.map((rule) => ({ weekday: rule.weekday, start_minute: rule.startMinute, end_minute: rule.endMinute })),
      time_off: input.timeOff.map((range) => ({ starts_on: range.startsOn, ends_on: range.endsOn, note: range.note })),
    },
  });
  if (error) throw error;
  if (!isRow(data) || !Array.isArray(data.conflicts)) throw shapeError('saveAvailability', 'conflicts');
  return { availability: parseAvailability(data), conflicts: data.conflicts.map(parseConflict) };
}

// ── Pure helpers ───────────────────────────────────────────────────────────────────────────

/** Every quarter hour of a day, 00:00 to 24:00 — the only times a rule may start or end. */
export const TIME_OPTIONS: readonly number[] = Object.freeze(Array.from({ length: 97 }, (_, index) => index * 15));

const pad = (value: number) => String(value).padStart(2, '0');

export function minutesToHHMM(minutes: number): string {
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

export function hhmmToMinutes(text: string): number | null {
  const match = /^(\d{2}):(\d{2})$/.exec(text);
  if (!match) return null;
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  return Number(match[2]) < 60 && minutes <= 1440 ? minutes : null;
}

const byStart = (a: WeeklyRule, b: WeeklyRule) => a.weekday - b.weekday || a.startMinute - b.startMinute || a.endMinute - b.endMinute;

/**
 * availability_save's rules, per day, as i18n keys: quarter hours, start before end, no overlap,
 * at most 12 intervals a day and 84 in all (A15). Saving is refused with any of them.
 */
export function validateWeeklyRules(rules: readonly WeeklyRule[]): { byDay: Partial<Record<Weekday, string>>; total: string | null } {
  const byDay: Partial<Record<Weekday, string>> = {};
  for (const day of WEEKDAYS) {
    const intervals = rules.filter((rule) => rule.weekday === day).sort(byStart);
    const malformed = intervals.some((rule) => rule.startMinute % 15 !== 0 || rule.endMinute % 15 !== 0
      || rule.startMinute < 0 || rule.endMinute > 1440 || rule.startMinute >= rule.endMinute);
    if (malformed) byDay[day] = 'availabilityErrorInterval';
    else if (intervals.some((rule, index) => index > 0 && intervals[index - 1].endMinute > rule.startMinute)) byDay[day] = 'availabilityErrorOverlap';
    else if (intervals.length > MAX_INTERVALS_PER_DAY) byDay[day] = 'availabilityErrorDayLimit';
  }
  return { byDay, total: rules.length > MAX_RULES ? 'availabilityErrorTotalLimit' : null };
}

/** The seven weekday names, Monday first, as the locale writes them. */
export function weekdayLabels(locale: string): string[] {
  // 2024-01-01 was a Monday; reading the dates in UTC keeps the device's zone out of it.
  const monday = Date.UTC(2024, 0, 1);
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
  } catch {
    format = new Intl.DateTimeFormat(undefined, { weekday: 'long', timeZone: 'UTC' });
  }
  return WEEKDAYS.map((day) => format.format(new Date(monday + (day - 1) * DAY_MS)));
}

/** "Copiar para todos os dias": every day gets the intervals of `from`; a closed `from` closes the week. */
export function copyDayToAll(rules: readonly WeeklyRule[], from: Weekday): WeeklyRule[] {
  const source = rules.filter((rule) => rule.weekday === from).sort(byStart);
  return WEEKDAYS.flatMap((weekday) => source.map((rule) => ({ ...rule, weekday })));
}

function listOf(items: string[], locale: string): string {
  try {
    return new Intl.ListFormat(locale, { style: 'long', type: 'conjunction' }).format(items);
  } catch {
    return items.join(', ');
  }
}

/**
 * The Horário preview line: what clients will see, e.g. "Os clientes veem horários de
 * segunda-feira a sexta-feira, 09:00–12:00 e 14:00–18:00". Days with the same hours are told
 * together, a run of consecutive days as a range. The zone is the caller's to add.
 */
export function describeWeeklyRules(rules: readonly WeeklyRule[], locale: string, t: (key: string) => string): string {
  if (rules.length === 0) return t('availabilityPreviewEmpty');
  const labels = weekdayLabels(locale);
  const groups = new Map<string, Weekday[]>();
  for (const day of WEEKDAYS) {
    const hours = rules.filter((rule) => rule.weekday === day).sort(byStart)
      .map((rule) => `${minutesToHHMM(rule.startMinute)}–${minutesToHHMM(rule.endMinute)}`);
    if (hours.length === 0) continue;
    const signature = listOf(hours, locale);
    groups.set(signature, [...(groups.get(signature) ?? []), day]);
  }
  const parts = [...groups].map(([hours, days]) => {
    const consecutive = days.length > 1 && days.every((day, index) => index === 0 || day === days[index - 1] + 1);
    const when = consecutive
      ? t('availabilityDayRange').replace('{from}', labels[days[0] - 1]).replace('{to}', labels[days[days.length - 1] - 1])
      : listOf(days.map((day) => labels[day - 1]), locale);
    return `${when}, ${hours}`;
  });
  return t('availabilityPreview').replace('{schedule}', parts.join('; '));
}

const ruleKey = (rule: WeeklyRule) => `${rule.weekday}:${rule.startMinute}:${rule.endMinute}`;
const timeOffKey = (range: Pick<TimeOff, 'startsOn' | 'endsOn' | 'note'>) =>
  `${range.startsOn}|${range.endsOn}|${range.note?.trim() || ''}`;

/** Whether the draft holds anything the saved schedule does not (order never counts). */
export function isAvailabilityDirty(saved: Availability, draft: AvailabilityInput): boolean {
  if (saved.timeZone !== draft.timeZone) return true;
  const settingsChanged = SETTINGS_KEYS.some(([key]) => saved.settings[key] !== draft.settings[key]);
  if (settingsChanged) return true;
  const sameSet = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join('\n') === [...b].sort().join('\n');
  return !sameSet(saved.rules.map(ruleKey), draft.rules.map(ruleKey))
    || !sameSet(saved.timeOff.map(timeOffKey), draft.timeOff.map(timeOffKey));
}

/**
 * What is wrong with one day-off range, as an i18n key, or null. `today` is the business's local
 * date ('YYYY-MM-DD'): a range that already ended is history, not something to save.
 */
export function validateTimeOff(range: Pick<TimeOff, 'startsOn' | 'endsOn' | 'note'>, today: string): string | null {
  if (!ISO_DATE.test(range.startsOn) || !ISO_DATE.test(range.endsOn)) return 'availabilityErrorTimeOffDates';
  const span = (Date.parse(`${range.endsOn}T00:00:00Z`) - Date.parse(`${range.startsOn}T00:00:00Z`)) / DAY_MS;
  if (!(span >= 0)) return 'availabilityErrorTimeOffDates';
  if (span > TIME_OFF_MAX_DAYS) return 'availabilityErrorTimeOffLength';
  if (range.endsOn < today) return 'availabilityErrorTimeOffPast';
  if (Array.from(range.note?.trim() ?? '').length > TIME_OFF_NOTE_MAX) return 'availabilityErrorTimeOffNote';
  return null;
}

// ── Errors ─────────────────────────────────────────────────────────────────────────────────

const AVAILABILITY_HINT_KEYS: Record<string, { key: string; field?: string }> = {
  business_required: { key: 'availabilityErrorBusinessRequired' },
  timezone_invalid: { key: 'availabilityErrorTimeZone', field: 'timeZone' },
  availability_rules_invalid: { key: 'availabilityErrorRules' },
  availability_time_off_invalid: { key: 'availabilityErrorTimeOff' },
};

/** What to tell the specialist about a failed save, and which field it belongs to. */
export function availabilityErrorMessageKey(error: unknown): { key: string; field?: string } {
  const shared = sharedSchedulingErrorKey(error);
  if (shared) return { key: shared };
  const refusal = rpcRefusal(error);
  if (refusal?.hint === 'availability_settings_invalid') {
    const field = SETTINGS_KEYS.find(([, column]) => column === refusal.details)?.[0];
    return field ? { key: 'availabilityErrorSettings', field } : { key: 'availabilityErrorSettings' };
  }
  return (refusal && AVAILABILITY_HINT_KEYS[refusal.hint]) || { key: 'availabilityErrorGeneric' };
}
