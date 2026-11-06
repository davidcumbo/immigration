/**
 * The video mentoring routes (worker/mentoring/api.ts).
 *
 * What has to stay true: the database's ticket is the whole authorization and every state maps to
 * its number; a ready session costs no provider call; a token leaves only in a no-store 200 to the
 * party it was minted for, with the call screen's header cleaned; the on-demand path confirms the
 * account, takes the lease and charges nothing before the lease is held, spends at most two
 * provider calls and gives the lease back on any failure — never terminally, and never with a
 * lockout: its mint limit and a provider that refuses the platform answer PREPARING; every gate
 * fails closed; every answer carries the Worker's clock; and no token ever reaches the console.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheKeys } from '../cache/keys';
import {
  counterpartAvatar, handleMentoringJoin, handleMentoringUpcoming, JOIN_RATE, MEETING_TITLE_FALLBACK, meetingTitle, MENTORING_SERVICE_RPCS, MINT_RATE,
  mentoringServiceRpc, PREPARING_BACKOFF_SECONDS, PROVIDER_HEALTH_MEMORY_SECONDS, readUpcomingRow, recordProviderHealth, roleToMint, type MentoringDeps,
} from './api';
import { resetSealKeyCache, seal, sealAad, toDatabaseBase64 } from './seal';
import type { MentoringEnv } from './config';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const BOOKING = uuid(1);
const SESSION = uuid(2);
const BUSINESS = uuid(3);
const USER = uuid(4);
const LEASE = uuid(5);
const KEY = Buffer.from(new Uint8Array(32).fill(3)).toString('base64');
const PREVIOUS_KEY = Buffer.from(new Uint8Array(32).fill(4)).toString('base64');
const TOKEN = 'eyJhbGciOiJIUzI1NiJ9.eyJtZWV0aW5nIjoibWVldC0xIn0.provider-participant-token-value';
const NOW = Date.parse('2026-10-15T12:00:00Z');
const NOW_ISO = '2026-10-15T12:00:00.000Z';
const STARTS = '2026-10-15T12:05:00+00:00';
const ENDS = '2026-10-15T13:05:00+00:00';
const OPENS = '2026-10-15T11:55:00+00:00';

function env(overrides: Partial<MentoringEnv> = {}): MentoringEnv {
  return {
    MENTORING_VIDEO: 'on',
    REALTIMEKIT_API_TOKEN: 'rtk-admin-secret',
    REALTIMEKIT_APP_ID: 'app-1',
    CLOUDFLARE_ACCOUNT_ID: 'acct-1',
    REALTIMEKIT_PRESET_MENTOR: 'mentor',
    REALTIMEKIT_PRESET_CLIENT: 'client',
    MENTORING_TOKEN_KEY: KEY,
    SUPABASE_URL: 'https://db.test',
    SUPABASE_ANON_KEY: 'anon',
    SUPABASE_SERVICE_ROLE_KEY: 'service-role-secret',
    ...overrides,
  };
}

/** The call screen's header as the ticket carries it, and as the 200 answer hands it on. */
const HEADER_ROW = { service_title: 'Mentoria de vistos', counterpart_name: 'Clínica Sol', counterpart_avatar_url: '/media/business_profile_images/sol.png' };
const HEADER = { serviceTitle: 'Mentoria de vistos', counterpartName: 'Clínica Sol', counterpartAvatarUrl: '/media/business_profile_images/sol.png' };

function ticket(state: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  if (state === 'unavailable') return { state };
  return {
    state, role: 'client', session_id: SESSION, business_id: BUSINESS, starts_at: STARTS, ends_at: ENDS, join_opens_at: OPENS, joined_recorded: false,
    provider_meeting_id: null, ...HEADER_ROW, ...extra,
  };
}

type Rpc = (fn: string, args: Record<string, unknown>) => { ok: boolean; status: number; data: unknown } | Promise<{ ok: boolean; status: number; data: unknown }>;

function deps(overrides: Partial<MentoringDeps> & { rpc?: Rpc; userId?: string | null } = {}): MentoringDeps & { waited: Promise<unknown>[] } {
  const waited: Promise<unknown>[] = [];
  const rpc: Rpc = overrides.rpc ?? (() => ({ ok: true, status: 200, data: ticket('ready') }));
  const { rpc: _rpc, userId, ...rest } = overrides;
  const whoIs = async (token: string | null) => (token ? (userId === undefined ? USER : userId) : null);
  return {
    waited,
    getBearerToken: (request) => request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null,
    getUserId: whoIs,
    getUserIdFresh: whoIs,
    readBoundedJson: async <T,>(request: Request, maxBytes: number) => {
      const text = await request.text();
      if (text.length > maxBytes) throw new RangeError('too large');
      return JSON.parse(text) as T;
    },
    json: (data, status = 200, extra = {}) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', ...extra } }),
    allowRateLimit: async () => true,
    callUserRpc: async (fn, args) => rpc(fn, args),
    hasPendingCompliance: async () => false,
    complianceMessage: 'locked',
    waitUntil: (promise) => { waited.push(promise); },
    now: () => NOW,
    ...rest,
  };
}

