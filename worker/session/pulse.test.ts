import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SESSION_PULSE_ROUTE, SESSION_PULSE_SLOW_READ_MS, handleSessionPulse, sessionPulseAuthMode, sessionPulseEdgeServes,
  sessionPulseEntryTtl,
} from './pulse';
import {
  isNextSession, isSessionPulseFlags, nextSessionTtlCap, pulseFlagsOf, sessionPulseTtlSeconds, writeSessionPulseDue,
} from '../cache/sessionPulse';
import { cacheKeys } from '../cache/keys';
import { TTL } from '../cache/ttl';
import { rolloutBucket } from '../platform/rollout';

/**
 * GET /api/session/pulse. What is pinned here: the route is invisible while off; only a verified
 * account gets an answer, and only its OWN cached flags (the key is built from the verified id);
 * a database answer that is not EXACTLY three booleans is never cached nor served (503, so the
 * browser asks the RPC directly); the limiter fails closed; the cache is skipped on `?fresh=1`.
 */

const USER = 'a2f6b4d0-2222-4a11-9999-abcdefabcdef';
const OTHER = 'b3a7c5e1-3333-4b22-8888-fedcbafedcba';
const NOW = Date.parse('2026-10-09T12:00:00Z');
const NOW_S = Math.floor(NOW / 1000);
const FLAGS = { unread_messages: true, unread_notifications: false, pending_compliance: false };
/** Nothing unread, nothing pending: the entry that keeps the full safety TTL. */
const QUIET = { unread_messages: false, unread_notifications: false, pending_compliance: false };

function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => { const raw = store.get(key); return raw ? JSON.parse(raw) : null; }),
    put: vi.fn(async (key: string, value: string, _options?: unknown) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
  };
}

/** PostgREST as session_pulse() answers it: the caller's own flags, for the token it was given. */
function fakeSupabase(answer: (token: string) => Response | Promise<Response> = () => Response.json(FLAGS)) {
  const calls: Array<{ fn: string; token: string | null }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const match = String(input).match(/\/rest\/v1\/rpc\/([a-z_]+)/);
    if (!match) return new Response('not found', { status: 404 });
    const token = new Headers(init?.headers).get('Authorization')?.replace(/^Bearer /, '') ?? null;
    calls.push({ fn: match[1], token });
    if (match[1] !== 'session_pulse') return Response.json({ code: 'PGRST202' }, { status: 404 });
    return answer(token ?? '');
  });
  return { calls, fetchMock };
}

function fakeLimiter(result: 'ok' | 'limited' | 'throws' = 'ok') {
  const keys: string[] = [];
  return {
    keys,
    binding: {
      limit: vi.fn(async ({ key }: { key: string }) => {
        keys.push(key);
        if (result === 'throws') throw new Error('limiter down');
        return { success: result === 'ok' };
      }),
    } as unknown as RateLimit,
  };
}

const makeEnv = (kv = fakeKv(), overrides: Record<string, unknown> = {}) => ({
  SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon',
  CACHE_KV: kv as unknown as KVNamespace,
  SESSION_PULSE_EDGE: 'on', SESSION_PULSE_EDGE_PERCENT: '100',
  PULSE_RATE_LIMIT: fakeLimiter().binding,
  ...overrides,
}) as any;

/** Tokens map to accounts as Auth would: "jwt-user" is USER, "jwt-other" is OTHER, anything else nobody. */
const deps = () => {
  const getUserId = vi.fn(async (token: string) => (token === 'jwt-user' ? USER : token === 'jwt-other' ? OTHER : null));
  const getUserIdLocal = vi.fn(async (token: string) => (token === 'jwt-user' ? USER : token === 'jwt-other' ? OTHER : null));
  return {
    getUserId,
    getUserIdLocal,
    getBearerToken: (request: Request) => request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null,
    json: (body: unknown, status = 200, extra: Record<string, string> = {}) => Response.json(body as any, { status, headers: extra }),
    now: () => NOW,
  };
};

const get = (query = '', token: string | null = 'jwt-user') => new Request(
  `https://immitrip.com${SESSION_PULSE_ROUTE}${query}`,
  { headers: token ? { Authorization: `Bearer ${token}` } : {} },
);

