/**
 * The cron (worker/mentoring/provision.ts) and the budget it draws on (worker/mentoring/budget.ts).
 *
 * What has to stay true: nothing runs while off or unconfigured; the budget and batch caps bound
 * the claim; the provider's health is probed with ONE call of the chunk before anything is claimed,
 * and a provider that refuses the platform (auth_error, config_error) gets no further call — no
 * row is claimed — and is recorded once, when the verdict changes; closing comes first, within a
 * reserve of two fifths of the chunk, two calls per room (kick-all, then INACTIVE), and provisioning
 * gets the rest; each session costs the calls it is missing and no more (a resumed row never gets
 * a second meeting) and its meeting is titled with the service; a 429 stops the tick, drains the
 * window and releases the rows; NO failure is terminal for a row; the backoff is the documented
 * one; closing touches only the rows the database handed over; the day's cap holds.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acquireBudget, allowJoinBudget, backgroundBudget, BUDGET_MAX_LIMITER_CALLS, CLOSE_RESERVE_PERCENT, closeReserve, drainBudget, withCloseReserve, type BudgetLimiter,
} from './budget';
import { backoffSeconds, CALLS_PER_CLOSE, CALLS_PER_SESSION, jitterSeconds, runMentoringProvisioning, utcDay, type ProvisionDeps } from './provision';
import { openSealed, resetSealKeyCache, sealAad } from './seal';
import type { MentoringEnv } from './config';
import { cacheKeys } from '../cache/keys';

const PROVIDER_BASE = 'https://api.cloudflare.com/client/v4/accounts/acct-1/realtime/kit/app-1';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KEY = Buffer.from(new Uint8Array(32).fill(5)).toString('base64');
const NOW = Date.parse('2026-10-15T12:00:00Z');
const PILOT_A = uuid(901);

function fakeKv() {
  const store = new Map<string, string>();
  const ttls = new Map<string, number | undefined>();
  return {
    store,
    ttls,
    get: vi.fn(async (key: string) => store.get(key) ?? null),
    put: vi.fn(async (key: string, value: string, options?: { expirationTtl?: number }) => { store.set(key, value); ttls.set(key, options?.expirationTtl); }),
  };
}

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
    CACHE_KV: fakeKv() as unknown as KVNamespace,
    ...overrides,
  };
}

/** A limiter with the Durable Object's exact semantics: a fixed window per bucket, cost refused past max. */
function fakeLimiter() {
  const used = new Map<string, number>();
  const calls: { bucket: string; max: number; cost: number }[] = [];
  const limiter: BudgetLimiter = async (subject, bucket, _window, max, cost = 1) => {
    expect(subject).toBe('global');
    calls.push({ bucket, max, cost });
    const current = used.get(bucket) ?? 0;
    if (cost < 1 || cost > max || current + cost > max) return false;
    used.set(bucket, current + cost);
    return true;
  };
  return { used, calls, limiter };
}

const claimRow = (n: number, extra: Record<string, unknown> = {}) => ({
  session_id: uuid(n), lease_token: uuid(1000 + n), booking_id: uuid(2000 + n), business_id: PILOT_A, mentor_id: uuid(3000), client_id: uuid(4000 + n),
  mentor_name: 'Dr. Ana', client_name: `Cliente ${n}`, provider_meeting_id: null, mentor_participant_id: null, client_participant_id: null,
  has_mentor_token: false, has_client_token: false, starts_at: '2026-10-15T14:00:00+00:00', attempts: 1, service_title: `Mentoria ${n}`, ...extra,
});
const closeRow = (n: number, meetingId: string | null) => ({ session_id: uuid(n), lease_token: uuid(1000 + n), provider_meeting_id: meetingId });

type ProviderAnswer = { status: number; body?: unknown; headers?: Record<string, string> };
/** The app's presets as RealtimeKit lists them: both the Worker joins people with, among others. */
const PRESETS_OK: ProviderAnswer = {
  status: 200,
  body: { success: true, data: [{ id: 'p1', name: 'group_call_host' }, { id: 'p2', name: 'mentor' }, { id: 'p3', name: 'client' }], paging: { start_offset: 1, end_offset: 3, total_count: 3 } },
};
interface FakeDb {
  materialized?: number;
  claim?: Record<string, unknown>[];
  closeClaim?: Record<string, unknown>[];
  record?: boolean;
  /** The health probe's answer (GET /presets); both presets by default. */
  presets?: (n: number) => ProviderAnswer;
  meeting?: (n: number) => ProviderAnswer;
  participant?: (n: number) => ProviderAnswer;
  kick?: (n: number) => ProviderAnswer;
  inactive?: (n: number) => ProviderAnswer;
}

