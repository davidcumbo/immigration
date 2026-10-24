/**
 * Booking times — the HTTP route in the main Worker (worker/bookings/).
 *
 *   GET /api/bookings/slots?service=<uuid>&from=<iso>&to=<iso>
 *       → the service's free times inside [from, to), the business's zone, the session length,
 *         the booking horizon and `now`
 *
 * THE ONE BOOKING READ EVERY VISITOR MAKES NEVER REACHES POSTGRES PER VIEWER. The free times of
 * one service in one UTC ISO week (Monday 00:00Z) are the same for everybody — booking_slots_shared
 * reads no auth.uid(), no block and no ownership — so each week is one shared cache entry
 * (cacheKeys.bookingSlots, TTL.BOOKING_SLOTS, KV first), and on a miss the generator runs as the
 * service role through the shared-read semaphore (callSharedServiceRpc), which bounds concurrent
 * misses across every colo because KV has no stampede lock. Whether THIS viewer may book — their
 * own service, a block, a ban, compliance — is booking_menu's to show and booking_create's to
 * refuse: a per-viewer check here would put a database read on every slot view. There is no
 * cache-bypass parameter either; an instant the server refused is hidden by the picker instead.
 *
 * The checks run session (401) → per-user limit, failing closed (429) → query (400), so a flood of
 * malformed requests still counts against the limit. A week that cannot be read is a number, never
 * an empty week that would look like real availability: 503 with a Retry-After when the database,
 * the network or the semaphore cannot answer, or when the answer is not a week this code accepts
 * (such a payload is never cached); 500 when the database refuses what the route asked, which is
 * a contract bug. Logs are one line per failure and carry no id. Every 200 carries `now`, the
 * Worker's clock, which the browser's "today" follows instead of the device's.
 */

import { cacheGetOrSet } from '../cache/cache';
import { cacheKeys } from '../cache/keys';
import type { RedisEnv } from '../cache/redis';
import type { SharedServiceRpcFunction } from '../cache/rpc';
import { TTL } from '../cache/ttl';
import type { RpcResult } from '../supabaseRpc';

export const BOOKING_SLOTS_ROUTE = '/api/bookings/slots';
/** A picker reads one week per request and pages week by week: two a second is far above a person. */
export const BOOKING_SLOTS_RATE = { windowSeconds: 60, max: 120 } as const;

const DAY_MS = 86_400_000;
const WEEK_MS = 7 * DAY_MS;
/** A local week is at most 169 h (the week the clocks go back); eight days leaves room and no more. */
const MAX_SPAN_MS = 8 * DAY_MS;
/** max_advance_days is at most 365: nothing bookable lies beyond, and every week read stays inside the RPC's range. */
const MAX_AHEAD_MS = 366 * DAY_MS;
/** A picker asks from its own clock; the minute before the Worker's is read, not refused. */
const FROM_CLAMP_MS = 60_000;
const RETRY_AFTER_SECONDS = 5;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** ISO 8601 with 'Z' or an explicit offset: a zone-less time is a different instant on every device. */
const INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

export interface BookingSlotsDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string | null): Promise<string | null>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
  /** The strongly consistent per-account limiter (RateLimiter Durable Object); false = refuse. */
  allowRateLimit(userId: string, bucket: string, windowSeconds: number, max: number, cost?: number): Promise<boolean>;
  /** The tier the weeks are shared through (worker/cache/cache.ts: KV first). */
  cache: RedisEnv;
  /** worker/cache/rpc.ts callSharedServiceRpc. It RESOLVES on a non-2xx: every use checks `ok`. */
  callSharedServiceRpc(functionName: SharedServiceRpcFunction, body: Record<string, unknown>): Promise<RpcResult>;
  now?: () => number;
}

/** One week as booking_slots_shared answers it, which is also the cached value. */
interface SlotsWeek {
  bookable: boolean;
  reason: null | 'unavailable' | 'no_schedule';
  time_zone: string | null;
  session_minutes: number | null;
  week_start: string;
  horizon_ends_at: string | null;
  slots: string[];
}

interface SlotsQuery {
  serviceId: string;
  from: number;
  to: number;
}

const UNAUTHORIZED = { error: 'Invalid or expired session.', code: 'UNAUTHORIZED' };
const INVALID_INPUT = { error: 'Invalid booking times request.', code: 'INVALID_INPUT' };
const SERVER_ERROR = { error: 'Booking times are temporarily unavailable.', code: 'SERVER_ERROR' };