const cachedFlags = (kv: ReturnType<typeof fakeKv>, userId: string) => {
  const raw = kv.store.get(cacheKeys.sessionPulse(userId));
  return raw ? JSON.parse(raw).value : undefined;
};

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.useFakeTimers().setSystemTime(NOW);
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the switch', () => {
  it('is off unless it says exactly "on"', () => {
    for (const value of [undefined, '', 'off', 'yes', 'true', 'shadow']) {
      expect(sessionPulseEdgeServes(makeEnv(fakeKv(), { SESSION_PULSE_EDGE: value }), USER)).toBe(false);
    }
    for (const value of ['on', 'ON', ' on ']) {
      expect(sessionPulseEdgeServes(makeEnv(fakeKv(), { SESSION_PULSE_EDGE: value }), USER)).toBe(true);
    }
  });

  it('404 PULSE_EDGE_OFF while off — before the token is even looked at, and with no database call', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const d = deps();
    const res = await handleSessionPulse(get(), makeEnv(fakeKv(), { SESSION_PULSE_EDGE: undefined }), d);
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'PULSE_EDGE_OFF' });
    expect(d.getUserId).not.toHaveBeenCalled();
    expect(calls).toEqual([]);
  });

  it('404 for an account outside the rollout share', async () => {
    const bucket = rolloutBucket('session-pulse-edge', USER);
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleSessionPulse(get(), makeEnv(fakeKv(), { SESSION_PULSE_EDGE_PERCENT: String(bucket) }), deps());
    expect(res.status).toBe(404);
    expect(calls).toEqual([]);
    expect(sessionPulseEdgeServes(makeEnv(fakeKv(), { SESSION_PULSE_EDGE_PERCENT: String(bucket + 1) }), USER)).toBe(true);
  });
});

describe('authentication', () => {
  it('401 with no bearer token, and never touches the database', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleSessionPulse(get('', null), makeEnv(), deps());
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('401 when the token resolves to nobody', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleSessionPulse(get('', 'forged'), makeEnv(), deps());
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });
});

describe('how the token is confirmed (SESSION_PULSE_AUTH, the owner decides)', () => {
  it('is "platform" unless it says exactly "local"', () => {
    for (const value of [undefined, '', 'platform', 'remote', 'locally', 'off']) {
      expect(sessionPulseAuthMode(makeEnv(fakeKv(), { SESSION_PULSE_AUTH: value }))).toBe('platform');
    }
    for (const value of ['local', 'LOCAL', ' local ']) {
      expect(sessionPulseAuthMode(makeEnv(fakeKv(), { SESSION_PULSE_AUTH: value }))).toBe('local');
    }
  });

  it('"platform" (the default) confirms with the platform getUserId and never the signature-only check', async () => {
    vi.stubGlobal('fetch', fakeSupabase().fetchMock);
    const d = deps();
    const res = await handleSessionPulse(get(), makeEnv(), d);
    expect(res.status).toBe(200);
    expect(d.getUserId).toHaveBeenCalledWith('jwt-user');
    expect(d.getUserIdLocal).not.toHaveBeenCalled();
  });

  it('"local" uses the signature-only check and never the platform one (no Auth call, no verdict write)', async () => {
    const kv = fakeKv();
    vi.stubGlobal('fetch', fakeSupabase().fetchMock);
    const d = deps();
    const res = await handleSessionPulse(get(), makeEnv(kv, { SESSION_PULSE_AUTH: 'local' }), d);
    expect(res.status).toBe(200);
    expect(d.getUserIdLocal).toHaveBeenCalledWith('jwt-user');
    expect(d.getUserId).not.toHaveBeenCalled();
    expect(cachedFlags(kv, USER)).toEqual(FLAGS);
  });

  it('"local" still refuses a token the signature check rejects: 401, no database call', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleSessionPulse(get('', 'forged'), makeEnv(fakeKv(), { SESSION_PULSE_AUTH: 'local' }), deps());
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('"local" without a signature-only dependency falls back to the platform check', async () => {
    vi.stubGlobal('fetch', fakeSupabase().fetchMock);
    const d = { ...deps(), getUserIdLocal: undefined };
    const res = await handleSessionPulse(get(), makeEnv(fakeKv(), { SESSION_PULSE_AUTH: 'local' }), d);
    expect(res.status).toBe(200);
    expect(d.getUserId).toHaveBeenCalledWith('jwt-user');
  });
});

describe('the rate limit', () => {
  it('is per verified account', async () => {
    vi.stubGlobal('fetch', fakeSupabase().fetchMock);
    const limiter = fakeLimiter();
    await handleSessionPulse(get(), makeEnv(fakeKv(), { PULSE_RATE_LIMIT: limiter.binding }), deps());
    expect(limiter.keys).toEqual([`pulse:${USER}`]);
  });

  it('429 over the limit, with no database call', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleSessionPulse(get(), makeEnv(fakeKv(), { PULSE_RATE_LIMIT: fakeLimiter('limited').binding }), deps());
    expect(res.status).toBe(429);
    expect(calls).toEqual([]);
  });

  it('fails CLOSED: no binding, or a binding that throws, is 503 — never an unlimited route', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const missing = await handleSessionPulse(get(), makeEnv(fakeKv(), { PULSE_RATE_LIMIT: undefined }), deps());
    expect(missing.status).toBe(503);
    const broken = await handleSessionPulse(get(), makeEnv(fakeKv(), { PULSE_RATE_LIMIT: fakeLimiter('throws').binding }), deps());
    expect(broken.status).toBe(503);
    expect(calls).toEqual([]);
  });
});