const post = (path: string, body: unknown, token: string | null = 'jwt') =>
  new Request(`https://immitrip.com${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) }, body: typeof body === 'string' ? body : JSON.stringify(body) });
const get = (path: string, token: string | null = 'jwt') =>
  new Request(`https://immitrip.com${path}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
const join = (body: unknown = { bookingId: BOOKING }, token: string | null = 'jwt') => post('/api/mentoring/join', body, token);

type ProviderAnswer = { status: number; body?: unknown; headers?: Record<string, string> };
/** The service role's PostgREST and the provider, behind one fetch that records every call. */
function fakeFetch(options: {
  claim?: unknown; record?: unknown; meeting?: ProviderAnswer; participant?: ProviderAnswer; inactive?: ProviderAnswer; healthStatus?: number;
} = {}) {
  const calls: { url: string; method: string; body: any }[] = [];
  const doFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.startsWith('https://db.test/rest/v1/rpc/')) {
      const fn = url.slice('https://db.test/rest/v1/rpc/'.length);
      if (fn === 'mentoring_on_demand_claim') return Response.json(options.claim ?? { state: 'unavailable' });
      if (fn === 'mentoring_provision_record') return Response.json(options.record ?? true);
      if (fn === 'mentoring_provision_fail') return new Response(null, { status: 204 });
      if (fn === 'mentoring_provider_health_record') return Response.json(true, { status: options.healthStatus ?? 200 });
      return new Response(JSON.stringify({ code: 'PGRST202' }), { status: 404 });
    }
    if (url.startsWith('https://api.cloudflare.com/client/v4/accounts/acct-1/realtime/kit/app-1/meetings')) {
      const participant = url.endsWith('/participants');
      const answer = method === 'PATCH'
        ? (options.inactive ?? { status: 200, body: { success: true, data: { status: 'INACTIVE' } } })
        : (participant ? options.participant : options.meeting)
          ?? (participant ? { status: 201, body: { success: true, data: { id: 'part-1', token: TOKEN } } } : { status: 201, body: { success: true, data: { id: 'meet-1' } } });
      return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status, headers: { 'Content-Type': 'application/json', ...(answer.headers ?? {}) } });
    }
    throw new Error(`unexpected fetch ${method} ${url}`);
  }) as unknown as typeof fetch & { mock: { calls: unknown[] } };
  return {
    calls,
    doFetch,
    provider: () => calls.filter((c) => c.url.startsWith('https://api.cloudflare.com/')),
    rpc: (fn: string) => calls.filter((c) => c.url.endsWith(`/rpc/${fn}`)),
  };
}

const claimed = (extra: Record<string, unknown> = {}) => ({
  state: 'claimed', role: 'client', session_id: SESSION, lease_token: LEASE, booking_id: BOOKING, business_id: BUSINESS,
  mentor_id: uuid(6), client_id: USER, mentor_name: 'Dr. Ana', client_name: 'Rui', provider_meeting_id: null,
  mentor_participant_id: null, client_participant_id: null, has_mentor_token: false, has_client_token: false, starts_at: STARTS,
  service_title: 'Mentoria de vistos', ...extra,
});

/** KV with the binding's semantics, recording what was written and with which TTL. */
function fakeKv(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial));
  const puts: { key: string; value: string; ttl: number | undefined }[] = [];
  return {
    store,
    puts,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string, options?: { expirationTtl?: number }) => { puts.push({ key, value, ttl: options?.expirationTtl }); store.set(key, value); }),
  };
}

/** The record that gives a lease back untouched: nothing recorded, the lease released. */
const RELEASE_BODY = { p_session_id: SESSION, p_lease: LEASE, p_meeting_id: null, p_role: null, p_participant_id: null, p_token_sealed: null, p_release_lease: true };

