import type { Session, User } from '@supabase/supabase-js';

/**
 * The rules AuthContext applies to every auth event, kept pure so they can be tested
 * without mounting React or reaching Supabase.
 *
 * THE PROBLEM THESE SOLVE
 * ------------------------
 * supabase-js announces `SIGNED_IN` every time a tab becomes visible again (it re-reads the
 * stored session to check it is still valid) and `TOKEN_REFRESHED` roughly hourly. Neither
 * means the account changed. AuthContext used to answer each one by:
 *
 *   - re-reading the profile row and the worker row from the database;
 *   - for staff, INSERTING a "worker started a session" row — production recorded 199 such
 *     "logins" for one worker in a single day (2026-10-05);
 *   - publishing a brand-new `session` and `user` object, so every effect in the app keyed
 *     on either one (30 of them, in 17 files, at the time of writing) ran again and
 *     re-fetched whatever it fetches.
 *
 * So merely switching back to the tab cost a signed-in user a burst of reads with nothing
 * to show for them. The functions below are what stop that, one rule each.
 */

/** How long a loaded account is trusted before a same-account auth event revalidates it. */
export const ACCOUNT_REVALIDATE_AFTER_MS = 10 * 60_000;

function sameUserContent(previous: User, next: User): boolean {
  if (previous === next) return true;
  if (previous.id !== next.id) return false;
  // Both values are plain JSON (from storage or from the Auth server), a kilobyte or two,
  // compared a handful of times an hour. A false "different" only costs one extra render.
  return JSON.stringify(previous) === JSON.stringify(next);
}

/**
 * Keeps the previous `user` object when the new one says the same thing.
 *
 * Identity is what React compares: handing back the same reference is what lets an effect
 * keyed on `user` sit still through a token refresh or a tab refocus.
 */
export function reuseUser(previous: User | null, next: User | null): User | null {
  if (!previous || !next) return next;
  return sameUserContent(previous, next) ? previous : next;
}

/**
 * Keeps the previous `session` object when nothing in it changed.
 *
 * A refreshed token is a real change — callers read `session.access_token` to authorise
 * their own requests, so they must see the new one. A tab refocus re-announcing the same
 * token is not.
 */
export function reuseSession(previous: Session | null, next: Session | null): Session | null {
  if (!previous || !next) return next;
  if (previous === next) return previous;
  if (previous.access_token !== next.access_token) return next;
  if (previous.refresh_token !== next.refresh_token) return next;
  if (previous.expires_at !== next.expires_at) return next;
  return sameUserContent(previous.user, next.user) ? previous : next;
}

/**
 * Keeps the previous value when a freshly loaded one is identical.
 *
 * A revalidation almost always returns the profile it already had. Handing React the same
 * object back means nothing downstream re-renders or re-fetches for a load that changed nothing.
 */
export function reuseEqual<T>(previous: T, next: T): T {
  if (previous === next) return previous;
  if (previous === null || next === null || typeof previous !== 'object' || typeof next !== 'object') return next;
  return JSON.stringify(previous) === JSON.stringify(next) ? previous : next;
}

/**
 * Why an account load is being considered.
 *   BOOT    — the stored session was just read at startup.
 *   MANUAL  — the app asked for it (the user saved their profile).
 *   MISSING — a screen found no account after loading finished (the first read failed, or the
 *             failsafe gave up on it): treated like an auth event, so it joins a read in flight
 *             and loads only when none has succeeded.
 *   anything else is the supabase-js auth event name that prompted it.
 */
export type AccountLoadTrigger = 'BOOT' | 'MANUAL' | 'MISSING' | string;

export interface LoadedAccount {
  userId: string;
  /** Epoch ms the last successful load finished; 0 if none has yet. */
  loadedAt: number;
  inFlight: boolean;
}

export type AccountLoadDecision = 'load' | 'join' | 'skip';