describe('miss, hit and fresh', () => {
  it('a miss asks session_pulse AS THE CALLER, stores it under the verified id, and answers it', async () => {
    const kv = fakeKv();
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleSessionPulse(get(), makeEnv(kv), deps());
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Pulse-Cache')).toBe('miss');
    expect(await res.json()).toEqual(FLAGS);
    expect(calls).toEqual([{ fn: 'session_pulse', token: 'jwt-user' }]);
    expect(cachedFlags(kv, USER)).toEqual(FLAGS);
    expect([...kv.store.keys()]).toEqual([cacheKeys.sessionPulse(USER)]);
  });

  it('a hit answers from the cache and does not ask the database', async () => {
    const kv = fakeKv();
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    await handleSessionPulse(get(), makeEnv(kv), deps());
    const res = await handleSessionPulse(get(), makeEnv(kv), deps());
    expect(res.status).toBe(200);
    expect(res.headers.get('X-Pulse-Cache')).toBe('hit');
    expect(await res.json()).toEqual(FLAGS);
    expect(calls).toHaveLength(1);
  });

  it('per account: one account\'s cached flags are never another\'s answer', async () => {
    const kv = fakeKv();
    const other = { unread_messages: false, unread_notifications: true, pending_compliance: true };
    const { calls, fetchMock } = fakeSupabase((token) => Response.json(token === 'jwt-other' ? other : FLAGS));
    vi.stubGlobal('fetch', fetchMock);
    await handleSessionPulse(get(), makeEnv(kv), deps());
    const res = await handleSessionPulse(get('', 'jwt-other'), makeEnv(kv), deps());
    expect(res.headers.get('X-Pulse-Cache')).toBe('miss');
    expect(await res.json()).toEqual(other);
    expect(calls.map((c) => c.token)).toEqual(['jwt-user', 'jwt-other']);
    expect(cachedFlags(kv, USER)).toEqual(FLAGS);
    expect(cachedFlags(kv, OTHER)).toEqual(other);
  });

  it('?fresh=1 skips the cache, asks the database and replaces the entry', async () => {
    const kv = fakeKv();
    let answer = FLAGS;
    const { calls, fetchMock } = fakeSupabase(() => Response.json(answer));
    vi.stubGlobal('fetch', fetchMock);
    await handleSessionPulse(get(), makeEnv(kv), deps());
    answer = { ...FLAGS, unread_messages: false };
    const res = await handleSessionPulse(get('?fresh=1'), makeEnv(kv), deps());
    expect(res.headers.get('X-Pulse-Cache')).toBe('fresh');
    expect(await res.json()).toEqual(answer);
    expect(calls).toHaveLength(2);
    expect(cachedFlags(kv, USER)).toEqual(answer);
  });

  it('serves the flags only — a poisoned cache entry is a miss, not an answer', async () => {
    const kv = fakeKv();
    kv.store.set(cacheKeys.sessionPulse(USER), JSON.stringify({ value: { ...FLAGS, extra: 1 }, expiresAt: NOW + 60_000 }));
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleSessionPulse(get(), makeEnv(kv), deps());
    expect(res.headers.get('X-Pulse-Cache')).toBe('miss');
    expect(await res.json()).toEqual(FLAGS);
    expect(calls).toHaveLength(1);
  });
});