let consoleLines: string[] = [];
beforeEach(() => {
  resetSealKeyCache();
  consoleLines = [];
  for (const level of ['log', 'error', 'warn', 'info', 'debug'] as const) {
    vi.spyOn(console, level).mockImplementation((...args: unknown[]) => { consoleLines.push(args.map(String).join(' ')); });
  }
  // Nothing in these tests may reach the network through the global: every call goes through deps.fetch.
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => { throw new Error(`global fetch used: ${String(input)}`); }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('POST /api/mentoring/join — the gates', () => {
  it('answers 401 without a session, before anything else', async () => {
    const d = deps({ rpc: vi.fn() as unknown as Rpc });
    const response = await handleMentoringJoin(join({ bookingId: BOOKING }, null), env(), d);
    expect(response.status).toBe(401);
    expect(d.callUserRpc).toBeDefined();
  });

  it('answers 404 MENTORING_OFF while off, while a secret is missing or malformed, and for a business outside the pilot', async () => {
    for (const e of [
      env({ MENTORING_VIDEO: 'off' }), env({ MENTORING_VIDEO: 'yes' }), env({ MENTORING_VIDEO: undefined }), env({ REALTIMEKIT_API_TOKEN: undefined }),
      env({ MENTORING_TOKEN_KEY: '' }), env({ MENTORING_TOKEN_KEY: 'not-32-bytes' }), env({ MENTORING_TOKEN_KEY_PREVIOUS: 'AAAA' }), env({ REALTIMEKIT_PRESET_CLIENT: undefined }),
    ]) {
      const response = await handleMentoringJoin(join(), e, deps());
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ error: 'MENTORING_OFF', code: 'MENTORING_OFF' });
    }
    const outside = await handleMentoringJoin(join(), env({ MENTORING_VIDEO: 'pilot', MENTORING_VIDEO_PILOT_BUSINESSES: `${uuid(9)}, ${uuid(8)}` }), deps());
    expect(outside.status).toBe(404);
    expect(await outside.json()).toMatchObject({ error: 'MENTORING_OFF' });
    const inside = await handleMentoringJoin(join(), env({ MENTORING_VIDEO: 'pilot', MENTORING_VIDEO_PILOT_BUSINESSES: `${uuid(9)},${BUSINESS.toUpperCase()}` }), deps({
      rpc: () => ({ ok: true, status: 200, data: ticket('too_early') }),
    }));
    expect(inside.status).toBe(425);
  });

  it('refuses with 429 when the per-user limiter says no, and when it cannot answer (fail closed)', async () => {
    // Twenty a minute: a person retrying every few seconds at the door; refused for a minute, never ten.
    expect(JOIN_RATE).toEqual({ windowSeconds: 60, max: 20 });
    const refused = await handleMentoringJoin(join(), env(), deps({ allowRateLimit: async () => false }));
    expect(refused.status).toBe(429);
    expect(refused.headers.get('Retry-After')).toBe('60');
    expect(await refused.json()).toMatchObject({ code: 'RATE_LIMITED', retryAfterSeconds: 60 });
    const broken = await handleMentoringJoin(join(), env(), deps({ allowRateLimit: async () => { throw new Error('limiter down'); } }));
    expect(broken.status).toBe(429);
    const limiter = vi.fn(async () => true);
    await handleMentoringJoin(join(), env(), deps({ allowRateLimit: limiter }));
    expect(limiter).toHaveBeenCalledWith(USER, 'mentoring-join', JOIN_RATE.windowSeconds, JOIN_RATE.max);
  });

  it('answers 423 under a compliance lock, in the platform’s injected wording, and 503 when the lock cannot be checked', async () => {
    const locked = await handleMentoringJoin(join(), env(), deps({ hasPendingCompliance: async () => true, complianceMessage: 'the one wording' }));
    expect(locked.status).toBe(423);
    expect(await locked.json()).toMatchObject({ error: 'the one wording', code: 'FORBIDDEN' });
    const unknown = await handleMentoringJoin(join(), env(), deps({ hasPendingCompliance: async () => { throw new Error('unavailable'); } }));
    expect(unknown.status).toBe(503);
  });

  it('answers 413 for a body over 512 bytes, 400 for a malformed body or a non-uuid, before the ticket', async () => {
    const rpc = vi.fn(() => ({ ok: true, status: 200, data: ticket('ready') }));
    expect((await handleMentoringJoin(join({ bookingId: BOOKING, pad: 'x'.repeat(600) }), env(), deps({ rpc }))).status).toBe(413);
    expect((await handleMentoringJoin(join('{not json'), env(), deps({ rpc }))).status).toBe(400);
    expect((await handleMentoringJoin(join({ bookingId: 'not-a-uuid' }), env(), deps({ rpc }))).status).toBe(400);
    expect((await handleMentoringJoin(join({}), env(), deps({ rpc }))).status).toBe(400);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('answers 503 when the ticket RPC is not a 2xx — callUserRpc resolves on failure, so `ok` is the check', async () => {
    const response = await handleMentoringJoin(join(), env(), deps({ rpc: () => ({ ok: false, status: 500, data: { message: 'boom' } }) }));
    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ code: 'SERVER_ERROR' });
    expect((await handleMentoringJoin(join(), env(), deps({ rpc: () => ({ ok: true, status: 200, data: 'garbage' }) }))).status).toBe(503);
    expect((await handleMentoringJoin(join(), env(), deps({ rpc: () => { throw new Error('timeout'); } }))).status).toBe(503);
  });

  it('stamps the Worker’s clock (`now`, ISO 8601) on every answer, whatever the status', async () => {
    const sealed = toDatabaseBase64(await seal(TOKEN, sealAad(SESSION, 'client'), KEY));
    const withState = (state: string, extra: Record<string, unknown> = {}) => deps({ rpc: () => ({ ok: true, status: 200, data: ticket(state, extra) }) });
    const cases: [string, number, () => Promise<Response>][] = [
      ['no session', 401, () => handleMentoringJoin(join({ bookingId: BOOKING }, null), env(), deps())],
      ['off', 404, () => handleMentoringJoin(join(), env({ MENTORING_VIDEO: 'off' }), deps())],
      ['locked', 423, () => handleMentoringJoin(join(), env(), deps({ hasPendingCompliance: async () => true }))],
      ['limited', 429, () => handleMentoringJoin(join(), env(), deps({ allowRateLimit: async () => false }))],
      ['bad id', 400, () => handleMentoringJoin(join({ bookingId: 'x' }), env(), deps())],
      ['too big', 413, () => handleMentoringJoin(join({ bookingId: BOOKING, pad: 'x'.repeat(600) }), env(), deps())],
      ['rpc down', 503, () => handleMentoringJoin(join(), env(), deps({ rpc: () => ({ ok: false, status: 500, data: null }) }))],
      ['unavailable', 404, () => handleMentoringJoin(join(), env(), withState('unavailable'))],
      ['not approved', 409, () => handleMentoringJoin(join(), env(), withState('not_approved'))],
      ['ended', 410, () => handleMentoringJoin(join(), env(), withState('ended'))],
      ['too early', 425, () => handleMentoringJoin(join(), env(), withState('too_early'))],
      ['preparing', 503, () => handleMentoringJoin(join(), env(), deps({ rpc: () => ({ ok: true, status: 200, data: ticket('not_provisioned') }), fetch: fakeFetch({ claim: { state: 'busy' } }).doFetch }))],
      ['ready', 200, () => handleMentoringJoin(join(), env(), withState('ready', { token_sealed: sealed }))],
      ['upcoming off', 200, () => handleMentoringUpcoming(get('/api/mentoring/upcoming'), env({ MENTORING_VIDEO: 'off' }), deps())],
      ['upcoming', 200, () => handleMentoringUpcoming(get('/api/mentoring/upcoming'), env(), deps({ rpc: () => ({ ok: true, status: 200, data: [] }) }))],
      ['upcoming no session', 401, () => handleMentoringUpcoming(get('/api/mentoring/upcoming', null), env(), deps())],
    ];
    for (const [label, status, run] of cases) {
      const response = await run();
      expect(response.status, label).toBe(status);
      expect((await response.json() as { now?: unknown }).now, label).toBe(NOW_ISO);
    }
    // The clock is read when the answer is built, not when the request arrived.
    let tick = NOW;
    const late = await handleMentoringJoin(join(), env(), deps({ rpc: () => { tick += 2_500; return { ok: true, status: 200, data: ticket('too_early') }; }, now: () => tick }));
    expect((await late.json() as any).now).toBe('2026-10-15T12:00:02.500Z');
  });
});

