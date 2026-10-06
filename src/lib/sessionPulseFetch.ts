import { isMissingRpc, type RpcErrorLike } from './rpcFallback';
import type { SessionPulse, SessionPulseFetcher } from './sessionPulseStore';

/**
 * How a pulse is read: one RPC, with the table reads it replaces kept as the fallback.
 *
 * Pure on purpose — the Supabase client is passed in (see sessionPulse.ts for the real
 * wiring), so the fallback rule below can be tested without a network or a build-time env.
 */

export interface SessionPulseIo {
  /** `session_pulse()` — see supabase/migrations/20261005330000_session_bootstrap_and_pulse.sql. */
  rpc(): PromiseLike<{ data: unknown; error: RpcErrorLike | null }>;
  /** The same three answers from the tables directly: what the app did before the RPC existed. */
  direct(userId: string): Promise<SessionPulse>;
}

/**
 * Reads the RPC's JSON. Strict: only a literal `true` lights a flag, and anything that is
 * not the expected object is an error rather than "nothing unread" — a malformed answer
 * must not silently switch every badge off.
 */
export function parseSessionPulse(data: unknown): SessionPulse {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('session_pulse returned an unexpected payload');
  }
  const row = data as Record<string, unknown>;
  return {
    unreadMessages: row.unread_messages === true,
    unreadNotifications: row.unread_notifications === true,
    pendingCompliance: row.pending_compliance === true,
  };
}

export function createSessionPulseFetcher(io: SessionPulseIo): SessionPulseFetcher {
  /**
   * Remembered for the life of the page once the function is found to be missing, so a tab
   * opened before the migration does not pay a guaranteed-404 request ahead of every pulse.
   * A reload (or the next deploy) asks again.
   */
  let rpcMissing = false;

  return async (userId) => {
    if (!rpcMissing) {
      const { data, error } = await io.rpc();
      if (!error) return parseSessionPulse(data);
      if (!isMissingRpc(error)) throw new Error(error.message || 'session_pulse failed');
      rpcMissing = true;
    }
    return io.direct(userId);
  };
}
