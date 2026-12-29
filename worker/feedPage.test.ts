import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Tests for GET /api/feed/page — the Feed's shared content (posts/turismo/events/help),
 * now servable from a shared Redis cache (see worker/cache/feed.ts).
 *
 * The property that matters most here is NOT covered by the homeSidebar precedent: the live
 * RLS on `posts` is NOT identical for every caller (an author sees their
 * own pending post, an admin sees the moderation queue) — see worker/cache/feed.ts's module
 * comment. A cache built on that RLS alone would leak: the FIRST caller to warm a page's cache
 * entry determines what every OTHER caller sees for the rest of the TTL. These tests assert the
 * explicit filters that make the cache safe regardless of who warms it, mirroring the mocking
 * conventions in homeSidebar.test.ts.
 */

const redis = {
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
};

vi.mock('@upstash/redis/cloudflare', () => ({
  Redis: class {
    get = (...args: unknown[]) => redis.get(...args);
    set = (...args: unknown[]) => redis.set(...args);
    del = (...args: unknown[]) => redis.del(...args);
  },
}));

import worker from './index';
import { resetCircuitBreaker, resetRedisClient } from './cache/redis';
import { cacheKeys } from './cache/keys';

const USER_ID = 'a2f6b4d0-2222-4a11-9999-abcdefabcdef';
// Shaped like a real access token (3 dot-separated base64url parts, ES256 header) so
// verifyAccessTokenLocally's structural checks pass and it falls through to "unknown"
// (unresolvable kid) rather than short-circuiting to "invalid" — getUserId then resolves
// identity via the stubbed /auth/v1/user fetch below, same as before local verification existed.
const encodeTestJwtPart = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const CALLER_TOKEN = `${encodeTestJwtPart({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${encodeTestJwtPart({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;

const POSTS = [{ id: 'p-1', title: 'Olá', content: 'texto', created_at: '2026-08-30T00:00:00Z', author_id: USER_ID }];
const EVENTS = [{ id: 'e-1', title: 'Evento', created_at: '2026-08-30T00:00:00Z' }];
const HELP = [{ id: 'h-1', title: 'Ajuda', created_at: '2026-08-30T00:00:00Z' }];
const MIGRATION = fs.readFileSync(path.join(process.cwd(), 'supabase/migrations/20260901133000_cached_shared_read_rpcs.sql'), 'utf8');

/** What the per-account limiter answers, and the buckets it was asked about. */
let limiterAllows = true;
let limiterChecks: string[] = [];

/**
 * The RATE_LIMITER binding: the per-account limiter, and the shared-read coordinator, which is
 * forwarded to PostgREST with the caller's headers so the tests below see the upstream call.
 */
function rateLimiter() {
  return {
    idFromName: (name: string) => name,
    get: (name: string) => ({
      fetch: async (input: string, init: RequestInit) => {
        if (input.endsWith('/shared-read-rpc')) {
          const { functionName, body } = JSON.parse(String(init.body)) as { functionName: string; body: unknown };
          return fetch(`https://db.test/rest/v1/rpc/${functionName}`, { method: 'POST', headers: init.headers, body: JSON.stringify(body) });
        }
        limiterChecks.push(name);
        return Response.json({ allowed: limiterAllows });
      },
    }),
  };
}

const NO_CACHE_ENV: any = {
  SUPABASE_URL: 'https://db.test',
  SUPABASE_ANON_KEY: 'anon-key-not-a-real-secret',
  SIGNING_SECRET: 'test-secret-123',
  RATE_LIMITER: rateLimiter(),
};

const CACHED_ENV: any = {
  ...NO_CACHE_ENV,
  UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'test-token-not-a-real-secret',
};

const ctx: any = { waitUntil: vi.fn() };

/**
 * PostgREST RPC args from a Worker fetch: POST JSON body, or GET query (replica-safe reads).
 * Array parameters arrive as Postgres literals (`{a,b}`), not JSON.
 */