describe('POST /api/mentoring/join — the states', () => {
  it('maps unavailable, not_approved, too_early and ended to 404, 409, 425 (with joinOpensAt) and 410', async () => {
    const answer = async (state: string) => {
      const d = deps({ rpc: (fn, args) => { expect(fn).toBe('mentoring_join_ticket'); expect(args).toEqual({ p_booking_id: BOOKING }); return { ok: true, status: 200, data: ticket(state) }; } });
      const response = await handleMentoringJoin(join({ bookingId: BOOKING.toUpperCase() }), env(), d);
      return { status: response.status, body: await response.json() as Record<string, unknown> };
    };
    expect(await answer('unavailable')).toMatchObject({ status: 404, body: { error: 'UNAVAILABLE', code: 'UNAVAILABLE', now: NOW_ISO } });
    expect(await answer('not_approved')).toMatchObject({ status: 409, body: { error: 'NOT_APPROVED', now: NOW_ISO } });
    const early = await answer('too_early');
    expect(early).toMatchObject({ status: 425, body: { error: 'TOO_EARLY', joinOpensAt: '2026-10-15T11:55:00.000Z', now: NOW_ISO } });
    expect(await answer('ended')).toMatchObject({ status: 410, body: { error: 'ENDED', now: NOW_ISO } });
    expect(await answer('something_new')).toMatchObject({ status: 503 });
  });

  it('ready: opens the sealed token for the caller’s role, no-store, with the ticket’s meeting id and ZERO provider calls, and records the join after the response', async () => {
    const sealed = toDatabaseBase64(await seal(TOKEN, sealAad(SESSION, 'client'), KEY)).replace(/(.{76})/g, '$1\n');
    const rpc = vi.fn((fn: string) => (fn === 'mentoring_join_ticket'
      ? { ok: true, status: 200, data: ticket('ready', { token_sealed: sealed, provider_meeting_id: 'meet-1' }) }
      : { ok: true, status: 200, data: true }));
    const fresh = vi.fn(async () => USER);
    const d = deps({ rpc, getUserIdFresh: fresh });
    const response = await handleMentoringJoin(join(), env(), d);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(await response.json()).toEqual({
      authToken: TOKEN, role: 'client', startsAt: '2026-10-15T12:05:00.000Z', endsAt: '2026-10-15T13:05:00.000Z', leaveAt: '2026-10-15T13:20:00.000Z', meetingId: 'meet-1',
      ...HEADER, now: NOW_ISO,
    });
    expect(fetch).not.toHaveBeenCalled();
    // The fast path spends nothing, so it does not go to Auth either.
    expect(fresh).not.toHaveBeenCalled();
    expect(d.waited).toHaveLength(1);
    await Promise.all(d.waited);
    expect(rpc).toHaveBeenCalledWith('mentoring_mark_joined', { p_booking_id: BOOKING });
  });

  it('ready: a join already recorded is not recorded again; the previous key still opens; an unreadable seal is 503', async () => {
    const sealedWithPrevious = toDatabaseBase64(await seal(TOKEN, sealAad(SESSION, 'mentor'), PREVIOUS_KEY));
    const rpc = vi.fn(() => ({ ok: true, status: 200, data: ticket('ready', { role: 'mentor', token_sealed: sealedWithPrevious, joined_recorded: true }) }));
    const d = deps({ rpc });
    const response = await handleMentoringJoin(join(), env({ MENTORING_TOKEN_KEY_PREVIOUS: PREVIOUS_KEY }), d);
    expect(response.status).toBe(200);
    expect((await response.json() as any).role).toBe('mentor');
    expect(d.waited).toHaveLength(0);
    expect(rpc).toHaveBeenCalledTimes(1);
    // The wrong role's aad, or a key this Worker no longer has: never a token, never a crash.
    const wrongRole = await handleMentoringJoin(join(), env(), deps({ rpc: () => ({ ok: true, status: 200, data: ticket('ready', { role: 'client', token_sealed: sealedWithPrevious }) }) }));
    expect(wrongRole.status).toBe(503);
    const rotatedAway = await handleMentoringJoin(join(), env(), deps({ rpc }));
    expect(rotatedAway.status).toBe(503);
  });
});

