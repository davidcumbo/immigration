import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Fan-out on write and its queue consumer. The follower reads are the two SQL functions
 * feed_follower_count / feed_follower_page, answered by a fake PostgREST (as service_role) and by
 * the mocked edge driver module (as himmih_edge) from the SAME follower sets — the driver itself is
 * never touched, and the transport chooser and the circuit (worker/db/transport.ts) are real. The
 * Redis writes are spied, so what is pinned is the shape of the work on either transport: one
 * bounded exact count per source, keyset pages, the celebrity rule, the fallback from one transport
 * to the other — plus fail-open on Redis and retry only when Postgres could not answer. The answer
 * type is taken from the circuit's signature rather than imported: the security gate keeps every
 * import of the driver module to the transport and the four call sites, tests included.
 */
type EdgeAnswer = Parameters<typeof noteEdgeAnswer>[1];

const fanOutToFollowing = vi.fn(async (_env: unknown, followers: readonly string[]) => followers.length);
const pushStory = vi.fn(async (_env: unknown, followers: readonly string[]) => followers.length);
const setPostData = vi.fn(async () => true);
vi.mock('../cache/redisStructures', () => ({
  fanOutToFollowing: (...args: any[]) => fanOutToFollowing(...(args as [unknown, readonly string[]])),
  pushStory: (...args: any[]) => pushStory(...(args as [unknown, readonly string[]])),
  setPostData: (...args: any[]) => setPostData(...(args as [unknown, string, Record<string, string>])),
}));

const edgeDbCall = vi.fn<(env: unknown, fn: string, args: Record<string, unknown>, options?: { units?: number }) => Promise<EdgeAnswer>>();
vi.mock('../db/hyperdrive', () => ({
  edgeDbAvailable: (env: { HYPERDRIVE?: unknown }) => Boolean(env.HYPERDRIVE),
  edgeDbCall: (...args: Parameters<typeof edgeDbCall>) => edgeDbCall(...args),
}));

import { FANOUT_MAX_FOLLOWERS, FANOUT_PAGE_SIZE, FOLLOWER_COUNT_RPC, FOLLOWER_PAGE_RPC, fanOutPublishedPost } from './fanout';
import { FEED_QUEUE_NAME, consumeFeedEventBatch } from './feedConsumer';
import type { FeedEventV1 } from './dbEvents';
import { isEdgeHealthFlag, noteEdgeAnswer, resetEdgeTransportForTests } from '../db/transport';
import { cacheKeys } from '../cache/keys';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const POST = uuid(1);
const AUTHOR = uuid(2);
const BUSINESS = uuid(3);
const ENV = {
  SUPABASE_URL: 'https://db.test',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
  UPSTASH_REDIS_REST_URL: 'https://redis.test',
  UPSTASH_REDIS_REST_TOKEN: 't',
  // Proof suite / unit tests: no inter-page sleep (production uses FANOUT_PAGE_DELAY_MS).
  FEED_FANOUT_PAGE_DELAY_MS: '0',
};
const event = (overrides: Partial<FeedEventV1> = {}): FeedEventV1 => ({
  v: 1, kind: 'feed.post_published', id: uuid(42), post_id: POST, author_id: AUTHOR, business_id: null, published_at: '2026-10-07T11:59:00+00:00', ...overrides,
});

/** An in-memory KV namespace: where the circuit's health flag goes. */
function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => { const raw = store.get(key); return raw === undefined ? null : JSON.parse(raw); }),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
    stored(key: string): unknown { const raw = store.get(key); return raw === undefined ? null : JSON.parse(raw).value; },
  };
}

/** EDGE_DB on for the fan-out path, the binding present, KV for the circuit. */
function edgeEnv(overrides: Record<string, unknown> = {}) {
  const kv = fakeKv();
  return { env: { ...ENV, EDGE_DB: 'on', EDGE_DB_PATHS: 'fanout', HYPERDRIVE: { bound: true }, CACHE_KV: kv, ...overrides } as any, kv };
}

