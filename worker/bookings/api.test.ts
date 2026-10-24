/**
 * GET /api/bookings/slots (worker/bookings/api.ts).
 *
 * What has to stay true: the checks run session → limiter (failing closed) → query; a week comes
 * from the shared cache, and on a miss from booking_slots_shared through callSharedServiceRpc —
 * never twice for the same week within the TTL; a cache that fails falls back to the database; a
 * database, network or semaphore failure is a 503 with a Retry-After and never an empty week; a
 * refusal of what the route asked is a 500; a payload the validator refuses is neither served
 * nor cached; the weeks merge by epoch, never by string; and no log line carries the service.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BOOKING_SLOTS_RATE, BOOKING_SLOTS_ROUTE, handleBookingSlots, readServiceSlots, type BookingSlotsDeps } from './api';
import { resetCircuitBreaker, resetRedisClient } from '../cache/redis';
import type { RpcResult } from '../supabaseRpc';

const SERVICE = 'aaaaaaaa-1111-4111-8111-bbbbbbbbbbbb';
const USER = '22222222-2222-4222-8222-222222222222';
const DAY = 86_400_000;
/** Wednesday. Its UTC ISO week starts on Monday 2026-10-19; the next on 2026-10-26. */
const NOW = Date.parse('2026-10-21T10:00:00Z');
const NOW_ISO = '2026-10-21T10:00:00.000Z';
const WEEK = '2026-10-19';
const NEXT_WEEK = '2026-10-26';
const iso = (at: number) => new Date(at).toISOString();

const kvStore = new Map<string, string>();
let kvDown = false;
const kv = {
  get: vi.fn(async (key: string) => {
    if (kvDown) throw new Error('kv unavailable');
    const raw = kvStore.get(key);
    return raw ? JSON.parse(raw) : null;
  }),
  put: vi.fn(async (key: string, value: string) => {
    if (kvDown) throw new Error('kv unavailable');
    kvStore.set(key, value);
  }),
  delete: vi.fn(async (key: string) => { kvStore.delete(key); }),
} as unknown as KVNamespace;

const cacheKey = (weekStart: string) => `himmi:v2:booking:slots:${SERVICE}:${weekStart}`;

function week(weekStart: string, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    bookable: true, reason: null, time_zone: 'Europe/Lisbon', session_minutes: 60, week_start: weekStart,
    horizon_ends_at: '2027-01-19T10:00:00.123456+00:00', slots: [], ...overrides,
  };
}

type Rpc = (functionName: string, body: Record<string, unknown>) => RpcResult | Promise<RpcResult>;

function setup(overrides: { rpc?: Rpc; userId?: string | null; allowRateLimit?: BookingSlotsDeps['allowRateLimit'] } = {}) {
  const rpc = vi.fn(overrides.rpc ?? ((_fn: string, body: Record<string, unknown>) => ({ ok: true, status: 200, data: week(String(body.p_week_start)) })));
  const allowRateLimit = vi.fn(overrides.allowRateLimit ?? (async () => true));
  const deps: BookingSlotsDeps = {
    getBearerToken: (request) => request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null,
    getUserId: async (token) => (token ? (overrides.userId === undefined ? USER : overrides.userId) : null),
    // Like worker/index.ts json(): no-store unless the route says otherwise.
    json: (data, status = 200, extra = {}) => new Response(JSON.stringify(data), {
      status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...extra },
    }),
    allowRateLimit,
    cache: { CACHE_KV: kv },
    callSharedServiceRpc: (functionName, body) => Promise.resolve().then(() => rpc(functionName, body)),
    now: () => NOW,
  };
  return { deps, rpc, allowRateLimit };
}

function request(params: Record<string, string>, token: string | null = 'jwt'): Request {
  return new Request(`https://example.test${BOOKING_SLOTS_ROUTE}?${new URLSearchParams(params).toString()}`, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
}

const slotsQuery = (from: number, to: number, service = SERVICE) => ({ service, from: iso(from), to: iso(to) });

let logs: string[] = [];

beforeEach(() => {
  kvStore.clear();
  kvDown = false;
  vi.clearAllMocks();
  resetCircuitBreaker();
  resetRedisClient();
  logs = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => { logs.push(String(line)); });
});