describe('POST /api/mentoring/join — on demand', () => {
  const notProvisioned = () => ({ ok: true, status: 200, data: ticket('not_provisioned') });

  it('confirms the account with Auth before the lease: a stale or unconfirmed session is 401 with no claim and no provider call', async () => {
    const f = fakeFetch({ claim: claimed() });
    for (const fresh of [async () => null, async () => uuid(99), async () => { throw new Error('auth down'); }]) {
      const response = await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: f.doFetch, getUserIdFresh: fresh }));
      expect(response.status).toBe(401);
    }
    expect(f.calls).toHaveLength(0);
  });

  it('busy: 503 PREPARING with Retry-After 3 — the mint limiter and the budget are NOT charged, only the join limiter was', async () => {
    const f = fakeFetch({ claim: { state: 'busy' } });
    const limiter = vi.fn(async () => true);
    const response = await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: f.doFetch, allowRateLimit: limiter }));
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('3');
    expect(await response.json()).toMatchObject({ error: 'PREPARING', code: 'PREPARING', retryAfterSeconds: 3, now: NOW_ISO });
    expect(limiter.mock.calls.map((c: unknown[]) => c[1])).toEqual(['mentoring-join']);
    expect(f.rpc('mentoring_on_demand_claim')[0].body).toEqual({ p_user_id: USER, p_booking_id: BOOKING, p_lease_seconds: 30 });
    expect(f.rpc('mentoring_provision_record')).toHaveLength(0);
    expect(f.provider()).toHaveLength(0);
    // The same holds for a claim that comes back unavailable: 404, nothing charged.
    const g = fakeFetch({ claim: { state: 'unavailable' } });
    const second = vi.fn(async () => true);
    expect((await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: g.doFetch, allowRateLimit: second }))).status).toBe(404);
    expect(second.mock.calls.map((c: unknown[]) => c[1])).toEqual(['mentoring-join']);
  });

  it('claimed: Auth, the lease, THEN the mint limiter and the budget; the meeting, then the CALLER’s participant — two provider calls, the token sealed into the row (lease released) and returned in the clear', async () => {
    const f = fakeFetch({ claim: claimed() });
    const events: string[] = [];
    const limiter = vi.fn(async (_subject: string, bucket: string) => { events.push(`limit:${bucket}`); return true; });
    const doFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      events.push(`fetch:${String(input).split('/').slice(-1)[0]}`);
      return f.doFetch(input, init);
    }) as typeof fetch;
    const fresh = vi.fn(async () => { events.push('auth'); return USER; });
    const rpc = vi.fn(notProvisioned);
    const d = deps({ rpc, fetch: doFetch, allowRateLimit: limiter, getUserIdFresh: fresh });
    const response = await handleMentoringJoin(join(), env(), d);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    // The minted path carries the same header as the fast path: the ticket's, cleaned.
    expect(await response.json()).toEqual({
      authToken: TOKEN, role: 'client', startsAt: '2026-10-15T12:05:00.000Z', endsAt: '2026-10-15T13:05:00.000Z', leaveAt: '2026-10-15T13:20:00.000Z', meetingId: 'meet-1',
      ...HEADER, now: NOW_ISO,
    });
    expect(events).toEqual([
      'limit:mentoring-join', 'auth', 'fetch:mentoring_on_demand_claim', 'limit:mentoring-mint', 'limit:rtk-api',
      'fetch:meetings', 'fetch:mentoring_provision_record', 'fetch:participants', 'fetch:mentoring_provision_record',
    ]);
    expect(MINT_RATE).toEqual({ windowSeconds: 120, max: 6 });
    expect(limiter).toHaveBeenCalledWith(USER, 'mentoring-mint', 120, 6);
    expect(limiter).toHaveBeenCalledWith('global', 'rtk-api', 300, 900, 2);
    const provider = f.provider();
    expect(provider).toHaveLength(2);
    expect(provider[0].url).toMatch(/\/meetings$/);
    // The meeting is titled with the service — what the call screen shows both parties — never an id.
    expect(provider[0].body).toEqual({ title: 'Mentoria de vistos', record_on_start: false, persist_chat: false, summarize_on_end: false });
    expect(JSON.stringify(provider[0].body)).not.toContain(SESSION);
    expect(provider[1].url).toMatch(/\/meetings\/meet-1\/participants$/);
    expect(provider[1].body).toEqual({ name: 'Rui', preset_name: 'client', custom_participant_id: `${SESSION}:client` });
    // Recorded in order: the meeting right after it exists, keeping the lease for the participant's
    // record that follows; the participant with the sealed token, releasing the lease — the other
    // party or the cron can mint the missing role at once.
    const records = f.rpc('mentoring_provision_record');
    expect(records).toHaveLength(2);
    expect(records[0].body).toEqual({ p_session_id: SESSION, p_lease: LEASE, p_meeting_id: 'meet-1', p_role: null, p_participant_id: null, p_token_sealed: null });
    expect(records[1].body).toMatchObject({ p_session_id: SESSION, p_lease: LEASE, p_meeting_id: 'meet-1', p_role: 'client', p_participant_id: 'part-1', p_release_lease: true });
    expect(records[1].body.p_token_sealed).toMatch(/^[A-Za-z0-9+/]+=*$/);
    expect(records[1].body.p_token_sealed).not.toContain(TOKEN);
    // The service role was used with allowlisted names only, and the join was recorded like the fast path does.
    for (const call of f.calls.filter((c) => c.url.includes('/rest/v1/rpc/'))) {
      expect(MENTORING_SERVICE_RPCS.has(call.url.split('/rpc/')[1])).toBe(true);
    }
    expect(d.waited).toHaveLength(1);
    await Promise.all(d.waited);
    expect(rpc).toHaveBeenCalledWith('mentoring_mark_joined', { p_booking_id: BOOKING });
  });

  it('claimed with a meeting already recorded: one provider call, no second meeting, the lease released with the token', async () => {
    const f = fakeFetch({ claim: claimed({ provider_meeting_id: 'meet-9' }) });
    const response = await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: f.doFetch }));
    expect(response.status).toBe(200);
    expect((await response.json() as any).meetingId).toBe('meet-9');
    expect(f.provider()).toHaveLength(1);
    expect(f.provider()[0].url).toMatch(/\/meetings\/meet-9\/participants$/);
    expect(f.rpc('mentoring_provision_record')).toHaveLength(1);
    expect(f.rpc('mentoring_provision_record')[0].body).toMatchObject({ p_meeting_id: 'meet-9', p_role: 'client', p_release_lease: true });
  });

  it('claimed when the caller’s token exists: mints the OTHER party’s, then reads the caller’s own back from the ready ticket', async () => {
    const sealed = toDatabaseBase64(await seal(TOKEN, sealAad(SESSION, 'client'), KEY));
    const f = fakeFetch({ claim: claimed({ provider_meeting_id: 'meet-9', has_client_token: true }) });
    let ticketReads = 0;
    const rpc: Rpc = (fn) => {
      if (fn !== 'mentoring_join_ticket') return { ok: true, status: 200, data: true };
      ticketReads += 1;
      return { ok: true, status: 200, data: ticketReads === 1 ? ticket('not_provisioned') : ticket('ready', { token_sealed: sealed }) };
    };
    const response = await handleMentoringJoin(join(), env(), deps({ rpc, fetch: f.doFetch }));
    expect(response.status).toBe(200);
    expect((await response.json() as any).authToken).toBe(TOKEN);
    expect(f.provider()).toHaveLength(1);
    expect(f.provider()[0].body).toEqual({ name: 'Dr. Ana', preset_name: 'mentor', custom_participant_id: `${SESSION}:mentor` });
    expect(f.rpc('mentoring_provision_record')[0].body).toMatchObject({ p_role: 'mentor', p_release_lease: true });
    expect(ticketReads).toBe(2);
    expect(roleToMint({ role: 'client', hasMentorToken: false, hasClientToken: true })).toBe('mentor');
    expect(roleToMint({ role: 'mentor', hasMentorToken: false, hasClientToken: true })).toBe('mentor');
    expect(roleToMint({ role: 'mentor', hasMentorToken: true, hasClientToken: true })).toBeNull();
  });

  it('a mint limit or an exhausted budget AFTER the claim gives the lease back untouched (no attempt burnt) — 503 PREPARING, never a lockout, no provider call', async () => {
    const f = fakeFetch({ claim: claimed() });
    const mintRefused = await handleMentoringJoin(join(), env(), deps({
      rpc: notProvisioned, fetch: f.doFetch, allowRateLimit: async (_s, bucket) => bucket !== 'mentoring-mint',
    }));
    // The person keeps their place at the door: a PREPARING with the longer pause, not a 429.
    expect(mintRefused.status).toBe(503);
    expect(mintRefused.headers.get('Retry-After')).toBe('20');
    expect(await mintRefused.json()).toMatchObject({ error: 'PREPARING', code: 'PREPARING', retryAfterSeconds: 20, now: NOW_ISO });
    expect(PREPARING_BACKOFF_SECONDS).toBe(20);
    expect(f.rpc('mentoring_on_demand_claim')).toHaveLength(1);
    expect(f.rpc('mentoring_provision_record')).toHaveLength(1);
    expect(f.rpc('mentoring_provision_record')[0].body).toEqual(RELEASE_BODY);
    expect(f.rpc('mentoring_provision_fail')).toHaveLength(0);
    expect(f.provider()).toHaveLength(0);

    const g = fakeFetch({ claim: claimed() });
    const budgetGone = await handleMentoringJoin(join(), env(), deps({
      rpc: notProvisioned, fetch: g.doFetch, allowRateLimit: async (_s, bucket) => bucket !== 'rtk-api',
    }));
    expect(budgetGone.status).toBe(503);
    expect(await budgetGone.json()).toMatchObject({ error: 'PREPARING' });
    expect(g.rpc('mentoring_provision_record')[0].body).toEqual(RELEASE_BODY);
    expect(g.rpc('mentoring_provision_fail')).toHaveLength(0);
    expect(g.provider()).toHaveLength(0);
  });

  it('a provider 429 releases the lease with the retry-after, drains the total budget and answers 503 PREPARING', async () => {
    const f = fakeFetch({ claim: claimed(), meeting: { status: 429, body: { errors: [{ message: 'slow' }] }, headers: { 'retry-after': '120' } } });
    const limiterCalls: [string, string, number, number, number | undefined][] = [];
    const limiter = vi.fn(async (...args: [string, string, number, number, number?]) => { limiterCalls.push(args); return args[1] !== 'rtk-api' || (args[4] ?? 1) <= 2; });
    const response = await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: f.doFetch, allowRateLimit: limiter }));
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('30');
    expect(await response.json()).toMatchObject({ error: 'PREPARING' });
    expect(f.rpc('mentoring_provision_fail')[0].body).toEqual({ p_session_id: SESSION, p_lease: LEASE, p_retry_after_seconds: 120, p_code: 'provider_rate_limited', p_terminal: false });
    // The drain starts at the ceiling and halves: the first drain call asks for the whole budget.
    const drains = limiterCalls.filter((c) => c[1] === 'rtk-api' && (c[4] ?? 1) > 2);
    expect(drains[0]).toEqual(['global', 'rtk-api', 300, 900, 900]);
    expect(drains.length).toBeGreaterThan(5);
    expect(f.provider()).toHaveLength(1);
  });

  it('a provider 5xx or timeout backs the row off; another 4xx too — nothing is terminal; a lost lease ends the meeting it created and hands out nothing', async () => {
    const serverError = fakeFetch({ claim: claimed(), participant: { status: 502, body: 'bad gateway' } });
    const r1 = await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: serverError.doFetch }));
    expect(r1.status).toBe(503);
    expect(r1.headers.get('Retry-After')).toBe('30');
    expect(serverError.rpc('mentoring_provision_fail')[0].body).toMatchObject({ p_code: 'provider_server_error', p_terminal: false, p_retry_after_seconds: 60 });
    expect(serverError.provider()).toHaveLength(2);
    // A transient failure is the row's: the health record is not told.
    expect(serverError.rpc('mentoring_provider_health_record')).toHaveLength(0);

    const clientError = fakeFetch({ claim: claimed(), meeting: { status: 400, body: { errors: [{ code: 1001 }] } } });
    const r2 = await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: clientError.doFetch }));
    expect(r2.status).toBe(503);
    expect(r2.headers.get('Retry-After')).toBe('30');
    expect(clientError.rpc('mentoring_provision_fail')[0].body).toMatchObject({ p_code: 'provider_client_error', p_terminal: false });

    // The meeting was created but its record refused (lease lost, or the session closed meanwhile):
    // nothing will ever point at it, so it is set INACTIVE on the second of the two calls paid for.
    const leaseLost = fakeFetch({ claim: claimed(), record: false });
    const r3 = await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: leaseLost.doFetch }));
    expect(r3.status).toBe(503);
    expect(await r3.text()).not.toContain(TOKEN);
    const orphan = leaseLost.provider();
    expect(orphan).toHaveLength(2);
    expect(orphan[0]).toMatchObject({ method: 'POST' });
    expect(orphan[0].url).toMatch(/\/meetings$/);
    expect(orphan[1]).toMatchObject({ method: 'PATCH', body: { status: 'INACTIVE' } });
    expect(orphan[1].url).toMatch(/\/meetings\/meet-1$/);
    // Best effort: a provider that fails to end it changes nothing about the answer.
    const orphanStuck = fakeFetch({ claim: claimed(), record: false, inactive: { status: 500, body: {} } });
    expect((await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: orphanStuck.doFetch }))).status).toBe(503);
    expect(orphanStuck.provider()).toHaveLength(2);

    const unavailable = fakeFetch({ claim: { state: 'unavailable' } });
    expect((await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: unavailable.doFetch }))).status).toBe(404);
    const rpcDown = fakeFetch();
    expect((await handleMentoringJoin(join(), env({ SUPABASE_SERVICE_ROLE_KEY: undefined }), deps({ rpc: notProvisioned, fetch: rpcDown.doFetch }))).status).toBe(503);
  });

  it('a provider that refuses the platform (401/403) is not the row’s fault: 503 PREPARING 20 s, nothing terminal, and the health record is told after the answer', async () => {
    for (const [answer, where] of [
      [{ meeting: { status: 401, body: { errors: [{ message: 'Unauthorized' }] } } }, 'meeting'],
      [{ participant: { status: 403, body: {} } }, 'participant'],
    ] as const) {
      const f = fakeFetch({ claim: claimed(), ...answer });
      const d = deps({ rpc: notProvisioned, fetch: f.doFetch });
      const response = await handleMentoringJoin(join(), env(), d);
      expect(response.status, where).toBe(503);
      expect(response.headers.get('Retry-After'), where).toBe('20');
      expect(await response.json()).toMatchObject({ error: 'PREPARING', code: 'PREPARING', retryAfterSeconds: 20 });
      expect(f.rpc('mentoring_provision_fail')[0].body, where).toMatchObject({ p_code: 'provider_auth_error', p_terminal: false, p_retry_after_seconds: 60 });
      // Reported after the response (waitUntil), so the person's answer never waits on it.
      expect(d.waited, where).toHaveLength(1);
      await Promise.all(d.waited);
      expect(f.rpc('mentoring_provider_health_record').map((c) => c.body), where).toEqual([{ p_ok: false, p_code: 'auth_error' }]);
    }
    // The verdict the Worker already recorded is not sent again (KV remembers it).
    const kv = fakeKv({ [cacheKeys.mentoringProviderHealth()]: 'auth_error' });
    const g = fakeFetch({ claim: claimed(), meeting: { status: 401, body: {} } });
    const d = deps({ rpc: notProvisioned, fetch: g.doFetch });
    expect((await handleMentoringJoin(join(), env({ CACHE_KV: kv as unknown as KVNamespace }), d)).status).toBe(503);
    await Promise.all(d.waited);
    expect(g.rpc('mentoring_provider_health_record')).toHaveLength(0);
  });

  it('writes no token to the console in any flow', async () => {
    const sealed = toDatabaseBase64(await seal(TOKEN, sealAad(SESSION, 'client'), KEY));
    await handleMentoringJoin(join(), env(), deps({ rpc: () => ({ ok: true, status: 200, data: ticket('ready', { token_sealed: sealed }) }) }));
    const f = fakeFetch({ claim: claimed() });
    await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: f.doFetch }));
    const failing = fakeFetch({ claim: claimed(), participant: { status: 500, body: { token: TOKEN } } });
    await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: failing.doFetch }));
    const orphan = fakeFetch({ claim: claimed(), record: false });
    await handleMentoringJoin(join(), env(), deps({ rpc: notProvisioned, fetch: orphan.doFetch }));
    expect(consoleLines.length).toBeGreaterThan(0);
    for (const line of consoleLines) {
      expect(line).not.toContain(TOKEN);
      expect(line).not.toContain(sealed);
      expect(line).not.toContain('rtk-admin-secret');
      expect(line).not.toContain('service-role-secret');
      expect(line).not.toContain(SESSION);
      expect(line).not.toContain(USER);
    }
  });
});