interface Counts {
  business?: number;
  user?: number;
  /** What the count function answers instead of the truth (follows that arrived since the count). */
  claim?: number;
}

/**
 * The follower tables as the two SQL functions see them: `business` has N page followers, `user`
 * has M person followers, ids ascending. The count is exact and bounded at p_cap; a page is at most
 * p_limit ids after p_after — the same answers whichever transport asks.
 */
function followers(counts: Counts) {
  const of = (source: unknown) => {
    const n = source === 'business' ? counts.business ?? 0 : source === 'user' ? counts.user ?? 0 : 0;
    return Array.from({ length: n }, (_, i) => uuid(10_000 + i));
  };
  return {
    count: (args: Record<string, unknown>) => counts.claim ?? Math.min(of(args.p_source).length, Number(args.p_cap)),
    page: (args: Record<string, unknown>) => of(args.p_source).filter((id) => (args.p_after ? id > String(args.p_after) : true)).slice(0, Number(args.p_limit)),
  };
}

/** PostgREST: POST /rest/v1/rpc/<fn> as service_role. `failures` makes a function answer 5xx. */
function fakePostgrest(counts: Counts, failures: { count?: boolean; page?: boolean } = {}) {
  const db = followers(counts);
  const requests: string[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    const fn = url.pathname.split('/rpc/')[1];
    const args = JSON.parse(String(init?.body)) as Record<string, unknown>;
    requests.push(`${init?.method} ${fn} ${JSON.stringify(args)}`);
    if (fn === FOLLOWER_COUNT_RPC) return failures.count ? new Response('down', { status: 500 }) : Response.json(db.count(args));
    if (fn === FOLLOWER_PAGE_RPC) return failures.page ? new Response('down', { status: 503 }) : Response.json(db.page(args));
    return new Response('unknown', { status: 404 });
  });
  return { requests, fetchMock: fetchMock as unknown as typeof fetch, calls: fetchMock };
}

/** The edge: the same two functions through the mocked driver module, as himmih_edge. */
function fakeEdge(counts: Counts, failures: { count?: EdgeAnswer; page?: EdgeAnswer } = {}) {
  const db = followers(counts);
  const calls: string[] = [];
  edgeDbCall.mockImplementation(async (_env, fn, args, options) => {
    calls.push(`${fn} ${JSON.stringify(args)} units=${options?.units}`);
    if (fn === FOLLOWER_COUNT_RPC) return failures.count ?? { ok: true, data: db.count(args), ms: 1 };
    if (fn === FOLLOWER_PAGE_RPC) return failures.page ?? { ok: true, data: db.page(args), ms: 1 };
    return { ok: false, kind: 'config', code: 'NOFN', ms: 0 };
  });
  return { calls };
}

/** The exact calls the module makes, as both fakes record them. */
const count = (source: 'business' | 'user', id: string) => `${FOLLOWER_COUNT_RPC} ${JSON.stringify({ p_source: source, p_id: id, p_cap: FANOUT_MAX_FOLLOWERS + 1 })}`;
const page = (source: 'business' | 'user', id: string, after: string | null) => `${FOLLOWER_PAGE_RPC} ${JSON.stringify({ p_source: source, p_id: id, p_after: after, p_limit: FANOUT_PAGE_SIZE })}`;
const TRANSIENT: EdgeAnswer = { ok: false, kind: 'transient', code: 'ECONNREF', ms: 2 };
const CONFIG: EdgeAnswer = { ok: false, kind: 'config', code: '42501', ms: 2 };

let log: ReturnType<typeof vi.spyOn>;
const logged = () => log.mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>);

