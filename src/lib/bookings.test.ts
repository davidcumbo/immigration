import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';

// The database and the Worker are stubbed at their edges: every call is recorded and answered from a
// queue, so each test states exactly what the server said back.
const state = vi.hoisted(() => ({
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  rpcAnswers: [] as Array<{ data?: unknown; error?: unknown; status?: number }>,
  workerPaths: [] as string[],
  workerAnswer: null as unknown,
  clock: [] as unknown[],
  pulseRefreshes: [] as unknown[],
}));

vi.mock('./supabase', () => ({
  supabase: {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ fn, args });
      const answer = state.rpcAnswers.shift() ?? { data: null };
      return { data: answer.data ?? null, error: answer.error ?? null, status: answer.status ?? 200 };
    },
  },
}));
vi.mock('./socialApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./socialApi')>()),
  authedWorkerGet: async (path: string) => {
    state.workerPaths.push(path);
    return state.workerAnswer;
  },
}));
vi.mock('./mentoring', () => ({
  noteServerClock: (now: unknown) => state.clock.push(now),
  mentoringUpcomingKey: (userId: string) => ['mentoring-upcoming', userId],
}));
vi.mock('./professionalHub', () => ({ hubQueryKeys: { root: ['professional-hub'] } }));
vi.mock('./sessionPulse', () => ({ refreshSessionPulse: (options: unknown) => { state.pulseRefreshes.push(options); } }));

import {
  bookingErrorMessageKey,
  bookingTitle,
  cancelBooking,
  createBooking,
  decideBooking,
  fetchBookingMenu,
  fetchSlots,
  invalidateScheduling,
  listBookings,
  parseBookingItem,
  parseBookingMenu,
  parseSlots,
} from './bookings';
import { WorkerApiError } from './socialApi';

const SERVICE_ROW = {
  id: 'service-1',
  title: 'Consulta',
  description: '',
  session_minutes: 60,
  turnaround_value: null,
  turnaround_unit: null,
  price: 50,
  currency: 'EUR',
  confirmation: 'manual',
  video_mode: 'optional',
  status: 'active',
  paused: false,
  bookable: true,
};

const BOOKING_ROW = {
  id: 'booking-1',
  status: 'approved',
  mode: 'video',
  starts_at: '2026-10-21T09:30:00+00:00',
  ends_at: '2026-10-21T10:30:00+00:00',
  time_zone: 'Europe/Lisbon',
  customer_time_zone: 'UTC',
  zone_assumed: false,
  duration_minutes: 60,
  price: 50,
  currency: 'EUR',
  customer_note: null,
  decision_reason: null,
  cancel_reason: null,
  cancelled_by: null,
  created_at: '2026-10-15T10:00:00+00:00',
  decided_at: '2026-10-15T11:00:00+00:00',
  viewer_role: 'customer',
  service: { id: 'service-1', title: 'Consulta' },
  panfilo: null,
  business: { id: 'biz-1', name: 'Ana', logo_url: null, owner_id: 'owner-1' },
  customer: null,
  can: { cancel: true, approve: false, reject: false, calendar: true, message: true, book_again: false },
};

/** A booking Panfilo.ai negotiated: no service of its own, the request's title in its place (booking_items 'panfilo'). */
const PANFILO_ROW = {
  ...BOOKING_ROW,
  service: null,
  panfilo: { quote_id: 'quote-1', request_ref: 'P-7KQ2AB', title: 'Análise de contrato' },
};

const MENU_ROW = {
  business: { id: 'biz-1', name: 'Ana', logo_url: null, owner_id: 'owner-1', time_zone: 'Europe/Lisbon' },
  bookable: true,
  reason: null,
  video_available: false,
  services: [SERVICE_ROW],
};

const SLOTS_ROW = {
  bookable: true,
  reason: null,
  time_zone: 'Europe/Lisbon',
  session_minutes: 60,
  horizon_ends_at: '2026-12-31T00:00:00+00:00',
  slots: ['2026-10-21T09:30:00+00:00'],
  now: '2026-10-17T10:00:00.000Z',
};

beforeEach(() => {
  state.rpcCalls.length = 0;
  state.rpcAnswers.length = 0;
  state.workerPaths.length = 0;
  state.workerAnswer = null;
  state.clock.length = 0;
});