describe('mentoringServiceRpc', () => {
  it('refuses any function outside the allowlist before touching the network, and reports an absent key as not ok', async () => {
    const f = fakeFetch();
    await expect(mentoringServiceRpc(env(), 'ads_sso_redeem', {}, f.doFetch)).rejects.toThrow(/not allowed/);
    await expect(mentoringServiceRpc(env(), 'mentoring_join_ticket', {}, f.doFetch)).rejects.toThrow(/not allowed/);
    expect(await mentoringServiceRpc(env({ SUPABASE_SERVICE_ROLE_KEY: undefined }), 'mentoring_provision_claim', {}, f.doFetch)).toEqual({ ok: false, status: 503, data: null });
    expect(f.calls).toHaveLength(0);
    expect([...MENTORING_SERVICE_RPCS].sort()).toEqual([
      'mentoring_close_claim', 'mentoring_close_record', 'mentoring_materialize_due', 'mentoring_on_demand_claim',
      'mentoring_provider_health_record', 'mentoring_provision_claim', 'mentoring_provision_fail', 'mentoring_provision_record',
    ]);
  });

  it('sends the service role in both headers', async () => {
    const f = fakeFetch({ claim: { state: 'busy' } });
    await mentoringServiceRpc(env(), 'mentoring_on_demand_claim', { p_user_id: USER }, f.doFetch);
    const [, init] = (f.doFetch as any).mock.calls[0] as [string, RequestInit];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer service-role-secret');
    expect(headers.apikey).toBe('service-role-secret');
  });
});

