import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ENGAGEMENT_LIMITS,
  buildEngagementMessage,
  engagementDataPoints,
  isEngagementMessageV1,
  parseShortEngagementBody,
  type EngagementMessageV1,
} from './shortsEngagement';
import { HEALTH_RECHECK_MS, engagementPipelineServes, handleShortsEngagementIngest, parseEngagementMode, resetEngagementHealthMemo, type EngagementDeps } from './api';
import { INGEST_CHUNK_SIZE, INGEST_RPC, consumeEngagementBatch, isEngagementHealthFlag, retryDelaySeconds } from './consumer';
import { FOLD_BATCH_ROWS, FOLD_RPC, PRUNE_BATCH_ROWS, PRUNE_RPC, RESCORE_BATCH, RESCORE_RPC, foldEngagementCounters } from './fold';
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
});