beforeEach(() => {
  fanOutToFollowing.mockClear();
  pushStory.mockClear();
  setPostData.mockClear();
  resetEdgeTransportForTests();
  edgeDbCall.mockReset();
  // A PostgREST-path test that reaches the edge is a bug in the chooser, and must fail loudly.
  edgeDbCall.mockImplementation(async () => { throw new Error('edgeDbCall reached on a PostgREST path'); });
  log = vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.restoreAllMocks());

describe('fanOutPublishedPost over PostgREST', () => {
  it('fans a story into followers’ story trays (24h), not the home ZSET', async () => {
    const { fetchMock } = fakePostgrest({ user: 12 });
    const result = await fanOutPublishedPost(ENV, event({ kind: 'feed.story_published' }), fetchMock);
    expect(result).toEqual({ status: 'done', followers: 12, lists: 12 });
    expect(pushStory).toHaveBeenCalled();
    expect(fanOutToFollowing).not.toHaveBeenCalled();
    expect(setPostData).toHaveBeenCalledWith(ENV, POST, expect.objectContaining({ type: 'story' }));
  });

  it('writes the post into every follower’s list: one bounded exact count per source, then keyset pages of 1 000', async () => {
    const { requests, fetchMock, calls } = fakePostgrest({ business: 1_500, user: 10 });
    const result = await fanOutPublishedPost(ENV, event({ business_id: BUSINESS }), fetchMock);
    expect(result).toEqual({ status: 'done', followers: 1_510, lists: 1_510 });
    expect(requests).toEqual([
      `POST ${count('business', BUSINESS)}`,
      `POST ${count('user', AUTHOR)}`,
      `POST ${page('business', BUSINESS, null)}`,
      `POST ${page('business', BUSINESS, uuid(10_000 + 999))}`, // keyset: after the page's last id, never OFFSET
      `POST ${page('user', AUTHOR, null)}`,
    ]);
    expect(JSON.stringify(requests)).not.toContain('offset');
    const [url, init] = calls.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`https://db.test/rest/v1/rpc/${FOLLOWER_COUNT_RPC}`);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({ Authorization: 'Bearer service', apikey: 'service', 'Content-Type': 'application/json' });
    expect(fanOutToFollowing.mock.calls.map((call) => call[1].length)).toEqual([1_000, 500, 10]);
    expect(edgeDbCall).not.toHaveBeenCalled();
  });

  it('the celebrity rule: past the ceiling nothing is written; at/under ceiling fan-out runs in pages of 1 000', async () => {
    for (const user of [FANOUT_MAX_FOLLOWERS + 1, 50_000]) {
      fanOutToFollowing.mockClear();
      const { requests, fetchMock } = fakePostgrest({ user });
      expect(await fanOutPublishedPost(ENV, event(), fetchMock)).toEqual({ status: 'skipped', reason: 'celebrity' });
      expect(requests).toEqual([`POST ${count('user', AUTHOR)}`]);
      expect(fanOutToFollowing).not.toHaveBeenCalled();
    }
    // 20k creator: batched pages of 1 000 (not one giant loop) — proof of celebrity-scale write path.
    fanOutToFollowing.mockClear();
    const celeb = fakePostgrest({ user: 20_000 });
    const celebResult = await fanOutPublishedPost(ENV, event(), celeb.fetchMock);
    expect(celebResult).toEqual({ status: 'done', followers: 20_000, lists: 20_000 });
    expect(fanOutToFollowing.mock.calls.map((call) => call[1].length)).toEqual(Array.from({ length: 20 }, () => 1_000));
    expect(logged().filter((row) => row.msg === 'fanout_batch')).toHaveLength(20);
    expect(logged().some((row) => row.msg === 'fanout_done' && row.batches === 20)).toBe(true);

    // Exactly at the ceiling: fanned out in full — N pages, then the empty one that ends the loop.
    fanOutToFollowing.mockClear();
    const { requests, fetchMock } = fakePostgrest({ user: FANOUT_MAX_FOLLOWERS });
    expect(await fanOutPublishedPost(ENV, event(), fetchMock)).toEqual({ status: 'done', followers: FANOUT_MAX_FOLLOWERS, lists: FANOUT_MAX_FOLLOWERS });
    expect(requests.filter((r) => r.includes(FOLLOWER_PAGE_RPC))).toHaveLength(FANOUT_MAX_FOLLOWERS / FANOUT_PAGE_SIZE + 1);
  });

  it('bounds the pages by the ceiling even when follows keep arriving after the count', async () => {
    // The count said 1 and the table keeps answering full pages: the loop still stops after 11 pages.
    const pages = FANOUT_MAX_FOLLOWERS / FANOUT_PAGE_SIZE + 1;
    const { requests, fetchMock } = fakePostgrest({ user: 50_000, claim: 1 });
    expect(await fanOutPublishedPost(ENV, event(), fetchMock)).toEqual({ status: 'done', followers: 1, lists: pages * FANOUT_PAGE_SIZE });
    expect(requests.filter((r) => r.includes(FOLLOWER_PAGE_RPC))).toHaveLength(pages);
    expect(fanOutToFollowing).toHaveBeenCalledTimes(pages);
  });

  it('skips, without touching the database, when Redis is off, the key is missing or there is no author', async () => {
    const { requests, fetchMock } = fakePostgrest({ user: 5 });
    expect(await fanOutPublishedPost({ ...ENV, UPSTASH_REDIS_REST_URL: undefined }, event(), fetchMock)).toEqual({ status: 'skipped', reason: 'redis_off' });
    expect(await fanOutPublishedPost({ ...ENV, REDIS_CACHE_ENABLED: 'false' }, event(), fetchMock)).toEqual({ status: 'skipped', reason: 'redis_off' });
    expect(await fanOutPublishedPost({ ...ENV, SUPABASE_SERVICE_ROLE_KEY: undefined }, event(), fetchMock)).toEqual({ status: 'skipped', reason: 'no_service_role_key' });
    expect(await fanOutPublishedPost(ENV, event({ author_id: null }), fetchMock)).toEqual({ status: 'skipped', reason: 'no_author' });
    // The same with the edge switched on: no transport is even chosen.
    expect(await fanOutPublishedPost(edgeEnv({ SUPABASE_SERVICE_ROLE_KEY: undefined }).env, event(), fetchMock)).toEqual({ status: 'skipped', reason: 'no_service_role_key' });
    expect(requests).toEqual([]);
    expect(edgeDbCall).not.toHaveBeenCalled();
  });

  it('fails (to be retried) when the followers cannot be read', async () => {
    expect(await fanOutPublishedPost(ENV, event(), fakePostgrest({ user: 5 }, { count: true }).fetchMock)).toEqual({ status: 'failed', reason: 'followers_unavailable' });
    expect(await fanOutPublishedPost(ENV, event(), fakePostgrest({ user: 5 }, { page: true }).fetchMock)).toEqual({ status: 'failed', reason: 'followers_unavailable' });
    const timeout = vi.fn(async () => { throw new DOMException('timeout', 'TimeoutError'); });
    expect(await fanOutPublishedPost(ENV, event(), timeout as unknown as typeof fetch)).toEqual({ status: 'failed', reason: 'followers_unavailable' });
    // An answer that is not a count, or not a list of uuids, is as good as no answer.
    const junk = vi.fn(async (input: RequestInfo | URL) => Response.json(String(input).includes(FOLLOWER_COUNT_RPC) ? 3 : ['not-a-uuid', 7]));
    expect(await fanOutPublishedPost(ENV, event(), junk as unknown as typeof fetch)).toEqual({ status: 'done', followers: 3, lists: 0 });
    expect(fanOutToFollowing).not.toHaveBeenCalled();
  });
});

