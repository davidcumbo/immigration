import { describe, expect, it, vi } from 'vitest';
import {
  EDGE_PULSE_COOLDOWN_MS, EDGE_PULSE_OFF_RECHECK_MS, SESSION_PULSE_EDGE_ROUTE, createSessionPulseFetcher,
  fetchEdgeSessionPulse, parseEdgeSessionPulse, parseSessionPulse, type EdgePulseOutcome,
} from './sessionPulseFetch';
import { isMissingRpc } from './rpcFallback';
import { createSessionAccountLoader, parseSessionBootstrap } from './sessionAccount';

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

/** session_pulse().next_session as the database sends it (migration 20261022150000). */
const NEXT_RAW = {
  booking_id: '33333333-3333-4333-8333-333333333333', starts_at: '2026-10-22T15:00:00+00:00', ends_at: '2026-10-22T15:30:00+00:00',
  mode: 'video', role: 'mentor', business_id: '44444444-4444-4444-8444-444444444444', counterpart_id: B,
  counterpart_name: 'Ana', service_title: 'Consulta de visto',
};
const NEXT = {
  bookingId: '33333333-3333-4333-8333-333333333333', startsAt: '2026-10-22T15:00:00.000Z', endsAt: '2026-10-22T15:30:00.000Z',
  mode: 'video', role: 'mentor', businessId: '44444444-4444-4444-8444-444444444444', counterpartId: B,
  counterpartName: 'Ana', serviceTitle: 'Consulta de visto',
};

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
      .toEqual({ unreadMessages: true, unreadNotifications: false, pendingCompliance: false, unreadMessagesCount: null, unreadNotificationsCount: null, nextSession: null });
  });

  it('refuses a payload that is not the expected object, rather than switching every badge off', () => {
    expect(() => parseSessionPulse(null)).toThrow();
    expect(() => parseSessionPulse([])).toThrow();
    expect(() => parseSessionPulse('ok')).toThrow();
  });

  it('reads the next session when it is whole; a broken one is no countdown, never a failed pulse', () => {
    expect(parseSessionPulse({ unread_messages: false, next_session: NEXT_RAW }).nextSession).toEqual(NEXT);
    expect(parseSessionPulse({ unread_messages: true, next_session: { ...NEXT_RAW, mode: 'audio' } }))
      .toEqual({ unreadMessages: true, unreadNotifications: false, pendingCompliance: false, unreadMessagesCount: null, unreadNotificationsCount: null, nextSession: null });
  });
});