describe('fails closed on anything but a pulse (503, nothing cached)', () => {
  const invalid: Array<[string, () => Response]> = [
    ['an empty object (what callUserRpc makes of an unparseable body)', () => new Response('<html>', { status: 200 })],
    ['null (no session in the database)', () => Response.json(null)],
    ['a missing flag', () => Response.json({ unread_messages: true, unread_notifications: false })],
    ['an extra key', () => Response.json({ ...FLAGS, is_admin: true })],
    ['a string instead of a boolean', () => Response.json({ ...FLAGS, pending_compliance: 'false' })],
    ['an array', () => Response.json([FLAGS])],
    ['a PostgREST error with a 2xx-shaped body', () => Response.json(FLAGS, { status: 500 })],
    ['a 401 from PostgREST', () => Response.json({ code: 'PGRST301', message: 'JWT expired' }, { status: 401 })],
  ];
  for (const [label, answer] of invalid) {
    it(label, async () => {
      const kv = fakeKv();
      vi.stubGlobal('fetch', fakeSupabase(answer).fetchMock);
      const res = await handleSessionPulse(get(), makeEnv(kv), deps());
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ code: 'PULSE_UNAVAILABLE' });
      expect(kv.store.size).toBe(0);
    });
  }

  it('a network failure', async () => {
    const kv = fakeKv();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    const res = await handleSessionPulse(get(), makeEnv(kv), deps());
    expect(res.status).toBe(503);
    expect(kv.store.size).toBe(0);
  });
});

describe('a slow database answer is not trusted for long', () => {
  it('a read slower than SESSION_PULSE_SLOW_READ_MS is cached only for the settle window', async () => {
    const kv = fakeKv();
    vi.stubGlobal('fetch', fakeSupabase().fetchMock);
    // The clock: the read starts at NOW and comes back after the slow threshold.
    const times = [NOW, NOW + SESSION_PULSE_SLOW_READ_MS + 1];
    const d = { ...deps(), now: () => times.shift() ?? NOW + SESSION_PULSE_SLOW_READ_MS + 1 };
    const res = await handleSessionPulse(get(), makeEnv(kv), d);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(FLAGS);
    const envelope = JSON.parse(kv.store.get(cacheKeys.sessionPulse(USER))!);
    expect(envelope.expiresAt - NOW).toBeLessThanOrEqual(TTL.SESSION_PULSE_SETTLE * 1000);
  });

  it('a read at the threshold keeps the full safety TTL', async () => {
    const kv = fakeKv();
    vi.stubGlobal('fetch', fakeSupabase(() => Response.json(QUIET)).fetchMock);
    const times = [NOW, NOW + SESSION_PULSE_SLOW_READ_MS];
    const d = { ...deps(), now: () => times.shift() ?? NOW + SESSION_PULSE_SLOW_READ_MS };
    await handleSessionPulse(get(), makeEnv(kv), d);
    const envelope = JSON.parse(kv.store.get(cacheKeys.sessionPulse(USER))!);
    expect(envelope.expiresAt - NOW).toBeGreaterThanOrEqual(Math.floor(TTL.SESSION_PULSE * 0.9) * 1000);
  });
});