/**
 * Should this trigger read the account from the server?
 *
 *   load — yes, start a request.
 *   join — one is already in the air for this account; wait for it instead of starting a second.
 *          (This is what collapses startup's two announcements — getSession() resolving and
 *          the INITIAL_SESSION event — into one read.)
 *   skip — what is loaded is recent enough.
 */
export function decideAccountLoad(input: {
  trigger: AccountLoadTrigger;
  userId: string;
  current: LoadedAccount | null;
  now: number;
  revalidateAfterMs?: number;
}): AccountLoadDecision {
  const { trigger, userId, current, now } = input;
  const revalidateAfterMs = input.revalidateAfterMs ?? ACCOUNT_REVALIDATE_AFTER_MS;

  // A different account (or none loaded yet) always loads.
  if (!current || current.userId !== userId) return 'load';
  // The user changed something and wants to see it; USER_UPDATED is the Auth server saying
  // the same. An answer already in flight may predate the change, so it is superseded.
  if (trigger === 'MANUAL' || trigger === 'USER_UPDATED') return 'load';
  if (current.inFlight) return 'join';
  // Same account, nothing asked for. Revalidate occasionally so a change made elsewhere
  // (another device, an admin) still arrives without a reload — but not on every refocus.
  return now - current.loadedAt >= revalidateAfterMs ? 'load' : 'skip';
}

/**
 * A stable name for one sign-in, used to record a staff login exactly once.
 *
 * Supabase puts a `session_id` claim in the access token: it is created at sign-in and
 * survives every token refresh, which is precisely the lifetime "one login" has. Falls back
 * to `last_sign_in_at` (also fixed for the life of a sign-in) if the claim is ever absent.
 */
export function workerSessionKey(session: Pick<Session, 'access_token' | 'user'>): string | null {
  try {
    const payload = session.access_token.split('.')[1];
    if (payload) {
      const base64 = payload.replace(/-/g, '+').replace(/_/g, '/');
      const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
      const claims = JSON.parse(atob(padded)) as { session_id?: unknown };
      if (typeof claims.session_id === 'string' && claims.session_id) return claims.session_id;
    }
  } catch {
    // Not a JWT we can read — fall through to the user's sign-in timestamp.
  }
  return session.user?.last_sign_in_at || null;
}

const WORKER_SESSION_MARKER = 'immih:worker-session-logged';

type MarkerStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/**
 * Used only when storage itself is unavailable (some privacy modes). There the Supabase
 * session cannot outlive the page either, so "once per page" IS once per sign-in.
 */
let inMemoryMarker: string | null = null;

/**
 * Claims the right to record this sign-in for this staff member, at most once per browser.
 *
 * Returns true exactly once per (account, sign-in): the caller then writes the login-history
 * row. The marker lives in localStorage rather than memory so that a reload, a second tab
 * and a tab refocus all see that the row already exists. Written BEFORE the request, so two
 * tabs opening together cannot both claim it; `releaseWorkerSessionLog` hands it back if the
 * write then fails.
 */
export function claimWorkerSessionLog(storage: MarkerStorage, userId: string, sessionKey: string | null): boolean {
  if (!sessionKey) return false;
  const marker = `${userId}:${sessionKey}`;
  try {
    if (storage.getItem(WORKER_SESSION_MARKER) === marker) return false;
    storage.setItem(WORKER_SESSION_MARKER, marker);
    return true;
  } catch {
    if (inMemoryMarker === marker) return false;
    inMemoryMarker = marker;
    return true;
  }
}

export function releaseWorkerSessionLog(storage: MarkerStorage, userId: string, sessionKey: string | null): void {
  if (!sessionKey) return;
  const marker = `${userId}:${sessionKey}`;
  if (inMemoryMarker === marker) inMemoryMarker = null;
  try {
    if (storage.getItem(WORKER_SESSION_MARKER) === marker) storage.removeItem(WORKER_SESSION_MARKER);
  } catch {
    // Nothing persisted to release.
  }
}
