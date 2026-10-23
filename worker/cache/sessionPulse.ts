/**
 * Cache target: the session pulse (worker/session/pulse.ts) — the caller's own three badge flags.
 *
 * WHAT IS CACHED, AND UNDER WHICH KEY. One entry per account, keyed by the VERIFIED account id
 * (cacheKeys.sessionPulse). It holds exactly what `session_pulse()` returns for that account — three
 * booleans — and nothing about anyone else. It is per-viewer by construction: the route builds the
 * key from the token it verified and fills it with an answer the database computed under that same
 * token (SECURITY INVOKER, the caller's own row-level security), so no request can read or write
 * another account's entry.
 *
 * HOW IT STAYS RIGHT. Not by its TTL. The database drops the entry within seconds of any write
 * that can flip one of the flags (migration 20261015141000: a statement trigger on the four tables
 * the flags are read from posts the affected account ids to /api/internal/db-event, and
 * worker/events/pulseEvents.ts deletes these keys). The browser also asks past the cache right
 * after its own writes (`?fresh=1`). TTL.SESSION_PULSE is the safety net for an event that never
 * arrived: a lost event costs at most ten minutes of a stale badge.
 *
 * THE ONE FLAG THAT CHANGES WITHOUT A WRITE. A notification can be scheduled for later
 * (`notifications.scheduled_for`): row-level security hides it from its owner until it is due,
 * so it starts counting toward "unread" at a moment no write happens. The change event that
 * created it carries the due time; it is kept under cacheKeys.sessionPulseDue (due times only,
 * epoch seconds) and the flags entry is never kept past the next one.
 */

import { cacheGet, cacheInvalidateChecked, cacheSet } from './cache';
import { cacheKeys } from './keys';
import type { RedisEnv } from './redis';
import { TTL } from './ttl';

/**
 * The caller's next booked session, as session_pulse() answers it (migration 20261022150000): the one
 * approved booking, as the customer or the specialist, that runs within the next day. The browser
 * shows its countdown five minutes before the start (src/lib/nextSession.ts).
 */
export interface SessionPulseNextSession {
  booking_id: string;
  starts_at: string;
  ends_at: string;
  mode: 'video' | 'standard';
  role: 'client' | 'mentor';
  business_id: string;
  counterpart_id: string;
  counterpart_name: string | null;
  service_title: string | null;
}

export interface SessionPulseFlags {
  unread_messages: boolean;
  unread_notifications: boolean;
  pending_compliance: boolean;
  /** Absent from a database before 20261022150000 (and from entries cached before it): read as null. */
  next_session?: SessionPulseNextSession | null;
}

const FLAG_NAMES = ['pending_compliance', 'unread_messages', 'unread_notifications'] as const;
const NEXT_SESSION = 'next_session';
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** The longest name or title kept (the browser bounds them again, at 120). */
const NEXT_SESSION_TEXT_MAX = 200;

const isInstant = (value: unknown): value is string => typeof value === 'string' && value.length <= 40 && Number.isFinite(Date.parse(value));
const isShortTextOrNull = (value: unknown): value is string | null => value === null || (typeof value === 'string' && value.length <= NEXT_SESSION_TEXT_MAX);

/** The next session, positively: every field present and well formed, or it is not one. */
export function isNextSession(value: unknown): value is SessionPulseNextSession {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const row = value as Record<string, unknown>;
  return typeof row.booking_id === 'string' && UUID_RE.test(row.booking_id)
    && typeof row.business_id === 'string' && UUID_RE.test(row.business_id)
    && typeof row.counterpart_id === 'string' && UUID_RE.test(row.counterpart_id)
    && isInstant(row.starts_at) && isInstant(row.ends_at)
    && (row.mode === 'video' || row.mode === 'standard')
    && (row.role === 'client' || row.role === 'mentor')
    && isShortTextOrNull(row.counterpart_name) && isShortTextOrNull(row.service_title);
}

/**
 * Positive validation: an object with EXACTLY the three flags, each a boolean — plus, optionally,
 * `next_session`. Anything else — `null` (the function answers nothing without a session), `{}`
 * (what `callUserRpc` turns an unparseable body into), an error object from PostgREST, another
 * key — is not a pulse. The next session is a convenience riding on the pulse: a malformed one
 * is dropped by pulseFlagsOf, never a reason to fail the flags (the compliance gate reads them).
 */
export function isSessionPulseFlags(value: unknown): value is SessionPulseFlags {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const keys = Object.keys(value).filter((key) => key !== NEXT_SESSION).sort();
  if (keys.length !== FLAG_NAMES.length || keys.some((key, index) => key !== FLAG_NAMES[index])) return false;
  const row = value as Record<string, unknown>;
  return typeof row.unread_messages === 'boolean'
    && typeof row.unread_notifications === 'boolean'
    && typeof row.pending_compliance === 'boolean';
}

/**
 * A fresh object with the three flags and, when the answer carried one, the next session (null
 * when malformed) — never the object that came off the wire, field by field. Without the key (a
 * database before 20261022150000) the answer stays EXACTLY the three flags: browsers that predate
 * the key read nothing else.
 */