afterEach(() => {
  vi.restoreAllMocks();
  // Whatever happened, no log line may carry the service id.
  for (const line of logs) expect(line).not.toContain(SERVICE);
});

describe('GET /api/bookings/slots — the gates, in order', () => {
  it('answers 401 without a session, before the limiter and the database', async () => {
    for (const { token, userId } of [{ token: null, userId: undefined }, { token: 'jwt', userId: null }]) {
      const { deps, rpc, allowRateLimit } = setup({ userId });
      const response = await handleBookingSlots(request(slotsQuery(NOW, NOW + DAY), token), deps);
      expect(response.status).toBe(401);
      expect(await response.json()).toEqual({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' });
      expect(allowRateLimit).not.toHaveBeenCalled();
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it('answers 429 when the limiter refuses or cannot answer, and counts malformed requests too', async () => {
    for (const allow of [async () => false, async () => { throw new Error('limiter down'); }]) {
      const { deps, rpc, allowRateLimit } = setup({ allowRateLimit: allow });
      // Malformed on purpose: the limit is checked before the query, so a flood of junk still counts.
      const response = await handleBookingSlots(request({ service: 'junk' }), deps);
      expect(response.status).toBe(429);
      expect(response.headers.get('Retry-After')).toBe('60');
      expect(await response.json()).toEqual({ error: 'Too many requests. Please slow down.', code: 'RATE_LIMITED', retryAfterSeconds: 60 });
      expect(allowRateLimit).toHaveBeenCalledWith(USER, 'booking-slots', 60, 120, 1);
      expect(rpc).not.toHaveBeenCalled();
    }
    expect(BOOKING_SLOTS_RATE).toEqual({ windowSeconds: 60, max: 120 });
  });

  it('answers 400 INVALID_INPUT for every malformed query, without a now and without the database', async () => {
    const cases: Array<Record<string, string>> = [
      { from: iso(NOW), to: iso(NOW + DAY) },                                            // no service
      slotsQuery(NOW, NOW + DAY, 'not-a-uuid'),
      slotsQuery(NOW, NOW + DAY, SERVICE.toUpperCase()),                                     // the uuid is lowercase
      slotsQuery(NOW, NOW + DAY, ` ${SERVICE}`),
      { service: SERVICE, to: iso(NOW + DAY) },                                          // no from
      { service: SERVICE, from: 'tomorrow', to: iso(NOW + DAY) },
      { service: SERVICE, from: '2026-10-21T10:00:00', to: '2026-10-22T10:00:00' },     // zone-less
      { service: SERVICE, from: '2026-10-21', to: '2026-10-22' },                        // dates, not instants
      { service: SERVICE, from: '2026-10-21T10:00:00z', to: '2026-10-22T10:00:00z' },
      slotsQuery(NOW + DAY, NOW + DAY),                                                      // to = from
      slotsQuery(NOW + 2 * DAY, NOW + DAY),                                                  // to < from
      slotsQuery(NOW, NOW + 8 * DAY + 1),                                                    // more than 8 days
      slotsQuery(NOW - 2 * DAY, NOW),                                                        // to = now
      slotsQuery(NOW - 3 * DAY, NOW - DAY),                                                  // all in the past
      slotsQuery(NOW + 365 * DAY, NOW + 366 * DAY + 60_000),                                 // beyond now + 366 days
    ];
    for (const params of cases) {
      const { deps, rpc } = setup();
      const response = await handleBookingSlots(request(params), deps);
      expect(response.status, JSON.stringify(params)).toBe(400);
      expect(await response.json()).toEqual({ error: 'Invalid booking times request.', code: 'INVALID_INPUT' });
      expect(rpc).not.toHaveBeenCalled();
    }
  });

  it('accepts the edges: exactly eight days, an offset other than Z, and up to now + 366 days', async () => {
    for (const params of [
      slotsQuery(NOW, NOW + 8 * DAY),
      { service: SERVICE, from: '2026-10-21T11:00:00+01:00', to: '2026-10-22T11:00:00+01:00' },
      slotsQuery(NOW + 365 * DAY, NOW + 366 * DAY),
    ]) {
      const { deps } = setup();
      expect((await handleBookingSlots(request(params), deps)).status, JSON.stringify(params)).toBe(200);
    }
  });
});

describe('GET /api/bookings/slots — the weeks read', () => {
  it('reads one UTC ISO week for a window inside it, as the service role through the semaphore', async () => {
    const { deps, rpc } = setup();
    const response = await handleBookingSlots(request(slotsQuery(NOW, NOW + 2 * DAY)), deps);
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('booking_slots_shared', { p_service_id: SERVICE, p_week_start: WEEK });
  });

  it('reads both weeks for a window across a Monday', async () => {
    const { deps, rpc } = setup();
    const response = await handleBookingSlots(request(slotsQuery(Date.parse('2026-10-24T00:00:00Z'), Date.parse('2026-10-27T00:00:00Z'))), deps);
    expect(response.status).toBe(200);
    expect(rpc.mock.calls.map(([, body]) => body.p_week_start).sort()).toEqual([WEEK, NEXT_WEEK]);
  });

  it('reads every ISO week an eight-day window touches: a Sunday start reaches three weeks, never a gap', async () => {
    // Sunday 2026-10-25 00:01Z to Monday 2026-11-02 00:01Z is exactly eight days, and it touches
    // three Mondays' weeks: a two-week read would leave the last minute of the window unread.
    const { deps, rpc, allowRateLimit } = setup();
    const response = await handleBookingSlots(request(slotsQuery(Date.parse('2026-10-25T00:01:00Z'), Date.parse('2026-11-02T00:01:00Z'))), deps);
    expect(response.status).toBe(200);
    expect(rpc.mock.calls.map(([, body]) => body.p_week_start).sort()).toEqual([WEEK, NEXT_WEEK, '2026-11-02']);
    // Each week read is charged: one before the query is read, the two others after.
    expect(allowRateLimit.mock.calls.map((call) => call[4])).toEqual([1, 2]);
  });

  it('refuses a multi-week read the limiter cannot pay for, before the database', async () => {
    let charges = 0;
    // The first charge (before the query) passes; the extra week does not.
    const { deps, rpc } = setup({ allowRateLimit: async () => (charges += 1) === 1 });
    const response = await handleBookingSlots(request(slotsQuery(Date.parse('2026-10-24T00:00:00Z'), Date.parse('2026-10-27T00:00:00Z'))), deps);
    expect(response.status).toBe(429);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('a window ending exactly on Monday 00:00Z does not read the next week', async () => {
    const { deps, rpc } = setup();
    await handleBookingSlots(request(slotsQuery(NOW, Date.parse('2026-10-26T00:00:00Z'))), deps);
    expect(rpc.mock.calls.map(([, body]) => body.p_week_start)).toEqual([WEEK]);
  });

  it('clamps from to the Worker’s last minute: an earlier week is not read and older times are not served', async () => {
    const slots = [iso(NOW - 2 * 60_000), iso(NOW - 30_000), iso(NOW + 60 * 60_000)];
    const { deps, rpc } = setup({ rpc: (_fn, body) => ({ ok: true, status: 200, data: week(String(body.p_week_start), { slots }) }) });
    // Eight days back to one ahead: without the clamp the week of 2026-10-12 would be read too.
    const response = await handleBookingSlots(request(slotsQuery(NOW - 7 * DAY, NOW + DAY)), deps);
    expect(rpc.mock.calls.map(([, body]) => body.p_week_start)).toEqual([WEEK]);
    expect((await response.json() as { slots: string[] }).slots).toEqual([iso(NOW - 30_000), iso(NOW + 60 * 60_000)]);
  });
});

describe('GET /api/bookings/slots — the shared cache', () => {
  it('a miss calls the RPC once and stores the week; the next viewer is served from the cache', async () => {
    const { deps, rpc } = setup();
    expect((await handleBookingSlots(request(slotsQuery(NOW, NOW + DAY)), deps)).status).toBe(200);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(JSON.parse(kvStore.get(cacheKey(WEEK))!).value).toEqual(week(WEEK));

    const other = setup({ userId: '33333333-3333-4333-8333-333333333333' });
    expect((await handleBookingSlots(request(slotsQuery(NOW, NOW + DAY), 'another-jwt'), other.deps)).status).toBe(200);
    expect(other.rpc).not.toHaveBeenCalled();
  });

  it('a hit makes no RPC', async () => {
    kvStore.set(cacheKey(WEEK), JSON.stringify({ value: week(WEEK, { slots: ['2026-10-22T09:00:00+00:00'] }), expiresAt: Date.now() + 60_000 }));
    const { deps, rpc } = setup();
    const response = await handleBookingSlots(request(slotsQuery(NOW, NOW + DAY)), deps);
    expect(rpc).not.toHaveBeenCalled();
    expect((await response.json() as { slots: string[] }).slots).toEqual(['2026-10-22T09:00:00+00:00']);
  });

  it('a cached entry the validator refuses is a miss: the RPC answers and replaces it', async () => {
    kvStore.set(cacheKey(WEEK), JSON.stringify({ value: week(NEXT_WEEK), expiresAt: Date.now() + 60_000 }));
    const { deps, rpc } = setup();
    expect((await handleBookingSlots(request(slotsQuery(NOW, NOW + DAY)), deps)).status).toBe(200);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(JSON.parse(kvStore.get(cacheKey(WEEK))!).value).toEqual(week(WEEK));
  });

  it('a cache that fails falls back to the RPC', async () => {
    kvDown = true;
    const { deps, rpc } = setup();
    const response = await handleBookingSlots(request(slotsQuery(NOW, NOW + DAY)), deps);
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledTimes(1);
  });
});

describe('GET /api/bookings/slots — failures are numbers, never an empty week', () => {
  const failing = async (rpc: Rpc) => {
    const { deps } = setup({ rpc });
    return handleBookingSlots(request(slotsQuery(NOW, NOW + DAY)), deps);
  };

  it('answers 503 with Retry-After 5 on a database 5xx, a timeout, a full queue or a network failure — and caches nothing', async () => {
    for (const rpc of [
      () => ({ ok: false, status: 500, data: { message: 'boom' } }),
      () => ({ ok: false, status: 503, data: { error: 'RPC queue full.' } }),
      () => ({ ok: false, status: 504, data: { error: 'RPC upstream timeout.' } }),
      () => Promise.reject(new TypeError('network')),
    ] satisfies Rpc[]) {
      const response = await failing(rpc);
      expect(response.status).toBe(503);
      expect(response.headers.get('Retry-After')).toBe('5');
      expect(await response.json()).toEqual({ error: 'Booking times are temporarily unavailable.', code: 'SERVER_ERROR' });
    }
    expect(kvStore.size).toBe(0);
  });

  it('answers 500 without Retry-After when the database refuses what the route asked (a contract bug), and logs it without ids', async () => {
    for (const status of [400, 404, 422]) {
      const response = await failing(() => ({ ok: false, status, data: { code: String(status), hint: 'booking_range_invalid' } }));
      expect(response.status).toBe(500);
      expect(response.headers.get('Retry-After')).toBeNull();
      expect(await response.json()).toEqual({ error: 'Booking times are temporarily unavailable.', code: 'SERVER_ERROR' });
    }
    const lines = logs.map((line) => JSON.parse(line)).filter((line) => line.msg === 'booking_slots');
    expect(lines).toEqual([
      { msg: 'booking_slots', status: 500, reason: 'contract', rpcStatus: 400 },
      { msg: 'booking_slots', status: 500, reason: 'contract', rpcStatus: 404 },
      { msg: 'booking_slots', status: 500, reason: 'contract', rpcStatus: 422 },
    ]);
    expect(kvStore.size).toBe(0);
  });

  it('answers 503 for a payload the validator refuses, and never caches it', async () => {
    const bad: unknown[] = [
      null,
      [],
      'week',
      week(NEXT_WEEK),                                                                   // another week than asked
      week(WEEK, { slots: ['2026-10-22T09:00:00'] }),                                    // a zone-less instant
      week(WEEK, { slots: [1792575000000] }),
      week(WEEK, { reason: 'no_schedule' }),                                             // bookable with a reason
      week(WEEK, { time_zone: null }),                                                   // bookable without a zone
      week(WEEK, { horizon_ends_at: null }),
      week(WEEK, { session_minutes: 0 }),
      week(WEEK, { session_minutes: 1.5 }),
      week(WEEK, { reason: 'closed', bookable: false }),
      week(WEEK, { bookable: false, reason: 'unavailable', time_zone: null, session_minutes: null, horizon_ends_at: null, slots: [iso(NOW + DAY)] }),
      week(WEEK, { bookable: false, reason: 'unavailable', time_zone: 'Europe/Lisbon', session_minutes: null, horizon_ends_at: null }),
      week(WEEK, { bookable: false, reason: 'no_schedule', session_minutes: null, horizon_ends_at: null }),
      week(WEEK, { bookable: false, reason: 'no_schedule', horizon_ends_at: null, slots: [iso(NOW + DAY)] }),
      { ...week(WEEK), slots: undefined },
    ];
    for (const data of bad) {
      const response = await failing(() => ({ ok: true, status: 200, data }));
      expect(response.status, JSON.stringify(data)).toBe(503);
      expect(response.headers.get('Retry-After')).toBe('5');
    }
    expect(kvStore.size).toBe(0);
  });

  it('serves the two answers that are not bookable as they are', async () => {
    for (const data of [
      week(WEEK, { bookable: false, reason: 'unavailable', time_zone: null, session_minutes: null, horizon_ends_at: null }),
      week(WEEK, { bookable: false, reason: 'no_schedule', time_zone: null, horizon_ends_at: null }),
      week(WEEK, { bookable: false, reason: 'no_schedule', horizon_ends_at: null }),
    ]) {
      kvStore.clear();
      const response = await failing(() => ({ ok: true, status: 200, data }));
      expect(response.status).toBe(200);
      const { now: _now, ...body } = await response.json() as Record<string, unknown>;
      const { week_start: _week, ...expected } = data;
      expect(body).toEqual(expected);
    }
  });
});

describe('GET /api/bookings/slots — the answer', () => {
  it('merges two weeks: bookable only if both are, the first reason, the last week’s zone, length and horizon', async () => {
    const answers: Record<string, Record<string, unknown>> = {
      [WEEK]: week(WEEK, { slots: ['2026-10-25T09:00:00+00:00'], time_zone: 'Europe/Lisbon', session_minutes: 60, horizon_ends_at: '2027-01-19T10:00:00+00:00' }),
      [NEXT_WEEK]: week(NEXT_WEEK, { slots: ['2026-10-26T09:00:00+00:00'], time_zone: 'Africa/Luanda', session_minutes: 45, horizon_ends_at: '2027-01-19T10:00:01+00:00' }),
    };
    const across = slotsQuery(Date.parse('2026-10-24T00:00:00Z'), Date.parse('2026-10-27T00:00:00Z'));
    const read = async () => {
      const { deps } = setup({ rpc: (_fn, body) => ({ ok: true, status: 200, data: answers[String(body.p_week_start)] }) });
      kvStore.clear();
      return (await handleBookingSlots(request(across), deps)).json() as Promise<Record<string, unknown>>;
    };

    expect(await read()).toEqual({
      bookable: true, reason: null, time_zone: 'Africa/Luanda', session_minutes: 45, horizon_ends_at: '2027-01-19T10:00:01+00:00',
      slots: ['2026-10-25T09:00:00+00:00', '2026-10-26T09:00:00+00:00'], now: NOW_ISO,
    });

    answers[NEXT_WEEK] = week(NEXT_WEEK, { bookable: false, reason: 'no_schedule', time_zone: null, horizon_ends_at: null });
    // Not bookable means no times, even from a week cached before the change.
    expect(await read()).toMatchObject({ bookable: false, reason: 'no_schedule', time_zone: null, session_minutes: 60, horizon_ends_at: null, slots: [] });

    answers[WEEK] = week(WEEK, { bookable: false, reason: 'unavailable', time_zone: null, session_minutes: null, horizon_ends_at: null });
    expect(await read()).toMatchObject({ bookable: false, reason: 'unavailable', time_zone: null, session_minutes: 60, slots: [] });
  });

  it('serves every instant once, ascending by epoch (never by string), inside [from, to)', async () => {
    const from = NOW;
    const to = Date.parse('2026-10-23T10:00:00Z');
    const slots = [
      '2026-10-22T09:00:00+00:00',
      '2026-10-21T15:00:00+00:00',
      '2026-10-22T10:00:00+01:00',   // the same instant as 09:00Z: a duplicate
      '2026-10-21T09:30:00+00:00',   // before from
      '2026-10-21T10:00:00+00:00',   // exactly from: kept
      '2026-10-23T10:00:00+00:00',   // exactly to: left out
      '2026-10-21T23:00:00-05:00',   // 04:00Z on the 22nd: after 03:00Z, though it sorts before it as text
      '2026-10-22T03:00:00+00:00',
    ];
    const { deps } = setup({ rpc: (_fn, body) => ({ ok: true, status: 200, data: week(String(body.p_week_start), { slots }) }) });
    const response = await handleBookingSlots(request(slotsQuery(from, to)), deps);
    expect((await response.json() as { slots: string[] }).slots).toEqual([
      '2026-10-21T10:00:00+00:00',
      '2026-10-21T15:00:00+00:00',
      '2026-10-22T03:00:00+00:00',
      '2026-10-21T23:00:00-05:00',
      '2026-10-22T09:00:00+00:00',
    ]);
  });

  it('is private and never stored, carries exactly the contract’s keys and the Worker’s clock', async () => {
    const { deps } = setup();
    const response = await handleBookingSlots(request(slotsQuery(NOW, NOW + DAY)), deps);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    const body = await response.json() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['bookable', 'horizon_ends_at', 'now', 'reason', 'session_minutes', 'slots', 'time_zone']);
    expect(body.now).toBe(NOW_ISO);
  });
});

describe('readServiceSlots — the same shared weeks, for a caller inside the Worker (Panfilo.ai\'s booking tools)', () => {
  it('merges the weeks a window touches by epoch, from the cache the route fills, and reads each week once', async () => {
    const { deps, rpc } = setup({
      rpc: (_fn, body) => ({
        ok: true, status: 200,
        data: week(String(body.p_week_start), {
          slots: body.p_week_start === WEEK ? ['2026-10-25T09:00:00+00:00', '2026-10-21T08:00:00+00:00'] : ['2026-10-26T09:00:00+00:00'],
        }),
      }),
    });
    const from = Date.parse('2026-10-21T09:00:00Z');
    const to = Date.parse('2026-10-28T00:00:00Z');
    const answer = await readServiceSlots({ cache: deps.cache, callSharedServiceRpc: deps.callSharedServiceRpc }, SERVICE, from, to);
    // 08:00 is before the window, so it is out; the rest ascend across the two weeks.
    expect(answer).toMatchObject({ bookable: true, reason: null, time_zone: 'Europe/Lisbon', session_minutes: 60, slots: ['2026-10-25T09:00:00+00:00', '2026-10-26T09:00:00+00:00'] });
    expect(rpc).toHaveBeenCalledTimes(2);
    // The route, asked for the same weeks afterwards, is served from the cache this read filled.
    const response = await handleBookingSlots(request(slotsQuery(from, to)), deps);
    expect(response.status).toBe(200);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('says a service that takes no bookings has no times — never an empty week that looks like availability', async () => {
    const { deps } = setup({ rpc: (_fn, body) => ({ ok: true, status: 200, data: week(String(body.p_week_start), { bookable: false, reason: 'no_schedule', horizon_ends_at: null, slots: [] }) }) });
    const answer = await readServiceSlots({ cache: deps.cache, callSharedServiceRpc: deps.callSharedServiceRpc }, SERVICE, NOW, NOW + DAY);
    expect(answer).toMatchObject({ bookable: false, reason: 'no_schedule', slots: [] });
  });

  it('is null — not an empty answer — when a week cannot be read, when the payload is not a week, and for a bad id or window', async () => {
    const down = setup({ rpc: () => ({ ok: false, status: 503, data: null }) });
    const deps = { cache: down.deps.cache, callSharedServiceRpc: down.deps.callSharedServiceRpc };
    expect(await readServiceSlots(deps, SERVICE, NOW, NOW + DAY)).toBeNull();
    const junk = setup({ rpc: () => ({ ok: true, status: 200, data: { bookable: true } }) });
    expect(await readServiceSlots({ cache: junk.deps.cache, callSharedServiceRpc: junk.deps.callSharedServiceRpc }, SERVICE, NOW, NOW + DAY)).toBeNull();
    expect(await readServiceSlots(deps, 'not-a-uuid', NOW, NOW + DAY)).toBeNull();
    expect(await readServiceSlots(deps, SERVICE, NOW, NOW)).toBeNull();
    expect(down.rpc).toHaveBeenCalledTimes(1);
  });
});