describe('parseBookingItem', () => {
  it('maps a full row to the camelCase item', () => {
    const item = parseBookingItem(BOOKING_ROW);
    expect(item).toMatchObject({
      id: 'booking-1',
      status: 'approved',
      mode: 'video',
      startsAt: '2026-10-21T09:30:00+00:00',
      timeZone: 'Europe/Lisbon',
      customerTimeZone: 'UTC',
      durationMinutes: 60,
      viewerRole: 'customer',
      service: { id: 'service-1', title: 'Consulta' },
      panfilo: null,
      business: { id: 'biz-1', name: 'Ana', logoUrl: null, ownerId: 'owner-1' },
      customer: null,
      can: { cancel: true, approve: false, reject: false, calendar: true, message: true, bookAgain: false },
    });
  });

  it('refuses a row that lacks a key the contract promises, naming the key', () => {
    const { can: _omitted, ...withoutCan } = BOOKING_ROW;
    expect(() => parseBookingItem(withoutCan)).toThrow('parseBookingItem: unexpected can');
    // The quote link is a key of every row since 20261030101000 (null for an ordinary booking): its absence is a contract bug.
    const { panfilo: _quote, ...withoutPanfilo } = BOOKING_ROW;
    expect(() => parseBookingItem(withoutPanfilo)).toThrow('parseBookingItem: unexpected panfilo');
    expect(() => parseBookingItem({ ...BOOKING_ROW, panfilo: { quote_id: 'quote-1' } })).toThrow('parseBookingItem: unexpected panfilo');
  });

  it('reads the quote a negotiated booking came from, and names the booking by it when there is no service', () => {
    const item = parseBookingItem(PANFILO_ROW);
    expect(item.service).toBeNull();
    expect(item.panfilo).toEqual({ quoteId: 'quote-1', requestRef: 'P-7KQ2AB', title: 'Análise de contrato' });
    expect(bookingTitle(item)).toBe('Análise de contrato');
    // A service's title comes first; a redacted request and no service leave the screen to choose its words.
    expect(bookingTitle(parseBookingItem(BOOKING_ROW))).toBe('Consulta');
    expect(bookingTitle(parseBookingItem({ ...PANFILO_ROW, panfilo: { ...PANFILO_ROW.panfilo, title: null } }))).toBeNull();
  });

  it('refuses an unknown status instead of rendering it', () => {
    expect(() => parseBookingItem({ ...BOOKING_ROW, status: 'reschedule_requested' })).toThrow('unexpected status');
  });

  it('accepts a system cancellation and keeps its machine code', () => {
    const item = parseBookingItem({ ...BOOKING_ROW, status: 'cancelled', cancelled_by: 'system', cancel_reason: 'expired' });
    expect(item.cancelledBy).toBe('system');
    expect(item.cancelReason).toBe('expired');
  });
});

describe('parseBookingMenu', () => {
  it('maps the business and its services, and checks bookable against the reason', () => {
    const menu = parseBookingMenu(MENU_ROW);
    expect(menu.business).toEqual({ id: 'biz-1', name: 'Ana', logoUrl: null, ownerId: 'owner-1', timeZone: 'Europe/Lisbon' });
    expect(menu.services[0]).toMatchObject({ id: 'service-1', sessionMinutes: 60, bookable: true });
  });

  it('refuses a menu that says bookable while it names a reason', () => {
    expect(() => parseBookingMenu({ ...MENU_ROW, reason: 'no_schedule' })).toThrow('unexpected bookable');
  });
});

describe('parseSlots', () => {
  it('accepts a bookable window and an unavailable one, which carries no slots', () => {
    expect(parseSlots(SLOTS_ROW).slots).toEqual(['2026-10-21T09:30:00+00:00']);
    const unavailable = { bookable: false, reason: 'unavailable', time_zone: null, session_minutes: null, horizon_ends_at: null, slots: [], now: SLOTS_ROW.now };
    expect(parseSlots(unavailable)).toMatchObject({ bookable: false, reason: 'unavailable', slots: [] });
  });

  it('refuses a bookable window without its zone, and a slot that is not an instant', () => {
    expect(() => parseSlots({ ...SLOTS_ROW, time_zone: null })).toThrow('bookable window');
    expect(() => parseSlots({ ...SLOTS_ROW, slots: ['09:30'] })).toThrow('unexpected slots');
  });
});