function rpcArgs(url: string, init?: RequestInit): Record<string, unknown> {
  if (init?.body != null && String(init.body).length > 0) {
    return JSON.parse(String(init.body)) as Record<string, unknown>;
  }
  const q = url.includes('?') ? new URL(url).searchParams : null;
  if (!q) return {};
  const out: Record<string, unknown> = {};
  for (const [key, raw] of q.entries()) {
    if (raw.startsWith('{') && raw.endsWith('}') && !raw.includes(':')) {
      const inner = raw.slice(1, -1);
      out[key] = inner === '' ? [] : inner.split(',');
      continue;
    }
    if (/^-?\d+$/.test(raw)) { out[key] = Number(raw); continue; }
    out[key] = raw;
  }
  return out;
}

/**
 * What rec_blocked_among answers (the blocked ids among those asked, or the raw Response for a
 * failure), and the posts get_cached_feed_page returns.
 */
function stubUpstream(blockAnswer: string[] | (() => Response) = [], posts: Record<string, unknown>[] = POSTS) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/rest/v1/rpc/rec_blocked_among')) {
      if (typeof blockAnswer === 'function') return blockAnswer();
      const asked = (rpcArgs(url, init).p_ids as string[] | undefined) ?? [];
      return new Response(JSON.stringify(asked.filter((id) => blockAnswer.includes(id))), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    }
    if (url.includes('/rest/v1/rpc/get_cached_feed_page')) {
      return new Response(JSON.stringify({ posts, turismo: [], journeys: [], events: EVENTS, help: HELP }), {
        status: 200, headers: { 'Content-Type': 'application/json' },
      });
    }
    return new Response('not found', { status: 404 });
  }));
  return calls;
}

function get(env: any = NO_CACHE_ENV, init: RequestInit = {}) {
  return worker.fetch(new Request('https://immitrip.com/api/feed/page?page=0', init), env, ctx);
}

function authed(init: RequestInit = {}): RequestInit {
  return { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${CALLER_TOKEN}` } };
}

beforeEach(() => {
  redis.get.mockReset();
  redis.set.mockReset();
  redis.del.mockReset();
  redis.set.mockResolvedValue('OK');
  redis.del.mockResolvedValue(1);
  resetCircuitBreaker();
  resetRedisClient();
  limiterAllows = true;
  limiterChecks = [];
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => vi.unstubAllGlobals());

describe('GET /api/feed/page — authorization', () => {
  it('refuses a caller with no Authorization header at all', async () => {
    stubUpstream();
    const response = await get();
    expect(response.status).toBe(401);
  });

  it('answers 405 rather than 404 on a wrong method', async () => {
    const response = await get(NO_CACHE_ENV, { method: 'POST' });
    expect(response.status).toBe(405);
  });

  it('is marked private, never publicly cacheable', async () => {
    stubUpstream();
    const response = await get(NO_CACHE_ENV, authed());
    expect(response.headers.get('Cache-Control')).toContain('private');
    expect(response.headers.get('Vary')).toBe('Authorization');
  });
});

/**
 * Every cache miss of this route queues on the one shared-read Durable Object, and the cache key
 * is the caller's choice. What one account may make that queue do is bounded here, and a cursor
 * that is not a timestamp never reaches the cache at all.
 */
describe('GET /api/feed/page — one account cannot starve the shared-read queue', () => {
  const page = (query: string, env: any = CACHED_ENV) =>
    worker.fetch(new Request(`https://immitrip.com/api/feed/page?${query}`, authed()), env, ctx);

  it('answers 429 once the account is over its limit, before the cache is read', async () => {
    const calls = stubUpstream();
    limiterAllows = false;
    const response = await page('page=0');
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(redis.get).not.toHaveBeenCalled();
    expect(calls.some((c) => c.url.includes('get_cached_feed_page'))).toBe(false);
  });

  it('checks a per-minute and a per-hour window for the account', async () => {
    stubUpstream();
    redis.get.mockResolvedValue(null);
    expect((await page('page=0')).status).toBe(200);
    expect(limiterChecks.sort()).toEqual([`feed-page-burst:${USER_ID}`, `feed-page:${USER_ID}`]);
  });

  it('fails closed when the limiter is unavailable', async () => {
    stubUpstream();
    const down = { idFromName: (name: string) => name, get: () => ({ fetch: async () => { throw new Error('down'); } }) };
    expect((await page('page=0', { ...CACHED_ENV, RATE_LIMITER: down })).status).toBe(429);
  });

  it.each(['abc', '1', '2026-13-45T00:00:00Z', 'x2026-08-30T12:34:56Z', `2026-08-30T12:34:56Z${'0'.repeat(500)}`])(
    'refuses the cursor %j before the cache is touched', async (cursor) => {
      const calls = stubUpstream();
      const response = await page(`page=1&turismoCursor=${encodeURIComponent(cursor)}`);
      expect(response.status).toBe(400);
      expect(redis.get).not.toHaveBeenCalled();
      expect(limiterChecks).toEqual([]);
      expect(calls.some((c) => c.url.includes('/rest/v1/'))).toBe(false);
    },
  );

  it('accepts the cursor exactly as the database writes created_at', async () => {
    redis.get.mockResolvedValue(null);
    const calls = stubUpstream();
    const cursor = '2026-08-30T12:34:56.123456+00:00';
    const response = await page(`page=1&turismoCursor=${encodeURIComponent(cursor)}`);
    expect(response.status).toBe(200);
    const rpc = calls.find((c) => c.url.includes('get_cached_feed_page'));
    expect(rpcArgs(rpc!.url, rpc!.init)).toEqual({ p_page: 1, p_turismo_cursor: cursor });
  });
});

