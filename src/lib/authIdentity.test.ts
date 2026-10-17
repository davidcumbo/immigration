import { describe, expect, it } from 'vitest';
import type { Session, User } from '@supabase/supabase-js';
import {
  ACCOUNT_REVALIDATE_AFTER_MS,
  claimWorkerSessionLog,
  decideAccountLoad,
  releaseWorkerSessionLog,
  reuseEqual,
  reuseSession,
  reuseUser,
  workerSessionKey,
} from './authIdentity';

/**
 * supabase-js announces SIGNED_IN on every tab refocus and TOKEN_REFRESHED hourly. These are
 * the rules that keep those announcements from costing a profile read, a worker read, a
 * login-history INSERT and a re-run of every effect keyed on the session. See AuthContext.
 */

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

function user(id: string, extra: Partial<User> = {}): User {
  return {
    id,
    aud: 'authenticated',
    email: `${id.slice(0, 4)}@example.invalid`,
    app_metadata: { provider: 'email' },
    user_metadata: { full_name: 'Someone' },
    created_at: '2026-01-01T00:00:00Z',
    last_sign_in_at: '2026-10-05T10:00:00Z',
    ...extra,
  } as User;
}

function jwt(claims: Record<string, unknown>): string {
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}.signature`;
}

function session(u: User, token = jwt({ sub: u.id, session_id: 'sess-1' }), refresh = 'r1'): Session {
  return { access_token: token, refresh_token: refresh, expires_at: 1_800_000_000, expires_in: 3600, token_type: 'bearer', user: u };
}

describe('reuseUser', () => {
  it('hands back the same object for the same account re-announced with fresh but identical data', () => {
    const previous = user(A);
    const next = user(A); // a different object, parsed again from storage
    expect(reuseUser(previous, next)).toBe(previous);
  });

  it('adopts the new object when something in it changed', () => {
    const previous = user(A);
    const next = user(A, { user_metadata: { full_name: 'Renamed' } });
    expect(reuseUser(previous, next)).toBe(next);
  });

  it('adopts a different account, and null', () => {
    const previous = user(A);
    expect(reuseUser(previous, user(B)).id).toBe(B);
    expect(reuseUser(previous, null)).toBeNull();
    expect(reuseUser(null, previous)).toBe(previous);
  });
});

describe('reuseSession', () => {
  it('keeps the session object through a tab refocus (same token)', () => {
    const previous = session(user(A));
    const next = session(user(A));
    expect(reuseSession(previous, next)).toBe(previous);
  });

  it('adopts a refreshed token — callers authorise their own requests with it', () => {
    const previous = session(user(A));
    const next = session(user(A), jwt({ sub: A, session_id: 'sess-1', iat: 2 }), 'r2');
    expect(reuseSession(previous, next)).toBe(next);
  });

  it('adopts a session whose user changed under the same token (USER_UPDATED)', () => {
    const previous = session(user(A));
    const next = { ...previous, user: user(A, { email: 'new@example.invalid' }) };
    expect(reuseSession(previous, next)).toBe(next);
  });
});

describe('reuseEqual', () => {
  it('keeps the previous profile when a reload returned the same row', () => {
    const previous = { id: A, full_name: 'A', theme: 'dark' };
    expect(reuseEqual(previous, { ...previous })).toBe(previous);
    expect(reuseEqual(previous, { ...previous, theme: 'light' })).not.toBe(previous);
    expect(reuseEqual(previous, null)).toBeNull();
    expect(reuseEqual(null, previous)).toBe(previous);
  });
});

describe('decideAccountLoad', () => {
  const now = 1_700_000_000_000;

  it('loads an account it has nothing for', () => {
    expect(decideAccountLoad({ trigger: 'BOOT', userId: A, current: null, now })).toBe('load');
  });

  it("startup's second announcement joins the read already in flight instead of starting another", () => {
    const current = { userId: A, loadedAt: 0, inFlight: true };
    expect(decideAccountLoad({ trigger: 'INITIAL_SESSION', userId: A, current, now })).toBe('join');
    expect(decideAccountLoad({ trigger: 'SIGNED_IN', userId: A, current, now })).toBe('join');
  });

  it('a tab refocus (SIGNED_IN for the same account, loaded recently) costs nothing', () => {
    const current = { userId: A, loadedAt: now - 60_000, inFlight: false };
    expect(decideAccountLoad({ trigger: 'SIGNED_IN', userId: A, current, now })).toBe('skip');
    expect(decideAccountLoad({ trigger: 'TOKEN_REFRESHED', userId: A, current, now })).toBe('skip');
  });

  it('revalidates once what is loaded is old enough', () => {
    const current = { userId: A, loadedAt: now - ACCOUNT_REVALIDATE_AFTER_MS, inFlight: false };
    expect(decideAccountLoad({ trigger: 'SIGNED_IN', userId: A, current, now })).toBe('load');
    expect(decideAccountLoad({ trigger: 'SIGNED_IN', userId: A, current: { ...current, loadedAt: now - ACCOUNT_REVALIDATE_AFTER_MS + 1 }, now })).toBe('skip');
  });

  it('a different account always loads', () => {
    const current = { userId: A, loadedAt: now, inFlight: true };
    expect(decideAccountLoad({ trigger: 'SIGNED_IN', userId: B, current, now })).toBe('load');
  });

  it('the app asking, or the Auth server reporting a change, loads even over a request in flight', () => {
    const current = { userId: A, loadedAt: now, inFlight: true };
    expect(decideAccountLoad({ trigger: 'MANUAL', userId: A, current, now })).toBe('load');
    expect(decideAccountLoad({ trigger: 'USER_UPDATED', userId: A, current, now })).toBe('load');
  });

  it('a failed first load (loadedAt still 0) is retried on the next event', () => {
    const current = { userId: A, loadedAt: 0, inFlight: false };
    expect(decideAccountLoad({ trigger: 'SIGNED_IN', userId: A, current, now })).toBe('load');
  });

  it('a screen finding no account joins a read in flight, retries a failed one, and asks nothing past a fresh one', () => {
    expect(decideAccountLoad({ trigger: 'MISSING', userId: A, current: { userId: A, loadedAt: 0, inFlight: true }, now })).toBe('join');
    expect(decideAccountLoad({ trigger: 'MISSING', userId: A, current: { userId: A, loadedAt: 0, inFlight: false }, now })).toBe('load');
    expect(decideAccountLoad({ trigger: 'MISSING', userId: A, current: { userId: A, loadedAt: now - 60_000, inFlight: false }, now })).toBe('skip');
  });
});

describe('workerSessionKey', () => {
  it('is the session_id claim of the access token', () => {
    expect(workerSessionKey(session(user(A), jwt({ sub: A, session_id: 'abc-123' })))).toBe('abc-123');
  });

  it('survives a token refresh (same session_id, new token)', () => {
    const before = workerSessionKey(session(user(A), jwt({ sub: A, session_id: 'abc-123', iat: 1 })));
    const after = workerSessionKey(session(user(A), jwt({ sub: A, session_id: 'abc-123', iat: 2 })));
    expect(after).toBe(before);
  });

  it('falls back to last_sign_in_at when the token carries no session_id', () => {
    expect(workerSessionKey(session(user(A), jwt({ sub: A })))).toBe('2026-10-05T10:00:00Z');
    expect(workerSessionKey(session(user(A), 'not-a-jwt'))).toBe('2026-10-05T10:00:00Z');
  });

  it('is null when there is nothing to key on', () => {
    expect(workerSessionKey(session(user(A, { last_sign_in_at: undefined }), 'x'))).toBeNull();
  });
});

describe('claimWorkerSessionLog', () => {
  function storage() {
    const map = new Map<string, string>();
    return {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => { map.set(key, value); },
      removeItem: (key: string) => { map.delete(key); },
    };
  }

  it('grants exactly one claim per sign-in, however many announcements follow', () => {
    const s = storage();
    expect(claimWorkerSessionLog(s, A, 'sess-1')).toBe(true);
    // Tab refocus, token refresh, reload: same sign-in.
    expect(claimWorkerSessionLog(s, A, 'sess-1')).toBe(false);
    expect(claimWorkerSessionLog(s, A, 'sess-1')).toBe(false);
  });

  it('a new sign-in is a new claim', () => {
    const s = storage();
    expect(claimWorkerSessionLog(s, A, 'sess-1')).toBe(true);
    expect(claimWorkerSessionLog(s, A, 'sess-2')).toBe(true);
  });

  it('a different account on the same browser is a new claim', () => {
    const s = storage();
    expect(claimWorkerSessionLog(s, A, 'sess-1')).toBe(true);
    expect(claimWorkerSessionLog(s, B, 'sess-1')).toBe(true);
  });

  it('nothing to key on, nothing to claim', () => {
    expect(claimWorkerSessionLog(storage(), A, null)).toBe(false);
  });

  it('a released claim (the write failed) can be taken again', () => {
    const s = storage();
    expect(claimWorkerSessionLog(s, A, 'sess-1')).toBe(true);
    releaseWorkerSessionLog(s, A, 'sess-1');
    expect(claimWorkerSessionLog(s, A, 'sess-1')).toBe(true);
  });

  it('with storage blocked, claims once per page lifetime rather than never or always', () => {
    const blocked = {
      getItem: () => { throw new Error('blocked'); },
      setItem: () => { throw new Error('blocked'); },
      removeItem: () => { throw new Error('blocked'); },
    };
    expect(claimWorkerSessionLog(blocked, A, 'sess-9')).toBe(true);
    expect(claimWorkerSessionLog(blocked, A, 'sess-9')).toBe(false);
    releaseWorkerSessionLog(blocked, A, 'sess-9');
    expect(claimWorkerSessionLog(blocked, A, 'sess-9')).toBe(true);
  });
});
