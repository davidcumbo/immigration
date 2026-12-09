/**
 * GET /api/session/pulse — the session pulse, answered at the edge.
 *
 * WHY. Every signed-in browser tab that is visible asks `session_pulse()` once a minute
 * (src/lib/sessionPulseStore.ts): "do I have unread messages, unread notifications, a pending
 * compliance demand". Straight to PostgREST, that is the largest periodic load on Postgres at
 * scale — 100 000 visible tabs are ~1 670 calls a second, against a measured knee of 200–300 —
 * and almost every answer is the same as the minute before.
 *
 * WHAT THIS DOES. Answers from a per-account cache entry (worker/cache/sessionPulse.ts) and asks
 * the database only when the entry is missing: after a write that can flip a flag (the database
 * drops the entry — migration 20261015141000, worker/events/pulseEvents.ts), when the browser has
 * just written one of these facts itself (`?fresh=1`), when a scheduled notification falls due,
 * or at the latest every ten minutes as a safety net.
 *
 *   hit    one KV read; Postgres is not asked
 *   miss   `session_pulse()` AS THE CALLER (their JWT; SECURITY INVOKER, their own RLS), validated
 *          positively, stored under the verified account id, returned
 *   fresh  the same as a miss, without looking at the cache first
 *
 * FAILS CLOSED, NEVER OPEN. These flags decide whether the compliance gate locks the app, so the
 * route never guesses: switched off or outside the rollout → 404 PULSE_EDGE_OFF; the limiter
 * missing or broken → 503; the database answer not EXACTLY three booleans (`callUserRpc` resolves
 * on a non-2xx and turns an unparseable body into `{}`) → 503. On every one of these the browser
 * asks `session_pulse()` directly, as it did before this route existed (src/lib/sessionPulseFetch.ts).
 * The one key allowed beside the flags is `next_session` (migration 20261022150000), the caller's
 * next booked session for the countdown: passed on when well formed, dropped (null) when not —
 * never a reason to fail the flags.
 *
 * AUTHENTICATION (SESSION_PULSE_AUTH, an owner decision — docs/runbooks/session-pulse.md):
 *   "platform" (default) the platform's ordinary getUserId; AUTH_REMOTE_CHECK applies. In "always"
 *              and "shared" modes an idle tab's pulse usually lands after the minute its token was
 *              last confirmed, so nearly every pulse costs one Supabase Auth /user call (five small
 *              auth-schema reads) and, in "shared", one KV write of the verdict.
 *   "local"    the ES256 signature and expiry, verified here (worker/index.ts verifyAccessTokenLocally;
 *              keys unavailable → the platform check). The same trust as the direct PostgREST call
 *              this route replaces, which also verifies the JWT locally: the answer is the caller's
 *              own three flags, and a miss reads them with the caller's own token under their RLS.
 *              A revoked session can read its own flags until its token expires (≤ 1 h), exactly as
 *              it can through PostgREST today.
 *
 * HOW LONG AN ANSWER IS KEPT (sessionPulseEntryTtl): ten minutes at most; never past the next
 * scheduled notification's due time; two minutes when it says "unread messages: yes" (reading a
 * message is the one flip nothing announces, TTL.SESSION_PULSE_UNREAD_MESSAGES); and only
 * TTL.SESSION_PULSE_SETTLE when the database read took longer than SESSION_PULSE_SLOW_READ_MS,
 * because a slow answer may predate a write whose invalidation already ran (the drop waits 2 s);
 * and never past the end of the next session it announces (nextSessionTtlCap).
 */

import { inRollout, parseRolloutPercent } from '../platform/rollout';
import { callUserRpc, type SupabaseRpcEnv } from '../supabaseRpc';
import type { RedisEnv } from '../cache/redis';
import { TTL } from '../cache/ttl';
import {
  isSessionPulseFlags, nextSessionTtlCap, pulseFlagsOf, readCachedSessionPulse, readSessionPulseDue, sessionPulseTtlSeconds,
  writeCachedSessionPulse, type SessionPulseFlags,
} from '../cache/sessionPulse';
import { readUnreadCounterPair } from '../cache/unreadCounters';