describe('GET /api/feed/page — the RLS-leak-prevention filters', () => {
  it('forces status=eq.approved on posts regardless of who is asking', async () => {
    const calls = stubUpstream();
    await get(NO_CACHE_ENV, authed());
    expect(MIGRATION).toMatch(/p\.status = 'approved'/);
    expect(calls.filter((c) => c.url.includes('/rest/v1/rpc/get_cached_feed_page'))).toHaveLength(1);
  });

  it('reads with the CALLER\'S OWN token, never a service-role credential', async () => {
    const calls = stubUpstream();
    await get(NO_CACHE_ENV, authed());
    const tableCalls = calls.filter((c) => c.url.includes('/rest/v1/rpc/get_cached_feed_page'));
    expect(tableCalls).toHaveLength(1);
    for (const call of tableCalls) {
      const headers = call.init.headers as Record<string, string>;
      expect(headers.Authorization).toBe(`Bearer ${CALLER_TOKEN}`);
      expect(JSON.stringify(headers)).not.toContain('service_role');
    }
  });
});

describe('GET /api/feed/page — Redis behaviour', () => {
  it('serves a cached feed page without re-querying Postgres for it, but still checks blocks and verifies the session', async () => {
    redis.get.mockResolvedValue({ posts: POSTS, turismo: [], events: EVENTS, help: HELP });
    const calls = stubUpstream();

    const response = await get(CACHED_ENV, authed());

    expect(response.status).toBe(200);
    // stripBlockedFromFeedPage (worker/index.ts) makes a real Postgres call — rec_blocked_among
    // — on EVERY request, including a cache hit, so a blocked author's post/story can never leak
    // through a shared cache entry warmed before the block existed. Page 0 also reads the
    // viewer's own limited stories after the cache. The cached feed payload itself must not be
    // re-fetched, which is the invariant this test actually exists to protect.
    const restCalls = calls.filter((c) => c.url.includes('/rest/v1/'));
    expect(restCalls.some((c) => c.url.includes('rec_blocked_among'))).toBe(true);
    expect(restCalls.some((c) => c.url.includes('get_cached_feed_page'))).toBe(false);
    expect(restCalls.every((c) => c.url.includes('rec_blocked_among') || c.url.includes('profile_stories_page'))).toBe(true);
    expect(calls.some((c) => c.url.includes('/auth/v1/user'))).toBe(true);
  });

  it('keys different pages separately, so page 0 and page 1 never share a cache entry', async () => {
    redis.get.mockResolvedValue(null);
    stubUpstream();

    await worker.fetch(new Request('https://immitrip.com/api/feed/page?page=1', authed()), CACHED_ENV, ctx);

    const written = redis.set.mock.calls.map((call) => call[0]);
    expect(written).toContain(cacheKeys.feedPage(1, null));
    expect(cacheKeys.feedPage(1, null)).not.toBe(cacheKeys.feedPage(0, null));
  });

  it('falls back to Postgres when Redis is down (fail-open)', async () => {
    redis.get.mockRejectedValue(new Error('ECONNREFUSED'));
    redis.set.mockRejectedValue(new Error('ECONNREFUSED'));
    const calls = stubUpstream();

    const response = await get(CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect(calls.filter((c) => c.url.includes('/rest/v1/')).length).toBeGreaterThan(0);
  });
});

describe('GET /api/feed/page — the block check fails closed', () => {
  const OTHER = 'c4f6b4d0-5555-4a11-9999-abcdefabcdef';
  const CACHED = {
    posts: [...POSTS, { id: 'p-2', title: 'Outro', content: 'x', created_at: '2026-08-30T00:00:00Z', author_id: OTHER }],
    turismo: [{ id: 's-1', user_id: OTHER, created_at: '2026-08-30T00:00:00Z' }],
    events: EVENTS, help: HELP,
  };

  it('leaves out a blocked author\'s posts and stories', async () => {
    redis.get.mockResolvedValue(CACHED);
    const calls = stubUpstream([OTHER]);
    const response = await get(CACHED_ENV, authed());
    expect(response.status).toBe(200);
    expect(calls.some((c) => c.url.includes('get_cached_feed_page'))).toBe(false);
    const body = await response.json();
    expect(body.posts.map((p: { id: string }) => p.id)).toEqual(['p-1']);
    expect(body.turismo).toEqual([]);
  });

  it.each([
    ['an error from the check', () => new Response('boom', { status: 500 })],
    ['an answer that is not a list of ids', () => new Response(JSON.stringify([{ id: OTHER }]), { status: 200, headers: { 'Content-Type': 'application/json' } })],
    ['a network failure', () => { throw new TypeError('fetch failed'); }],
  ])('%s answers 503 and never the unfiltered page', async (_label, answer) => {
    redis.get.mockResolvedValue(CACHED);
    const calls = stubUpstream(answer);
    const response = await get(CACHED_ENV, authed());
    expect(calls.some((c) => c.url.includes('get_cached_feed_page'))).toBe(false);
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain('Outro');
  });
});

/**
 * The SQL function and the Worker's validator must agree on the payload's shape.
 *
 * Every test above stubs the RPC with all five lists, so they stayed green while production
 * returned four: 20260914160500 rebuilt get_cached_feed_page from a body older than the one that
 * added `help`, the validator required `help`, and from mid-September to 2026-10-06 every
 * GET /api/feed/page failed (Worker logs, 72 h: 102 × 500, 0 × 200) and every Home open fell back
 * to five direct database reads. These tests read the NEWEST migration that defines the function,
 * and exercise the Worker with production's own broken shape.
 */
describe('GET /api/feed/page — the SQL and the Worker agree on the payload', () => {
  function newestFeedPageMigration(): { file: string; sql: string } {
    const dir = path.join(process.cwd(), 'supabase/migrations');
    const files = fs.readdirSync(dir).filter((name) => name.endsWith('.sql')).sort();
    let newest: { file: string; sql: string } | null = null;
    for (const file of files) {
      const sql = fs.readFileSync(path.join(dir, file), 'utf8');
      if (/create\s+or\s+replace\s+function\s+public\.get_cached_feed_page\s*\(/i.test(sql)) newest = { file, sql };
    }
    if (!newest) throw new Error('no migration defines get_cached_feed_page');
    return newest;
  }

  it('the newest definition returns every list the Worker reads, including help', () => {
    const { file, sql } = newestFeedPageMigration();
    const feedReturn = sql.match(/select jsonb_build_object\([\s\S]*?from feed_posts,\s*turismo,\s*feed_events,\s*feed_help;/i)?.[0];
    expect(feedReturn, `${file} must return get_cached_feed_page json`).toBeTruthy();
    for (const key of ['posts', 'turismo', 'events', 'help']) {
      expect(feedReturn!, `${file} must build '${key}'`).toContain(`'${key}'`);
    }
    expect(feedReturn!).not.toContain(`'journeys'`);
  });

  function stubWithoutHelp(payload: Record<string, unknown>) {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/v1/user')) return Response.json({ id: USER_ID });
      if (url.includes('/rest/v1/rpc/get_cached_feed_page')) return Response.json(payload);
      if (url.includes('/rest/v1/rpc/rec_blocked_among')) return Response.json([]);
      return new Response('not found', { status: 404 });
    }));
  }

  it('serves a page whose RPC answer has no help list — the shape production returned', async () => {
    stubWithoutHelp({ posts: POSTS, turismo: [], events: EVENTS });
    const response = await get(NO_CACHE_ENV, authed());
    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, unknown>;
    expect(body.help).toEqual([]);
    expect(body.posts).toEqual(POSTS);
  });

  it('still refuses an answer that is missing one of the core lists', async () => {
    stubWithoutHelp({ posts: POSTS, turismo: [] });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = await get(NO_CACHE_ENV, authed());
    expect(response.status).not.toBe(200);
  });

  it('strips turismo journeys when the RPC still returns them', async () => {
    stubWithoutHelp({
      posts: POSTS,
      turismo: [],
      journeys: [{ id: 'j-1', title: 'Viagem', created_at: '2026-08-30T00:00:00Z', user_id: USER_ID }],
      events: EVENTS,
    });
    const response = await get(NO_CACHE_ENV, authed());
    expect(response.status).toBe(200);
    const body = await response.json() as Record<string, unknown>;
    expect(body).not.toHaveProperty('journeys');
  });
});

