/**
 * Server-side limits for the auth gateway (worker/auth/gateway.ts). Pure state transitions —
 * the RateLimiter Durable Object (worker/index.ts, path "/auth-guard") stores one AuthGuardState
 * per key and applies these functions atomically, one request at a time.
 *
 * Two shapes:
 *   - a LOCK: free failures, then a growing wait after each further failure. Used for wrong
 *     passwords — per account+IP, per account across all IPs, and per IP across all accounts.
 *     A success clears it. Waits are capped and failures decay, so nobody is locked out for good:
 *     the lock slows guessing down, it never becomes a way to deny a real member their account.
 *   - ONCE: at most one action per interval — the daily password-recovery email.
 */

export interface AuthGuardState {
  failures: number;
  lastFailureAt: number;
  lockedUntil: number;
  lastOnceAt: number;
}

export interface LockPolicy {
  /** Failures allowed before the first wait. */
  freeFailures: number;
  /** Wait after each failure beyond the free ones, in seconds; the last value repeats. */
  lockSeconds: readonly number[];
  /** A quiet period this long since the last failure forgets them all. */
  decaySeconds: number;
}

export type AuthGuardOp =
  | { op: 'lock-check' }
  | { op: 'lock-fail'; policy: LockPolicy }
  | { op: 'lock-reset' }
  | { op: 'once-check'; intervalSeconds: number }
  | { op: 'once-mark' };

export interface AuthGuardResult {
  allowed: boolean;
  retryAfterSeconds: number;
  /** lock-fail only: failures still allowed before a wait starts (0 once waits apply). */
  freeFailuresLeft?: number;
}

export const EMPTY_GUARD_STATE: AuthGuardState = { failures: 0, lastFailureAt: 0, lockedUntil: 0, lastOnceAt: 0 };

const seconds = (ms: number) => Math.max(0, Math.ceil(ms / 1000));

export function isValidLockPolicy(policy: unknown): policy is LockPolicy {
  if (!policy || typeof policy !== 'object') return false;
  const p = policy as Record<string, unknown>;
  return Number.isInteger(p.freeFailures) && (p.freeFailures as number) >= 0 && (p.freeFailures as number) <= 1000
    && Array.isArray(p.lockSeconds) && p.lockSeconds.length > 0 && p.lockSeconds.length <= 16
    && p.lockSeconds.every((s) => Number.isInteger(s) && s >= 1 && s <= 86_400)
    && Number.isInteger(p.decaySeconds) && (p.decaySeconds as number) >= 60 && (p.decaySeconds as number) <= 30 * 86_400;
}

export function applyAuthGuard(
  stored: AuthGuardState | undefined,
  request: AuthGuardOp,
  now: number,
): { state: AuthGuardState; result: AuthGuardResult } {
  const state: AuthGuardState = { ...EMPTY_GUARD_STATE, ...(stored ?? {}) };

  switch (request.op) {
    case 'lock-check': {
      const wait = state.lockedUntil - now;
      return { state, result: { allowed: wait <= 0, retryAfterSeconds: seconds(wait) } };
    }
    case 'lock-fail': {
      const { policy } = request;
      if (state.lastFailureAt && now - state.lastFailureAt > policy.decaySeconds * 1000) state.failures = 0;
      state.failures += 1;
      state.lastFailureAt = now;
      const beyond = state.failures - policy.freeFailures;
      if (beyond > 0) {
        const step = policy.lockSeconds[Math.min(beyond - 1, policy.lockSeconds.length - 1)];
        state.lockedUntil = Math.max(state.lockedUntil, now + step * 1000);
      }
      const wait = state.lockedUntil - now;
      return {
        state,
        result: {
          allowed: wait <= 0,
          retryAfterSeconds: seconds(wait),
          freeFailuresLeft: Math.max(0, policy.freeFailures - state.failures),
        },
      };
    }
    case 'lock-reset':
      return { state: { ...state, failures: 0, lastFailureAt: 0, lockedUntil: 0 }, result: { allowed: true, retryAfterSeconds: 0 } };
    case 'once-check': {
      const wait = state.lastOnceAt ? state.lastOnceAt + request.intervalSeconds * 1000 - now : 0;
      return { state, result: { allowed: wait <= 0, retryAfterSeconds: seconds(wait) } };
    }
    case 'once-mark':
      return { state: { ...state, lastOnceAt: now }, result: { allowed: true, retryAfterSeconds: 0 } };
  }
}

/** Parses an untrusted op body; anything malformed is refused (the caller fails closed). */
export function parseAuthGuardOp(input: unknown): AuthGuardOp | null {
  if (!input || typeof input !== 'object') return null;
  const body = input as Record<string, unknown>;
  switch (body.op) {
    case 'lock-check':
    case 'lock-reset':
    case 'once-mark':
      return { op: body.op };
    case 'lock-fail':
      return isValidLockPolicy(body.policy) ? { op: 'lock-fail', policy: body.policy } : null;
    case 'once-check':
      return Number.isInteger(body.intervalSeconds) && (body.intervalSeconds as number) >= 1 && (body.intervalSeconds as number) <= 30 * 86_400
        ? { op: 'once-check', intervalSeconds: body.intervalSeconds as number }
        : null;
    default:
      return null;
  }
}