describe('createSessionPulseFetcher', () => {
  it('uses the RPC when it answers', async () => {
    const rpc = vi.fn(async () => ({ data: { unread_messages: true, unread_notifications: false, pending_compliance: false }, error: null }));
    const direct = vi.fn(async () => ({ unreadMessages: false, unreadNotifications: false, pendingCompliance: false, unreadMessagesCount: null, unreadNotificationsCount: null, nextSession: null }));
    const fetch = createSessionPulseFetcher({ rpc, direct });
    expect(await fetch(A)).toEqual({ unreadMessages: true, unreadNotifications: false, pendingCompliance: false, unreadMessagesCount: null, unreadNotificationsCount: null, nextSession: null });
    expect(direct).not.toHaveBeenCalled();
  });

  it('falls back to the table reads when the function is not deployed — and remembers that', async () => {
    const rpc = vi.fn(async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }));
    const answer = { unreadMessages: false, unreadNotifications: true, pendingCompliance: false, unreadMessagesCount: null, unreadNotificationsCount: null, nextSession: null };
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
    const direct = vi.fn(async () => ({ unreadMessages: false, unreadNotifications: false, pendingCompliance: false, unreadMessagesCount: null, unreadNotificationsCount: null, nextSession: null }));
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
      pulse: { unreadMessages: false, unreadNotifications: true, pendingCompliance: false, unreadMessagesCount: null, unreadNotificationsCount: null, nextSession: null },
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
    expect(account.pulse).toEqual({ unreadMessages: true, unreadNotifications: false, pendingCompliance: false, unreadMessagesCount: null, unreadNotificationsCount: null, nextSession: null });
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

/**
 * The edge first (worker/session/pulse.ts), the RPC on ANY other answer. The app must never break
 * because the route is off, failing, rate-limited or answering something that is not a pulse —
 * and a failing edge must not cost two requests per pulse for long.
 */
describe('the edge in front of the RPC', () => {
  const FLAGS = { unread_messages: true, unread_notifications: false, pending_compliance: true };
  const PULSE = { unreadMessages: true, unreadNotifications: false, pendingCompliance: true, unreadMessagesCount: null, unreadNotificationsCount: null, nextSession: null };
  const RPC_PULSE = { unreadMessages: false, unreadNotifications: true, pendingCompliance: false, unreadMessagesCount: null, unreadNotificationsCount: null, nextSession: null };
  const rpcAnswer = () => vi.fn(async () => ({ data: { unread_messages: false, unread_notifications: true, pending_compliance: false }, error: null }));
  const noDirect = () => vi.fn(async (): Promise<typeof PULSE> => { throw new Error('the table reads must not run'); });

  function transport(answer: () => Response | Promise<Response>) {
    const urls: string[] = [];
    const inits: RequestInit[] = [];
    return {
      urls,
      inits,
      fetch: vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        urls.push(String(input));
        inits.push(init ?? {});
        return answer();
      }) as unknown as typeof fetch,
    };
  }

  describe('fetchEdgeSessionPulse', () => {
    it('served: a 200 with exactly the three flags, asked with the bearer token and no-store', async () => {
      const t = transport(() => Response.json(FLAGS));
      expect(await fetchEdgeSessionPulse('jwt', false, t)).toEqual({ kind: 'served', pulse: PULSE });
      expect(t.urls).toEqual([SESSION_PULSE_EDGE_ROUTE]);
      expect(new Headers(t.inits[0].headers).get('Authorization')).toBe('Bearer jwt');
      expect(t.inits[0].cache).toBe('no-store');
    });

    it('fresh adds ?fresh=1', async () => {
      const t = transport(() => Response.json(FLAGS));
      await fetchEdgeSessionPulse('jwt', true, t);
      expect(t.urls).toEqual([`${SESSION_PULSE_EDGE_ROUTE}?fresh=1`]);
    });

    const cases: Array<[string, () => Response | Promise<Response>, EdgePulseOutcome['kind']]> = [
      ['404 (switched off, or outside the rollout)', () => Response.json({ code: 'PULSE_EDGE_OFF' }, { status: 404 }), 'off'],
      ['405 (a Worker that predates the route)', () => new Response('', { status: 405 }), 'off'],
      ['503', () => Response.json({ code: 'PULSE_UNAVAILABLE' }, { status: 503 }), 'unavailable'],
      ['500', () => new Response('boom', { status: 500 }), 'unavailable'],
      ['429', () => Response.json({ code: 'RATE_LIMITED' }, { status: 429 }), 'unavailable'],
      ['401', () => Response.json({ code: 'UNAUTHORIZED' }, { status: 401 }), 'unavailable'],
      ['a 200 that is the HTML shell', () => new Response('<!doctype html>', { status: 200 }), 'unavailable'],
      ['a 200 with {}', () => Response.json({}), 'unavailable'],
      ['a 200 with an extra key', () => Response.json({ ...FLAGS, admin: true }), 'unavailable'],
      ['a 200 with a string flag', () => Response.json({ ...FLAGS, unread_messages: 'true' }), 'unavailable'],
      ['a network error', () => { throw new TypeError('Failed to fetch'); }, 'unavailable'],
    ];
    for (const [label, answer, kind] of cases) {
      it(`${label} -> ${kind}`, async () => {
        expect((await fetchEdgeSessionPulse('jwt', false, transport(answer))).kind).toBe(kind);
      });
    }

    it('parseEdgeSessionPulse is strict where parseSessionPulse is lenient', () => {
      expect(parseEdgeSessionPulse(FLAGS)).toEqual(PULSE);
      expect(parseEdgeSessionPulse({ unread_messages: true })).toBeNull();
      expect(parseEdgeSessionPulse(null)).toBeNull();
      expect(parseEdgeSessionPulse([FLAGS])).toBeNull();
    });

    it('the edge may add the next session, and only that: a broken one costs the countdown, not the badges', () => {
      expect(parseEdgeSessionPulse({ ...FLAGS, next_session: null })).toEqual(PULSE);
      expect(parseEdgeSessionPulse({ ...FLAGS, next_session: NEXT_RAW })).toEqual({ ...PULSE, nextSession: NEXT });
      expect(parseEdgeSessionPulse({ ...FLAGS, next_session: 'soon' })).toEqual(PULSE);
      expect(parseEdgeSessionPulse({ ...FLAGS, next_session: null, admin: true })).toBeNull();
      expect(parseEdgeSessionPulse({ next_session: NEXT_RAW, unread_messages: true, unread_notifications: false })).toBeNull();
    });
  });

  describe('createSessionPulseFetcher with an edge', () => {
    it('served by the edge: the RPC is not asked', async () => {
      const rpc = rpcAnswer();
      const edge = vi.fn(async (_options: { fresh: boolean }): Promise<EdgePulseOutcome> => ({ kind: 'served', pulse: PULSE }));
      const fetchPulse = createSessionPulseFetcher({ rpc, direct: noDirect(), edge });
      expect(await fetchPulse(A)).toEqual(PULSE);
      expect(rpc).not.toHaveBeenCalled();
      expect(edge).toHaveBeenCalledWith({ fresh: false });
    });

    it('passes fresh through to the edge', async () => {
      const edge = vi.fn(async (_options: { fresh: boolean }): Promise<EdgePulseOutcome> => ({ kind: 'served', pulse: PULSE }));
      const fetchPulse = createSessionPulseFetcher({ rpc: rpcAnswer(), direct: noDirect(), edge });
      await fetchPulse(A, { fresh: true });
      expect(edge).toHaveBeenCalledWith({ fresh: true });
    });

    it('off (404/405): the RPC answers, and the edge is skipped for ten minutes', async () => {
      let now = 0;
      const rpc = rpcAnswer();
      const edge = vi.fn(async (): Promise<EdgePulseOutcome> => ({ kind: 'off' }));
      const fetchPulse = createSessionPulseFetcher({ rpc, direct: noDirect(), edge, now: () => now });
      expect(await fetchPulse(A)).toEqual(RPC_PULSE);
      now = EDGE_PULSE_OFF_RECHECK_MS - 1;
      await fetchPulse(A);
      expect(edge).toHaveBeenCalledTimes(1);
      expect(rpc).toHaveBeenCalledTimes(2);
      now = EDGE_PULSE_OFF_RECHECK_MS;
      await fetchPulse(A);
      expect(edge).toHaveBeenCalledTimes(2);
    });

    it('unavailable (5xx, 429, network, a body that is not a pulse): the RPC answers, the edge rests two minutes', async () => {
      let now = 0;
      const rpc = rpcAnswer();
      const edge = vi.fn(async (): Promise<EdgePulseOutcome> => ({ kind: 'unavailable' }));
      const fetchPulse = createSessionPulseFetcher({ rpc, direct: noDirect(), edge, now: () => now });
      expect(await fetchPulse(A)).toEqual(RPC_PULSE);
      now = EDGE_PULSE_COOLDOWN_MS - 1;
      await fetchPulse(A);
      expect(edge).toHaveBeenCalledTimes(1);
      now = EDGE_PULSE_COOLDOWN_MS;
      await fetchPulse(A);
      expect(edge).toHaveBeenCalledTimes(2);
      expect(rpc).toHaveBeenCalledTimes(3);
    });

    it('an edge that throws is treated as unavailable, never as an empty pulse', async () => {
      const rpc = rpcAnswer();
      const edge = vi.fn(async (): Promise<EdgePulseOutcome> => { throw new Error('bug'); });
      const fetchPulse = createSessionPulseFetcher({ rpc, direct: noDirect(), edge });
      expect(await fetchPulse(A)).toEqual(RPC_PULSE);
      expect(rpc).toHaveBeenCalledTimes(1);
    });

    it('end to end through fetchEdgeSessionPulse: every failure kind reaches the existing RPC', async () => {
      const failures: Array<() => Response> = [
        () => new Response('', { status: 404 }),
        () => new Response('', { status: 405 }),
        () => new Response('', { status: 502 }),
        () => new Response('<html>', { status: 200 }),
        () => { throw new TypeError('offline'); },
      ];
      for (const failure of failures) {
        const rpc = rpcAnswer();
        const t = transport(failure);
        const fetchPulse = createSessionPulseFetcher({ rpc, direct: noDirect(), edge: ({ fresh }) => fetchEdgeSessionPulse('jwt', fresh, t) });
        expect(await fetchPulse(A)).toEqual(RPC_PULSE);
        expect(rpc).toHaveBeenCalledTimes(1);
      }
    });

    it('without an edge, exactly as before: the RPC only', async () => {
      const rpc = rpcAnswer();
      const fetchPulse = createSessionPulseFetcher({ rpc, direct: noDirect() });
      expect(await fetchPulse(B)).toEqual(RPC_PULSE);
    });
  });
});
