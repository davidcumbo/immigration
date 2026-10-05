// @vitest-environment jsdom
/**
 * The booking screen against the rules the database now enforces
 * (supabase/migrations/20261005310000_bookings_integrity.sql).
 *
 * Three things were wrong before and are pinned here:
 *   - a service created in the Professional Hub stores its days as 'mon', 'tue'… and the
 *     screen only understood 'Monday', 'Tuesday'… — such a service offered no day at all;
 *   - the taken hours were read from the bookings table, where RLS shows a customer only
 *     their own rows, and compared 'HH:MM:SS' with 'HH:MM' — a taken hour always looked free;
 *   - every refusal read "Error creating booking".
 */
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const state = vi.hoisted(() => ({
  services: [] as Array<Record<string, unknown>>,
  taken: [] as string[],
  insertError: null as unknown,
  inserted: [] as Array<Record<string, unknown>>,
  tablesRead: [] as string[],
  rpcCalls: [] as Array<{ fn: string; args: unknown }>,
  toasts: [] as Array<{ message: string; type: string }>,
}));

vi.mock('../lib/supabase', () => ({
  supabase: {
    from: (table: string) => {
      if (table === 'business_profiles') {
        return { select: () => ({ eq: () => ({ single: async () => ({ data: { id: 'business-1', services: state.services }, error: null }) }) }) };
      }
      return {
        select: () => { state.tablesRead.push(table); return { eq: () => ({ eq: () => ({ eq: async () => ({ data: [], error: null }) }) }) }; },
        insert: async (row: Record<string, unknown>) => { state.inserted.push(row); return { error: state.insertError }; },
      };
    },
    rpc: async (fn: string, args: unknown) => { state.rpcCalls.push({ fn, args }); return { data: state.taken, error: null }; },
    auth: { getSession: async () => ({ data: { session: { user: { id: 'customer-1' } } } }) },
  },
}));
vi.mock('../lib/BookingContext', () => ({
  useBooking: () => ({ isOpen: true, businessId: 'business-1', serviceId: null, closeBooking: () => {} }),
}));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
vi.mock('../lib/ToastContext', () => ({
  useToast: () => ({ addToast: (message: string, type: string) => { state.toasts.push({ message, type }); } }),
}));
vi.mock('./LoginRequiredModal', () => ({ LoginRequiredModal: () => null }));

import { BookingModal } from './BookingModal';

const HUB_SERVICE = { id: 'service-hub', title: 'Sessão', price: 50, currency: 'EUR', duration: '45 min', available_days: ['mon', 'wed'], available_hours: null };
const PAGE_SERVICE = { id: 'service-page', title: 'Consulta', price: 80, currency: 'EUR', duration: '1 h', available_days: ['Monday', 'Wednesday'], available_hours: ['09:00', '10:00', '11:00'] };

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const settle = async () => { await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); }); };
const selects = () => Array.from(host.querySelectorAll('select')) as HTMLSelectElement[];
const options = (index: number) => Array.from(selects()[index].options).filter((option) => option.value !== '');
const choose = async (index: number, value: string) => {
  const select = selects()[index];
  await act(async () => {
    select.value = value;
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await settle();
};
const confirm = async () => {
  const button = Array.from(host.querySelectorAll('button')).find((b) => b.textContent?.includes('confirmBooking'));
  await act(async () => { button?.dispatchEvent(new MouseEvent('click', { bubbles: true })); });
  await settle();
};
const mount = async (services: Array<Record<string, unknown>>) => {
  state.services = services;
  await act(async () => { root.render(React.createElement(BookingModal)); });
  await settle();
};

beforeEach(() => {
  // Monday 5 October 2026, midday. Only the clock is faked; timers stay real.
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 9, 5, 12, 0, 0));
  Object.assign(state, { services: [], taken: [], insertError: null, inserted: [], tablesRead: [], rpcCalls: [], toasts: [] });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the days offered', () => {
  it('offers the days of a service created in the Professional Hub (short day keys)', async () => {
    await mount([HUB_SERVICE]);
    await choose(0, 'october');
    // Mondays and Wednesdays from today on: 5, 7, 12, 14, 19, 21, 26, 28.
    expect(options(1).map((option) => option.value)).toEqual(['5', '7', '12', '14', '19', '21', '26', '28']);
  });

  it('offers the same days for a service created on the business page (full day names)', async () => {
    await mount([PAGE_SERVICE]);
    await choose(0, 'october');
    expect(options(1).map((option) => option.value)).toEqual(['5', '7', '12', '14', '19', '21', '26', '28']);
  });
});

