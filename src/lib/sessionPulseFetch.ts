import { isMissingRpc, type RpcErrorLike } from './rpcFallback';
import { parseNextSession } from './nextSession';
import type { SessionPulse, SessionPulseFetcher } from './sessionPulseStore';
import { platformUrl } from './platform';

/**
 * How a pulse is read: the edge first, then one RPC, with the table reads it replaces kept as
 * the last fallback.
 *
 *   1. GET /api/session/pulse (worker/session/pulse.ts) — the same three flags from a per-account
 *      cache the database invalidates, so Postgres is asked only when something changed.
 *   2. `session_pulse()` straight to PostgREST — what every pulse did before the route existed,
 *      and still what happens on ANY answer from the edge other than a valid pulse.
 *   3. Four `limit(1)` table reads, only while the function itself does not exist.
 *
 * Pure on purpose — the Supabase client and the network are passed in (see sessionPulse.ts for
 * the real wiring), so every fallback rule below can be tested without a network or a build env.
 */

export const SESSION_PULSE_EDGE_ROUTE = '/api/session/pulse';
/** After a 404/405 (the route is switched off, or this Worker predates it): skip it this long. */
export const EDGE_PULSE_OFF_RECHECK_MS = 10 * 60_000;
/**
 * After any other failure (5xx, 429, a network error, an answer that is not a pulse): go straight
 * to the RPC this long, so an incident at the edge costs one request per pulse, not two.
 */
export const EDGE_PULSE_COOLDOWN_MS = 2 * 60_000;

export type EdgePulseOutcome =
  | { kind: 'served'; pulse: SessionPulse }
  | { kind: 'off' }
  | { kind: 'unavailable' };

export interface SessionPulseIo {
  /** `session_pulse()` — see supabase/migrations/20261005330000_session_bootstrap_and_pulse.sql. */
  rpc(): PromiseLike<{ data: unknown; error: RpcErrorLike | null }>;
  /** The same three answers from the tables directly: what the app did before the RPC existed. */
  direct(userId: string): Promise<SessionPulse>;
  /** The Worker route (fetchEdgeSessionPulse). Optional: without it, the RPC as before. */
  edge?(options: { fresh: boolean }): Promise<EdgePulseOutcome>;
  /** Clock for the edge memory. Defaults to Date.now. */
  now?(): number;
}

/**
 * Reads the RPC's JSON. Strict: only a literal `true` lights a flag, and anything that is
 * not the expected object is an error rather than "nothing unread" — a malformed answer
 * must not silently switch every badge off.
 */
function parseOptionalCount(value: unknown): number | null {
  if (value == null) return null;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) return null;
  return value;
}

export function parseSessionPulse(data: unknown): SessionPulse {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('session_pulse returned an unexpected payload');
  }
  const row = data as Record<string, unknown>;
  return {
    unreadMessages: row.unread_messages === true,
    unreadNotifications: row.unread_notifications === true,
    pendingCompliance: row.pending_compliance === true,
    unreadMessagesCount: parseOptionalCount(row.unread_messages_count),
    unreadNotificationsCount: parseOptionalCount(row.unread_notifications_count),
    nextSession: parseNextSession(row.next_session),
  };
}

const EDGE_FLAGS = ['pending_compliance', 'unread_messages', 'unread_notifications'];
/** Optional beside the three flags: next session + Precomputed unread totals from the edge. */
const EDGE_OPTIONAL = new Set([
  'next_session',
  'unread_messages_count',
  'unread_notifications_count',
]);

/**
 * Reads the edge's JSON. Stricter than the RPC's parser, because a body that is not the route's
 * own answer (an HTML shell, an error object, `{}`) must send the pulse to the RPC instead of
 * being read as "nothing unread": EXACTLY the three flags, each a boolean — plus, optionally, the
 * next session and unread counts (malformed extras are dropped, never a failed pulse).
 */
export function parseEdgeSessionPulse(data: unknown): SessionPulse | null {
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const keys = Object.keys(data).filter((key) => !EDGE_OPTIONAL.has(key)).sort();
  if (keys.length !== EDGE_FLAGS.length || keys.some((key, index) => key !== EDGE_FLAGS[index])) return null;
  const row = data as Record<string, unknown>;
  if (typeof row.unread_messages !== 'boolean' || typeof row.unread_notifications !== 'boolean'
    || typeof row.pending_compliance !== 'boolean') return null;
  return {
    unreadMessages: row.unread_messages,
    unreadNotifications: row.unread_notifications,
    pendingCompliance: row.pending_compliance,
    unreadMessagesCount: parseOptionalCount(row.unread_messages_count),
    unreadNotificationsCount: parseOptionalCount(row.unread_notifications_count),
    nextSession: parseNextSession(row.next_session),
  };
}

export interface EdgePulseTransport {
  fetch: typeof fetch;
}

/**
 * One GET to the Worker. Never throws:
 *   200 + a valid pulse          served
 *   404 / 405                    off (switched off, outside the rollout, or an older Worker)
 *   anything else                unavailable (5xx, 429, 401, network, a body that is not a pulse)
 * `fresh` asks the Worker to read the database instead of its cache (this tab just wrote).
 */
export async function fetchEdgeSessionPulse(
  token: string,
  fresh: boolean,
  transport: EdgePulseTransport,
): Promise<EdgePulseOutcome> {
  let response: Response;
  try {
    response = await transport.fetch(platformUrl(fresh ? `${SESSION_PULSE_EDGE_ROUTE}?fresh=1` : SESSION_PULSE_EDGE_ROUTE), {
      method: 'GET',
      headers: { Accept: 'application/json', Authorization: `Bearer ${token}` },
      cache: 'no-store',
    });
  } catch {
    return { kind: 'unavailable' };
  }
  if (response.status === 404 || response.status === 405) return { kind: 'off' };
  if (!response.ok) return { kind: 'unavailable' };
  let body: unknown;
  try {
    body = await response.json();
  } catch {
    return { kind: 'unavailable' };
  }
  const pulse = parseEdgeSessionPulse(body);
  return pulse ? { kind: 'served', pulse } : { kind: 'unavailable' };
}

export function createSessionPulseFetcher(io: SessionPulseIo): SessionPulseFetcher {
  /**
   * Remembered for the life of the page once the function is found to be missing, so a tab
   * opened before the migration does not pay a guaranteed-404 request ahead of every pulse.
   * A reload (or the next deploy) asks again.
   */
  let rpcMissing = false;
  /** Until when the edge is skipped: switched off (10 min) or just failed (2 min). */
  let edgeOffUntil = 0;
  let edgeCooldownUntil = 0;

  return async (userId, options = {}) => {
    if (io.edge) {
      const now = io.now ? io.now() : Date.now();
      if (now >= edgeOffUntil && now >= edgeCooldownUntil) {
        let outcome: EdgePulseOutcome;
        try {
          outcome = await io.edge({ fresh: options.fresh === true });
        } catch {
          outcome = { kind: 'unavailable' };
        }
        if (outcome.kind === 'served') return outcome.pulse;
        if (outcome.kind === 'off') edgeOffUntil = now + EDGE_PULSE_OFF_RECHECK_MS;
        else edgeCooldownUntil = now + EDGE_PULSE_COOLDOWN_MS;
      }
    }

    if (!rpcMissing) {
      const { data, error } = await io.rpc();
      if (!error) return parseSessionPulse(data);
      if (!isMissingRpc(error)) throw new Error(error.message || 'session_pulse failed');
      rpcMissing = true;
    }
    return io.direct(userId);
  };
}
