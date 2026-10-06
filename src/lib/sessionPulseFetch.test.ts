import { describe, expect, it, vi } from 'vitest';
import { createSessionPulseFetcher, parseSessionPulse } from './sessionPulseFetch';
import { isMissingRpc } from './rpcFallback';
import { createSessionAccountLoader, parseSessionBootstrap } from './sessionAccount';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('isMissingRpc', () => {
  it('recognises PostgREST and Postgres saying the function does not exist', () => {
    expect(isMissingRpc({ code: 'PGRST202', message: 'Could not find the function' })).toBe(true);
    expect(isMissingRpc({ code: '42883', message: 'function does not exist' })).toBe(true);
  });

  it('treats every other failure as a failure, not as "use the fallback"', () => {
    expect(isMissingRpc({ code: 'PGRST301', message: 'JWT expired' })).toBe(false);
    expect(isMissingRpc({ code: '57014', message: 'statement timeout' })).toBe(false);
    expect(isMissingRpc({ message: 'Failed to fetch' })).toBe(false);
    expect(isMissingRpc(null)).toBe(false);
    expect(isMissingRpc(undefined)).toBe(false);
  });
});

describe('parseSessionPulse', () => {
  it('lights a flag only for a literal true', () => {
    expect(parseSessionPulse({ unread_messages: true, unread_notifications: 'true', pending_compliance: 1 }))
      .toEqual({ unreadMessages: true, unreadNotifications: false, pendingCompliance: false });
  });

  it('refuses a payload that is not the expected object, rather than switching every badge off', () => {
    expect(() => parseSessionPulse(null)).toThrow();
    expect(() => parseSessionPulse([])).toThrow();
    expect(() => parseSessionPulse('ok')).toThrow();
  });
});

describe('createSessionPulseFetcher', () => {
  it('uses the RPC when it answers', async () => {
    const rpc = vi.fn(async () => ({ data: { unread_messages: true, unread_notifications: false, pending_compliance: false }, error: null }));
    const direct = vi.fn(async () => ({ unreadMessages: false, unreadNotifications: false, pendingCompliance: false }));
    const fetch = createSessionPulseFetcher({ rpc, direct });
    expect(await fetch(A)).toEqual({ unreadMessages: true, unreadNotifications: false, pendingCompliance: false });
    expect(direct).not.toHaveBeenCalled();
  });

  it('falls back to the table reads when the function is not deployed — and remembers that', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }));
    const answer = { unreadMessages: false, unreadNotifications: true, pendingCompliance: false };
    const direct = vi.fn(async () => answer);
    const fetch = createSessionPulseFetcher({ rpc, direct });
    expect(await fetch(A)).toEqual(answer);
    expect(await fetch(A)).toEqual(answer);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(direct).toHaveBeenCalledTimes(2);
    expect(direct).toHaveBeenCalledWith(A);
  });

  it('does NOT fall back on an ordinary failure: a struggling database is not asked three more times', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { code: '57014', message: 'statement timeout' } }));
    const direct = vi.fn(async () => ({ unreadMessages: false, unreadNotifications: false, pendingCompliance: false }));
    const fetch = createSessionPulseFetcher({ rpc, direct });
    await expect(fetch(A)).rejects.toThrow('statement timeout');
    expect(direct).not.toHaveBeenCalled();
  });
});

describe('parseSessionBootstrap', () => {
  const payload = {
    profile: { id: A, full_name: 'A', theme: 'light', preferred_language: 'fr', email: 'a@example.invalid' },
    worker: { permissions: ['messages', 'users'] },
    pulse: { unread_messages: false, unread_notifications: true, pending_compliance: false },
  };

  it('returns the profile, the worker and the pulse', () => {
    expect(parseSessionBootstrap(payload, A)).toEqual({
      profile: payload.profile,
      worker: { permissions: ['messages', 'users'] },
      pulse: { unreadMessages: false, unreadNotifications: true, pendingCompliance: false },
    });
  });

  it('a member is not a worker; a malformed permissions list is an empty one', () => {
    expect(parseSessionBootstrap({ ...payload, worker: null }, A).worker).toBeNull();
    expect(parseSessionBootstrap({ ...payload, worker: { permissions: 'all' } }, A).worker).toEqual({ permissions: [] });
  });

  it('never adopts a profile that is not the caller', () => {
    expect(() => parseSessionBootstrap({ ...payload, profile: { ...payload.profile, id: B } }, A)).toThrow(/different account/);
  });

  it('a missing profile row is null, not an error', () => {
    expect(parseSessionBootstrap({ ...payload, profile: null }, A).profile).toBeNull();
  });

  it('a malformed pulse costs the pulse, not the account', () => {
    expect(parseSessionBootstrap({ ...payload, pulse: 'later' }, A).pulse).toBeNull();
  });

  it('refuses a payload that is not an object', () => {
    expect(() => parseSessionBootstrap(null, A)).toThrow();
  });
});

describe('createSessionAccountLoader', () => {
  const rpcPayload = {
    profile: { id: A, full_name: 'A' },
    worker: null,
    pulse: { unread_messages: true, unread_notifications: false, pending_compliance: false },
  };

  it('one request when the function exists', async () => {
    const rpc = vi.fn(async () => ({ data: rpcPayload, error: null }));
    const profile = vi.fn(async () => ({ id: A }));
    const worker = vi.fn(async () => null);
    const load = createSessionAccountLoader({ rpc, profile, worker });
    const account = await load(A);
    expect(account.profile).toEqual(rpcPayload.profile);
    expect(account.pulse).toEqual({ unreadMessages: true, unreadNotifications: false, pendingCompliance: false });
    expect(profile).not.toHaveBeenCalled();
    expect(worker).not.toHaveBeenCalled();
  });

  it('the previous two reads when it does not — with no pulse, so the pulse asks for itself', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { code: 'PGRST202', message: 'missing' } }));
    const profile = vi.fn(async () => ({ id: A, full_name: 'A' }));
    const worker = vi.fn(async () => ({ permissions: ['users'] }));
    const load = createSessionAccountLoader({ rpc, profile, worker });
    expect(await load(A)).toEqual({ profile: { id: A, full_name: 'A' }, worker: { permissions: ['users'] }, pulse: null });
    await load(A);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(profile).toHaveBeenCalledTimes(2);
    expect(worker).toHaveBeenCalledTimes(2);
  });

  it('an ordinary failure is a failure', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { code: 'PGRST301', message: 'JWT expired' } }));
    const profile = vi.fn(async () => ({ id: A }));
    const load = createSessionAccountLoader({ rpc, profile, worker: async () => null });
    await expect(load(A)).rejects.toThrow('JWT expired');
    expect(profile).not.toHaveBeenCalled();
  });
});