function logEvent(msg: string, fields: Record<string, unknown>): void {
  // Structured, payload-free: outcomes and statuses only — never a service id, a token or a body.
  console.log(JSON.stringify({ msg, ...fields }));
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Epoch milliseconds of an ISO 8601 instant that names its offset, or null. */
function parseInstant(value: unknown): number | null {
  if (typeof value !== 'string' || !INSTANT_RE.test(value)) return null;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : at;
}

/**
 * A week this code accepts, cached or fresh: the types of the contract, the week that was asked
 * for, and one set of facts per reason — so a half-built week is never served or shared.
 */
function isSlotsWeek(value: unknown, weekStart: string): value is SlotsWeek {
  if (!isRecord(value) || value.week_start !== weekStart) return false;
  const { bookable, reason, slots, time_zone: zone, session_minutes: minutes, horizon_ends_at: horizon } = value;
  if (!Array.isArray(slots) || !slots.every((slot) => parseInstant(slot) !== null)) return false;
  if (zone !== null && (typeof zone !== 'string' || zone === '')) return false;
  if (minutes !== null && !(typeof minutes === 'number' && Number.isInteger(minutes) && minutes > 0)) return false;
  if (horizon !== null && parseInstant(horizon) === null) return false;
  switch (reason) {
    case null:
      return bookable === true && zone !== null && minutes !== null && horizon !== null;
    case 'no_schedule':
      return bookable === false && minutes !== null && horizon === null && slots.length === 0;
    case 'unavailable':
      return bookable === false && zone === null && minutes === null && horizon === null && slots.length === 0;
    default:
      return false;
  }
}

/** The query checked, with `from` clamped to the Worker's last minute — or null for a 400. */
function readQuery(url: URL, now: number): SlotsQuery | null {
  const serviceId = url.searchParams.get('service') ?? '';
  const from = parseInstant(url.searchParams.get('from'));
  const to = parseInstant(url.searchParams.get('to'));
  if (!UUID_RE.test(serviceId) || from === null || to === null) return null;
  const span = to - from;
  if (span <= 0 || span > MAX_SPAN_MS || to <= now || to > now + MAX_AHEAD_MS) return null;
  return { serviceId, from: Math.max(from, now - FROM_CLAMP_MS), to };
}

/** The UTC ISO weeks (their Mondays, 'YYYY-MM-DD') that intersect [from, to), ascending. */
function weeksCovering(from: number, to: number): string[] {
  const day = Math.floor(from / DAY_MS) * DAY_MS;
  const weeks: string[] = [];
  // getUTCDay: Sunday 0 … Saturday 6; the ISO week starts on Monday.
  for (let monday = day - ((new Date(day).getUTCDay() + 6) % 7) * DAY_MS; monday < to; monday += WEEK_MS) {
    weeks.push(new Date(monday).toISOString().slice(0, 10));
  }
  return weeks;
}

/** The free times of one service in a window, as the route answers them (without `now`). */
export interface SlotsAnswer {
  bookable: boolean;
  reason: null | 'unavailable' | 'no_schedule';
  time_zone: string | null;
  session_minutes: number | null;
  horizon_ends_at: string | null;
  slots: string[];
}

/** Why a week could not be read. `contractBug`: the database refused what the route asked (500). */
class WeekReadError extends Error {
  readonly contractBug: boolean;
  readonly rpcStatus: number;

  constructor(contractBug: boolean, rpcStatus: number) {
    super('booking_slots_week_unavailable');
    this.contractBug = contractBug;
    this.rpcStatus = rpcStatus;
  }
}

function loadWeek(deps: Pick<BookingSlotsDeps, 'cache' | 'callSharedServiceRpc'>, serviceId: string, weekStart: string): Promise<SlotsWeek> {
  const validate = (value: unknown): value is SlotsWeek => isSlotsWeek(value, weekStart);
  return cacheGetOrSet<SlotsWeek>(deps.cache, {
    key: cacheKeys.bookingSlots(serviceId, weekStart),
    ttlSeconds: TTL.BOOKING_SLOTS,
    resource: 'booking_slots',
    validate,
    load: async () => {
      const result = await deps.callSharedServiceRpc('booking_slots_shared', { p_service_id: serviceId, p_week_start: weekStart }).catch(() => null);
      if (!result) throw new WeekReadError(false, 0);
      // A 4xx is the database (or the semaphore) refusing the request itself — a range, a name,
      // a missing function — which no retry fixes. Anything else not ok is the database's state.
      if (!result.ok) throw new WeekReadError(result.status >= 400 && result.status < 500, result.status);
      if (!validate(result.data)) throw new WeekReadError(false, result.status);
      return result.data;
    },
  });
}

/**
 * The weeks read, ascending, as one answer for [from, to): every instant once, in order, inside
 * the window by epoch (never by string); bookable only if every week is; the first reason; the
 * zone, the session length and the horizon of the last week.
 */
function mergeWeeks(weeks: readonly SlotsWeek[], from: number, to: number): SlotsAnswer {
  const seen = new Set<number>();
  const slots: Array<{ at: number; iso: string }> = [];
  for (const week of weeks) {
    for (const iso of week.slots) {
      const at = parseInstant(iso);
      if (at === null || at < from || at >= to || seen.has(at)) continue;
      seen.add(at);
      slots.push({ at, iso });
    }
  }
  slots.sort((a, b) => a.at - b.at);
  const last = weeks[weeks.length - 1];
  // Two weeks cached a minute apart can disagree (a pause in between): not bookable means no times.
  const bookable = weeks.every((week) => week.bookable);
  return {
    bookable,
    reason: weeks.find((week) => week.reason !== null)?.reason ?? null,
    time_zone: last.time_zone,
    session_minutes: last.session_minutes,
    horizon_ends_at: last.horizon_ends_at,
    slots: bookable ? slots.map((slot) => slot.iso) : [],
  };
}

function weekFailure(deps: BookingSlotsDeps, error: unknown): Response {
  const rpcStatus = error instanceof WeekReadError ? error.rpcStatus : 0;
  if (error instanceof WeekReadError && error.contractBug) {
    logEvent('booking_slots', { status: 500, reason: 'contract', rpcStatus });
    return deps.json(SERVER_ERROR, 500);
  }
  logEvent('booking_slots', { status: 503, rpcStatus });
  return deps.json(SERVER_ERROR, 503, { 'Retry-After': String(RETRY_AFTER_SECONDS) });
}

export async function handleBookingSlots(request: Request, deps: BookingSlotsDeps): Promise<Response> {
  const token = deps.getBearerToken(request);
  const userId = await deps.getUserId(token);
  if (!userId || !token) return deps.json(UNAUTHORIZED, 401);

  // Fail closed: a limiter that cannot answer refuses (a slot read is cheap to retry). Counted before
  // the query is read, so a flood of junk counts too; every further week a request names is charged
  // as well, since each can be a cache miss that reaches the database.
  const limited = (cost: number) => deps.allowRateLimit(userId, 'booking-slots', BOOKING_SLOTS_RATE.windowSeconds, BOOKING_SLOTS_RATE.max, cost)
    .then((allowed) => !allowed, () => true);
  const rateLimited = () => deps.json(
    { error: 'Too many requests. Please slow down.', code: 'RATE_LIMITED', retryAfterSeconds: BOOKING_SLOTS_RATE.windowSeconds },
    429,
    { 'Retry-After': String(BOOKING_SLOTS_RATE.windowSeconds) },
  );
  if (await limited(1)) return rateLimited();

  const clock = deps.now ?? Date.now;
  const query = readQuery(new URL(request.url), clock());
  if (!query) return deps.json(INVALID_INPUT, 400);
  const weekStarts = weeksCovering(query.from, query.to);
  if (weekStarts.length > 1 && await limited(weekStarts.length - 1)) return rateLimited();

  let weeks: SlotsWeek[];
  try {
    weeks = await Promise.all(weekStarts.map((weekStart) => loadWeek(deps, query.serviceId, weekStart)));
  } catch (error) {
    return weekFailure(deps, error);
  }
  return deps.json(
    { ...mergeWeeks(weeks, query.from, query.to), now: new Date(clock()).toISOString() },
    200,
    { 'Cache-Control': 'no-store' },
  );
}

/**
 * The same free times the route serves, for a caller inside the Worker (Panfilo.ai's booking
 * tools): the shared weeks of the cache, never a per-viewer read. null when a week cannot be read
 * — never an empty answer that would look like a service with no free time. The window is the
 * caller's to bound (the tools keep it to two weeks).
 */
export async function readServiceSlots(
  deps: Pick<BookingSlotsDeps, 'cache' | 'callSharedServiceRpc'>,
  serviceId: string,
  from: number,
  to: number,
): Promise<SlotsAnswer | null> {
  if (!UUID_RE.test(serviceId) || !(to > from)) return null;
  try {
    const weeks = await Promise.all(weeksCovering(from, to).map((weekStart) => loadWeek(deps, serviceId, weekStart)));
    return weeks.length > 0 ? mergeWeeks(weeks, from, to) : null;
  } catch {
    return null;
  }
}
