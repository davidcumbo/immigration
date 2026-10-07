import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Fan-out on write and its queue consumer. The follower tables are a fake PostgREST that
 * understands exactly the keyset paging the module sends; the Redis writes are spied, so what
 * is pinned is the shape of the work — bounded pages, the celebrity rule, fail-open on Redis,
 * retry only when Postgres could not answer.
 */

const fanOutToFollowing = vi.fn(async (_env: unknown, followers: readonly string[]) => followers.length);
vi.mock('../cache/redisStructures', () => ({ fanOutToFollowing: (...args: any[]) => fanOutToFollowing(...(args as [unknown, readonly string[]])) }));

import { FANOUT_MAX_FOLLOWERS, FANOUT_PAGE_SIZE, fanOutPublishedPost } from './fanout';
import { FEED_QUEUE_NAME, consumeFeedEventBatch } from './feedConsumer';
import type { FeedEventV1 } from './dbEvents';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const POST = uuid(1);
const AUTHOR = uuid(2);
const BUSINESS = uuid(3);
const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_SERVICE_ROLE_KEY: 'service', UPSTASH_REDIS_REST_URL: 'https://redis.test', UPSTASH_REDIS_REST_TOKEN: 't' };
const event = (overrides: Partial<FeedEventV1> = {}): FeedEventV1 => ({
  v: 1, kind: 'feed.post_published', id: uuid(42), post_id: POST, author_id: AUTHOR, business_id: null, published_at: '2026-10-07T11:59:00+00:00', ...overrides,
});

/** Followers: `business` has N page followers, `user` has M person followers, ids ascending. */
function fakePostgrest(counts: { business?: number; user?: number }, failures: { count?: boolean; page?: boolean } = {}) {
  const requests: string[] = [];
  const followersOf = (table: string) => {
    const n = table === 'business_followers' ? counts.business ?? 0 : counts.user ?? 0;
    return Array.from({ length: n }, (_, i) => uuid(10_000 + i));
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    requests.push(`${init?.method ?? 'GET'} ${url.pathname}${url.search}`);
    const table = url.pathname.split('/').pop()!;
    const select = url.searchParams.get('select')!;
    const all = followersOf(table);
    if (init?.method === 'HEAD') {
      if (failures.count) return new Response(null, { status: 500 });
      return new Response(null, { status: 200, headers: { 'Content-Range': `0-0/${all.length}` } });
    }
    if (failures.page) return new Response('down', { status: 503 });
    const after = url.searchParams.getAll(select).find((v) => v.startsWith('gt.'))?.slice(3) ?? null;
    const limit = Number(url.searchParams.get('limit'));
    const page = all.filter((id) => (after ? id > after : true)).slice(0, limit);
    return Response.json(page.map((id) => ({ [select]: id })));
  });
  return { requests, fetchMock };
}

beforeEach(() => { fanOutToFollowing.mockClear(); vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => vi.restoreAllMocks());

describe('fanOutPublishedPost', () => {
  it('writes the post into every follower’s list, paging by keyset in pages of 1 000', async () => {
    const { requests, fetchMock } = fakePostgrest({ business: 1_500, user: 10 });
    const result = await fanOutPublishedPost(ENV, event({ business_id: BUSINESS }), fetchMock as unknown as typeof fetch);
    expect(result).toEqual({ status: 'done', followers: 1_510, lists: 1_510 });
    // Two counts (HEAD), then pages: 1 000 + 500 for the page, 10 for the person.
    expect(requests.filter((r) => r.startsWith('HEAD'))).toHaveLength(2);
    const pages = requests.filter((r) => r.startsWith('GET'));
    expect(pages).toHaveLength(3);
    expect(pages[0]).toContain('business_followers?select=user_id&business_id=eq.' + BUSINESS);
    expect(pages[0]).toContain(`limit=${FANOUT_PAGE_SIZE}`);
    expect(pages[0]).not.toContain('offset');
    expect(pages[1]).toContain(`user_id=gt.${uuid(10_000 + 999)}`); // keyset, never OFFSET
    expect(pages[2]).toContain('user_follows?select=follower_id&followed_id=eq.' + AUTHOR);
    expect(fanOutToFollowing).toHaveBeenCalledTimes(3);
    expect(fanOutToFollowing.mock.calls[0][1]).toHaveLength(1_000);
    expect(fanOutToFollowing.mock.calls[1][1]).toHaveLength(500);
  });

  it('the celebrity rule: past the follower ceiling nothing is written and no page is read', async () => {
    const { requests, fetchMock } = fakePostgrest({ user: FANOUT_MAX_FOLLOWERS + 1 });
    const result = await fanOutPublishedPost(ENV, event(), fetchMock as unknown as typeof fetch);
    expect(result).toEqual({ status: 'skipped', reason: 'celebrity' });
    expect(requests.every((r) => r.startsWith('HEAD'))).toBe(true);
    expect(fanOutToFollowing).not.toHaveBeenCalled();
  });

  it('skips, without touching the database, when Redis is off, the key is missing or there is no author', async () => {
    const { requests, fetchMock } = fakePostgrest({ user: 5 });
    expect(await fanOutPublishedPost({ ...ENV, UPSTASH_REDIS_REST_URL: undefined }, event(), fetchMock as unknown as typeof fetch)).toEqual({ status: 'skipped', reason: 'redis_off' });
    expect(await fanOutPublishedPost({ ...ENV, REDIS_CACHE_ENABLED: 'false' }, event(), fetchMock as unknown as typeof fetch)).toEqual({ status: 'skipped', reason: 'redis_off' });
    expect(await fanOutPublishedPost({ ...ENV, SUPABASE_SERVICE_ROLE_KEY: undefined }, event(), fetchMock as unknown as typeof fetch)).toEqual({ status: 'skipped', reason: 'no_service_role_key' });
    expect(await fanOutPublishedPost(ENV, event({ author_id: null }), fetchMock as unknown as typeof fetch)).toEqual({ status: 'skipped', reason: 'no_author' });
    expect(requests).toEqual([]);
  });

  it('fails (to be retried) when the followers cannot be read', async () => {
    expect(await fanOutPublishedPost(ENV, event(), fakePostgrest({ user: 5 }, { count: true }).fetchMock as unknown as typeof fetch)).toEqual({ status: 'failed', reason: 'followers_unavailable' });
    expect(await fanOutPublishedPost(ENV, event(), fakePostgrest({ user: 5 }, { page: true }).fetchMock as unknown as typeof fetch)).toEqual({ status: 'failed', reason: 'followers_unavailable' });
    const timeout = vi.fn(async () => { throw new DOMException('timeout', 'TimeoutError'); });
    expect(await fanOutPublishedPost(ENV, event(), timeout as unknown as typeof fetch)).toEqual({ status: 'failed', reason: 'followers_unavailable' });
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
