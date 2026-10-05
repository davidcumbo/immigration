import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { rpc } }));

import {
  BOOKING_REFUSAL_MESSAGE,
  DEFAULT_BOOKING_HOURS,
  bookingDateString,
  bookingErrorMessageKey,
  bookingRefusal,
  fetchTakenSlots,
  serviceHours,
  serviceOffersDate,
  weekdayKey,
} from './bookings';
import en from './i18n/locales/en';

/**
 * The booking screen has to agree with the database about what can be booked
 * (supabase/migrations/20261005300000_bookings_integrity.sql). These pin the browser's half.
 */
describe('which days a service offers', () => {
  // 2026-10-05 is a Monday.
  const monday = new Date(2026, 9, 5);
  const tuesday = new Date(2026, 9, 6);

  it('reads the business page editor (full English names)', () => {
    expect(serviceOffersDate(['Monday', 'Wednesday'], monday)).toBe(true);
    expect(serviceOffersDate(['Monday', 'Wednesday'], tuesday)).toBe(false);
  });

  it('reads the Professional Hub editor (short keys) — these services used to offer no day at all', () => {
    expect(serviceOffersDate(['mon', 'wed'], monday)).toBe(true);
    expect(serviceOffersDate(['mon', 'wed'], tuesday)).toBe(false);
  });

  it('offers nothing when the service lists no days', () => {
    expect(serviceOffersDate([], monday)).toBe(false);
    expect(serviceOffersDate(null, monday)).toBe(false);
    expect(serviceOffersDate(undefined, monday)).toBe(false);
  });

  it('reduces both spellings the way the database does: three letters, lower case, trimmed', () => {
    expect(weekdayKey('Thursday')).toBe('thu');
    expect(weekdayKey(' thu ')).toBe('thu');
    expect(weekdayKey('SUNDAY')).toBe('sun');
  });
});

describe('which hours a service offers', () => {
  it('uses the hours the service lists', () => {
    expect(serviceHours(['08:00', '13:00'])).toEqual(['08:00', '13:00']);
  });

  it('falls back to whole hours — the only ones the database accepts for a service without a list', () => {
    expect(serviceHours(null)).toBe(DEFAULT_BOOKING_HOURS);
    expect(serviceHours([])).toBe(DEFAULT_BOOKING_HOURS);
    expect(DEFAULT_BOOKING_HOURS.every((hour) => /^\d{2}:00$/.test(hour))).toBe(true);
  });
});

describe('the day as the database stores it', () => {
  it('pads month and day', () => {
    expect(bookingDateString(2026, 0, 5)).toBe('2026-01-05');
    expect(bookingDateString(2026, 11, 31)).toBe('2026-12-31');
  });
});

describe('fetchTakenSlots', () => {
  beforeEach(() => rpc.mockReset());

  it('asks the database function, not the bookings table (which RLS empties for a customer)', async () => {
    rpc.mockResolvedValue({ data: ['09:00', '14:00'], error: null });
    await expect(fetchTakenSlots('service-1', '2026-10-05')).resolves.toEqual(['09:00', '14:00']);
    expect(rpc).toHaveBeenCalledWith('booking_taken_slots', { p_service_id: 'service-1', p_date: '2026-10-05' });
  });

  it('compares as HH:MM whatever precision comes back', async () => {
    rpc.mockResolvedValue({ data: ['09:00:00'], error: null });
    await expect(fetchTakenSlots('service-1', '2026-10-05')).resolves.toEqual(['09:00']);
  });

  it('is empty when nothing is taken, and throws when the question could not be asked', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await expect(fetchTakenSlots('service-1', '2026-10-05')).resolves.toEqual([]);
    rpc.mockResolvedValue({ data: null, error: { message: 'offline' } });
    await expect(fetchTakenSlots('service-1', '2026-10-05')).rejects.toEqual({ message: 'offline' });
  });
});

describe('reading a refusal', () => {
  it('recognises each refusal the guards send, by its hint', () => {
    expect(bookingRefusal({ code: '409', hint: 'booking_slot_taken', message: 'That hour is already booked.' })).toBe('slot_taken');
    expect(bookingRefusal({ code: '409', hint: 'booking_already_requested' })).toBe('already_requested');
    expect(bookingRefusal({ code: '422', hint: 'booking_invalid_slot' })).toBe('invalid_slot');
    expect(bookingRefusal({ code: '409', hint: 'booking_unavailable' })).toBe('unavailable');
    expect(bookingRefusal({ code: '403', hint: 'booking_forbidden' })).toBe('forbidden');
    expect(bookingRefusal({ code: '429', hint: 'rate_limited' })).toBe('rate_limited');
  });

  it('recognises the same two refusals when a race is settled by the unique indexes instead', () => {
    expect(bookingRefusal({
      code: '23505',
      message: 'duplicate key value violates unique constraint "bookings_one_confirmed_per_slot"',
    })).toBe('slot_taken');
    expect(bookingRefusal({
      code: '23505',
      message: 'duplicate key value violates unique constraint "bookings_one_open_request_per_customer"',
    })).toBe('already_requested');
  });

  it('does not mistake anything else for a refusal', () => {
    expect(bookingRefusal(null)).toBeNull();
    expect(bookingRefusal('boom')).toBeNull();
    expect(bookingRefusal(new TypeError('Failed to fetch'))).toBeNull();
    expect(bookingRefusal({ code: '23505', message: 'duplicate key value violates unique constraint "profiles_pkey"' })).toBeNull();
    expect(bookingRefusal({ code: '42501', message: 'new row violates row-level security policy' })).toBeNull();
    expect(bookingRefusal({ hint: 'something_else' })).toBeNull();
  });

  it('gives each refusal its own message, and anything else the caller\'s general one', () => {
    expect(bookingErrorMessageKey({ hint: 'booking_slot_taken' }, 'errorBooking')).toBe('bookingSlotTaken');
    expect(bookingErrorMessageKey(new Error('network'), 'errorBooking')).toBe('errorBooking');
  });

  it('has a translation for every refusal', () => {
    for (const key of Object.values(BOOKING_REFUSAL_MESSAGE)) {
      expect(en[key], key).toBeTruthy();
    }
  });
});