/** The service role's PostgREST and the provider, behind one fetch that records every call. */
function fakeFetch(db: FakeDb = {}) {
  const calls: { url: string; method: string; body: any }[] = [];
  let probes = 0;
  let meetings = 0;
  let participants = 0;
  let kicks = 0;
  let inactives = 0;
  const doFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method, body: init?.body ? JSON.parse(String(init.body)) : null });
    if (url.startsWith('https://db.test/rest/v1/rpc/')) {
      const fn = url.slice('https://db.test/rest/v1/rpc/'.length);
      switch (fn) {
        case 'mentoring_materialize_due': return Response.json(db.materialized ?? 0);
        case 'mentoring_provision_claim': return Response.json(db.claim ?? []);
        case 'mentoring_provision_record': return Response.json(db.record ?? true);
        case 'mentoring_provision_fail': return new Response(null, { status: 204 });
        case 'mentoring_close_claim': return Response.json(db.closeClaim ?? []);
        case 'mentoring_close_record': return new Response(null, { status: 204 });
        case 'mentoring_provider_health_record': return Response.json(true);
        default: return new Response(JSON.stringify({ code: 'PGRST202' }), { status: 404 });
      }
    }
    if (url === `${PROVIDER_BASE}/presets` && method === 'GET') {
      probes += 1;
      const answer = db.presets?.(probes) ?? PRESETS_OK;
      return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status, headers: { 'Content-Type': 'application/json', ...(answer.headers ?? {}) } });
    }
    if (url.startsWith(`${PROVIDER_BASE}/meetings`)) {
      let answer: ProviderAnswer;
      if (method === 'PATCH') {
        inactives += 1;
        answer = db.inactive?.(inactives) ?? { status: 200, body: { success: true, data: { status: 'INACTIVE' } } };
      } else if (url.endsWith('/active-session/kick-all')) {
        kicks += 1;
        answer = db.kick?.(kicks) ?? { status: 200, body: { success: true, data: {} } };
      } else if (url.endsWith('/participants')) {
        participants += 1;
        answer = db.participant?.(participants) ?? { status: 201, body: { success: true, data: { id: `part-${participants}`, token: `token-${participants}-${url.split('/meetings/')[1].split('/')[0]}` } } };
      } else {
        meetings += 1;
        answer = db.meeting?.(meetings) ?? { status: 201, body: { success: true, data: { id: `meet-${meetings}` } } };
      }
      return new Response(JSON.stringify(answer.body ?? {}), { status: answer.status, headers: { 'Content-Type': 'application/json', ...(answer.headers ?? {}) } });
    }
    throw new Error(`unexpected fetch ${method} ${url}`);
  }) as unknown as typeof fetch;
  return {
    calls,
    doFetch,
    /** The calls about rooms — meetings, participants, kicks, INACTIVE — the probe apart. */
    provider: () => calls.filter((c) => c.url.startsWith(`${PROVIDER_BASE}/meetings`)),
    probes: () => calls.filter((c) => c.url === `${PROVIDER_BASE}/presets`),
    kicks: () => calls.filter((c) => c.url.endsWith('/active-session/kick-all')),
    patches: () => calls.filter((c) => c.method === 'PATCH'),
    rpc: (fn: string) => calls.filter((c) => c.url.endsWith(`/rpc/${fn}`)),
    indexOf: (predicate: (c: { url: string; method: string; body: any }) => boolean) => calls.findIndex(predicate),
  };
}

function deps(limiter: BudgetLimiter, doFetch: typeof fetch, extra: Partial<ProvisionDeps> = {}): ProvisionDeps {
  return { allowRateLimit: limiter, fetch: doFetch, now: () => NOW, random: () => 0.5, ...extra };
}

beforeEach(() => {
  resetSealKeyCache();
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => { throw new Error(`global fetch used: ${String(input)}`); }));
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the switch', () => {
  it('runs nothing while off, mistyped, unconfigured or without the service key — no fetch, no limiter call', async () => {
    const f = fakeFetch();
    const { calls, limiter } = fakeLimiter();
    for (const [e, reason] of [
      [env({ MENTORING_VIDEO: 'off' }), 'switch_off'], [env({ MENTORING_VIDEO: undefined }), 'switch_off'], [env({ MENTORING_VIDEO: 'yes' }), 'switch_off'],
      [env({ REALTIMEKIT_API_TOKEN: undefined }), 'unconfigured'], [env({ MENTORING_TOKEN_KEY: '' }), 'unconfigured'], [env({ MENTORING_TOKEN_KEY: 'short' }), 'unconfigured'],
      [env({ REALTIMEKIT_PRESET_MENTOR: undefined }), 'unconfigured'],
      [env({ SUPABASE_SERVICE_ROLE_KEY: undefined }), 'no_service_role_key'],
    ] as const) {
      const outcome = await runMentoringProvisioning(e, deps(limiter, f.doFetch));
      expect(outcome).toMatchObject({ enabled: false, reason, calls: 0 });
    }
    expect(f.calls).toHaveLength(0);
    expect(calls).toHaveLength(0);
  });
});