describe('fetchBookingMenu and the other calls', () => {
  it('asks the booking_menu RPC for the business and parses its answer', async () => {
    state.rpcAnswers.push({ data: MENU_ROW });
    const menu = await fetchBookingMenu('biz-1');
    expect(state.rpcCalls).toEqual([{ fn: 'booking_menu', args: { p_business_id: 'biz-1' } }]);
    expect(menu.bookable).toBe(true);
  });

  it('throws the database error as it came, so the screen can map its hint', async () => {
    const error = { code: '404', hint: 'booking_unavailable', message: 'x', details: null };
    state.rpcAnswers.push({ error, status: 404 });
    await expect(fetchBookingMenu('biz-1')).rejects.toBe(error);
  });

  it('reads the slots from the Worker route, with the window in the query, and passes the server clock on', async () => {
    state.workerAnswer = SLOTS_ROW;
    const window = await fetchSlots('service-1', '2026-10-19T00:00:00.000Z', '2026-10-26T00:00:00.000Z');
    expect(state.workerPaths).toHaveLength(1);
    const [path] = state.workerPaths;
    expect(path.startsWith('/api/bookings/slots?')).toBe(true);
    expect(new URLSearchParams(path.split('?')[1])).toEqual(new URLSearchParams({
      service: 'service-1',
      from: '2026-10-19T00:00:00.000Z',
      to: '2026-10-26T00:00:00.000Z',
    }));
    expect(window.slots).toHaveLength(1);
    expect(state.clock).toEqual([SLOTS_ROW.now]);
  });

  it('sends the viewer zone with a new request, and the service and mode as the server names them', async () => {
    state.rpcAnswers.push({ data: BOOKING_ROW });
    await createBooking({ serviceId: 'service-1', startsAt: '2026-10-21T09:30:00+00:00', mode: 'video', note: null });
    const [call] = state.rpcCalls;
    expect(call.fn).toBe('booking_create');
    expect(call.args).toMatchObject({ p_service_id: 'service-1', p_starts_at: '2026-10-21T09:30:00+00:00', p_mode: 'video', p_note: null });
    expect(typeof call.args.p_customer_time_zone).toBe('string');
    expect((call.args.p_customer_time_zone as string).length).toBeGreaterThan(0);
  });

  it('retries a create once when no answer came back at all, and never on a refusal', async () => {
    state.rpcAnswers.push({ error: { code: '', hint: '', message: 'Failed to fetch' }, status: 0 }, { data: BOOKING_ROW });
    await expect(createBooking({ serviceId: 'service-1', startsAt: '2026-10-21T09:30:00+00:00', mode: 'standard' })).resolves.toMatchObject({ id: 'booking-1' });
    expect(state.rpcCalls.map((call) => call.fn)).toEqual(['booking_create', 'booking_create']);

    state.rpcCalls.length = 0;
    state.rpcAnswers.push({ error: { code: '409', hint: 'booking_slot_taken', message: 'taken' }, status: 409 });
    await expect(createBooking({ serviceId: 'service-1', startsAt: '2026-10-21T09:30:00+00:00', mode: 'standard' })).rejects.toMatchObject({ hint: 'booking_slot_taken' });
    expect(state.rpcCalls).toHaveLength(1);
  });

  it('sends the decision, the reason and the booking id to the decide and cancel RPCs', async () => {
    state.rpcAnswers.push({ data: BOOKING_ROW }, { data: BOOKING_ROW });
    await decideBooking('booking-1', 'reject', 'Sem vaga');
    await cancelBooking('booking-1');
    expect(state.rpcCalls).toEqual([
      { fn: 'booking_decide', args: { p_booking_id: 'booking-1', p_decision: 'reject', p_reason: 'Sem vaga' } },
      { fn: 'booking_cancel', args: { p_booking_id: 'booking-1', p_reason: null } },
    ]);
  });

  it('lists by role and scope, or by counterpart alone, and returns the opaque cursor', async () => {
    state.rpcAnswers.push({ data: { items: [BOOKING_ROW], next_cursor: '2026-10-21T09:30:00.000000Z|booking-1' } });
    const page = await listBookings({ as: 'customer', scope: 'upcoming' }, { limit: 1 });
    expect(state.rpcCalls[0]).toEqual({
      fn: 'booking_list',
      args: { p_as: 'customer', p_scope: 'upcoming', p_limit: 1, p_cursor: undefined },
    });
    expect(page.nextCursor).toBe('2026-10-21T09:30:00.000000Z|booking-1');

    state.rpcAnswers.push({ data: { items: [], next_cursor: null } });
    await listBookings({ counterpart: 'user-2' }, { cursor: page.nextCursor });
    expect(state.rpcCalls[1]).toEqual({
      fn: 'booking_list',
      args: { p_counterpart: 'user-2', p_limit: undefined, p_cursor: '2026-10-21T09:30:00.000000Z|booking-1' },
    });
  });
});