describe('the hours offered', () => {
  it('asks the database function for the taken hours and shows them as taken', async () => {
    state.taken = ['10:00'];
    await mount([PAGE_SERVICE]);
    await choose(0, 'october');
    await choose(1, '7');
    expect(state.rpcCalls).toEqual([{ fn: 'booking_taken_slots', args: { p_service_id: 'service-page', p_date: '2026-10-07' } }]);
    // Never the table: under RLS a customer sees only their own bookings there.
    expect(state.tablesRead).toEqual([]);
    const hours = options(2);
    expect(hours.map((option) => option.value)).toEqual(['09:00', '10:00', '11:00']);
    expect(hours.map((option) => option.disabled)).toEqual([false, true, false]);
  });

  it('offers whole hours for a service that lists none', async () => {
    await mount([HUB_SERVICE]);
    await choose(0, 'october');
    await choose(1, '7');
    expect(options(2).every((option) => /^\d{2}:00$/.test(option.value))).toBe(true);
  });
});

describe('asking for a booking', () => {
  const pick = async () => {
    await mount([PAGE_SERVICE]);
    await choose(0, 'october');
    await choose(1, '7');
    await choose(2, '09:00');
  };

  it('sends a pending request for the chosen slot, as the signed-in person', async () => {
    await pick();
    await confirm();
    expect(state.inserted).toEqual([{
      service_id: 'service-page',
      user_id: 'customer-1',
      business_id: 'business-1',
      booking_date: '2026-10-07',
      booking_time: '09:00',
      status: 'pending',
    }]);
    expect(state.toasts).toEqual([{ message: 'bookingSuccess', type: 'success' }]);
  });

  it('says the hour was taken, clears it and asks again which hours are free', async () => {
    await pick();
    state.insertError = { code: '409', hint: 'booking_slot_taken', message: 'That hour is already booked.' };
    state.taken = ['09:00'];
    await confirm();
    expect(state.toasts).toEqual([{ message: 'bookingSlotTaken', type: 'error' }]);
    expect(selects()[2].value).toBe('');
    expect(state.rpcCalls).toHaveLength(2);
    expect(options(2).find((option) => option.value === '09:00')?.disabled).toBe(true);
  });

  it('says so when the same request was already made', async () => {
    await pick();
    state.insertError = { code: '23505', message: 'duplicate key value violates unique constraint "bookings_one_open_request_per_customer"' };
    await confirm();
    expect(state.toasts).toEqual([{ message: 'bookingAlreadyRequested', type: 'error' }]);
  });

  it('says so when the service cannot be booked, or was asked for too often', async () => {
    await pick();
    state.insertError = { code: '409', hint: 'booking_unavailable' };
    await confirm();
    state.insertError = { code: '429', hint: 'rate_limited' };
    await confirm();
    expect(state.toasts).toEqual([
      { message: 'bookingUnavailable', type: 'error' },
      { message: 'bookingRateLimited', type: 'error' },
    ]);
  });

  it('keeps the general message for a failure that is not a refusal', async () => {
    await pick();
    state.insertError = new TypeError('Failed to fetch');
    await confirm();
    expect(state.toasts).toEqual([{ message: 'errorBooking', type: 'error' }]);
  });
});
