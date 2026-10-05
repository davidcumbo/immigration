/**
 * Bookings — what the browser asks for, and how it reads the database's answer.
 *
 * The rules are enforced in the database (supabase/migrations/20261005310000_bookings_integrity.sql):
 * a request is born pending, only the business decides, one confirmed booking per service,
 * day and hour. Nothing here is a control. This file keeps the booking screen in step with
 * those rules, so that it offers what will be accepted and explains what was refused.
 */
import { supabase } from './supabase';

const WEEKDAY_KEYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'] as const;

/**
 * Two editors write a service's available days: the business page stores full English names
 * ('Monday'), the Professional Hub stores short keys ('mon'). Both reduce to the same three
 * letters — the database compares them the same way.
 */
export function weekdayKey(value: string): string {
  return value.trim().slice(0, 3).toLowerCase();
}

export function serviceOffersDate(availableDays: readonly string[] | null | undefined, date: Date): boolean {
  if (!availableDays || availableDays.length === 0) return false;
  const key = WEEKDAY_KEYS[date.getDay()];
  return availableDays.some((day) => weekdayKey(day) === key);
}

/** Offered for a service that lists no hours of its own. Whole hours: the database accepts no others for it. */
export const DEFAULT_BOOKING_HOURS: readonly string[] = ['09:00', '10:00', '11:00', '14:00', '15:00', '16:00', '17:00'];

export function serviceHours(availableHours: readonly string[] | null | undefined): readonly string[] {
  return availableHours && availableHours.length > 0 ? availableHours : DEFAULT_BOOKING_HOURS;
}

/** The calendar day as the database stores it, built from the parts the screen holds. */
export function bookingDateString(year: number, monthIndex: number, day: number): string {
  return `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * The hours already confirmed for a service on a day, as 'HH:MM'.
 *
 * Asked through a database function because RLS hides other people's bookings from the
 * customer: read directly, a taken hour looks free. The function returns hours and nothing
 * else — never who booked.
 */
export async function fetchTakenSlots(serviceId: string, date: string): Promise<string[]> {
  const { data, error } = await supabase.rpc('booking_taken_slots', { p_service_id: serviceId, p_date: date });
  if (error) throw error;
  return (data ?? []).map((slot) => slot.slice(0, 5));
}

export type BookingRefusal =
  | 'slot_taken'
  | 'already_requested'
  | 'invalid_slot'
  | 'unavailable'
  | 'rate_limited'
  | 'forbidden';

const REFUSAL_BY_HINT: Record<string, BookingRefusal> = {
  booking_slot_taken: 'slot_taken',
  booking_already_requested: 'already_requested',
  booking_invalid_slot: 'invalid_slot',
  booking_unavailable: 'unavailable',
  booking_forbidden: 'forbidden',
  rate_limited: 'rate_limited',
};

/**
 * Why the database refused a booking write, or null when the error is not one of its refusals.
 *
 * The guards answer with a stable `hint`. When two writes race, the unique indexes answer
 * instead, with Postgres' own 23505 and the index name — the same two refusals, read here as
 * the same thing.
 */
export function bookingRefusal(error: unknown): BookingRefusal | null {
  if (!error || typeof error !== 'object') return null;
  const { code, hint, message } = error as { code?: unknown; hint?: unknown; message?: unknown };
  if (typeof hint === 'string' && REFUSAL_BY_HINT[hint]) return REFUSAL_BY_HINT[hint];
  if (code === '23505' && typeof message === 'string') {
    if (message.includes('bookings_one_confirmed_per_slot')) return 'slot_taken';
    if (message.includes('bookings_one_open_request_per_customer')) return 'already_requested';
  }
  return null;
}

/** Translation key for each refusal. */
export const BOOKING_REFUSAL_MESSAGE: Record<BookingRefusal, string> = {
  slot_taken: 'bookingSlotTaken',
  already_requested: 'bookingAlreadyRequested',
  invalid_slot: 'bookingInvalidSlot',
  unavailable: 'bookingUnavailable',
  rate_limited: 'bookingRateLimited',
  forbidden: 'bookingForbidden',
};

/** The message to show for a failed booking write: the refusal's own, or the caller's general one. */
export function bookingErrorMessageKey(error: unknown, fallbackKey: string): string {
  const refusal = bookingRefusal(error);
  return refusal ? BOOKING_REFUSAL_MESSAGE[refusal] : fallbackKey;
}