/**
 * A moderation decision is staff data (20261015190000_post_moderation_record.sql). The SQL live
 * before that migration emits `moderation_note` on every post, null or not, and a page cached
 * then still carries it. The Worker strips the staff fields from every post it reads — from the
 * function or from the cache — before serving or storing it (worker/cache/sharedPostRow.ts), so
 * it works whichever lands first and never re-stores a copy with them.
 */
describe('GET /api/feed/page — staff-only fields never travel in the shared entry', () => {
  const NOTE = { moderation_note: 'nota-privada', moderated_by: USER_ID, moderated_at: '2026-10-01T00:00:00Z' };
  const EMPTY_NOTE = { moderation_note: null, moderated_by: null, moderated_at: null };
  const page = (posts: Record<string, unknown>[]) => ({ posts, turismo: [], events: EVENTS, help: HELP });
  const KEY = cacheKeys.feedPage(0, null);
  const pageRpcCalls = (calls: { url: string }[]) => calls.filter((c) => c.url.includes('/rest/v1/rpc/get_cached_feed_page'));

  function fakeKv(seed: Record<string, unknown>) {
    const store = new Map(Object.entries(seed).map(([key, value]) => [key, JSON.stringify({ value, expiresAt: Date.now() + 60_000 })]));
    return {
      store,
      get: vi.fn(async (key: string) => { const raw = store.get(key); return raw ? JSON.parse(raw) : null; }),
      put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
      delete: vi.fn(async (key: string) => { store.delete(key); }),
    };
  }

  it.each([['with a note', NOTE], ['all null', EMPTY_NOTE]])("the old SQL's posts (staff keys %s) are served without them, and cached without them", async (_label, staff) => {
    redis.get.mockResolvedValue(null);
    stubUpstream([], [{ ...POSTS[0], ...staff }]);

    const response = await get(CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect((await response.json() as { posts: unknown[] }).posts).toEqual(POSTS);
    expect(redis.set).toHaveBeenCalledWith(KEY, page(POSTS), expect.anything());
  });

  it('a cached page whose post carries a note is served without it and stored again without it — no database read', async () => {
    redis.get.mockResolvedValue(page([{ ...POSTS[0], ...NOTE }]));
    const calls = stubUpstream();

    const response = await get(CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect((await response.json() as { posts: unknown[] }).posts).toEqual(POSTS);
    expect(pageRpcCalls(calls)).toHaveLength(0);
    expect(redis.set).toHaveBeenCalledWith(KEY, page(POSTS), expect.anything());
  });

  it('on the KV tier, the copy with a note is replaced by the clean one', async () => {
    const kv = fakeKv({ [KEY]: page([{ ...POSTS[0], ...NOTE }]) });
    const calls = stubUpstream();

    const response = await get({ ...NO_CACHE_ENV, CACHE_KV: kv }, authed());

    expect(response.status).toBe(200);
    expect(JSON.stringify(await response.json())).not.toContain('nota-privada');
    expect(pageRpcCalls(calls)).toHaveLength(0);
    expect(JSON.parse(kv.store.get(KEY) ?? '{}').value).toEqual(page(POSTS));
  });

  it('a clean cached page is served as it is and not written again', async () => {
    redis.get.mockResolvedValue(page(POSTS));
    stubUpstream();

    const response = await get(CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect(redis.set.mock.calls.map((call) => call[0])).not.toContain(KEY);
  });
});