describe('one tick', () => {
  it('materializes under the day’s cap, takes a chunk of both buckets, closes first within its reserve, claims the batch, and gives each row a meeting and two sealed tokens', async () => {
    const f = fakeFetch({ materialized: 4, claim: [claimRow(1), claimRow(2)] });
    const { used, calls, limiter } = fakeLimiter();
    const e = env({ MENTORING_PROVISION_BATCH: '50' });
    const outcome = await runMentoringProvisioning(e, deps(limiter, f.doFetch));

    // 1. materialize: the horizon, no pilot filter, and the cap less what the day already used (0).
    expect(f.rpc('mentoring_materialize_due')[0].body).toEqual({ p_horizon_hours: 72, p_business_ids: null, p_limit: 200 });
    const kv = e.CACHE_KV as unknown as ReturnType<typeof fakeKv>;
    expect(kv.store.get(cacheKeys.mentoringMaterializedDay('2026-10-15'))).toBe('4');
    // 2. budget: 50 sessions are 150 calls, 250 once closing's two fifths sit on top — asked of the
    //    cron's share (600 of 900), then of the total; one call each, no halving needed.
    expect(calls.slice(0, 2)).toEqual([{ bucket: 'rtk-api-bg', max: 600, cost: 250 }, { bucket: 'rtk-api', max: 900, cost: 250 }]);
    expect(used.get('rtk-api-bg')).toBe(250);
    expect(used.get('rtk-api')).toBe(250);
    // 3. ONE probe of the provider's health, out of that chunk, before anything is claimed.
    expect(f.probes()).toHaveLength(1);
    expect(f.probes()[0]).toMatchObject({ method: 'GET', body: null });
    expect(f.indexOf((c) => c.url.endsWith('/presets'))).toBeLessThan(f.indexOf((c) => c.url.endsWith('/rpc/mentoring_close_claim')));
    // 4. closing FIRST, within its reserve of 100 calls: 50 rooms at two calls each. Nothing was due.
    expect(f.rpc('mentoring_close_claim')[0].body).toEqual({ p_limit: 50, p_lease_seconds: 300 });
    expect(f.indexOf((c) => c.url.endsWith('/rpc/mentoring_close_claim'))).toBeLessThan(f.indexOf((c) => c.url.endsWith('/rpc/mentoring_provision_claim')));
    // 5. claim floor(249 / 3) = 83, capped by the batch: 50, with a five-minute lease.
    expect(f.rpc('mentoring_provision_claim')[0].body).toEqual({ p_limit: 50, p_lease_seconds: 300 });
    // 6. three provider calls per row, each recorded under the row's lease — never releasing it (the cron's record keeps the lease until ready).
    expect(f.provider()).toHaveLength(6);
    expect(f.provider().filter((c) => c.url.endsWith('/meetings'))).toHaveLength(2);
    // Each meeting is titled with its service — what the call screen shows — never with an id.
    expect(f.provider().filter((c) => c.url.endsWith('/meetings')).map((c) => c.body.title).sort()).toEqual(['Mentoria 1', 'Mentoria 2']);
    const records = f.rpc('mentoring_provision_record');
    expect(records).toHaveLength(6);
    for (const record of records) expect(record.body).not.toHaveProperty('p_release_lease');
    const row1 = records.filter((r) => r.body.p_session_id === uuid(1));
    expect(row1.map((r) => r.body.p_role)).toEqual([null, 'mentor', 'client']);
    expect(row1[0].body).toMatchObject({ p_lease: uuid(1001), p_meeting_id: 'meet-1', p_participant_id: null, p_token_sealed: null });
    // The sealed token in the row opens, under this row's session and role, to the provider's token for that meeting.
    const mentorToken = await openSealed(row1[1].body.p_token_sealed, sealAad(uuid(1), 'mentor'), KEY);
    expect(mentorToken).toMatch(/^token-\d-meet-1$/);
    expect(await openSealed(row1[1].body.p_token_sealed, sealAad(uuid(2), 'mentor'), KEY)).toBeNull();
    // The participant request names the role's preset and a custom id without any account id.
    const participantBodies = f.provider().filter((c) => c.url.endsWith('/participants')).map((c) => c.body);
    expect(participantBodies).toContainEqual({ name: 'Dr. Ana', preset_name: 'mentor', custom_participant_id: `${uuid(1)}:mentor` });
    expect(participantBodies).toContainEqual({ name: 'Cliente 2', preset_name: 'client', custom_participant_id: `${uuid(2)}:client` });
    expect(JSON.stringify(participantBodies)).not.toContain(uuid(3000));
    expect(outcome).toMatchObject({
      enabled: true, materialized: 4, budget: 250, closeReserve: 100, claimed: 2, provisioned: 2, released: 0, rateLimited: false, closeClaimed: 0, closed: 0, calls: 7,
      provider: 'ok',
    });
    expect(f.rpc('mentoring_provision_fail')).toHaveLength(0);
    // 7. the verdict, new to this Worker (KV knew none): recorded once, and remembered for an hour.
    expect(f.rpc('mentoring_provider_health_record').map((c) => c.body)).toEqual([{ p_ok: true, p_code: 'ok' }]);
    expect(kv.store.get(cacheKeys.mentoringProviderHealth())).toBe('ok');
    expect(kv.ttls.get(cacheKeys.mentoringProviderHealth())).toBe(3_600);
  });

  it('honours the batch cap, the budget the limiter grants (halving), and the pilot list', async () => {
    const f = fakeFetch({ claim: [] });
    const { used, calls, limiter } = fakeLimiter();
    // Only 16 of the cron's share are left this window: 250 is asked and halved until 15 fits.
    used.set('rtk-api-bg', 584);
    await runMentoringProvisioning(env({ MENTORING_PROVISION_BATCH: '50' }), deps(limiter, f.doFetch));
    expect(calls.filter((c) => c.bucket === 'rtk-api-bg').map((c) => c.cost)).toEqual([250, 125, 62, 31, 15]);
    expect(calls.filter((c) => c.bucket === 'rtk-api').map((c) => c.cost)).toEqual([15]);
    // A chunk of 15: closing's reserve is 6 (three rooms); the probe took one call, so provisioning
    // may claim floor(14 / 3) = 4.
    expect(f.rpc('mentoring_close_claim')[0].body.p_limit).toBe(3);
    expect(f.rpc('mentoring_provision_claim')[0].body.p_limit).toBe(4);

    const g = fakeFetch({ claim: [] });
    const second = fakeLimiter();
    second.used.set('rtk-api', 895); // the joins took most of the total: 5 left
    await runMentoringProvisioning(env({ MENTORING_PROVISION_BATCH: '2', MENTORING_VIDEO: 'pilot', MENTORING_VIDEO_PILOT_BUSINESSES: `${PILOT_A},nope` }), deps(second.limiter, g.doFetch));
    expect(second.calls[0]).toEqual({ bucket: 'rtk-api-bg', max: 600, cost: 10 });
    expect(second.calls.filter((c) => c.bucket === 'rtk-api').map((c) => c.cost)).toEqual([10, 5]);
    expect(g.rpc('mentoring_close_claim')[0].body.p_limit).toBe(1);
    expect(g.rpc('mentoring_provision_claim')[0].body.p_limit).toBe(1);
    expect(g.rpc('mentoring_materialize_due')[0].body.p_business_ids).toEqual([PILOT_A]);

    // The default batch asks for the cron's whole share (200 × 3 = 600 once grossed up, capped at 600).
    const whole = fakeLimiter();
    const w = fakeFetch({ claim: [] });
    const outcome = await runMentoringProvisioning(env(), deps(whole.limiter, w.doFetch));
    expect(whole.calls.slice(0, 2)).toEqual([{ bucket: 'rtk-api-bg', max: 600, cost: 600 }, { bucket: 'rtk-api', max: 900, cost: 600 }]);
    expect(outcome).toMatchObject({ budget: 600, closeReserve: 240 });
    expect(w.rpc('mentoring_close_claim')[0].body.p_limit).toBe(120);
    // 599 calls after the probe: floor(599 / 3) = 199 sessions, one under the batch.
    expect(w.rpc('mentoring_provision_claim')[0].body.p_limit).toBe(199);
    // At the token's ceiling the share is 800: 160 rooms to close, 160 sessions to open at saturation.
    const ceiling = fakeLimiter();
    const c = fakeFetch({ claim: [] });
    await runMentoringProvisioning(env({ MENTORING_API_BUDGET_PER_5MIN: '1200' }), deps(ceiling.limiter, c.doFetch));
    expect(ceiling.calls.slice(0, 2)).toEqual([{ bucket: 'rtk-api-bg', max: 800, cost: 800 }, { bucket: 'rtk-api', max: 1200, cost: 800 }]);
    expect(c.rpc('mentoring_close_claim')[0].body.p_limit).toBe(160);
    expect(c.rpc('mentoring_provision_claim')[0].body.p_limit).toBe(200);

    // Nothing left at all: no claim, no provider call.
    const h = fakeFetch({ claim: [claimRow(1)] });
    const third = fakeLimiter();
    third.used.set('rtk-api-bg', 599);
    const empty = await runMentoringProvisioning(env(), deps(third.limiter, h.doFetch));
    expect(empty.budget).toBe(0);
    expect(h.rpc('mentoring_close_claim')).toHaveLength(0);
    expect(h.rpc('mentoring_provision_claim')).toHaveLength(0);
    expect(h.provider()).toHaveLength(0);
    // Without a call to spend, not even the probe is made, and nothing is recorded.
    expect(h.probes()).toHaveLength(0);
    expect(h.rpc('mentoring_provider_health_record')).toHaveLength(0);
    expect(empty.provider).toBeNull();
    // A limiter that cannot answer grants nothing.
    const broken: BudgetLimiter = async () => { throw new Error('down'); };
    expect((await runMentoringProvisioning(env(), deps(broken, fakeFetch().doFetch))).budget).toBe(0);
  });

  it('keeps the day’s cap: the counter in KV bounds the materialize limit and stops it at the cap', async () => {
    const e = env({ MENTORING_DAILY_CAP: '200' });
    const kv = e.CACHE_KV as unknown as ReturnType<typeof fakeKv>;
    kv.store.set(cacheKeys.mentoringMaterializedDay(utcDay(NOW)), '195');
    const f = fakeFetch({ materialized: 5 });
    await runMentoringProvisioning(e, deps(fakeLimiter().limiter, f.doFetch));
    expect(f.rpc('mentoring_materialize_due')[0].body.p_limit).toBe(5);
    expect(kv.store.get(cacheKeys.mentoringMaterializedDay(utcDay(NOW)))).toBe('200');
    const g = fakeFetch({ materialized: 5 });
    const capped = await runMentoringProvisioning(e, deps(fakeLimiter().limiter, g.doFetch));
    expect(g.rpc('mentoring_materialize_due')).toHaveLength(0);
    expect(capped.materializeSkipped).toBe('cap');
    // Without the counter the cap cannot be honoured, so nothing is materialized (the join path still works).
    const h = fakeFetch({ materialized: 5 });
    const noKv = await runMentoringProvisioning(env({ CACHE_KV: undefined }), deps(fakeLimiter().limiter, h.doFetch));
    expect(h.rpc('mentoring_materialize_due')).toHaveLength(0);
    expect(noKv.materializeSkipped).toBe('no_counter');
    // An empty pilot list materializes nothing either.
    const i = fakeFetch({ materialized: 5 });
    expect((await runMentoringProvisioning(env({ MENTORING_VIDEO: 'pilot' }), deps(fakeLimiter().limiter, i.doFetch))).materializeSkipped).toBe('pilot_empty');
    expect(i.rpc('mentoring_materialize_due')).toHaveLength(0);
    expect(utcDay(Date.parse('2026-12-31T23:59:59Z'))).toBe('2026-12-31');
  });

  it('resumes a row that already has its meeting and one token with ONE call, and never creates a second meeting', async () => {
    const f = fakeFetch({ claim: [claimRow(1, { provider_meeting_id: 'meet-existing', mentor_participant_id: 'p-m', has_mentor_token: true })] });
    const outcome = await runMentoringProvisioning(env(), deps(fakeLimiter().limiter, f.doFetch));
    expect(f.provider()).toHaveLength(1);
    expect(f.provider()[0].url).toMatch(/\/meetings\/meet-existing\/participants$/);
    expect(f.provider()[0].body.preset_name).toBe('client');
    const records = f.rpc('mentoring_provision_record');
    expect(records).toHaveLength(1);
    expect(records[0].body).toMatchObject({ p_meeting_id: 'meet-existing', p_role: 'client', p_participant_id: 'part-1' });
    // The probe and the one participant.
    expect(outcome).toMatchObject({ claimed: 1, provisioned: 1, calls: 2 });
  });

  it('a 429 while provisioning stops the tick: the rows not yet done are released with retry-after + jitter, the total bucket is drained; closing had already run', async () => {
    const rows = [claimRow(1), claimRow(2), claimRow(3), claimRow(4), claimRow(5), claimRow(6), claimRow(7), claimRow(8)];
    const f = fakeFetch({
      claim: rows,
      closeClaim: [closeRow(50, 'meet-old')],
      // The first meeting is created; the second answers 429.
      meeting: (n) => (n === 1 ? { status: 201, body: { data: { id: 'meet-1' } } } : { status: 429, body: {}, headers: { 'retry-after': '90' } }),
    });
    const { used, calls, limiter } = fakeLimiter();
    const outcome = await runMentoringProvisioning(env(), deps(limiter, f.doFetch, { random: () => 0.5 }));
    expect(outcome.rateLimited).toBe(true);
    expect(outcome.provisioned).toBeLessThan(rows.length);
    // Closing came first and finished: one room kicked and set INACTIVE, two calls, recorded ok.
    expect(outcome).toMatchObject({ closeClaimed: 1, closed: 1, closeDeferred: 0 });
    expect(f.kicks()).toHaveLength(1);
    expect(f.patches()).toHaveLength(1);
    // Every row that did not reach ready was released with the provider's pause plus 15 s of jitter.
    const fails = f.rpc('mentoring_provision_fail');
    expect(fails.length + outcome.provisioned).toBe(rows.length);
    expect(outcome.released).toBe(fails.length);
    for (const fail of fails) {
      expect(fail.body).toMatchObject({ p_retry_after_seconds: 105, p_code: 'provider_rate_limited', p_terminal: false });
    }
    // No call after the 429 beyond the lanes already in flight — never a whole new row.
    expect(f.provider().filter((c) => c.url.endsWith('/meetings')).length).toBeLessThanOrEqual(6);
    // The total bucket is spent to the ceiling for this window; the first drain call asked for all of it.
    expect(used.get('rtk-api')).toBe(900);
    const drains = calls.filter((c) => c.bucket === 'rtk-api').slice(1);
    expect(drains[0]).toEqual({ bucket: 'rtk-api', max: 900, cost: 900 });
    expect(drains.length).toBeLessThanOrEqual(BUDGET_MAX_LIMITER_CALLS);
  });

  it('a 429 while closing stops the tick before any session is claimed: the room is deferred, the window drained, no row released', async () => {
    const f = fakeFetch({
      claim: [claimRow(1), claimRow(2)],
      closeClaim: [closeRow(50, 'meet-old'), closeRow(51, 'meet-older')],
      kick: () => ({ status: 429, body: {}, headers: { 'retry-after': '45' } }),
    });
    const { used, limiter } = fakeLimiter();
    const outcome = await runMentoringProvisioning(env(), deps(limiter, f.doFetch));
    expect(outcome).toMatchObject({ rateLimited: true, closeClaimed: 2, closed: 0, closeDeferred: 2, claimed: 0, provisioned: 0, released: 0 });
    expect(f.rpc('mentoring_provision_claim')).toHaveLength(0);
    expect(f.patches()).toHaveLength(0);
    // Both rooms were in flight when the pause arrived; neither was half-closed.
    expect(f.kicks().length).toBeLessThanOrEqual(2);
    const records = f.rpc('mentoring_close_record');
    expect(records).toHaveLength(2);
    for (const record of records) expect(record.body.p_ok).toBe(false);
    expect(used.get('rtk-api')).toBe(900);
  });

  it('backs a row off exponentially on 5xx/timeout and on another 4xx alike, with the documented numbers — never terminal', async () => {
    expect([0, 1, 2, 3, 4, 5, 6, 10].map(backoffSeconds)).toEqual([60, 120, 240, 480, 960, 1800, 1800, 1800]);
    expect(jitterSeconds(() => 0)).toBe(0);
    expect(jitterSeconds(() => 0.999)).toBe(29);
    expect(jitterSeconds(() => 1)).toBe(29);
    const f = fakeFetch({
      claim: [claimRow(1, { attempts: 3 }), claimRow(2, { attempts: 1 })],
      participant: (n) => (n === 1 ? { status: 503, body: 'down' } : { status: 400, body: { errors: [{ code: 1003 }] } }),
    });
    const outcome = await runMentoringProvisioning(env(), deps(fakeLimiter().limiter, f.doFetch, { random: () => 0 }));
    const fails = f.rpc('mentoring_provision_fail').map((c) => c.body);
    expect(fails).toHaveLength(2);
    const byRow = Object.fromEntries(fails.map((b) => [b.p_session_id, b]));
    // Whichever row met the 503 and whichever the 400, each backs off by its own attempts (60 · 2^3
    // = 480 s, 60 · 2^1 = 120 s), and neither is terminal: the claim takes both back when due.
    expect([byRow[uuid(1)], byRow[uuid(2)]].map((b) => b.p_code).sort()).toEqual(['provider_client_error', 'provider_server_error']);
    expect(byRow[uuid(1)]).toMatchObject({ p_terminal: false, p_retry_after_seconds: 480 });
    expect(byRow[uuid(2)]).toMatchObject({ p_terminal: false, p_retry_after_seconds: 120 });
    expect(outcome).toMatchObject({ provisioned: 0, released: 2, rateLimited: false });
    // A transient failure or a row's 4xx says nothing against the platform: the verdict stays the probe's ok.
    expect(outcome.provider).toBe('ok');
    // The meetings were recorded before the participants failed, so the next claim resumes them.
    expect(f.rpc('mentoring_provision_record').filter((r) => r.body.p_role === null)).toHaveLength(2);
  });

  it('closes only the rows the database handed over: kick-all THEN INACTIVE for each, two calls, recorded ok or deferred', async () => {
    const f = fakeFetch({
      claim: [],
      closeClaim: [closeRow(51, 'meet-a'), closeRow(52, 'meet-b'), closeRow(53, null)],
      inactive: (n) => (n === 2 ? { status: 500, body: {} } : { status: 200, body: { data: {} } }),
    });
    const { used, limiter } = fakeLimiter();
    const outcome = await runMentoringProvisioning(env(), deps(limiter, f.doFetch));
    const kicks = f.kicks();
    const patches = f.patches();
    expect(kicks.map((c) => c.url.split('/meetings/')[1].split('/')[0]).sort()).toEqual(['meet-a', 'meet-b']);
    expect(kicks[0].body).toEqual({});
    expect(patches.map((c) => c.url.split('/meetings/')[1]).sort()).toEqual(['meet-a', 'meet-b']);
    expect(patches[0].body).toEqual({ status: 'INACTIVE' });
    // The order per room: the kick before the close.
    for (const meeting of ['meet-a', 'meet-b']) {
      expect(f.indexOf((c) => c.url.endsWith(`/meetings/${meeting}/active-session/kick-all`))).toBeLessThan(f.indexOf((c) => c.method === 'PATCH' && c.url.endsWith(`/meetings/${meeting}`)));
    }
    const records = Object.fromEntries(f.rpc('mentoring_close_record').map((c) => [c.body.p_session_id, c.body]));
    expect(Object.keys(records).sort()).toEqual([uuid(51), uuid(52), uuid(53)]);
    expect(records[uuid(51)]).toEqual({ p_session_id: uuid(51), p_lease: uuid(1051), p_ok: true });
    expect(records[uuid(52)].p_ok).toBe(false);
    expect(records[uuid(53)].p_ok).toBe(true); // nothing at the provider to end
    expect(outcome).toMatchObject({ closeClaimed: 3, closed: 2, closeDeferred: 1, calls: 1 + 2 * CALLS_PER_CLOSE });
    // The close calls came out of the same budget the cron took.
    expect(used.get('rtk-api')).toBeGreaterThanOrEqual(4);
  });

  it('a kick the provider refuses (401/403, 5xx) leaves the room active for the next tick — no INACTIVE on a room with people in it; an empty room (404) is kicked', async () => {
    const f = fakeFetch({
      claim: [claimRow(1)],
      closeClaim: [closeRow(61, 'meet-forbidden'), closeRow(62, 'meet-down'), closeRow(63, 'meet-empty')],
      kick: (n) => (n === 1 ? { status: 403, body: {} } : n === 2 ? { status: 503, body: {} } : { status: 404, body: { errors: [{ message: 'no active session' }] } }),
    });
    const outcome = await runMentoringProvisioning(env(), deps(fakeLimiter().limiter, f.doFetch));
    expect(f.kicks()).toHaveLength(3);
    expect(f.patches().map((c) => c.url.split('/meetings/')[1])).toEqual(['meet-empty']);
    const records = Object.fromEntries(f.rpc('mentoring_close_record').map((c) => [c.body.p_session_id, c.body.p_ok]));
    expect(records).toEqual({ [uuid(61)]: false, [uuid(62)]: false, [uuid(63)]: true });
    // The 403 is the platform's: no session is claimed after it, and the verdict is recorded although the probe said ok.
    expect(outcome).toMatchObject({ closeClaimed: 3, closed: 1, closeDeferred: 2, calls: 5, rateLimited: false, claimed: 0, provider: 'auth_error' });
    expect(f.rpc('mentoring_provision_claim')).toHaveLength(0);
    expect(f.rpc('mentoring_provider_health_record').map((c) => c.body)).toEqual([{ p_ok: false, p_code: 'auth_error' }]);
  });

  it('a provider that refuses the platform at the probe (401, 403, a missing preset, an unknown app): nothing is claimed, no other call is made, and the verdict is recorded only when it changes', async () => {
    const e = env();
    const kv = e.CACHE_KV as unknown as ReturnType<typeof fakeKv>;
    const tick = async (presets: ProviderAnswer) => {
      const f = fakeFetch({ materialized: 1, claim: [claimRow(1)], closeClaim: [closeRow(50, 'meet-old')], presets: () => presets });
      const { used, limiter } = fakeLimiter();
      const outcome = await runMentoringProvisioning(e, deps(limiter, f.doFetch));
      return { f, used, outcome };
    };
    const refused = await tick({ status: 401, body: { errors: [{ message: 'Invalid API token' }] } });
    expect(refused.outcome).toMatchObject({ provider: 'auth_error', calls: 1, claimed: 0, closeClaimed: 0, released: 0, rateLimited: false });
    expect(refused.f.probes()).toHaveLength(1);
    expect(refused.f.provider()).toHaveLength(0);
    expect(refused.f.rpc('mentoring_close_claim')).toHaveLength(0);
    expect(refused.f.rpc('mentoring_provision_claim')).toHaveLength(0);
    // Materializing is the database's alone: it still runs.
    expect(refused.f.rpc('mentoring_materialize_due')).toHaveLength(1);
    // Not a pause: the window is not drained (a join may find the provider fixed).
    expect(refused.used.get('rtk-api')).toBe(refused.outcome.budget);
    expect(refused.f.rpc('mentoring_provider_health_record').map((c) => c.body)).toEqual([{ p_ok: false, p_code: 'auth_error' }]);
    expect(kv.store.get(cacheKeys.mentoringProviderHealth())).toBe('auth_error');

    // The same verdict next tick: the same skip, and no database call for it.
    const again = await tick({ status: 403, body: {} });
    expect(again.outcome).toMatchObject({ provider: 'auth_error', claimed: 0 });
    expect(again.f.rpc('mentoring_provider_health_record')).toHaveLength(0);

    // A preset gone from the app, or an app the account does not have: config_error, the same skip, a new verdict.
    const noClient = await tick({ status: 200, body: { success: true, data: [{ name: 'mentor' }], paging: { total_count: 1 } } });
    expect(noClient.outcome).toMatchObject({ provider: 'config_error', claimed: 0, closeClaimed: 0 });
    expect(noClient.f.rpc('mentoring_provider_health_record').map((c) => c.body)).toEqual([{ p_ok: false, p_code: 'config_error' }]);
    const noApp = await tick({ status: 404, body: {} });
    expect(noApp.outcome).toMatchObject({ provider: 'config_error', claimed: 0 });
    expect(noApp.f.rpc('mentoring_provider_health_record')).toHaveLength(0);

    // Fixed: the tick works again, and says so once.
    const fixed = await tick(PRESETS_OK);
    expect(fixed.outcome).toMatchObject({ provider: 'ok', claimed: 1, provisioned: 1, closeClaimed: 1, closed: 1 });
    expect(fixed.f.rpc('mentoring_provider_health_record').map((c) => c.body)).toEqual([{ p_ok: true, p_code: 'ok' }]);
  });

  it('a 429 at the probe stops the tick like any 429 — nothing claimed, the window drained — and a transient failure proves nothing: the tick goes on, nothing is recorded', async () => {
    const f = fakeFetch({ claim: [claimRow(1)], presets: () => ({ status: 429, body: {}, headers: { 'retry-after': '40' } }) });
    const { used, limiter } = fakeLimiter();
    const paused = await runMentoringProvisioning(env(), deps(limiter, f.doFetch));
    expect(paused).toMatchObject({ rateLimited: true, provider: 'rate_limited', claimed: 0, closeClaimed: 0, calls: 1 });
    expect(f.rpc('mentoring_provision_claim')).toHaveLength(0);
    expect(used.get('rtk-api')).toBe(900);
    expect(f.rpc('mentoring_provider_health_record')).toHaveLength(0);

    for (const presets of [() => ({ status: 503, body: 'down' }), () => ({ status: 200, body: 'not json' })] as const) {
      const g = fakeFetch({ claim: [claimRow(1)], presets });
      const outcome = await runMentoringProvisioning(env(), deps(fakeLimiter().limiter, g.doFetch));
      expect(outcome).toMatchObject({ provider: 'server_error', claimed: 1, provisioned: 1, rateLimited: false });
      expect(g.rpc('mentoring_provider_health_record')).toHaveLength(0);
    }
    const timedOut = fakeFetch({ claim: [claimRow(1)] });
    const slowProbe = (async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).endsWith('/presets')) throw Object.assign(new Error('aborted'), { name: 'TimeoutError' });
      return timedOut.doFetch(input, init);
    }) as typeof fetch;
    const outcome = await runMentoringProvisioning(env(), deps(fakeLimiter().limiter, slowProbe));
    expect(outcome).toMatchObject({ provider: 'timeout', claimed: 1, provisioned: 1 });
    expect(timedOut.rpc('mentoring_provider_health_record')).toHaveLength(0);
  });

  it('a refusal of the platform met by a row mid-tick (the probe said ok): the rows after it make no call and come back in a minute, nothing is terminal, and the verdict is recorded', async () => {
    const rows = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => claimRow(n));
    const f = fakeFetch({ claim: rows, meeting: () => ({ status: 403, body: { errors: [{ message: 'Forbidden' }] } }) });
    const { used, limiter } = fakeLimiter();
    const outcome = await runMentoringProvisioning(env(), deps(limiter, f.doFetch, { random: () => 0 }));
    // At most the six lanes already in flight met the 403; no row started a call after it.
    const meetings = f.provider().filter((c) => c.url.endsWith('/meetings'));
    expect(meetings.length).toBeGreaterThanOrEqual(1);
    expect(meetings.length).toBeLessThanOrEqual(6);
    const fails = f.rpc('mentoring_provision_fail').map((c) => c.body);
    expect(fails).toHaveLength(rows.length);
    for (const fail of fails) expect(fail).toMatchObject({ p_terminal: false, p_code: 'provider_auth_error' });
    // The rows that never called come back after a minute; the ones that met the 403 after their back-off (attempts 1: 120 s).
    expect(fails.filter((b) => b.p_retry_after_seconds === 60)).toHaveLength(rows.length - meetings.length);
    expect(fails.filter((b) => b.p_retry_after_seconds === 120)).toHaveLength(meetings.length);
    expect(outcome).toMatchObject({ provider: 'auth_error', provisioned: 0, released: rows.length, rateLimited: false, calls: 1 + meetings.length });
    expect(used.get('rtk-api')).toBe(outcome.budget);
    expect(f.rpc('mentoring_provider_health_record').map((c) => c.body)).toEqual([{ p_ok: false, p_code: 'auth_error' }]);
  });

  it('a meeting whose booking has no service title is titled HIMMIH TRIP — never with an id', async () => {
    const f = fakeFetch({ claim: [claimRow(1, { service_title: null }), claimRow(2, { service_title: '  \u0000 ' })] });
    await runMentoringProvisioning(env(), deps(fakeLimiter().limiter, f.doFetch));
    const titles = f.provider().filter((c) => c.url.endsWith('/meetings')).map((c) => c.body.title);
    expect(titles).toEqual(['HIMMIH TRIP', 'HIMMIH TRIP']);
    expect(JSON.stringify(titles)).not.toMatch(/0000-4000/);
  });

  it('never throws out of the tick and never writes a token or a key to the console', async () => {
    const lines: string[] = [];
    vi.spyOn(console, 'log').mockImplementation((line: unknown) => { lines.push(String(line)); });
    const f = fakeFetch({ claim: [claimRow(1)], record: false });
    const outcome = await runMentoringProvisioning(env(), deps(fakeLimiter().limiter, f.doFetch));
    expect(outcome.provisioned).toBe(0);
    for (const line of lines) {
      expect(line).not.toMatch(/token-\d/);
      expect(line).not.toContain(KEY);
      expect(line).not.toContain('service-role-secret');
      expect(line).not.toContain('rtk-admin-secret');
    }
    expect(JSON.stringify(outcome)).not.toContain(uuid(1));
  });
});