describe('fanOutPublishedPost over the edge', () => {
  it('runs the same two functions with the same arguments, keyset-paged, through the edge module — PostgREST untouched', async () => {
    const { calls } = fakeEdge({ business: 1_500, user: 10 });
    const { requests, fetchMock } = fakePostgrest({ business: 1_500, user: 10 });
    const result = await fanOutPublishedPost(edgeEnv().env, event({ business_id: BUSINESS }), fetchMock);
    expect(result).toEqual({ status: 'done', followers: 1_510, lists: 1_510 });
    expect(requests).toEqual([]);
    // Units: 1 per count, and the followers a page is expected to hold from the count — the metrics' denominator.
    expect(calls).toEqual([
      `${count('business', BUSINESS)} units=1`,
      `${count('user', AUTHOR)} units=1`,
      `${page('business', BUSINESS, null)} units=1000`,
      `${page('business', BUSINESS, uuid(10_000 + 999))} units=500`,
      `${page('user', AUTHOR, null)} units=10`,
    ]);
    expect(fanOutToFollowing.mock.calls.map((call) => call[1].length)).toEqual([1_000, 500, 10]);
  });

  it('the celebrity rule holds on the edge, and an empty page (array_agg of no rows) ends the paging', async () => {
    const celebrity = fakeEdge({ user: FANOUT_MAX_FOLLOWERS + 1 });
    expect(await fanOutPublishedPost(edgeEnv().env, event(), fakePostgrest({}).fetchMock)).toEqual({ status: 'skipped', reason: 'celebrity' });
    expect(celebrity.calls).toEqual([`${count('user', AUTHOR)} units=1`]);
    expect(fanOutToFollowing).not.toHaveBeenCalled();

    const nobody = fakeEdge({ user: 0 });
    expect(await fanOutPublishedPost(edgeEnv().env, event(), fakePostgrest({}).fetchMock)).toEqual({ status: 'done', followers: 0, lists: 0 });
    expect(nobody.calls).toEqual([`${count('user', AUTHOR)} units=1`, `${page('user', AUTHOR, null)} units=1`]);
  });

  it('after an edge failure the rest of the event — the failed call included — runs over PostgREST; a configuration failure opens the circuit for the next event', async () => {
    // A transient failure on the count: one edge attempt, then PostgREST for the whole event.
    const { calls } = fakeEdge({ user: 1_500 }, { count: TRANSIENT });
    const { requests, fetchMock } = fakePostgrest({ user: 1_500 });
    const { env, kv } = edgeEnv();
    expect(await fanOutPublishedPost(env, event(), fetchMock)).toEqual({ status: 'done', followers: 1_500, lists: 1_500 });
    expect(calls).toEqual([`${count('user', AUTHOR)} units=1`]);
    expect(requests).toEqual([`POST ${count('user', AUTHOR)}`, `POST ${page('user', AUTHOR, null)}`, `POST ${page('user', AUTHOR, uuid(10_000 + 999))}`]);
    expect(logged()).toContainEqual({ msg: 'edge_db_failure', path: 'fanout', kind: 'transient', code: 'ECONNREF' });
    expect(JSON.stringify(log.mock.calls)).not.toContain(AUTHOR); // payload-free: never an account or post id
    expect(kv.store.has(cacheKeys.edgeDbHealth())).toBe(false); // one transient answer does not open the circuit

    // A configuration failure on a page: the page is read again over PostgREST, and the circuit opens for every path.
    const second = fakeEdge({ user: 5 }, { page: CONFIG });
    const pg = fakePostgrest({ user: 5 });
    expect(await fanOutPublishedPost(env, event(), pg.fetchMock)).toEqual({ status: 'done', followers: 5, lists: 5 });
    expect(second.calls).toEqual([`${count('user', AUTHOR)} units=1`, `${page('user', AUTHOR, null)} units=5`]);
    expect(pg.requests).toEqual([`POST ${page('user', AUTHOR, null)}`]);
    expect(isEdgeHealthFlag(kv.stored(cacheKeys.edgeDbHealth()))).toBe(true);
    expect(kv.stored(cacheKeys.edgeDbHealth())).toMatchObject({ unhealthy: true, kind: 'config' });

    // The next event never asks the edge.
    const third = fakeEdge({ user: 5 });
    const pg3 = fakePostgrest({ user: 5 });
    expect(await fanOutPublishedPost(env, event({ id: uuid(43) }), pg3.fetchMock)).toEqual({ status: 'done', followers: 5, lists: 5 });
    expect(third.calls).toEqual([]);
    expect(pg3.requests).toEqual([`POST ${count('user', AUTHOR)}`, `POST ${page('user', AUTHOR, null)}`]);
  });

  it('fails (to be retried) only when neither transport can read the followers', async () => {
    fakeEdge({ user: 5 }, { count: TRANSIENT });
    expect(await fanOutPublishedPost(edgeEnv().env, event(), fakePostgrest({ user: 5 }, { count: true }).fetchMock)).toEqual({ status: 'failed', reason: 'followers_unavailable' });
    expect(fanOutToFollowing).not.toHaveBeenCalled();
  });

  it('never asks the edge while the switch is off or shadow, the path is not listed, or the binding is absent', async () => {
    for (const overrides of [{ EDGE_DB: 'off' }, { EDGE_DB: 'shadow' }, { EDGE_DB: 'ON' }, { EDGE_DB_PATHS: 'pools,maintenance,engagement' }, { HYPERDRIVE: undefined }]) {
      const { requests, fetchMock } = fakePostgrest({ user: 5 });
      expect(await fanOutPublishedPost(edgeEnv(overrides).env, event(), fetchMock), JSON.stringify(overrides)).toEqual({ status: 'done', followers: 5, lists: 5 });
      expect(requests).toHaveLength(2);
    }
    expect(edgeDbCall).not.toHaveBeenCalled();
  });
});

