/**
 * Session-pulse change events: the database telling the edge whose badge flags may have changed.
 *
 *   statement trigger on direct_messages / admin_user_messages / notifications / compliance_demands
 *     ─▶ pg_net ─▶ POST /api/internal/db-event (HMAC-signed, worker/events/dbEvents.ts)
 *     ─▶ here: drop those accounts' cached pulses (worker/cache/sessionPulse.ts)
 *
 * The database half is migration 20261009260000. It sends one event per STATEMENT, not per row,
 * and only for the accounts whose flag actually flipped (a second unread message to someone who
 * already has one changes nothing and sends nothing), so a chat burst or a "mark everything read"
 * costs one event. Bulk statements are chunked to PULSE_EVENT_MAX_MEMBERS accounts per event.
 *
 * TRUST. The signature has already been verified by handleDbEvent before anything here runs. The
 * payload is still treated as untrusted: the table and operation come from a closed set, every
 * account id must be a uuid, the lists are bounded, and the only effect is deleting cache keys
 * built from those ids (and storing a list of due times). Nothing in an event is ever served to
 * anyone. No message, notification or demand content travels in it — only ids and times.
 *
 * WHY THE DELETE WAITS TWO SECONDS. A pulse request that read the database just BEFORE the write
 * committed can store its (old) answer just AFTER an immediate delete, and that stale answer would
 * then live for the full safety TTL. Deleting a couple of seconds after the event closes that
 * window; the badge itself is still corrected within the browser's next minute.
 */

import type { RedisEnv } from '../cache/redis';
import { SESSION_PULSE_MAX_DUE_TIMES, invalidateSessionPulses, isDueSeconds, writeSessionPulseDue } from '../cache/sessionPulse';

export const PULSE_EVENT_KIND = 'session_pulse';
/** The trigger chunks bulk statements to this many accounts per event (the body stays far below 16 KB). */
export const PULSE_EVENT_MAX_MEMBERS = 100;
/** Accounts per event whose scheduled-notification due list is replaced. */
export const PULSE_EVENT_MAX_DUE_MEMBERS = 20;
export const PULSE_INVALIDATE_DELAY_MS = 2_000;
/** Workers KV refuses a second write to one key within about a second: retry once, later. */
export const PULSE_INVALIDATE_RETRY_MS = 1_500;

export type PulseEventTable = 'direct_messages' | 'admin_user_messages' | 'notifications' | 'compliance_demands';
const TABLES = new Set<string>(['direct_messages', 'admin_user_messages', 'notifications', 'compliance_demands']);
const OPS = new Set(['INSERT', 'UPDATE', 'DELETE']);
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface PulseEvent {
  table: PulseEventTable;
  op: 'INSERT' | 'UPDATE' | 'DELETE';
  /** Accounts whose cached pulse must be dropped. Lower-case, de-duplicated. */
  members: string[];
  /** Accounts whose due-time list is replaced (an empty list removes it). */
  due: Map<string, number[]>;
}

export function isPulseEventBody(body: unknown): boolean {
  return !!body && typeof body === 'object' && !Array.isArray(body) && (body as Record<string, unknown>).kind === PULSE_EVENT_KIND;
}

/** The trigger's shape, or null. Refuses rather than trims anything outside the bounds. */
export function parsePulseEvent(body: unknown): PulseEvent | null {
  if (!isPulseEventBody(body)) return null;
  const raw = body as Record<string, unknown>;
  if (raw.v !== 1) return null;
  if (typeof raw.table !== 'string' || !TABLES.has(raw.table)) return null;
  if (typeof raw.op !== 'string' || !OPS.has(raw.op)) return null;

  if (!Array.isArray(raw.members) || raw.members.length > PULSE_EVENT_MAX_MEMBERS) return null;
  const members = new Set<string>();
  for (const id of raw.members) {
    if (typeof id !== 'string' || !UUID_RE.test(id)) return null;
    members.add(id.toLowerCase());
  }

  const due = new Map<string, number[]>();
  if (raw.due !== undefined && raw.due !== null) {
    if (typeof raw.due !== 'object' || Array.isArray(raw.due)) return null;
    const entries = Object.entries(raw.due as Record<string, unknown>);
    if (entries.length > PULSE_EVENT_MAX_DUE_MEMBERS) return null;
    for (const [id, times] of entries) {
      if (!UUID_RE.test(id)) return null;
      if (!Array.isArray(times) || times.length > SESSION_PULSE_MAX_DUE_TIMES || !times.every(isDueSeconds)) return null;
      due.set(id.toLowerCase(), times as number[]);
    }
  }
  // A changed due list changes how long the cached flags may live, so those entries go too.
  for (const id of due.keys()) members.add(id);
  if (members.size === 0) return null;

  return { table: raw.table as PulseEventTable, op: raw.op as PulseEvent['op'], members: [...members], due };
}

export interface PulseEventOutcome {
  /** Accounts whose cached pulse was dropped. */
  invalidated: number;
  /** Accounts whose cached pulse could not be confirmed dropped after the retry. */
  failed: number;
  /** Due-time lists replaced. */
  due: number;
}

export interface PulseEventDeps {
  now: () => number;
  sleep: (ms: number) => Promise<void>;
}

export async function applyPulseEvent(env: RedisEnv, event: PulseEvent, deps: PulseEventDeps): Promise<PulseEventOutcome> {
  // Due lists first, so a pulse that misses right after this already caps its entry by them.
  let dueWritten = 0;
  for (const [userId, times] of event.due) {
    if (await writeSessionPulseDue(env, userId, times, deps.now())) dueWritten += 1;
  }

  await deps.sleep(PULSE_INVALIDATE_DELAY_MS);
  let failed = await invalidateSessionPulses(env, event.members);
  if (failed.length > 0) {
    await deps.sleep(PULSE_INVALIDATE_RETRY_MS);
    failed = await invalidateSessionPulses(env, failed);
  }
  return { invalidated: event.members.length - failed.length, failed: failed.length, due: dueWritten };
}