describe('how long an answer is kept', () => {
  /** The stored entry's lifetime, from the envelope (precise) and the KV expiry (60 s floor). */
  async function storedLifetime(answer: typeof FLAGS) {
    const kv = fakeKv();
    vi.stubGlobal('fetch', fakeSupabase(() => Response.json(answer)).fetchMock);
    const res = await handleSessionPulse(get(), makeEnv(kv), deps());
    expect(res.status).toBe(200);
    const envelope = JSON.parse(kv.store.get(cacheKeys.sessionPulse(USER))!);
    const options = kv.put.mock.calls[0][2] as { expirationTtl: number };
    return { envelopeSeconds: (envelope.expiresAt - NOW) / 1000, expirationTtl: options.expirationTtl };
  }

  it('nothing unread: the ten-minute safety TTL (less the jitter), never more', async () => {
    const { envelopeSeconds, expirationTtl } = await storedLifetime(QUIET);
    expect(envelopeSeconds).toBeLessThanOrEqual(TTL.SESSION_PULSE);
    expect(envelopeSeconds).toBeGreaterThanOrEqual(Math.floor(TTL.SESSION_PULSE * 0.9));
    expect(expirationTtl).toBe(envelopeSeconds);
  });

  it('"unread messages: yes" lives two minutes at most — a read is the one flip nothing announces', async () => {
    const { envelopeSeconds, expirationTtl } = await storedLifetime({ ...QUIET, unread_messages: true });
    expect(TTL.SESSION_PULSE_UNREAD_MESSAGES).toBe(120);
    expect(envelopeSeconds).toBeLessThanOrEqual(TTL.SESSION_PULSE_UNREAD_MESSAGES);
    expect(envelopeSeconds).toBeGreaterThanOrEqual(Math.floor(TTL.SESSION_PULSE_UNREAD_MESSAGES * 0.9));
    expect(expirationTtl).toBe(envelopeSeconds);
  });

  it('unread notifications or a pending demand alone keep the full TTL: every write to those tables is announced', async () => {
    for (const answer of [{ ...QUIET, unread_notifications: true }, { ...QUIET, pending_compliance: true }]) {
      const { envelopeSeconds } = await storedLifetime(answer);
      expect(envelopeSeconds).toBeGreaterThanOrEqual(Math.floor(TTL.SESSION_PULSE * 0.9));
    }
  });

  it('sessionPulseEntryTtl: the smallest cap wins — due time, unread messages, slow read', () => {
    const unread = { ...QUIET, unread_messages: true };
    expect(sessionPulseEntryTtl(QUIET, NOW, null, 10)).toBe(TTL.SESSION_PULSE);
    expect(sessionPulseEntryTtl(unread, NOW, null, 10)).toBe(TTL.SESSION_PULSE_UNREAD_MESSAGES);
    // A due time sooner than two minutes beats the unread cap; a later one does not.
    expect(sessionPulseEntryTtl(unread, NOW, [NOW_S + 45], 10)).toBe(45);
    expect(sessionPulseEntryTtl(unread, NOW, [NOW_S + 300], 10)).toBe(TTL.SESSION_PULSE_UNREAD_MESSAGES);
    expect(sessionPulseEntryTtl(QUIET, NOW, [NOW_S + 300], 10)).toBe(300);
    // A slow read beats everything above it.
    expect(sessionPulseEntryTtl(unread, NOW, null, SESSION_PULSE_SLOW_READ_MS + 1)).toBe(TTL.SESSION_PULSE_SETTLE);
    expect(sessionPulseEntryTtl(QUIET, NOW, [NOW_S + 3_600], SESSION_PULSE_SLOW_READ_MS + 1)).toBe(TTL.SESSION_PULSE_SETTLE);
    expect(sessionPulseEntryTtl(QUIET, NOW, null, SESSION_PULSE_SLOW_READ_MS)).toBe(TTL.SESSION_PULSE);
  });
});

describe('scheduled notifications cap the entry', () => {
  it('a flags entry never outlives the next due time', async () => {
    const kv = fakeKv();
    vi.stubGlobal('fetch', fakeSupabase().fetchMock);
    const env = makeEnv(kv);
    expect(await writeSessionPulseDue(env, USER, [NOW_S + 120, NOW_S + 86_400], NOW)).toBe(true);
    await handleSessionPulse(get(), env, deps());
    const options = kv.put.mock.calls.find((call) => call[0] === cacheKeys.sessionPulse(USER))![2] as { expirationTtl: number };
    // 120 s until due; the KV floor is 60 s, so the envelope's own expiry carries the precision.
    const envelope = JSON.parse(kv.store.get(cacheKeys.sessionPulse(USER))!);
    expect(envelope.expiresAt - NOW).toBeLessThanOrEqual(120_000);
    expect(options.expirationTtl).toBeLessThanOrEqual(120);
  });

  it('sessionPulseTtlSeconds: ten minutes with nothing due; the next due time otherwise; a short settle just after', () => {
    expect(sessionPulseTtlSeconds(NOW, null)).toBe(TTL.SESSION_PULSE);
    expect(sessionPulseTtlSeconds(NOW, [])).toBe(TTL.SESSION_PULSE);
    expect(sessionPulseTtlSeconds(NOW, [NOW_S + 3_600])).toBe(TTL.SESSION_PULSE);
    expect(sessionPulseTtlSeconds(NOW, [NOW_S + 3_600, NOW_S + 90])).toBe(90);
    expect(sessionPulseTtlSeconds(NOW, [NOW_S - 30])).toBe(TTL.SESSION_PULSE_SETTLE);
    expect(sessionPulseTtlSeconds(NOW, [NOW_S - 600])).toBe(TTL.SESSION_PULSE);
  });

  it('isSessionPulseFlags accepts exactly the three booleans', () => {
    expect(isSessionPulseFlags(FLAGS)).toBe(true);
    expect(isSessionPulseFlags({})).toBe(false);
    expect(isSessionPulseFlags(null)).toBe(false);
    expect(isSessionPulseFlags({ ...FLAGS, x: false })).toBe(false);
    expect(isSessionPulseFlags({ ...FLAGS, unread_messages: 1 })).toBe(false);
  });
});