describe('consumeFeedEventBatch', () => {
  function message(body: unknown, attempts = 1) {
    return { body, attempts, id: 'm', timestamp: new Date(), ack: vi.fn(), retry: vi.fn() } as unknown as Message<unknown> & { ack: ReturnType<typeof vi.fn>; retry: ReturnType<typeof vi.fn> };
  }
  const batch = (messages: Message<unknown>[]) => ({ queue: FEED_QUEUE_NAME, messages, ackAll: vi.fn(), retryAll: vi.fn() }) as unknown as MessageBatch<unknown>;

  it('acknowledges done and skipped messages, retries failed ones with a jittered delay, acknowledges poison', async () => {
    const done = message(event());
    const skipped = message(event({ author_id: null }));
    const failed = message(event({ id: uuid(43) }), 2);
    const poison = message({ v: 1, kind: 'something.else' });
    const fanOut = vi.fn(async (_env: unknown, e: FeedEventV1) => (
      e.id === uuid(43) ? { status: 'failed' as const, reason: 'followers_unavailable' as const }
        : e.author_id === null ? { status: 'skipped' as const, reason: 'no_author' as const }
          : { status: 'done' as const, followers: 7, lists: 7 }));
    const summary = await consumeFeedEventBatch(batch([done, skipped, failed, poison]), ENV, { fanOut, random: () => 0.5 });
    expect(summary).toEqual({ received: 4, poison: 1, done: 1, skipped: 1, retried: 1, lists: 7 });
    expect(done.ack).toHaveBeenCalled();
    expect(skipped.ack).toHaveBeenCalled();
    expect(poison.ack).toHaveBeenCalled();
    expect(failed.ack).not.toHaveBeenCalled();
    const [{ delaySeconds }] = failed.retry.mock.calls[0] as [{ delaySeconds: number }];
    expect(delaySeconds).toBeGreaterThanOrEqual(5);
    expect(delaySeconds).toBeLessThanOrEqual(600);
    expect(fanOut).toHaveBeenCalledTimes(3); // never for poison
  });
});