describe('the budget helpers', () => {
  it('splits the budget: two thirds for the cron, two fifths of each chunk for closing, and the gross-up that fits a batch', () => {
    expect([900, 1200, 100, 1, 0].map(backgroundBudget)).toEqual([600, 800, 66, 1, 1]);
    expect(CLOSE_RESERVE_PERCENT).toBe(40);
    expect([600, 800, 250, 15, 5, 3, 1, 0].map(closeReserve)).toEqual([240, 320, 100, 6, 2, 2, 1, 0]);
    expect([600, 150, 6, 3, 1, 0].map(withCloseReserve)).toEqual([1000, 250, 10, 5, 2, 0]);
    // The invariant the cron relies on: after the reserve, the batch still fits.
    for (let calls = 1; calls <= 3_000; calls += 1) {
      const chunk = withCloseReserve(calls);
      expect(chunk - closeReserve(chunk), String(calls)).toBeGreaterThanOrEqual(calls);
    }
    // And a session plus a room fit in the five calls they cost together.
    expect(CALLS_PER_SESSION + CALLS_PER_CLOSE).toBe(5);
    expect(withCloseReserve(CALLS_PER_SESSION) - closeReserve(withCloseReserve(CALLS_PER_SESSION))).toBe(CALLS_PER_SESSION);
  });

  it('a join asks the total for two; acquire halves down to the floor; drain reaches the ceiling in bounded calls', async () => {
    const { used, calls, limiter } = fakeLimiter();
    expect(await allowJoinBudget(limiter, 900)).toBe(true);
    expect(calls[0]).toEqual({ bucket: 'rtk-api', max: 900, cost: 2 });
    used.set('rtk-api-bg', 590); // 10 left: 360 → 180 → 90 → 45 → 22 → 11 refused, 5 granted
    expect(await acquireBudget(limiter, 'rtk-api-bg', backgroundBudget(900), 360, 3)).toBe(5);
    expect(used.get('rtk-api-bg')).toBe(595);
    expect(await acquireBudget(limiter, 'rtk-api-bg', backgroundBudget(900), 360, 3)).toBe(5);
    expect(await acquireBudget(limiter, 'rtk-api-bg', backgroundBudget(900), 360, 3)).toBe(0); // 5 refused, 2 is under the floor
    const before = calls.length;
    expect(await drainBudget(limiter, 'rtk-api', 900)).toBe(898);
    expect(used.get('rtk-api')).toBe(900);
    expect(calls.length - before).toBeLessThanOrEqual(BUDGET_MAX_LIMITER_CALLS);
    // The token's ceiling drains within the bound as well.
    const top = fakeLimiter();
    top.used.set('rtk-api', 7);
    expect(await drainBudget(top.limiter, 'rtk-api', 1200)).toBe(1193);
    expect(top.calls.length).toBeLessThanOrEqual(BUDGET_MAX_LIMITER_CALLS);
    const broken: BudgetLimiter = async () => { throw new Error('down'); };
    expect(await allowJoinBudget(broken, 900)).toBe(false);
    expect(await acquireBudget(broken, 'rtk-api-bg', 600, 60)).toBe(0);
  });
});