describe('recordProviderHealth', () => {
  const KEY = cacheKeys.mentoringProviderHealth();

  it('sends a verdict that differs from the one KV remembers, then remembers it for an hour; an unchanged one costs no call', async () => {
    const kv = fakeKv({ [KEY]: 'ok' });
    const e = env({ CACHE_KV: kv as unknown as KVNamespace });
    const f = fakeFetch();
    await recordProviderHealth(e, 'ok', f.doFetch);
    expect(f.calls).toHaveLength(0);
    await recordProviderHealth(e, 'config_error', f.doFetch);
    expect(f.rpc('mentoring_provider_health_record').map((c) => c.body)).toEqual([{ p_ok: false, p_code: 'config_error' }]);
    expect(kv.puts).toEqual([{ key: KEY, value: 'config_error', ttl: PROVIDER_HEALTH_MEMORY_SECONDS }]);
    expect(PROVIDER_HEALTH_MEMORY_SECONDS).toBe(3_600);
    await recordProviderHealth(e, 'config_error', f.doFetch);
    await recordProviderHealth(e, 'ok', f.doFetch);
    expect(f.rpc('mentoring_provider_health_record').map((c) => c.body)).toEqual([{ p_ok: false, p_code: 'config_error' }, { p_ok: true, p_code: 'ok' }]);
    expect(kv.store.get(KEY)).toBe('ok');
  });

  it('without KV, or when KV cannot answer, sends it anyway (the database dedupes); remembers nothing the database refused; never throws', async () => {
    const f = fakeFetch();
    await recordProviderHealth(env(), 'ok', f.doFetch);
    await recordProviderHealth(env(), 'ok', f.doFetch);
    expect(f.rpc('mentoring_provider_health_record')).toHaveLength(2);
    const broken = { get: vi.fn(async () => { throw new Error('kv down'); }), put: vi.fn(async () => { throw new Error('kv down'); }) };
    const g = fakeFetch();
    await expect(recordProviderHealth(env({ CACHE_KV: broken as unknown as KVNamespace }), 'auth_error', g.doFetch)).resolves.toBeUndefined();
    expect(g.rpc('mentoring_provider_health_record')).toHaveLength(1);
    const kv = fakeKv();
    const refused = fakeFetch({ healthStatus: 500 });
    await recordProviderHealth(env({ CACHE_KV: kv as unknown as KVNamespace }), 'auth_error', refused.doFetch);
    expect(refused.rpc('mentoring_provider_health_record')).toHaveLength(1);
    expect(kv.puts).toHaveLength(0);
    const down = vi.fn(async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
    await expect(recordProviderHealth(env({ CACHE_KV: kv as unknown as KVNamespace }), 'auth_error', down)).resolves.toBeUndefined();
    expect(kv.puts).toHaveLength(0);
  });
});

describe('the call screen’s header and the meeting’s title', () => {
  it('the meeting is titled with the service — cleaned, bounded to 100, trimmed — and HIMMIH TRIP when there is none, never an id', () => {
    expect(meetingTitle('Mentoria de vistos')).toBe('Mentoria de vistos');
    expect(meetingTitle('  Consulta\u0000 ‮jurídica  ')).toBe('Consulta jurídica');
    expect(meetingTitle('x'.repeat(250))).toHaveLength(100);
    for (const raw of [null, undefined, '', '   ', 42, {}]) expect(meetingTitle(raw)).toBe(MEETING_TITLE_FALLBACK);
    expect(MEETING_TITLE_FALLBACK).toBe('HIMMIH TRIP');
  });

  it('the picture: an https URL, or a path under /media/ on this site, by the platform’s own URL rules (src/lib/safeUrl.ts); anything else is null', () => {
    expect(counterpartAvatar('/media/avatars/ana.png')).toBe('/media/avatars/ana.png');
    expect(counterpartAvatar('  /media/business_profile_images/logo.webp ')).toBe('/media/business_profile_images/logo.webp');
    expect(counterpartAvatar('https://cdn.example.com/a b.png')).toBe('https://cdn.example.com/a%20b.png');
    for (const raw of [
      'http://cdn.example.com/a.png', 'javascript:alert(1)', 'data:image/png;base64,AAAA', '//evil.example/a.png', '/api/mentoring/join',
      'https://user:pass@example.com/a.png', '/media/a\\b.png', '/media/a\u0007.png', `https://example.com/${'a'.repeat(3000)}`, '', null, 7,
      '/media/../api/mentoring/join', '/media/avatars/../../x.png',
    ]) {
      expect(counterpartAvatar(raw), String(raw).slice(0, 40)).toBeNull();
    }
  });

  it('the 200 answer carries the header cleaned: names and titles bounded, an unsafe picture dropped, absent fields empty', async () => {
    const sealed = toDatabaseBase64(await seal(TOKEN, sealAad(SESSION, 'client'), KEY));
    const answer = async (extra: Record<string, unknown>) => {
      const response = await handleMentoringJoin(join(), env(), deps({ rpc: () => ({ ok: true, status: 200, data: ticket('ready', { token_sealed: sealed, ...extra }) }) }));
      expect(response.status).toBe(200);
      return await response.json() as Record<string, unknown>;
    };
    const dirty = await answer({
      service_title: `‮${'S'.repeat(140)}`, counterpart_name: `  Ana\u0000 ${'n'.repeat(200)}`, counterpart_avatar_url: 'javascript:alert(1)',
    });
    expect(dirty.serviceTitle).toBe('S'.repeat(100));
    // Cleaned, cut at 120, then trimmed: the two leading spaces counted towards the 120.
    expect(dirty.counterpartName).toBe(`Ana ${'n'.repeat(114)}`);
    expect(dirty.counterpartAvatarUrl).toBeNull();
    const absent = await answer({ service_title: null, counterpart_name: undefined, counterpart_avatar_url: null });
    expect(absent).toMatchObject({ serviceTitle: '', counterpartName: '', counterpartAvatarUrl: null });
    const mentor = await answer({ role: 'mentor', counterpart_name: 'Rui', counterpart_avatar_url: 'https://cdn.example.com/rui.png', token_sealed: toDatabaseBase64(await seal(TOKEN, sealAad(SESSION, 'mentor'), KEY)) });
    expect(mentor).toMatchObject({ role: 'mentor', counterpartName: 'Rui', counterpartAvatarUrl: 'https://cdn.example.com/rui.png' });
  });
});

describe('GET /api/mentoring/upcoming', () => {
  const rows = [
    { booking_id: BOOKING, role: 'client', starts_at: STARTS, ends_at: ENDS, join_opens_at: OPENS, status: 'scheduled', counterpart_name: ' Clínica Sol \u0000', business_id: BUSINESS, token_sealed: 'never', mentor_participant_id: 'p' },
    { booking_id: uuid(7), role: 'mentor', starts_at: STARTS, ends_at: ENDS, join_opens_at: OPENS, status: null, counterpart_name: 'Rui', business_id: uuid(8) },
    { booking_id: 'bad', role: 'client', starts_at: STARTS, ends_at: ENDS, join_opens_at: OPENS },
  ];

  it('needs a session; answers enabled=false and [] while off; maps the rows — business_id read for the filter and stripped — and never a token', async () => {
    expect((await handleMentoringUpcoming(get('/api/mentoring/upcoming', null), env(), deps())).status).toBe(401);
    const off = await handleMentoringUpcoming(get('/api/mentoring/upcoming'), env({ MENTORING_VIDEO: 'off' }), deps({ rpc: vi.fn() as unknown as Rpc }));
    expect(off.status).toBe(200);
    expect(await off.json()).toEqual({ enabled: false, sessions: [], now: NOW_ISO });
    const rpc = vi.fn((fn: string) => { expect(fn).toBe('mentoring_upcoming'); return { ok: true, status: 200, data: rows }; });
    const on = await handleMentoringUpcoming(get('/api/mentoring/upcoming'), env(), deps({ rpc }));
    expect(on.status).toBe(200);
    const body = await on.json() as any;
    expect(body).toEqual({ enabled: true, sessions: [
      { bookingId: BOOKING, role: 'client', startsAt: '2026-10-15T12:05:00.000Z', endsAt: '2026-10-15T13:05:00.000Z', joinOpensAt: '2026-10-15T11:55:00.000Z', status: 'scheduled', counterpartName: 'Clínica Sol' },
      { bookingId: uuid(7), role: 'mentor', startsAt: '2026-10-15T12:05:00.000Z', endsAt: '2026-10-15T13:05:00.000Z', joinOpensAt: '2026-10-15T11:55:00.000Z', status: null, counterpartName: 'Rui' },
    ], now: NOW_ISO });
    // Exactly the contract's keys: business_id (and anything else a row carries) goes no further.
    for (const session of body.sessions) {
      expect(Object.keys(session).sort()).toEqual(['bookingId', 'counterpartName', 'endsAt', 'joinOpensAt', 'role', 'startsAt', 'status']);
    }
    expect(JSON.stringify(body)).not.toMatch(/token|participant|business/i);
    expect(JSON.stringify(body)).not.toContain(BUSINESS);
  });

  it('in pilot mode lists only the pilot businesses’ sessions; a row without a business is not listed', async () => {
    const rpc = () => ({ ok: true, status: 200, data: [...rows, { ...rows[1], booking_id: uuid(9), business_id: undefined }] });
    const response = await handleMentoringUpcoming(get('/api/mentoring/upcoming'), env({ MENTORING_VIDEO: 'pilot', MENTORING_VIDEO_PILOT_BUSINESSES: BUSINESS }), deps({ rpc }));
    const body = await response.json() as any;
    expect(body.sessions.map((s: any) => s.bookingId)).toEqual([BOOKING]);
    expect(readUpcomingRow(rows[2])).toBeNull();
  });

  it('answers 503 on an RPC failure and 429 on the limiter', async () => {
    expect((await handleMentoringUpcoming(get('/api/mentoring/upcoming'), env(), deps({ rpc: () => ({ ok: false, status: 404, data: {} }) }))).status).toBe(503);
    expect((await handleMentoringUpcoming(get('/api/mentoring/upcoming'), env(), deps({ allowRateLimit: async () => false }))).status).toBe(429);
  });
});
