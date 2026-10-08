import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The edge driver module is mocked — never the driver itself. The transport chooser and the
 * circuit (worker/db/transport.ts) stay real and are driven through env vars and the fake KV, so
 * what the consumer and fold tests below pin is each call site's behaviour against the actual
 * switch: which transport a delivery or a tick takes, what a failure on one costs on the other.
 * The answer type is taken from the circuit's signature rather than imported: the security gate
 * keeps every import of the driver module to the transport and the four call sites, tests included.
 */
type EdgeAnswer = Parameters<typeof noteEdgeAnswer>[1];
const edgeDbCall = vi.fn<(env: unknown, fn: string, args: Record<string, unknown>, options?: { units?: number }) => Promise<EdgeAnswer>>();
vi.mock('../db/hyperdrive', () => ({
  edgeDbAvailable: (env: { HYPERDRIVE?: unknown }) => Boolean(env.HYPERDRIVE),
  edgeDbCall: (...args: Parameters<typeof edgeDbCall>) => edgeDbCall(...args),
}));

import {
  ENGAGEMENT_LIMITS,
  buildEngagementMessage,
  engagementDataPoints,
  isEngagementMessageV1,
  parseShortEngagementBody,
  type EngagementMessageV1,
} from './shortsEngagement';
import { HEALTH_RECHECK_MS, engagementPipelineServes, handleShortsEngagementIngest, parseEngagementMode, resetEngagementHealthMemo, type EngagementDeps } from './api';
import { INGEST_BUDGET_MS, INGEST_CHUNK_SIZE, INGEST_CHUNK_SIZE_EDGE, INGEST_RPC, consumeEngagementBatch, isEngagementHealthFlag, retryDelaySeconds } from './consumer';
import {
  FOLD_BATCH_ROWS, FOLD_BATCH_ROWS_EDGE, FOLD_RPC, PRUNE_BATCH_ROWS, PRUNE_BATCH_ROWS_EDGE, PRUNE_RPC, RESCORE_BATCH, RESCORE_BATCH_EDGE, RESCORE_RPC,
  foldEngagementCounters,
} from './fold';
import { isEdgeHealthFlag, noteEdgeAnswer, resetEdgeTransportForTests } from '../db/transport';
import { rolloutBucket } from '../platform/rollout';
import { cacheKeys } from '../cache/keys';

/** An in-memory KV namespace holding cache.ts envelopes; `withPlaybackFact` seeds a playable Short. */
function fakeKv() {
  const store = new Map<string, string>();
  const kv = {
    store,
    get: vi.fn(async (key: string) => { const raw = store.get(key); return raw ? JSON.parse(raw) : null; }),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
    withPlaybackFact(shortId: string) {
      store.set(cacheKeys.shortPlayback(shortId), JSON.stringify({ value: { playable: true, author: OTHER_USER }, expiresAt: Date.now() + 600_000 }));
      return kv;
    },
    stored(key: string): unknown { const raw = store.get(key); return raw ? JSON.parse(raw).value : null; },
  };
  return kv;
}

const SHORT = '0b9c7f4e-1d2a-4c3b-9e8f-7a6b5c4d3e2f';
const SHORT_2 = '1c8d6e5f-2e3b-4d4c-8f9a-6b7c8d9e0f1a';
const USER = 'a2f6b4d0-2222-4a11-9999-abcdefabcdef';
const OTHER_USER = 'b3e7c5d1-3333-4b22-8888-bcdefabcdef0';
const CLIENT_ID = '5e6f7a8b-9c0d-4e1f-a2b3-c4d5e6f7a8b9';

/** What an Analytics Engine sink receives (the fields dbMetrics writes). */
type MetricPoint = { blobs?: unknown[]; doubles?: number[]; indexes?: unknown[] };

beforeEach(() => {
  // The circuit and the health memo are per isolate: every test starts with a closed circuit.
  resetEdgeTransportForTests();
  edgeDbCall.mockReset();
  // A PostgREST-path test that reaches the edge is a bug in the chooser, and must fail loudly.
  edgeDbCall.mockImplementation(async () => { throw new Error('edgeDbCall reached on a PostgREST path'); });
});

// ════════════════════════════════════════════════════════════════════════════════════════
// Parsing: the edge accepts exactly what the database would count, and nothing more
// ════════════════════════════════════════════════════════════════════════════════════════
describe('parseShortEngagementBody', () => {
  const body = (items: unknown, id?: unknown) => ({ ...(id === undefined ? {} : { id }), items });

  it('accepts a normal flush and keeps the client id as the idempotency key', () => {
    const parsed = parseShortEngagementBody(body([{ shortId: SHORT, surface: 'following', events: [{ type: 'impression' }, { type: 'view', watch_ms: 2500 }] }], CLIENT_ID));
    expect(parsed).toEqual({
      ok: true,
      clientId: CLIENT_ID,
      eventCount: 2,
      items: [{ short_id: SHORT, surface: 'following', events: [{ type: 'impression' }, { type: 'view', watch_ms: 2500 }] }],
    });
  });

  it('normalises like the SQL function: unknown surface → for_you, unknown types skipped, values clamped', () => {
    const parsed = parseShortEngagementBody(body([{
      shortId: SHORT.toUpperCase(),
      surface: 'somewhere',
      events: [{ type: 'bogus' }, { type: 'watch', watch_ms: 10_000_000, percent: 250 }, { type: 'view', watch_ms: -5 }, 'junk'],
    }]));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.items[0].short_id).toBe(SHORT);
    expect(parsed.items[0].surface).toBe('for_you');
    expect(parsed.items[0].events).toEqual([{ type: 'watch', watch_ms: ENGAGEMENT_LIMITS.maxWatchMs, percent: 100 }, { type: 'view' }]);
  });

  it('keeps only the first 25 events of a Short, as the database does', () => {
    const events = Array.from({ length: 40 }, () => ({ type: 'impression' }));
    const parsed = parseShortEngagementBody(body([{ shortId: SHORT, events }]));
    expect(parsed.ok && parsed.items[0].events.length).toBe(25);
  });

  it('refuses what is not a well-formed batch', () => {
    expect(parseShortEngagementBody(null).ok).toBe(false);
    expect(parseShortEngagementBody([]).ok).toBe(false);
    expect(parseShortEngagementBody(body([])).ok).toBe(false);
    expect(parseShortEngagementBody(body([{ shortId: 'not-a-uuid', events: [{ type: 'impression' }] }])).ok).toBe(false);
    expect(parseShortEngagementBody(body([{ shortId: SHORT, events: 'nope' }])).ok).toBe(false);
    expect(parseShortEngagementBody(body([{ shortId: SHORT, events: [{ type: 'impression' }] }], 'not-a-uuid')).ok).toBe(false);
    // Only unrecognisable events: nothing to say.
    expect(parseShortEngagementBody(body([{ shortId: SHORT, events: [{ type: 'bogus' }] }])).ok).toBe(false);
  });

  it('bounds a request to 8 Shorts, which keeps it under Analytics Engine’s 250 points', () => {
    const shortId = (i: number) => `${String(i + 1).padStart(8, '0')}-0000-4000-8000-000000000000`; // distinct: a repeat is refused on its own
    const items = Array.from({ length: ENGAGEMENT_LIMITS.maxItems + 1 }, (_u, i) => ({ shortId: shortId(i), events: [{ type: 'impression' }] }));
    expect(parseShortEngagementBody(body(items)).ok).toBe(false);
    const full = Array.from({ length: ENGAGEMENT_LIMITS.maxItems }, (_u, i) => ({ shortId: shortId(i), events: Array.from({ length: 25 }, () => ({ type: 'impression' })) }));
    const parsed = parseShortEngagementBody(body(full));
    expect(parsed.ok && parsed.eventCount).toBe(ENGAGEMENT_LIMITS.maxEventsPerRequest);
    expect(ENGAGEMENT_LIMITS.maxEventsPerRequest).toBeLessThan(250);
  });
});

