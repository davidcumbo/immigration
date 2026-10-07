import { describe, expect, it, vi } from 'vitest';
import {
  ENGAGEMENT_LIMITS,
  buildEngagementMessage,
  engagementDataPoints,
  isEngagementMessageV1,
  parseShortEngagementBody,
  type EngagementMessageV1,
} from './shortsEngagement';
import { engagementPipelineServes, handleShortsEngagementIngest, parseEngagementMode, type EngagementDeps } from './api';
import { INGEST_RPC, consumeEngagementBatch, retryDelaySeconds } from './consumer';
import { FOLD_BATCH_ROWS, FOLD_RPC, foldEngagementCounters } from './fold';
import { rolloutBucket } from '../platform/rollout';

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
    const items = Array.from({ length: ENGAGEMENT_LIMITS.maxItems + 1 }, () => ({ shortId: SHORT, events: [{ type: 'impression' }] }));
    expect(parseShortEngagementBody(body(items)).ok).toBe(false);
    const full = Array.from({ length: ENGAGEMENT_LIMITS.maxItems }, () => ({ shortId: SHORT, events: Array.from({ length: 25 }, () => ({ type: 'impression' })) }));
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
  const env = {
    ENGAGEMENT_PIPELINE: 'on',
    ENGAGEMENT_PIPELINE_PERCENT: '100',
    ENGAGEMENT_QUEUE: { send: vi.fn(async (body: unknown) => { sent.push(body); }) },
    ENGAGEMENT_EVENTS: { writeDataPoint: (point: unknown) => { points.push(point); } },
    ENGAGEMENT_RATE_LIMIT: { limit: vi.fn(async () => ({ success: true })) },
    ...overrides,
  };
  return { env: env as any, sent, points };
}

const FLUSH = { id: CLIENT_ID, items: [{ shortId: SHORT, surface: 'for_you', events: [{ type: 'impression' }, { type: 'view', watch_ms: 3000 }] }] };

describe('POST /api/events/shorts', () => {
  it('refuses a caller with no valid session', async () => {
    const { env } = onEnv();
    expect((await handleShortsEngagementIngest(post(FLUSH, null), env, deps())).status).toBe(401);
    expect((await handleShortsEngagementIngest(post(FLUSH), env, deps(null))).status).toBe(401);
  });

  it('answers 404 PIPELINE_OFF while the switch is off, draining, unset, or the queue is unbound', async () => {
    for (const env of [
      onEnv({ ENGAGEMENT_PIPELINE: 'off' }).env,
      onEnv({ ENGAGEMENT_PIPELINE: 'drain' }).env,
      onEnv({ ENGAGEMENT_PIPELINE: undefined }).env,
      onEnv({ ENGAGEMENT_PIPELINE: 'ON-ish' }).env,
      onEnv({ ENGAGEMENT_QUEUE: undefined }).env,
    ]) {
      const response = await handleShortsEngagementIngest(post(FLUSH), env, deps());
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: 'PIPELINE_OFF' });
    }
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

  it('sends the whole delivery in ONE call, as service_role, and acks each applied/duplicate/rate-limited/skipped message', async () => {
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
describe('foldEngagementCounters', () => {
  it('does nothing while the pipeline is off', async () => {
    const doFetch = vi.fn();
    expect(await foldEngagementCounters({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', ENGAGEMENT_PIPELINE: 'off' }, doFetch as any)).toEqual({ ran: false, reason: 'off' });
    expect(doFetch).not.toHaveBeenCalled();
  });

  it('keeps folding while draining, so nothing accepted before a rollback is lost', async () => {
    const doFetch = vi.fn(async () => Response.json({ rows: 3 }));
    const outcome = await foldEngagementCounters({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', ENGAGEMENT_PIPELINE: 'drain' }, doFetch as any);
    expect(outcome).toMatchObject({ ran: true, result: { rows: 3 } });
    const [url, init] = doFetch.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://db.test/rest/v1/rpc/${FOLD_RPC}`);
    expect(JSON.parse(String(init.body))).toEqual({ p_limit: FOLD_BATCH_ROWS });
  });

  it('reports, never throws, when the database is unavailable or the key is missing', async () => {
    expect(await foldEngagementCounters({ SUPABASE_URL: 'https://db.test', ENGAGEMENT_PIPELINE: 'on' })).toEqual({ ran: false, reason: 'no_service_role_key' });
    const failing = vi.fn(async () => { throw new Error('network'); });
    expect(await foldEngagementCounters({ SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'k', ENGAGEMENT_PIPELINE: 'on' }, failing as any)).toEqual({ ran: false, reason: 'upstream' });
  });
});