export const SESSION_PULSE_ROUTE = '/api/session/pulse';
const ROLLOUT_FEATURE = 'session-pulse-edge';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface SessionPulseEnv extends RedisEnv, SupabaseRpcEnv {
  /** "off" (default) | "on" — answer the session pulse from the edge. */
  SESSION_PULSE_EDGE?: string;
  /** 0–100, share of accounts served while "on" (default 100). */
  SESSION_PULSE_EDGE_PERCENT?: string;
  /** "platform" (default) | "local" — how the route confirms the token. See the header. */
  SESSION_PULSE_AUTH?: string;
  /** Cloudflare rate-limit binding, per account. Absent → the route answers 503 (fail closed). */
  PULSE_RATE_LIMIT?: RateLimit;
}

export interface SessionPulseDeps {
  getBearerToken(request: Request): string | null;
  getUserId(token: string): Promise<string | null>;
  /**
   * Signature + expiry only (SESSION_PULSE_AUTH="local"); falls back to the platform check itself
   * when the keys cannot be loaded. Absent → getUserId is used whatever the mode says.
   */
  getUserIdLocal?(token: string): Promise<string | null>;
  json(data: unknown, status?: number, extra?: Record<string, string>): Response;
  now?: () => number;
}

export type PulseCacheState = 'hit' | 'miss' | 'fresh';

/** A database read slower than this may predate a write whose invalidation already ran. */
export const SESSION_PULSE_SLOW_READ_MS = 1_500;

export type SessionPulseAuthMode = 'platform' | 'local';

export function sessionPulseAuthMode(env: SessionPulseEnv): SessionPulseAuthMode {
  return (env.SESSION_PULSE_AUTH ?? 'platform').trim().toLowerCase() === 'local' ? 'local' : 'platform';
}

/**
 * How long a database answer may be cached, in seconds. Pure, so every cap is tested on its own:
 * the due-time cap (sessionPulseTtlSeconds), the unread-messages cap and the slow-read cap — the
 * smallest wins.
 */
export function sessionPulseEntryTtl(
  flags: SessionPulseFlags,
  nowMs: number,
  due: readonly number[] | null,
  readMs: number,
): number {
  let ttl = sessionPulseTtlSeconds(nowMs, due);
  if (flags.unread_messages) ttl = Math.min(ttl, TTL.SESSION_PULSE_UNREAD_MESSAGES);
  if (readMs > SESSION_PULSE_SLOW_READ_MS) ttl = Math.min(ttl, TTL.SESSION_PULSE_SETTLE);
  // Never past the end of the session the answer announces: the one after it is read at once.
  const sessionCap = nextSessionTtlCap(flags, nowMs);
  if (sessionCap !== null) ttl = Math.min(ttl, sessionCap);
  return ttl;
}

export function sessionPulseEdgeOn(env: SessionPulseEnv): boolean {
  return (env.SESSION_PULSE_EDGE ?? 'off').trim().toLowerCase() === 'on';
}

export function sessionPulseEdgeServes(env: SessionPulseEnv, userId: string): boolean {
  return sessionPulseEdgeOn(env)
    && inRollout(ROLLOUT_FEATURE, userId, parseRolloutPercent(env.SESSION_PULSE_EDGE_PERCENT, 100));
}

/** Per account. Missing or throwing → "unavailable", which the route turns into 503: fail closed. */
async function pulseRateLimit(env: SessionPulseEnv, userId: string): Promise<'ok' | 'limited' | 'unavailable'> {
  if (!env.PULSE_RATE_LIMIT) return 'unavailable';
  try {
    const { success } = await env.PULSE_RATE_LIMIT.limit({ key: `pulse:${userId}` });
    return success ? 'ok' : 'limited';
  } catch {
    return 'unavailable';
  }
}

/** The account the token belongs to, confirmed the way SESSION_PULSE_AUTH says; null → 401. */
function verifiedAccount(env: SessionPulseEnv, deps: SessionPulseDeps, token: string): Promise<string | null> {
  return sessionPulseAuthMode(env) === 'local' && deps.getUserIdLocal
    ? deps.getUserIdLocal(token)
    : deps.getUserId(token);
}