/** session_pulse().next_session (migration 20261022150000): the countdown's times, riding on the pulse. */
describe('the next session', () => {
  const NEXT = {
    booking_id: 'c4b8d6f2-4444-4c33-8777-123412341234', starts_at: '2026-10-09T12:30:00+00:00', ends_at: '2026-10-09T13:00:00+00:00',
    mode: 'video', role: 'client', business_id: 'd5c9e7a3-5555-4d44-8666-432143214321', counterpart_id: OTHER,
    counterpart_name: 'Ana', service_title: 'Consulta de visto',
  } as const;

  it('is the one key allowed beside the flags; a malformed one is still a pulse', () => {
    expect(isSessionPulseFlags({ ...FLAGS, next_session: NEXT })).toBe(true);
    expect(isSessionPulseFlags({ ...FLAGS, next_session: null })).toBe(true);
    expect(isSessionPulseFlags({ ...FLAGS, next_session: 'soon' })).toBe(true);
    expect(isSessionPulseFlags({ ...FLAGS, next_session: NEXT, x: 1 })).toBe(false);
    expect(isSessionPulseFlags({ next_session: NEXT, unread_messages: true, unread_notifications: false })).toBe(false);
  });

  it('isNextSession: every field present and well formed, or it is not one', () => {
    expect(isNextSession(NEXT)).toBe(true);
    expect(isNextSession({ ...NEXT, counterpart_name: null, service_title: null })).toBe(true);
    for (const broken of [
      { ...NEXT, booking_id: 'x' }, { ...NEXT, counterpart_id: undefined }, { ...NEXT, starts_at: 'soon' },
      { ...NEXT, ends_at: 'x'.repeat(41) }, { ...NEXT, mode: 'audio' }, { ...NEXT, role: 'owner' },
      { ...NEXT, service_title: 'x'.repeat(201) }, { ...NEXT, counterpart_name: 7 }, null, [NEXT], 'NEXT',
    ]) expect(isNextSession(broken)).toBe(false);
  });

  it('passed on field by field when whole, and absent when the database did not send it', () => {
    const wire = { ...NEXT, extra: 'x' };
    expect(pulseFlagsOf({ ...FLAGS, next_session: wire })).toEqual({ ...FLAGS, next_session: NEXT });
    expect(pulseFlagsOf({ ...FLAGS, next_session: null })).toEqual({ ...FLAGS, next_session: null });
    expect(Object.keys(pulseFlagsOf(FLAGS)).sort()).toEqual(['pending_compliance', 'unread_messages', 'unread_notifications']);
  });

  it('served from a miss and from the cache alike, and the entry never outlives the session it announces', async () => {
    const kv = fakeKv();
    const answer = { ...QUIET, next_session: NEXT };
    const { calls, fetchMock } = fakeSupabase(() => Response.json(answer));
    vi.stubGlobal('fetch', fetchMock);
    const miss = await handleSessionPulse(get(), makeEnv(kv), deps());
    expect(await miss.json()).toEqual(answer);
    const hit = await handleSessionPulse(get(), makeEnv(kv), deps());
    expect(hit.headers.get('X-Pulse-Cache')).toBe('hit');
    expect(await hit.json()).toEqual(answer);
    expect(calls).toHaveLength(1);
    // The session ends an hour after NOW, past the ten-minute safety TTL: that one still rules.
    expect(sessionPulseEntryTtl(answer, NOW, null, 10)).toBe(TTL.SESSION_PULSE);
    // One that ends in 90 s caps the entry at 90 s; one already over caps nothing.
    const soon = { ...answer, next_session: { ...NEXT, ends_at: new Date(NOW + 90_000).toISOString() } };
    expect(sessionPulseEntryTtl(soon, NOW, null, 10)).toBe(90);
    expect(nextSessionTtlCap({ ...answer, next_session: { ...NEXT, ends_at: new Date(NOW - 1).toISOString() } }, NOW)).toBeNull();
    expect(nextSessionTtlCap(QUIET, NOW)).toBeNull();
  });

  it('a malformed one from the database is dropped, the flags still served', async () => {
    const kv = fakeKv();
    vi.stubGlobal('fetch', fakeSupabase(() => Response.json({ ...FLAGS, next_session: { ...NEXT, booking_id: '1; drop' } })).fetchMock);
    const res = await handleSessionPulse(get(), makeEnv(kv), deps());
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ...FLAGS, next_session: null });
    expect(cachedFlags(kv, USER)).toEqual({ ...FLAGS, next_session: null });
  });
});