describe('bookingErrorMessageKey', () => {
  it('names each booking hint with its own message', () => {
    const expected: Array<[string, string]> = [
      ['booking_own_service', 'bookingErrorOwnService'],
      ['booking_unavailable', 'bookingErrorUnavailable'],
      ['booking_slot_taken', 'bookingErrorSlotTaken'],
      ['booking_slot_invalid', 'bookingErrorSlotInvalid'],
      ['booking_state_invalid', 'bookingErrorStateInvalid'],
      ['booking_expired', 'bookingErrorExpired'],
      ['booking_mode_invalid', 'bookingErrorMode'],
      ['booking_note_invalid', 'bookingErrorNote'],
      ['booking_reason_required', 'bookingErrorReasonRequired'],
      ['booking_reason_invalid', 'bookingErrorReasonInvalid'],
      ['booking_decision_invalid', 'bookingErrorDecision'],
      ['booking_list_invalid', 'bookingErrorList'],
    ];
    for (const [hint, key] of expected) {
      expect(bookingErrorMessageKey({ code: '409', hint, message: 'x' }), hint).toBe(key);
    }
  });

  it('tells the two booking caps apart by their details', () => {
    expect(bookingErrorMessageKey({ code: '409', hint: 'booking_limit_reached', details: 'pending' })).toBe('bookingErrorLimitPending');
    expect(bookingErrorMessageKey({ code: '409', hint: 'booking_limit_reached', details: 'open' })).toBe('bookingErrorLimitOpen');
  });

  it('maps the three rate-limit shapes to one key', () => {
    const shapes = [
      { code: '429', hint: 'rate_limited', message: 'x' },
      { code: '53400', hint: null, message: 'x' },
      new WorkerApiError('Too many', 429, 'RATE_LIMITED', 60),
    ];
    for (const shape of shapes) expect(bookingErrorMessageKey(shape)).toBe('schedulingRateLimited');
  });

  it('maps the two text-safety codes to one key', () => {
    expect(bookingErrorMessageKey({ code: '22001', message: 'x' })).toBe('schedulingTextInvalid');
    expect(bookingErrorMessageKey({ code: '22023', message: 'x' })).toBe('schedulingTextInvalid');
  });

  it('maps the gates every RPC shares, and anything it does not name to the generic message', () => {
    expect(bookingErrorMessageKey({ code: '403', hint: 'account_blocked', message: 'x' })).toBe('schedulingErrorAccountBlocked');
    expect(bookingErrorMessageKey({ code: '423', hint: 'compliance_pending', message: 'x' })).toBe('schedulingErrorCompliance');
    expect(bookingErrorMessageKey({ code: '422', hint: 'booking_range_invalid', message: 'x' })).toBe('bookingErrorGeneric');
    expect(bookingErrorMessageKey(new Error('network'))).toBe('bookingErrorGeneric');
  });
});

describe('invalidateScheduling', () => {
  it('invalidates the bookings root, the Hub root and the viewer mentoring list', async () => {
    const queryClient = new QueryClient();
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    await invalidateScheduling(queryClient, 'user-1');
    expect(invalidate.mock.calls.map(([filters]) => filters?.queryKey)).toEqual([
      ['bookings'],
      ['professional-hub'],
      ['mentoring-upcoming', 'user-1'],
    ]);
  });

  it('reads the writer\'s next session again past the edge cache: nothing notifies the writer of their own write', async () => {
    state.pulseRefreshes.length = 0;
    const queryClient = new QueryClient();
    vi.spyOn(queryClient, 'invalidateQueries').mockResolvedValue(undefined);
    await invalidateScheduling(queryClient, 'user-1');
    expect(state.pulseRefreshes).toEqual([{ force: true, fresh: true }]);
  });
});
