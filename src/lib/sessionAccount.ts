import { isMissingRpc, type RpcErrorLike } from './rpcFallback';
import { parseSessionPulse } from './sessionPulseFetch';
import type { SessionPulse } from './sessionPulseStore';

/**
 * What the app needs to know about the signed-in account before it can finish starting:
 * the profile row, whether the account is staff (and with which permissions), and the first
 * session pulse.
 *
 * Startup used to collect these through separate requests — the profile row (read twice,
 * once by each of two code paths that both fire at startup), the worker row (also twice),
 * a theme read and a language read that each first asked the Auth server who the user was,
 * three unread counts and a compliance check: about twelve requests before any content.
 * `session_bootstrap()` returns all of it in one.
 *
 * Pure on purpose (the client is injected — see sessionBootstrap.ts for the real wiring):
 * the rule that decides when the previous table reads are used instead is the part worth
 * testing, and it needs no network to test.
 */

export interface SessionAccount<Permission = string> {
  /** The caller's own row from `profiles_private`, or null if it could not be read. */
  profile: Record<string, any> | null;
  /** Null for the overwhelming majority of accounts, which are not staff. */
  worker: { permissions: Permission[] } | null;
  /** Null when the fallback reads were used — the pulse then fetches itself. */
  pulse: SessionPulse | null;
}

export interface SessionAccountIo<Permission = string> {
  /** `session_bootstrap()` — see supabase/migrations/20261005330000_session_bootstrap_and_pulse.sql. */
  rpc(): PromiseLike<{ data: unknown; error: RpcErrorLike | null }>;
  /** The profile row read directly. Resolves null on failure — a missing profile is renderable. */
  profile(userId: string): Promise<Record<string, any> | null>;
  /** The worker row read directly. Resolves null when the account is not staff, or on failure. */
  worker(userId: string): Promise<{ permissions: Permission[] } | null>;
}

function isRecord(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

/**
 * Reads the RPC's JSON for the account `userId`.
 *
 * The function derives the account from the caller's own token and takes no argument, so it
 * cannot be asked for somebody else's row. The id check below is not that boundary — it is
 * the guard that keeps an answer from being adopted by the wrong session if a sign-out and
 * sign-in ever overlap a request in flight.
 */
export function parseSessionBootstrap<Permission = string>(data: unknown, userId: string): SessionAccount<Permission> {
  if (!isRecord(data)) throw new Error('session_bootstrap returned an unexpected payload');

  let profile: Record<string, any> | null = null;
  if (isRecord(data.profile)) {
    if (data.profile.id !== userId) throw new Error('session_bootstrap answered for a different account');
    profile = data.profile;
  }

  let worker: { permissions: Permission[] } | null = null;
  if (isRecord(data.worker)) {
    worker = { permissions: Array.isArray(data.worker.permissions) ? data.worker.permissions as Permission[] : [] };
  }

  // The pulse is a convenience riding on this request. If it is malformed the account is
  // still good: report "no pulse" and let the pulse ask for itself.
  let pulse: SessionPulse | null = null;
  try {
    pulse = parseSessionPulse(data.pulse);
  } catch {
    pulse = null;
  }

  return { profile, worker, pulse };
}

export function createSessionAccountLoader<Permission = string>(io: SessionAccountIo<Permission>) {
  /** Same reasoning as the pulse fetcher: do not re-ask for a function known to be absent. */
  let rpcMissing = false;

  return async (userId: string): Promise<SessionAccount<Permission>> => {
    if (!rpcMissing) {
      const { data, error } = await io.rpc();
      if (!error) return parseSessionBootstrap<Permission>(data, userId);
      if (!isMissingRpc(error)) throw new Error(error.message || 'session_bootstrap failed');
      rpcMissing = true;
    }
    const [profile, worker] = await Promise.all([io.profile(userId), io.worker(userId)]);
    return { profile, worker, pulse: null };
  };
}