export function pulseFlagsOf(value: SessionPulseFlags): SessionPulseFlags {
  const flags: SessionPulseFlags = {
    unread_messages: value.unread_messages,
    unread_notifications: value.unread_notifications,
    pending_compliance: value.pending_compliance,
  };
  if (!(NEXT_SESSION in value)) return flags;
  const next = value.next_session;
  flags.next_session = isNextSession(next)
    ? {
      booking_id: next.booking_id, starts_at: next.starts_at, ends_at: next.ends_at, mode: next.mode, role: next.role,
      business_id: next.business_id, counterpart_id: next.counterpart_id, counterpart_name: next.counterpart_name, service_title: next.service_title,
    }
    : null;
  return flags;
}

/**
 * An entry is never kept past the end of the session it announces, so the session after it is
 * read at once rather than when the ten-minute safety net runs out. Seconds, or null when there
 * is no session to bound it (or it has already ended).
 */
export function nextSessionTtlCap(flags: SessionPulseFlags, nowMs: number): number | null {
  const next = flags.next_session;
  if (!next) return null;
  const msUntilEnd = Date.parse(next.ends_at) - nowMs;
  return msUntilEnd > 0 ? Math.max(1, Math.ceil(msUntilEnd / 1000)) : null;
}

/** Scheduled-notification due times kept per account (the trigger sends at most this many). */
export const SESSION_PULSE_MAX_DUE_TIMES = 16;
/** 2020-01-01 … 2100-01-01 in epoch seconds: anything outside is not a due time. */
const DUE_MIN_SECONDS = 1_577_836_800;
const DUE_MAX_SECONDS = 4_102_444_800;

export function isDueSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= DUE_MIN_SECONDS && value <= DUE_MAX_SECONDS;
}

export function isPulseDueList(value: unknown): value is number[] {
  return Array.isArray(value) && value.length <= SESSION_PULSE_MAX_DUE_TIMES && value.every(isDueSeconds);
}

/**
 * A due time stays "near" for two minutes after it passes: within that window the flags entry
 * lives at most TTL.SESSION_PULSE_SETTLE, so a database that is a little behind the Worker's clock
 * is asked again rather than trusted for ten minutes.
 */
export const SESSION_PULSE_DUE_GRACE_MS = 2 * 60_000;

/** How long a freshly read flags entry may live, given the account's scheduled due times. */
export function sessionPulseTtlSeconds(nowMs: number, due: readonly number[] | null): number {
  let ttl: number = TTL.SESSION_PULSE;
  for (const at of due ?? []) {
    const msUntil = at * 1000 - nowMs;
    if (msUntil <= -SESSION_PULSE_DUE_GRACE_MS) continue;
    const candidate = msUntil <= 0 ? TTL.SESSION_PULSE_SETTLE : Math.max(1, Math.ceil(msUntil / 1000));
    if (candidate < ttl) ttl = candidate;
  }
  return ttl;
}

export async function readCachedSessionPulse(env: RedisEnv, userId: string): Promise<SessionPulseFlags | null> {
  return cacheGet(env, cacheKeys.sessionPulse(userId), isSessionPulseFlags, 'session_pulse');
}

/** Best effort: a write that fails only means the next pulse asks the database again. */
export async function writeCachedSessionPulse(
  env: RedisEnv,
  userId: string,
  flags: SessionPulseFlags,
  ttlSeconds: number,
): Promise<boolean> {
  return cacheSet(env, cacheKeys.sessionPulse(userId), pulseFlagsOf(flags), ttlSeconds, 'session_pulse');
}

export async function readSessionPulseDue(env: RedisEnv, userId: string): Promise<number[] | null> {
  return cacheGet(env, cacheKeys.sessionPulseDue(userId), isPulseDueList, 'session_pulse_due');
}

/**
 * Replaces the account's due-time list with what the database just computed (an empty list
 * removes it). The lifetime covers the last due time even after cacheSet's subtractive jitter
 * (up to 10 %), plus a day. Returns false when the list could not be stored or removed.
 */
export async function writeSessionPulseDue(
  env: RedisEnv,
  userId: string,
  due: readonly number[],
  nowMs: number,
): Promise<boolean> {
  const future = [...new Set(due.filter(isDueSeconds))].sort((a, b) => a - b).slice(0, SESSION_PULSE_MAX_DUE_TIMES);
  const key = cacheKeys.sessionPulseDue(userId);
  if (future.length === 0 || future[future.length - 1] * 1000 <= nowMs) {
    const failed = await cacheInvalidateChecked(env, [key], 'session_pulse_due');
    return failed.length === 0;
  }
  const untilLastSeconds = Math.ceil((future[future.length - 1] * 1000 - nowMs) / 1000);
  const ttl = Math.ceil(untilLastSeconds / 0.9) + TTL.SESSION_PULSE_DUE_MARGIN;
  return cacheSet(env, key, future, ttl, 'session_pulse_due');
}

/**
 * Drops the flags entries of these accounts. Returns the account ids whose entry is NOT confirmed
 * gone (so the caller can retry exactly those). Never throws.
 */
export async function invalidateSessionPulses(env: RedisEnv, userIds: readonly string[]): Promise<string[]> {
  if (userIds.length === 0) return [];
  const keyOf = new Map(userIds.map((id) => [cacheKeys.sessionPulse(id), id]));
  const failedKeys = await cacheInvalidateChecked(env, [...keyOf.keys()], 'session_pulse');
  return failedKeys.map((key) => keyOf.get(key)).filter((id): id is string => typeof id === 'string');
}