function unavailable(deps: SessionPulseDeps, reason: string): Response {
  // One payload-free line: never an account id, a token or a flag.
  console.log(JSON.stringify({ msg: 'session_pulse_unavailable', reason }));
  return deps.json({ error: 'Pulse unavailable.', code: 'PULSE_UNAVAILABLE' }, 503, { 'Retry-After': '60' });
}

/**
 * Booleans from the pulse cache / RPC, plus optional precomputed counts from Redis/KV
 * (worker/cache/unreadCounters.ts). Counts are never stored inside the pulse cache entry —
 * they are read live so a queued bump is visible on the next pulse without waiting for TTL.
 */
async function answer(
  env: SessionPulseEnv,
  deps: SessionPulseDeps,
  flags: SessionPulseFlags,
  state: PulseCacheState,
  userId: string,
): Promise<Response> {
  const body: Record<string, unknown> = { ...pulseFlagsOf(flags) };
  const counts = await readUnreadCounterPair(env, userId);
  if (counts.unread_messages_count != null) body.unread_messages_count = counts.unread_messages_count;
  if (counts.unread_notifications_count != null) body.unread_notifications_count = counts.unread_notifications_count;
  return deps.json(body, 200, { 'X-Pulse-Cache': state });
}

export async function handleSessionPulse(
  request: Request,
  env: SessionPulseEnv,
  deps: SessionPulseDeps,
): Promise<Response> {
  // Switched off: the route does not exist, and nothing — not even the token — is looked at, so an
  // "off" route costs no confirmation against Supabase Auth. The browser remembers the 404.
  if (!sessionPulseEdgeOn(env)) return deps.json({ error: 'Not found.', code: 'PULSE_EDGE_OFF' }, 404);

  const token = deps.getBearerToken(request);
  if (!token) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  const userId = await verifiedAccount(env, deps, token);
  if (!userId) return deps.json({ error: 'Invalid or expired session.', code: 'UNAUTHORIZED' }, 401);
  // The id becomes a cache key (worker/cache/keys.ts rule 2: opaque uuids only).
  if (!UUID_RE.test(userId)) return unavailable(deps, 'subject');

  if (!sessionPulseEdgeServes(env, userId)) return deps.json({ error: 'Not found.', code: 'PULSE_EDGE_OFF' }, 404);

  const limit = await pulseRateLimit(env, userId);
  if (limit === 'unavailable') return unavailable(deps, 'rate_limiter');
  if (limit === 'limited') {
    return deps.json({ error: 'Too many requests.', code: 'RATE_LIMITED', retryAfterSeconds: 60 }, 429, { 'Retry-After': '60' });
  }

  const fresh = new URL(request.url).searchParams.get('fresh') === '1';
  if (!fresh) {
    const cached = await readCachedSessionPulse(env, userId);
    if (cached) return answer(env, deps, cached, 'hit', userId);
  }

  const clock = deps.now ?? Date.now;
  const startedAt = clock();
  let result: Awaited<ReturnType<typeof callUserRpc>>;
  let due: number[] | null;
  try {
    // The due-time list is read beside the database call, so it costs no latency.
    [result, due] = await Promise.all([
      callUserRpc('session_pulse', {}, token, env),
      readSessionPulseDue(env, userId),
    ]);
  } catch {
    return unavailable(deps, 'rpc_failed');
  }
  if (!result.ok) return unavailable(deps, `rpc_status_${result.status}`);
  if (!isSessionPulseFlags(result.data)) return unavailable(deps, 'rpc_shape');

  const flags = pulseFlagsOf(result.data);
  const now = clock();
  const ttl = sessionPulseEntryTtl(flags, now, due, now - startedAt);
  // Awaited, but a failed write is ignored: it only means the next pulse asks the database again.
  await writeCachedSessionPulse(env, userId, flags, ttl);
  return answer(env, deps, flags, fresh ? 'fresh' : 'miss', userId);
}