describe('queued messages', () => {
  const items = [{ short_id: SHORT, surface: 'for_you' as const, events: [{ type: 'impression' as const }] }];

  it('carry the VERIFIED account id, the client id when given, and the acceptance time', () => {
    const message = buildEngagementMessage({ userId: USER, clientId: CLIENT_ID, items, now: new Date('2026-10-07T10:00:00Z'), newId: () => 'unused' });
    expect(message).toEqual({ v: 1, kind: 'shorts.engagement', id: CLIENT_ID, uid: USER, at: '2026-10-07T10:00:00.000Z', items });
    expect(isEngagementMessageV1(message)).toBe(true);
  });

  it('get a fresh id when the client sent none', () => {
    const message = buildEngagementMessage({ userId: USER, clientId: null, items, now: new Date(), newId: () => CLIENT_ID });
    expect(message.id).toBe(CLIENT_ID);
  });

  it('a consumer refuses any other shape (poison never reaches the database)', () => {
    const good = buildEngagementMessage({ userId: USER, clientId: CLIENT_ID, items, now: new Date(), newId: () => CLIENT_ID });
    expect(isEngagementMessageV1({ ...good, v: 2 })).toBe(false);
    expect(isEngagementMessageV1({ ...good, uid: 'x' })).toBe(false);
    expect(isEngagementMessageV1({ ...good, items: [] })).toBe(false);
    expect(isEngagementMessageV1({ ...good, items: [{ ...items[0], events: [{ type: 'bogus' }] }] })).toBe(false);
    expect(isEngagementMessageV1('garbage')).toBe(false);
  });
});

describe('engagementDataPoints', () => {
  it('writes one point per event, indexed by Short, with no account id anywhere', () => {
    const points = engagementDataPoints([
      { short_id: SHORT, surface: 'for_you', events: [{ type: 'impression' }, { type: 'watch', watch_ms: 4000, percent: 20 }] },
      { short_id: SHORT_2, surface: 'page', events: [{ type: 'completed' }] },
    ], 'PT');
    expect(points).toHaveLength(3);
    expect(points[1]).toEqual({ indexes: [SHORT], blobs: ['shorts.v1', 'watch', 'for_you', 'PT'], doubles: [4000, 20, 1] });
    expect(JSON.stringify(points)).not.toContain(USER);
  });

  it('never trusts a country it cannot recognise', () => {
    const [point] = engagementDataPoints([{ short_id: SHORT, surface: 'for_you', events: [{ type: 'impression' }] }], 'evil');
    expect(point.blobs?.[3]).toBe('XX');
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════
// The route
// ════════════════════════════════════════════════════════════════════════════════════════
function deps(userId: string | null = USER): EngagementDeps {
  return {
    getBearerToken: (request) => request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null,
    getUserId: async (token) => (token ? userId : null),
    readBoundedJson: async <T,>(request: Request, maxBytes: number) => {
      const text = await request.text();
      if (text.length > maxBytes) throw new RangeError('too large');
      return JSON.parse(text) as T;
    },
    json: (data, status = 200, extra = {}) => Response.json(data, { status, headers: extra }),
    now: () => new Date('2026-10-07T10:00:00Z'),
    newId: () => CLIENT_ID,
  };
}

function post(body: unknown, token: string | null = 'jwt') {
  return new Request('https://immitrip.com/api/events/shorts', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
}

function onEnv(overrides: Record<string, unknown> = {}) {
  const sent: unknown[] = [];
  const points: unknown[] = [];
  const kv = fakeKv().withPlaybackFact(SHORT);
  const env = {
    ENGAGEMENT_PIPELINE: 'on',
    ENGAGEMENT_PIPELINE_PERCENT: '100',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key',
    CACHE_KV: kv,
    ENGAGEMENT_QUEUE: { send: vi.fn(async (body: unknown) => { sent.push(body); }) },
    ENGAGEMENT_EVENTS: { writeDataPoint: (point: unknown) => { points.push(point); } },
    ENGAGEMENT_RATE_LIMIT: { limit: vi.fn(async () => ({ success: true })) },
    ...overrides,
  };
  return { env: env as any, sent, points, kv };
}

const FLUSH = { id: CLIENT_ID, items: [{ shortId: SHORT, surface: 'for_you', events: [{ type: 'impression' }, { type: 'view', watch_ms: 3000 }] }] };

describe('POST /api/events/shorts', () => {
  beforeEach(() => resetEngagementHealthMemo());

  it('refuses a caller with no valid session', async () => {
    const { env } = onEnv();
    expect((await handleShortsEngagementIngest(post(FLUSH, null), env, deps())).status).toBe(401);
    expect((await handleShortsEngagementIngest(post(FLUSH), env, deps(null))).status).toBe(401);
  });

  it('answers 404 PIPELINE_OFF while the switch is off, draining, unset, the queue is unbound, the consumer has no key, or the percent is blank', async () => {
    for (const env of [
      onEnv({ ENGAGEMENT_PIPELINE: 'off' }).env,
      onEnv({ ENGAGEMENT_PIPELINE: 'drain' }).env,
      onEnv({ ENGAGEMENT_PIPELINE: undefined }).env,
      onEnv({ ENGAGEMENT_PIPELINE: 'ON-ish' }).env,
      onEnv({ ENGAGEMENT_QUEUE: undefined }).env,
      // A 202 promises the consumer can apply the message: without its credential it cannot.
      onEnv({ SUPABASE_SERVICE_ROLE_KEY: undefined }).env,
      // A blank or mistyped share switches the feature OFF, never on for everyone.
      onEnv({ ENGAGEMENT_PIPELINE_PERCENT: '' }).env,
      onEnv({ ENGAGEMENT_PIPELINE_PERCENT: undefined }).env,
      onEnv({ ENGAGEMENT_PIPELINE_PERCENT: 'all' }).env,
    ]) {
      const response = await handleShortsEngagementIngest(post(FLUSH), env, deps());
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: 'PIPELINE_OFF' });
    }
  });

  it('answers 404 PIPELINE_OFF while the consumer reports it cannot apply messages (flag in KV), re-reading the flag once a minute', async () => {
    const { env, kv, sent } = onEnv();
    kv.store.set(cacheKeys.engagementHealth(), JSON.stringify({ value: { unhealthy: true, status: 404, at: Date.now() }, expiresAt: Date.now() + 120_000 }));
    expect((await handleShortsEngagementIngest(post(FLUSH), env, deps())).status).toBe(404);
    expect(sent).toHaveLength(0);
    // The flag is gone, but this isolate remembers it for a minute…
    kv.store.delete(cacheKeys.engagementHealth());
    expect((await handleShortsEngagementIngest(post(FLUSH), env, deps())).status).toBe(404);
    // …and serves again once that minute has passed.
    const later = { ...deps(), now: () => new Date(Date.now() + HEALTH_RECHECK_MS + 1) };
    expect((await handleShortsEngagementIngest(post(FLUSH), env, later)).status).toBe(202);
  });

  it('routes only the accounts inside the rollout share', async () => {
    const inside = rolloutBucket('engagement-pipeline', USER);
    const { env: justIn } = onEnv({ ENGAGEMENT_PIPELINE_PERCENT: String(inside + 1) });
    const { env: justOut } = onEnv({ ENGAGEMENT_PIPELINE_PERCENT: String(inside) });
    expect(engagementPipelineServes(justIn, USER)).toBe(true);
    expect(engagementPipelineServes(justOut, USER)).toBe(false);
    expect((await handleShortsEngagementIngest(post(FLUSH), justOut, deps())).status).toBe(404);
  });

  it('accepts a flush: one queued message, one telemetry point per event, 202 at once', async () => {
    const { env, sent, points } = onEnv();
    const response = await handleShortsEngagementIngest(post(FLUSH), env, deps());
    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ accepted: true, id: CLIENT_ID, events: 2 });
    expect(sent).toHaveLength(1);
    expect(isEngagementMessageV1(sent[0])).toBe(true);
    expect(points).toHaveLength(2);
  });

  it('writes telemetry only for Shorts the viewer could play (their facts are cached), and only after the queue accepted', async () => {
    // SHORT_2 has no cached playback fact: a made-up id leaves no point. The message still carries it
    // (the database decides visibility there).
    const { env, sent, points } = onEnv();
    const two = { id: CLIENT_ID, items: [FLUSH.items[0], { shortId: SHORT_2, surface: 'for_you', events: [{ type: 'completed' }] }] };
    expect((await handleShortsEngagementIngest(post(two), env, deps())).status).toBe(202);
    expect((sent[0] as EngagementMessageV1).items).toHaveLength(2);
    expect(points).toHaveLength(2);
    expect(JSON.stringify(points)).not.toContain(SHORT_2);

    vi.spyOn(console, 'error').mockImplementation(() => {});
    const refused = onEnv({ ENGAGEMENT_QUEUE: { send: async () => { throw new Error('Too Many Requests'); } } });
    expect((await handleShortsEngagementIngest(post(FLUSH), refused.env, deps())).status).toBe(503);
    expect(refused.points).toHaveLength(0); // a retried batch is never written twice
  });

  it('refuses a request naming the same Short twice (one budget hit per Short)', async () => {
    const { env, sent } = onEnv();
    const twice = { id: CLIENT_ID, items: [FLUSH.items[0], { ...FLUSH.items[0], shortId: SHORT.toUpperCase() }] };
    const response = await handleShortsEngagementIngest(post(twice), env, deps());
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: 'Duplicate shortId.' });
    expect(sent).toHaveLength(0);
  });

  it('takes the account id from the token, never from the body', async () => {
    const { env, sent } = onEnv();
    await handleShortsEngagementIngest(post({ ...FLUSH, uid: OTHER_USER, userId: OTHER_USER }), env, deps(USER));
    expect((sent[0] as EngagementMessageV1).uid).toBe(USER);
  });

  it('refuses malformed and oversized bodies', async () => {
    const { env, sent } = onEnv();
    expect((await handleShortsEngagementIngest(post('{nope'), env, deps())).status).toBe(400);
    expect((await handleShortsEngagementIngest(post({ items: [] }), env, deps())).status).toBe(400);
    expect((await handleShortsEngagementIngest(post('x'.repeat(ENGAGEMENT_LIMITS.maxBodyBytes + 1)), env, deps())).status).toBe(413);
    expect(sent).toHaveLength(0);
  });

  it('answers 429 when the coarse flood cap says so, and lets traffic through if the limiter breaks', async () => {
    const limited = onEnv({ ENGAGEMENT_RATE_LIMIT: { limit: async () => ({ success: false }) } });
    const response = await handleShortsEngagementIngest(post(FLUSH), limited.env, deps());
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(limited.sent).toHaveLength(0);

    const broken = onEnv({ ENGAGEMENT_RATE_LIMIT: { limit: async () => { throw new Error('down'); } } });
    expect((await handleShortsEngagementIngest(post(FLUSH), broken.env, deps())).status).toBe(202);
  });

  it('answers 503 with Retry-After when the queue refuses — and never falls back to the database', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { env } = onEnv({ ENGAGEMENT_QUEUE: { send: async () => { throw new Error('Too Many Requests'); } } });
    const response = await handleShortsEngagementIngest(post(FLUSH), env, deps());
    expect(response.status).toBe(503);
    expect(response.headers.get('Retry-After')).toBe('30');
    expect(fetchSpy).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it('still queues the counted facts when telemetry writes fail', async () => {
    const { env, sent } = onEnv({ ENGAGEMENT_EVENTS: { writeDataPoint: () => { throw new Error('AE down'); } } });
    expect((await handleShortsEngagementIngest(post(FLUSH), env, deps())).status).toBe(202);
    expect(sent).toHaveLength(1);
  });

  it('reads its mode strictly', () => {
    expect(parseEngagementMode('on')).toBe('on');
    expect(parseEngagementMode(' DRAIN ')).toBe('drain');
    expect(parseEngagementMode('yes')).toBe('off');
    expect(parseEngagementMode(undefined)).toBe('off');
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════
// The consumer
// ════════════════════════════════════════════════════════════════════════════════════════
function message(body: unknown, attempts = 1) {
  return { id: `m-${Math.random()}`, timestamp: new Date(), body, attempts, ack: vi.fn(), retry: vi.fn() };
}

function batchOf(...messages: ReturnType<typeof message>[]) {
  return { queue: 'himmih-engagement', messages, metadata: { metrics: { backlogCount: 0, backlogBytes: 0 } }, retryAll: vi.fn(), ackAll: vi.fn() } as any;
}

const validBody = (id: string) => buildEngagementMessage({
  userId: USER, clientId: id, now: new Date(), newId: () => id,
  items: [{ short_id: SHORT, surface: 'for_you', events: [{ type: 'impression' }] }],
});

describe('consumeEngagementBatch', () => {
  const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service-key' };
  const quiet = () => vi.spyOn(console, 'log').mockImplementation(() => {});

  it('acknowledges poison without sending it anywhere', async () => {
    quiet();
    const doFetch = vi.fn();
    const poison = message({ v: 2 });
    const summary = await consumeEngagementBatch(batchOf(poison), env, { fetch: doFetch as any });
    expect(poison.ack).toHaveBeenCalled();
    expect(doFetch).not.toHaveBeenCalled();
    expect(summary.poison).toBe(1);
  });

  it('splits a delivery into chunks of 25 database calls, acknowledging per chunk, and retries what a chunk left unanswered', async () => {
    quiet();
    const ids = Array.from({ length: 60 }, (_u, i) => `${String(i + 1).padStart(8, '0')}-0000-4000-8000-000000000000`);
    const messages = ids.map((id) => message(validBody(id)));
    const doFetch = vi.fn(async (_url: string, init: RequestInit) => {
      const batch = JSON.parse(String(init.body)).p_batch as EngagementMessageV1[];
      // The function ran out of time budget: the last message of every chunk gets no answer.
      return Response.json({ results: batch.slice(0, -1).map((m) => ({ id: m.id, status: 'applied' })), processed: batch.length - 1, total: batch.length });
    });
    const summary = await consumeEngagementBatch(batchOf(...messages), env, { fetch: doFetch as any, random: () => 0.5 });
    expect(doFetch).toHaveBeenCalledTimes(3);
    expect(JSON.parse(String((doFetch.mock.calls[0] as unknown as [string, RequestInit])[1].body)).p_batch).toHaveLength(INGEST_CHUNK_SIZE);
    expect(JSON.parse(String((doFetch.mock.calls[2] as unknown as [string, RequestInit])[1].body)).p_batch).toHaveLength(10);
    expect(summary).toMatchObject({ received: 60, chunks: 3, acked: 57, retried: 3, unanswered: 3, upstreamFailures: 0 });
    for (const index of [24, 49, 59]) {
      expect(messages[index].ack).not.toHaveBeenCalled();
      expect(messages[index].retry).toHaveBeenCalledWith({ delaySeconds: expect.any(Number) });
    }
  });

  it('tallies the SQLSTATEs the function reports and flags a configuration failure (401/404) in KV for the route', async () => {
    quiet();
    const kv = fakeKv();
    const a = message(validBody('11111111-1111-4111-8111-111111111111'));
    const b = message(validBody('22222222-2222-4222-8222-222222222222'));
    const doFetch = vi.fn(async () => Response.json({ results: [
      { id: '11111111-1111-4111-8111-111111111111', status: 'skipped', sqlstate: '22P02' },
      { id: '22222222-2222-4222-8222-222222222222', status: 'applied', bridge_sqlstate: '40P01' },
    ] }));
    const summary = await consumeEngagementBatch(batchOf(a, b), { ...env, CACHE_KV: kv as any }, { fetch: doFetch as any });
    expect(summary.sqlstates).toEqual({ '22P02': 1 });
    expect(summary.bridgeFailures).toBe(1);
    expect(kv.store.has(cacheKeys.engagementHealth())).toBe(false);

    const missing = vi.fn(async () => Response.json({ code: 'PGRST202', message: 'Could not find the function' }, { status: 404 }));
    const c = message(validBody('33333333-3333-4333-8333-333333333333'));
    const unhealthy = await consumeEngagementBatch(batchOf(c), { ...env, CACHE_KV: kv as any }, { fetch: missing as any });
    expect(unhealthy).toMatchObject({ upstreamFailures: 1, upstreamStatus: 404, upstreamCode: 'PGRST202', retried: 1 });
    expect(isEngagementHealthFlag(kv.stored(cacheKeys.engagementHealth()))).toBe(true);
    expect(c.retry).toHaveBeenCalled();
  });

  it('sends a small delivery in ONE call, as service_role, and acks each applied/duplicate/rate-limited/skipped message', async () => {
    quiet();
    const ids = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222', '33333333-3333-4333-8333-333333333333', '44444444-4444-4444-8444-444444444444'];
    const messages = ids.map((id) => message(validBody(id)));
    const statuses = ['applied', 'duplicate', 'rate_limited', 'skipped'];
    const doFetch = vi.fn(async () => Response.json({ results: ids.map((id, i) => ({ id, status: statuses[i] })) }));
    const summary = await consumeEngagementBatch(batchOf(...messages), env, { fetch: doFetch as any });
    expect(doFetch).toHaveBeenCalledTimes(1);
    const [url, init] = doFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://db.test/rest/v1/rpc/${INGEST_RPC}`);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer service-key');
    expect(JSON.parse(String(init.body)).p_batch).toHaveLength(4);
    for (const m of messages) expect(m.ack).toHaveBeenCalled();
    expect(summary.acked).toBe(4);
  });

  it('retries, with a delay, a message the database reports failed or does not mention', async () => {
    quiet();
    const a = message(validBody('11111111-1111-4111-8111-111111111111'), 2);
    const b = message(validBody('22222222-2222-4222-8222-222222222222'), 1);
    const doFetch = vi.fn(async () => Response.json({ results: [{ id: '11111111-1111-4111-8111-111111111111', status: 'failed' }] }));
    await consumeEngagementBatch(batchOf(a, b), env, { fetch: doFetch as any, random: () => 0.5 });
    expect(a.ack).not.toHaveBeenCalled();
    expect(a.retry).toHaveBeenCalledWith({ delaySeconds: expect.any(Number) });
    expect(b.retry).toHaveBeenCalled();
  });

  it('retries the whole delivery on a database error, a timeout, a 404 (migration missing) or a missing key', async () => {
    quiet();
    for (const doFetch of [
      vi.fn(async () => new Response('boom', { status: 503 })),
      vi.fn(async () => new Response('missing', { status: 404 })),
      vi.fn(async () => { throw new DOMException('timeout', 'TimeoutError'); }),
    ]) {
      const m = message(validBody('11111111-1111-4111-8111-111111111111'));
      await consumeEngagementBatch(batchOf(m), env, { fetch: doFetch as any });
      expect(m.retry).toHaveBeenCalled();
      expect(m.ack).not.toHaveBeenCalled();
    }
    const m = message(validBody('11111111-1111-4111-8111-111111111111'));
    const doFetch = vi.fn();
    await consumeEngagementBatch(batchOf(m), { SUPABASE_URL: 'https://db.test' }, { fetch: doFetch as any });
    expect(doFetch).not.toHaveBeenCalled();
    expect(m.retry).toHaveBeenCalled();
  });

  it('backs off between 5 s and 10 minutes, growing with attempts', () => {
    expect(retryDelaySeconds(1, () => 0)).toBe(5);
    expect(retryDelaySeconds(1, () => 0.999_999)).toBe(15);
    expect(retryDelaySeconds(3, () => 0.999_999)).toBe(60);
    expect(retryDelaySeconds(50, () => 0.999_999)).toBe(600);
  });

  const idsOf = (n: number) => Array.from({ length: n }, (_u, i) => `${String(i + 1).padStart(8, '0')}-0000-4000-8000-000000000000`);

  it('records one metrics point per PostgREST call — function, transport, outcome, status class, units — and no identifier', async () => {
    quiet();
    const points: MetricPoint[] = [];
    const metered = { ...env, CACHE_KV: fakeKv() as any, DB_METRICS: { writeDataPoint: (point: MetricPoint) => { points.push(point); } } };
    const messages = idsOf(30).map((id) => message(validBody(id)));
    const doFetch = vi.fn(async (_url: string, init: RequestInit) => Response.json({
      results: (JSON.parse(String(init.body)).p_batch as EngagementMessageV1[]).map((m) => ({ id: m.id, status: 'applied' })),
    }));
    await consumeEngagementBatch(batchOf(...messages), metered, { fetch: doFetch as any, now: () => 5 });
    expect(points.map((p) => p.blobs)).toEqual([[INGEST_RPC, 'postgrest', 'ok', '', 'XXX'], [INGEST_RPC, 'postgrest', 'ok', '', 'XXX']]);
    expect(points.map((p) => p.doubles)).toEqual([[0, INGEST_CHUNK_SIZE, 1], [0, 5, 1]]);
    expect(JSON.stringify(points)).not.toContain(USER);
    expect(JSON.stringify(points)).not.toContain(idsOf(1)[0]);

    points.length = 0;
    const missing = vi.fn(async () => Response.json({ code: 'PGRST202' }, { status: 404 }));
    await consumeEngagementBatch(batchOf(message(validBody(idsOf(1)[0]))), metered, { fetch: missing as any, now: () => 5 });
    expect(points).toEqual([{ indexes: [INGEST_RPC], blobs: [INGEST_RPC, 'postgrest', 'http', 'http4xx', 'XXX'], doubles: [0, 1, 1] }]);
  });

  // ──────────────────────────────────────────────────────────────────────────────────────
  // The same consumer over the edge transport (EDGE_DB on, path engagement)
  // ──────────────────────────────────────────────────────────────────────────────────────
  describe('over the edge transport', () => {
    /** EDGE_DB on for the engagement path with everyone in the share, the binding present, KV for the circuit, a metrics sink. */
    function edgeEnv(overrides: Record<string, unknown> = {}) {
      const kv = fakeKv();
      const points: MetricPoint[] = [];
      const edge = {
        ...env, EDGE_DB: 'on', EDGE_DB_PATHS: 'engagement', EDGE_DB_PERCENT: '100', HYPERDRIVE: { bound: true }, CACHE_KV: kv,
        DB_METRICS: { writeDataPoint: (point: MetricPoint) => { points.push(point); } },
        ...overrides,
      };
      return { env: edge as any, kv, points };
    }
    /** The function's answers for a batch: every message applied but the last, which it did not reach in time. */
    const allButLast = (batch: EngagementMessageV1[]) => ({ results: batch.slice(0, -1).map((m) => ({ id: m.id, status: 'applied' })) });
    const logged = (log: { mock: { calls: unknown[][] } }) => log.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>);

    it('applies a 60-message delivery in ONE edge call — a chunk of 100 with the 7 s start budget — and acknowledges per the shared results parsing', async () => {
      quiet();
      const messages = idsOf(60).map((id) => message(validBody(id)));
      edgeDbCall.mockImplementation(async (_e, _fn, args) => ({ ok: true, data: allButLast(args.p_batch as EngagementMessageV1[]), ms: 12 }));
      const doFetch = vi.fn();
      const { env: edge, points } = edgeEnv();
      const summary = await consumeEngagementBatch(batchOf(...messages), edge, { fetch: doFetch as any, random: () => 0.5 });
      expect(doFetch).not.toHaveBeenCalled();
      expect(edgeDbCall).toHaveBeenCalledTimes(1);
      const [, fn, args, options] = edgeDbCall.mock.calls[0];
      expect(fn).toBe(INGEST_RPC);
      expect(INGEST_BUDGET_MS).toEqual({ postgrest: 4_000, edge: 7_000 });
      expect(args.p_budget_ms).toBe(INGEST_BUDGET_MS.edge);
      expect((args.p_batch as EngagementMessageV1[]).map((m) => m.id)).toEqual(idsOf(60));
      expect(options).toEqual({ units: 60 });
      expect(summary).toMatchObject({
        received: 60, chunks: 1, acked: 59, retried: 1, unanswered: 1, upstreamFailures: 0, upstreamStatus: null,
        transport: 'edge', edgeFallbacks: 0, edgeMs: 12, upstreamMs: 12,
      });
      expect(messages[0].ack).toHaveBeenCalled();
      expect(messages[59].ack).not.toHaveBeenCalled();
      expect(messages[59].retry).toHaveBeenCalledWith({ delaySeconds: expect.any(Number) });
      // The edge module records its own metrics point (mocked away here); nothing is recorded as PostgREST.
      expect(points).toEqual([]);

      // Past the function's cap the delivery is split: 120 messages are two edge calls, 100 and 20.
      edgeDbCall.mockClear();
      const more = idsOf(120).map((id) => message(validBody(id)));
      await consumeEngagementBatch(batchOf(...more), edge, { fetch: doFetch as any, random: () => 0.5 });
      expect(INGEST_CHUNK_SIZE_EDGE).toBe(100);
      expect(edgeDbCall.mock.calls.map((call) => (call[2].p_batch as unknown[]).length)).toEqual([100, 20]);
      expect(edgeDbCall.mock.calls.map((call) => call[3])).toEqual([{ units: 100 }, { units: 20 }]);
    });

    it('retries the SAME chunk once over PostgREST after a transient or timeout edge answer, counts the fallback, and acks exactly what the fallback answered', async () => {
      for (const kind of ['transient', 'timeout'] as const) {
        resetEdgeTransportForTests();
        edgeDbCall.mockClear();
        const log = quiet();
        log.mockClear();
        const code = kind === 'transient' ? 'ECONNREF' : 'TIMEOUT';
        const messages = idsOf(30).map((id) => message(validBody(id)));
        edgeDbCall.mockResolvedValue({ ok: false, kind, code, ms: 5 });
        const doFetch = vi.fn(async (_url: string, init: RequestInit) => {
          const body = JSON.parse(String(init.body)) as { p_batch: EngagementMessageV1[]; p_budget_ms: number };
          expect(body.p_budget_ms).toBe(INGEST_BUDGET_MS.postgrest);
          // Whatever the edge call committed before it failed answers "duplicate" here (receipts); the last message is not reached.
          return Response.json({ results: body.p_batch.slice(0, -1).map((m, i) => ({ id: m.id, status: i < 10 ? 'duplicate' : 'applied' })) });
        });
        const { env: edge, kv, points } = edgeEnv();
        const summary = await consumeEngagementBatch(batchOf(...messages), edge, { fetch: doFetch as any, random: () => 0.5, now: () => 1_000 });
        expect(edgeDbCall).toHaveBeenCalledTimes(1);
        expect(doFetch).toHaveBeenCalledTimes(1);
        const sent = (JSON.parse(String((doFetch.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { p_batch: EngagementMessageV1[] }).p_batch;
        expect(sent.map((m) => m.id)).toEqual(idsOf(30)); // the same thirty, in the same order
        expect(summary).toMatchObject({
          chunks: 2, transport: 'mixed', edgeFallbacks: 1, acked: 29, retried: 1, unanswered: 1, upstreamFailures: 0, upstreamStatus: 200,
          edgeMs: 5, upstreamMs: 5,
        });
        for (const m of messages.slice(0, 29)) expect(m.ack).toHaveBeenCalledTimes(1);
        expect(messages[29].ack).not.toHaveBeenCalled();
        expect(messages[29].retry).toHaveBeenCalledWith({ delaySeconds: expect.any(Number) });
        // One failed edge answer does not open the circuit, and the pipeline's own health flag is untouched.
        expect(kv.store.size).toBe(0);
        // The failure is logged payload-free; the fallback is measured as a PostgREST call.
        expect(logged(log)).toContainEqual({ msg: 'edge_db_failure', path: 'engagement', kind, code });
        expect(JSON.stringify(log.mock.calls)).not.toContain(idsOf(1)[0]);
        expect(points).toEqual([{ indexes: [INGEST_RPC], blobs: [INGEST_RPC, 'postgrest', 'ok', '', 'XXX'], doubles: [0, 30, 1] }]);
      }
    });

    it('on a configuration answer: marks the edge unhealthy (the circuit opens for every path), falls back, and never acks on the error itself', async () => {
      const log = quiet();
      log.mockClear();
      const [first, second] = idsOf(2);
      edgeDbCall.mockResolvedValue({ ok: false, kind: 'config', code: '42501', ms: 3 });
      const { env: edge, kv } = edgeEnv();

      // The fallback fails too: nothing is acknowledged, every message waits for its retry.
      const a = message(validBody(first));
      const down = vi.fn(async () => new Response('boom', { status: 503 }));
      const failed = await consumeEngagementBatch(batchOf(a), edge, { fetch: down as any, random: () => 0.5 });
      expect(failed).toMatchObject({ transport: 'mixed', edgeFallbacks: 1, chunks: 2, upstreamFailures: 1, upstreamStatus: 503, acked: 0, retried: 1 });
      expect(a.ack).not.toHaveBeenCalled();
      expect(a.retry).toHaveBeenCalledWith({ delaySeconds: expect.any(Number) });
      expect(logged(log)).toContainEqual({ msg: 'edge_db_failure', path: 'engagement', kind: 'config', code: '42501' });
      // The circuit's flag is in KV for every isolate; the pipeline's own flag (about PostgREST) is not raised by a 503.
      expect(isEdgeHealthFlag(kv.stored(cacheKeys.edgeDbHealth()))).toBe(true);
      expect(kv.stored(cacheKeys.edgeDbHealth())).toMatchObject({ unhealthy: true, kind: 'config' });
      expect(kv.store.has(cacheKeys.engagementHealth())).toBe(false);

      // The circuit is open: the next delivery goes to PostgREST without asking the edge.
      edgeDbCall.mockClear();
      const b = message(validBody(first));
      const applied = vi.fn(async () => Response.json({ results: [{ id: first, status: 'applied' }] }));
      const next = await consumeEngagementBatch(batchOf(b), edge, { fetch: applied as any });
      expect(edgeDbCall).not.toHaveBeenCalled();
      expect(next).toMatchObject({ transport: 'postgrest', edgeFallbacks: 0, chunks: 1, acked: 1 });

      // Circuit closed again (a fresh isolate, flag expired): the fallback's answers decide each message.
      resetEdgeTransportForTests();
      kv.store.delete(cacheKeys.edgeDbHealth());
      edgeDbCall.mockClear();
      const c = message(validBody(first));
      const d = message(validBody(second));
      const summary = await consumeEngagementBatch(batchOf(c, d), edge, { fetch: applied as any, random: () => 0.5 });
      expect(edgeDbCall).toHaveBeenCalledTimes(1);
      expect(summary).toMatchObject({ transport: 'mixed', edgeFallbacks: 1, chunks: 2, acked: 1, retried: 1, unanswered: 1, upstreamFailures: 0 });
      expect(c.ack).toHaveBeenCalledTimes(1);
      expect(d.ack).not.toHaveBeenCalled();
      expect(d.retry).toHaveBeenCalled();
    });

    it('applies the SAME chunk over PostgREST after an edge statement answer too — a refused shape or an unmapped code is never the data’s fault — and leaves the circuit alone', async () => {
      for (const code of ['22023', 'NOROW', '58000']) {
        resetEdgeTransportForTests();
        edgeDbCall.mockClear();
        const log = quiet();
        log.mockClear();
        const a = message(validBody(idsOf(1)[0]), 2);
        const b = message(validBody(idsOf(2)[1]), 1);
        edgeDbCall.mockResolvedValue({ ok: false, kind: 'statement', code, ms: 2 });
        const doFetch = vi.fn(async (_url: string, init: RequestInit) => {
          const body = JSON.parse(String(init.body)) as { p_batch: EngagementMessageV1[]; p_budget_ms: number };
          expect(body.p_budget_ms).toBe(INGEST_BUDGET_MS.postgrest);
          return Response.json({ results: body.p_batch.map((m) => ({ id: m.id, status: 'applied' })) });
        });
        const { env: edge, kv } = edgeEnv();
        const summary = await consumeEngagementBatch(batchOf(a, b), edge, { fetch: doFetch as any, random: () => 0.5 });
        expect(edgeDbCall).toHaveBeenCalledTimes(1);
        expect(doFetch).toHaveBeenCalledTimes(1);
        const sent = (JSON.parse(String((doFetch.mock.calls[0] as unknown as [string, RequestInit])[1].body)) as { p_batch: EngagementMessageV1[] }).p_batch;
        expect(sent.map((m) => m.id)).toEqual([idsOf(1)[0], idsOf(2)[1]]);
        expect(summary, code).toMatchObject({ transport: 'mixed', edgeFallbacks: 1, chunks: 2, upstreamFailures: 0, acked: 2, retried: 0, edgeMs: 2 });
        expect(a.ack).toHaveBeenCalledTimes(1);
        expect(b.ack).toHaveBeenCalledTimes(1);
        expect(a.retry).not.toHaveBeenCalled();
        expect(logged(log)).toContainEqual({ msg: 'edge_db_failure', path: 'engagement', kind: 'statement', code });
        expect(kv.store.size).toBe(0); // neither the circuit nor the pipeline flag: a statement answer says nothing about the transport
      }

      // What PostgREST refuses as well takes today's retry path: nothing is acknowledged on the error.
      quiet();
      const c = message(validBody(idsOf(1)[0]), 1);
      edgeDbCall.mockResolvedValue({ ok: false, kind: 'statement', code: 'ARGS', ms: 1 });
      const refused = vi.fn(async () => new Response(JSON.stringify({ code: '22P02' }), { status: 400 }));
      const summary = await consumeEngagementBatch(batchOf(c), edgeEnv().env, { fetch: refused as any, random: () => 0.5 });
      expect(summary).toMatchObject({ transport: 'mixed', edgeFallbacks: 1, chunks: 2, upstreamFailures: 1, upstreamStatus: 400, upstreamCode: '22P02', acked: 0, retried: 1 });
      expect(c.ack).not.toHaveBeenCalled();
      expect(c.retry).toHaveBeenCalledWith({ delaySeconds: expect.any(Number) });
    });

    it('chooses the transport once per delivery by the first VALID message’s id — never an account id — and never the edge while off, shadow, unlisted or unbound', async () => {
      quiet();
      const first = idsOf(1)[0];
      const bucket = rolloutBucket('edge-db-engagement', first);
      const applied = vi.fn(async () => Response.json({ results: [{ id: first, status: 'applied' }] }));
      edgeDbCall.mockResolvedValue({ ok: true, data: { results: [{ id: first, status: 'applied' }] }, ms: 1 });

      // Just outside the share: PostgREST. The poison message ahead of it is not the subject.
      const out = await consumeEngagementBatch(batchOf(message({ v: 2 }), message(validBody(first))), edgeEnv({ EDGE_DB_PERCENT: String(bucket) }).env, { fetch: applied as any });
      expect(out).toMatchObject({ transport: 'postgrest', poison: 1, acked: 1 });
      expect(edgeDbCall).not.toHaveBeenCalled();
      // Just inside: the edge.
      const inside = await consumeEngagementBatch(batchOf(message({ v: 2 }), message(validBody(first))), edgeEnv({ EDGE_DB_PERCENT: String(bucket + 1) }).env, { fetch: applied as any });
      expect(inside).toMatchObject({ transport: 'edge', poison: 1, acked: 1 });
      expect(edgeDbCall).toHaveBeenCalledTimes(1);

      for (const overrides of [
        { EDGE_DB: 'off' }, { EDGE_DB: 'shadow' }, { EDGE_DB: 'ON' }, { EDGE_DB_PATHS: 'pools,maintenance,fanout' }, { EDGE_DB_PERCENT: '' }, { HYPERDRIVE: undefined },
      ]) {
        const summary = await consumeEngagementBatch(batchOf(message(validBody(first))), edgeEnv(overrides).env, { fetch: applied as any });
        expect(summary.transport, JSON.stringify(overrides)).toBe('postgrest');
      }
      expect(edgeDbCall).toHaveBeenCalledTimes(1);
      expect(applied).toHaveBeenCalledTimes(7);
    });
  });
});

// ════════════════════════════════════════════════════════════════════════════════════════
// The fold
// ════════════════════════════════════════════════════════════════════════════════════════
describe('foldEngagementCounters (the maintenance tick)', () => {
  const env = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', ENGAGEMENT_PIPELINE: 'drain' };

  /** A database whose fold has a backlog of two pages, two Shorts to rescore and a few receipts to prune. */
  function database() {
    const calls: string[] = [];
    let folds = 0;
    const doFetch = vi.fn(async (url: string, init: RequestInit) => {
      const fn = url.split('/rpc/')[1];
      calls.push(`${fn}:${JSON.stringify(JSON.parse(String(init.body)))}`);
      if (fn === FOLD_RPC) {
        folds += 1;
        return Response.json(folds === 1
          ? { rows: FOLD_BATCH_ROWS, shorts: 10, rescore_queued: 2, remaining_at_least: 1000 }
          : { rows: 1000, shorts: 4, rescore_queued: 0, remaining_at_least: 0 });
      }
      if (fn === RESCORE_RPC) return Response.json({ rescored: 2, remaining_at_least: 0 });
      if (fn === PRUNE_RPC) return Response.json({ receipts_pruned: 5, rate_limit_windows_pruned: 1, receipts_remaining_at_least: 0 });
      return new Response('unknown', { status: 404 });
    });
    return { calls, doFetch };
  }

  it('folds until nothing is pending, then rescores what the folds queued, then prunes — small bounded calls in order', async () => {
    const { calls, doFetch } = database();
    const outcome = await foldEngagementCounters(env, doFetch as any);
    expect(calls).toEqual([
      `${FOLD_RPC}:{"p_limit":${FOLD_BATCH_ROWS}}`,
      `${FOLD_RPC}:{"p_limit":${FOLD_BATCH_ROWS}}`,
      `${RESCORE_RPC}:{"p_limit":${RESCORE_BATCH}}`,
      `${PRUNE_RPC}:{"p_limit":${PRUNE_BATCH_ROWS}}`,
    ]);
    expect(outcome).toMatchObject({
      ran: true, mode: 'drain', folds: 2, rows: FOLD_BATCH_ROWS + 1000, shorts: 14, rescoreQueued: 2, rescored: 2,
      receiptsPruned: 5, windowsPruned: 1, backlogRemaining: 0, offWithBacklog: false,
    });
    const [url, init] = doFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://db.test/rest/v1/rpc/${FOLD_RPC}`);
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer k');
  });

  it('runs in every mode — "off" included — and says so when a backlog was still arriving', async () => {
    const { doFetch } = database();
    const outcome = await foldEngagementCounters({ ...env, ENGAGEMENT_PIPELINE: 'off' }, doFetch as any);
    expect(outcome).toMatchObject({ ran: true, mode: 'off', rows: FOLD_BATCH_ROWS + 1000, offWithBacklog: true });
  });

  it('stops at the wall-time budget and leaves the rest to the next tick', async () => {
    let t = 0;
    const doFetch = vi.fn(async () => { t += 20_000; return Response.json({ rows: FOLD_BATCH_ROWS, shorts: 1, rescore_queued: 0, remaining_at_least: 5000 }); });
    const outcome = await foldEngagementCounters(env, doFetch as any, { now: () => t });
    // 45 s budget, 20 s per call: the third fold is not started, nor the rescore and prune loops.
    expect(doFetch).toHaveBeenCalledTimes(3);
    expect(outcome).toMatchObject({ folds: 3, backlogRemaining: 5000 });
  });

  it('reports, never throws, when the database is unavailable or the key is missing', async () => {
    expect(await foldEngagementCounters({ SUPABASE_URL: 'https://db.test', ENGAGEMENT_PIPELINE: 'on' })).toMatchObject({ ran: false, reason: 'no_service_role_key' });
    const failing = vi.fn(async () => { throw new Error('network'); });
    expect(await foldEngagementCounters(env, failing as any)).toMatchObject({ ran: false, reason: 'upstream' });
    const timeout = vi.fn(async () => new Response('canceling statement due to statement timeout', { status: 500 }));
    expect(await foldEngagementCounters(env, timeout as any)).toMatchObject({ ran: false, reason: 'upstream', status: 500 });
  });

  // ──────────────────────────────────────────────────────────────────────────────────────
  // The same tick over the edge transport (EDGE_DB on, path maintenance)
  // ──────────────────────────────────────────────────────────────────────────────────────
  describe('over the edge transport', () => {
    function edgeEnv(overrides: Record<string, unknown> = {}) {
      const kv = fakeKv();
      const points: MetricPoint[] = [];
      const edge = {
        ...env, EDGE_DB: 'on', EDGE_DB_PATHS: 'maintenance', HYPERDRIVE: { bound: true }, CACHE_KV: kv,
        DB_METRICS: { writeDataPoint: (point: MetricPoint) => { points.push(point); } },
        ...overrides,
      };
      return { env: edge as any, kv, points };
    }

    /** The same database as above, answered over the edge; `first` replaces the answer to the first call. */
    function edgeDatabase(first?: EdgeAnswer) {
      const calls: string[] = [];
      let folds = 0;
      edgeDbCall.mockImplementation(async (_e, fn, args, options) => {
        calls.push(`${fn}:${JSON.stringify(args)}:${options?.units}`);
        if (first && calls.length === 1) return first;
        if (fn === FOLD_RPC) {
          folds += 1;
          return {
            ok: true, ms: 3,
            data: folds === 1
              ? { rows: FOLD_BATCH_ROWS_EDGE, shorts: 10, rescore_queued: 2, remaining_at_least: 1000 }
              : { rows: 1000, shorts: 4, rescore_queued: 0, remaining_at_least: 0 },
          };
        }
        if (fn === RESCORE_RPC) return { ok: true, data: { rescored: 2, remaining_at_least: 0 }, ms: 2 };
        if (fn === PRUNE_RPC) return { ok: true, data: { receipts_pruned: 5, rate_limit_windows_pruned: 1, receipts_remaining_at_least: 0 }, ms: 1 };
        return { ok: false, kind: 'config', code: 'NOFN', ms: 0 };
      });
      return { calls };
    }
    const logged = (log: { mock: { calls: unknown[][] } }) => log.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>);

    it('runs the same loops with the larger batch sizes — each inside the function’s own cap — and never touches PostgREST', async () => {
      const { calls } = edgeDatabase();
      const { doFetch } = database();
      const outcome = await foldEngagementCounters(edgeEnv().env, doFetch as any);
      expect(doFetch).not.toHaveBeenCalled();
      expect(calls).toEqual([
        `${FOLD_RPC}:{"p_limit":${FOLD_BATCH_ROWS_EDGE}}:${FOLD_BATCH_ROWS_EDGE}`,
        `${FOLD_RPC}:{"p_limit":${FOLD_BATCH_ROWS_EDGE}}:${FOLD_BATCH_ROWS_EDGE}`,
        `${RESCORE_RPC}:{"p_limit":${RESCORE_BATCH_EDGE}}:${RESCORE_BATCH_EDGE}`,
        `${PRUNE_RPC}:{"p_limit":${PRUNE_BATCH_ROWS_EDGE}}:${PRUNE_BATCH_ROWS_EDGE}`,
      ]);
      expect(outcome).toMatchObject({
        ran: true, mode: 'drain', transport: 'edge', edgeFallbacks: 0, folds: 2, rows: FOLD_BATCH_ROWS_EDGE + 1000, shorts: 14,
        rescoreQueued: 2, rescored: 2, receiptsPruned: 5, windowsPruned: 1, backlogRemaining: 0, offWithBacklog: false,
      });
      // Five times the PostgREST sizes, each inside the function's own cap (20 000 / 1 000 / 50 000 rows per call).
      expect([FOLD_BATCH_ROWS_EDGE, RESCORE_BATCH_EDGE, PRUNE_BATCH_ROWS_EDGE]).toEqual([10_000, 500, 50_000]);
      expect(FOLD_BATCH_ROWS_EDGE).toBeGreaterThan(FOLD_BATCH_ROWS);
      expect(RESCORE_BATCH_EDGE).toBeGreaterThan(RESCORE_BATCH);
      expect(PRUNE_BATCH_ROWS_EDGE).toBeGreaterThan(PRUNE_BATCH_ROWS);
    });

    it('honours skipped: "busy" from another tick, and stops at the wall-time budget', async () => {
      edgeDbCall.mockImplementation(async (_e, fn) => ({
        ok: true, ms: 1,
        data: fn === FOLD_RPC ? { skipped: 'busy' }
          : fn === RESCORE_RPC ? { rescored: 0, remaining_at_least: 0 }
            : { receipts_pruned: 0, rate_limit_windows_pruned: 0, receipts_remaining_at_least: 0 },
      }));
      const busy = await foldEngagementCounters(edgeEnv().env, vi.fn() as any);
      expect(busy).toMatchObject({ ran: true, transport: 'edge', edgeFallbacks: 0, folds: 0, rows: 0 });
      expect(edgeDbCall.mock.calls.map((call) => call[1])).toEqual([FOLD_RPC, RESCORE_RPC, PRUNE_RPC]);

      let t = 0;
      edgeDbCall.mockClear();
      edgeDbCall.mockImplementation(async () => { t += 20_000; return { ok: true, data: { rows: FOLD_BATCH_ROWS_EDGE, shorts: 1, rescore_queued: 0, remaining_at_least: 5000 }, ms: 20_000 }; });
      const outcome = await foldEngagementCounters(edgeEnv().env, vi.fn() as any, { now: () => t });
      // 45 s budget, 20 s per call: the third fold is not started, nor the rescore and prune loops.
      expect(edgeDbCall).toHaveBeenCalledTimes(3);
      expect(outcome).toMatchObject({ transport: 'edge', folds: 3, backlogRemaining: 5000 });
    });

    it('after an edge failure the rest of the tick runs over PostgREST at PostgREST’s sizes, the failed call made again there', async () => {
      const log = vi.spyOn(console, 'log').mockImplementation(() => {});
      log.mockClear();
      const { calls: edgeCalls } = edgeDatabase({ ok: false, kind: 'transient', code: 'ECONNREF', ms: 4 });
      const { calls, doFetch } = database();
      const { env: edge, kv, points } = edgeEnv();
      const outcome = await foldEngagementCounters(edge, doFetch as any);
      expect(edgeCalls).toEqual([`${FOLD_RPC}:{"p_limit":${FOLD_BATCH_ROWS_EDGE}}:${FOLD_BATCH_ROWS_EDGE}`]);
      expect(calls).toEqual([
        `${FOLD_RPC}:{"p_limit":${FOLD_BATCH_ROWS}}`,
        `${FOLD_RPC}:{"p_limit":${FOLD_BATCH_ROWS}}`,
        `${RESCORE_RPC}:{"p_limit":${RESCORE_BATCH}}`,
        `${PRUNE_RPC}:{"p_limit":${PRUNE_BATCH_ROWS}}`,
      ]);
      expect(outcome).toMatchObject({ ran: true, transport: 'mixed', edgeFallbacks: 1, folds: 2, rows: FOLD_BATCH_ROWS + 1000, rescored: 2, receiptsPruned: 5, backlogRemaining: 0 });
      expect(logged(log)).toContainEqual({ msg: 'edge_db_failure', path: 'maintenance', kind: 'transient', code: 'ECONNREF' });
      expect(kv.store.size).toBe(0); // one transient answer does not open the circuit
      // The PostgREST calls are measured like the edge ones: function, transport, outcome, the limit as units.
      expect(points.map((p) => p.blobs)).toEqual([
        [FOLD_RPC, 'postgrest', 'ok', '', 'XXX'], [FOLD_RPC, 'postgrest', 'ok', '', 'XXX'], [RESCORE_RPC, 'postgrest', 'ok', '', 'XXX'], [PRUNE_RPC, 'postgrest', 'ok', '', 'XXX'],
      ]);
      expect(points.map((p) => p.doubles?.[1])).toEqual([FOLD_BATCH_ROWS, FOLD_BATCH_ROWS, RESCORE_BATCH, PRUNE_BATCH_ROWS]);
    });

    it('a configuration answer opens the circuit: this tick falls back, the next tick never asks the edge', async () => {
      vi.spyOn(console, 'log').mockImplementation(() => {});
      edgeDatabase({ ok: false, kind: 'config', code: '42883', ms: 1 });
      const { env: edge, kv } = edgeEnv();
      expect(await foldEngagementCounters(edge, database().doFetch as any)).toMatchObject({ ran: true, transport: 'mixed', edgeFallbacks: 1, folds: 2 });
      expect(isEdgeHealthFlag(kv.stored(cacheKeys.edgeDbHealth()))).toBe(true);
      expect(kv.stored(cacheKeys.edgeDbHealth())).toMatchObject({ kind: 'config' });
      edgeDbCall.mockClear();
      expect(await foldEngagementCounters(edge, database().doFetch as any)).toMatchObject({ ran: true, transport: 'postgrest', edgeFallbacks: 0, folds: 2 });
      expect(edgeDbCall).not.toHaveBeenCalled();
    });

    it('an edge payload that is not an object falls back too, and the tick reports upstream when PostgREST fails as well', async () => {
      vi.spyOn(console, 'log').mockImplementation(() => {});
      edgeDatabase({ ok: true, data: 'nope', ms: 1 });
      const { env: edge } = edgeEnv();
      expect(await foldEngagementCounters(edge, database().doFetch as any)).toMatchObject({ ran: true, transport: 'mixed', edgeFallbacks: 1, folds: 2 });
      edgeDatabase({ ok: false, kind: 'transient', code: 'ECONNREF', ms: 1 });
      const failing = vi.fn(async () => { throw new Error('network'); });
      expect(await foldEngagementCounters(edge, failing as any)).toMatchObject({ ran: false, reason: 'upstream', transport: 'mixed', edgeFallbacks: 1 });
    });
  });
});
