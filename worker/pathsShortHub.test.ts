import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Tests for GET /api/paths/short-hub — the Paths panel of one Short.
 *
 * What must hold: a session is required; the id is validated before anything is read; a
 * per-user rate limit applies and fails closed; a cache hit reads nothing from Postgres; the
 * cache key holds only the Short id; the caller's own token is forwarded (never a service
 * credential); AI Search failing still answers; blocked owners never reach the viewer; owner
 * ids never leave the Worker.
 */

const redis = { get: vi.fn(), set: vi.fn(), del: vi.fn() };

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
import { TTL } from './cache/ttl';

const USER_ID = 'a2f6b4d0-6666-4a11-9999-abcdefabcdef';
const SHORT_ID = 'c0cb992a-6a37-46dc-af2e-2c44d126b2f9';
const BLOCKED_OWNER = 'dddddddd-1111-4a11-9999-abcdefabcdef';
const OTHER_OWNER = 'eeeeeeee-2222-4a11-9999-abcdefabcdef';
const PUBLISHER_OWNER = 'ffffffff-3333-4a11-9999-abcdefabcdef';
const JOB_ID = '11111111-aaaa-4a11-9999-abcdefabcdef';
const GROUP_ID = '22222222-bbbb-4a11-9999-abcdefabcdef';
const encodeTestJwtPart = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const CALLER_TOKEN = `${encodeTestJwtPart({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${encodeTestJwtPart({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;
const MIGRATION = fs.readFileSync(
  path.join(process.cwd(), 'supabase/migrations/20261005340000_paths_short_hub.sql'), 'utf8');

const HUB = {
  found: true,
  v: 1,
  basis: 'video',
  short: { id: SHORT_ID, author: PUBLISHER_OWNER },
  context: { destination: { name: 'França', iso2: 'FR' }, topics: ['jobs'] },
  publisher: { id: '33333333-cccc-4a11-9999-abcdefabcdef', name: 'Advocacia', owner: PUBLISHER_OWNER },
  path: null,
  sections: [
    { key: 'job', items: [
      { t: 'job', id: JOB_ID, title: 'Vaga em Paris', link: `/jobs/${JOB_ID}`, owner: BLOCKED_OWNER, why: 'destination' },
    ] },
    { key: 'community_group', items: [
      { t: 'community_group', id: GROUP_ID, title: 'Angolanos em França', link: `/chat-group/${GROUP_ID}`, owner: OTHER_OWNER, why: 'destination' },
    ] },
  ],
};

let blockedResponse: string[] = [];
let rateAllowed = true;
let aiSearch: { search: ReturnType<typeof vi.fn> } | undefined;

function rateLimiter() {
  return {
    idFromName: (name: string) => name,
    get: () => ({
      fetch: async (input: string, init: RequestInit) => {
        if (input.endsWith('/shared-read-rpc')) {
          // Forward exactly as the coordinator does, so the test sees the upstream call.
          const body = JSON.parse(String(init.body));
          return fetch(`https://db.test/rest/v1/rpc/${body.functionName}`, {
            method: 'POST',
            headers: init.headers,
            body: JSON.stringify(body.body),
          });
        }
        return new Response(JSON.stringify({ allowed: rateAllowed }), { status: 200 });
      },
    }),
  };
}

function env(extra: Record<string, unknown> = {}): any {
  return {
    SUPABASE_URL: 'https://db.test',
    SUPABASE_ANON_KEY: 'anon-key-not-a-real-secret',
    SIGNING_SECRET: 'test-secret-123',
    RATE_LIMITER: rateLimiter(),
    AI_SEARCH: aiSearch,
    ...extra,
  };
}

const CACHED = {
  UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'test-token-not-a-real-secret',
};

/** Work handed to ctx.waitUntil (background refreshes, the cache write after a miss). */
let background: Promise<unknown>[] = [];
const ctx: any = { waitUntil: (work: Promise<unknown>) => { background.push(work); } };
const settleBackground = async () => { await Promise.all(background); background = []; };
/** A cached hub as the route stores it: the value and when it stops being fresh. */
const envelope = (value: unknown, freshForMs: number) => ({ v: value, f: Date.now() + freshForMs });

function stubUpstream(context: Record<string, unknown> = { found: true, basis: 'video', query: 'Realidades sobre a França' }) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    if (url.includes('/rest/v1/rpc/get_cached_short_context')) return new Response(JSON.stringify(context), { status: 200 });
    if (url.includes('/rest/v1/rpc/get_cached_short_hub')) return new Response(JSON.stringify(HUB), { status: 200 });
    if (url.includes('/rest/v1/rpc/rec_blocked_among')) return new Response(JSON.stringify(blockedResponse), { status: 200 });
    return new Response('[]', { status: 200 });
  }));
  return calls;
}

const rpcCalls = (calls: { url: string }[], name: string) => calls.filter((c) => c.url.includes(`/rest/v1/rpc/${name}`));

function get(id: string | null, e: any = env(), init: RequestInit = {}) {
  const url = id === null
    ? 'https://immitrip.com/api/paths/short-hub'
    : `https://immitrip.com/api/paths/short-hub?id=${encodeURIComponent(id)}`;
  return worker.fetch(new Request(url, init), e, ctx);
}

function authed(init: RequestInit = {}): RequestInit {
  return { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${CALLER_TOKEN}` } };
}

beforeEach(() => {
  redis.get.mockReset();
  redis.set.mockReset();
  redis.del.mockReset();
  redis.get.mockResolvedValue(null);
  redis.set.mockResolvedValue('OK');
  redis.del.mockResolvedValue(1);
  resetCircuitBreaker();
  resetRedisClient();
  blockedResponse = [];
  rateAllowed = true;
  background = [];
  aiSearch = { search: vi.fn(async () => ({ chunks: [
    { score: 0.9, item: { key: `search/v1/job/${JOB_ID}.md` } },
    { score: 0.8, item: { key: `search/v1/short/${SHORT_ID}.md` } },       // the Short itself: dropped
    { score: 0.7, item: { key: 'search/v1/profile/44444444-dddd-4a11-9999-abcdefabcdef.md' } }, // not a hub type
    { score: 0.6, item: { key: 'elsewhere/evil.md' } },                     // not ours: dropped
  ] })) };
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.spyOn(console, 'error').mockImplementation(() => {});
});

afterEach(() => vi.unstubAllGlobals());

describe('GET /api/paths/short-hub — authorization and input', () => {
  it('refuses a caller with no session, before reading anything', async () => {
    const calls = stubUpstream();
    expect((await get(SHORT_ID)).status).toBe(401);
    expect(calls.filter((c) => c.url.includes('/rest/v1/'))).toHaveLength(0);
  });

  it('answers 400 for a missing or malformed id, before reading anything', async () => {
    const calls = stubUpstream();
    expect((await get(null, env(), authed())).status).toBe(400);
    expect((await get("x' or 1=1--", env(), authed())).status).toBe(400);
    expect((await get(`${SHORT_ID}/../`, env(), authed())).status).toBe(400);
    expect(calls.filter((c) => c.url.includes('/rest/v1/rpc/'))).toHaveLength(0);
  });

  it('answers 405 on a wrong method', async () => {
    expect((await get(SHORT_ID, env(), { method: 'POST' })).status).toBe(405);
  });

  it('is rate limited per user, and refuses when the limiter says no', async () => {
    const calls = stubUpstream();
    rateAllowed = false;
    const response = await get(SHORT_ID, env(), authed());
    expect(response.status).toBe(429);
    expect(rpcCalls(calls, 'get_cached_short_hub')).toHaveLength(0);
  });

  it('fails closed when the rate limiter is unavailable', async () => {
    stubUpstream();
    const response = await get(SHORT_ID, env({ RATE_LIMITER: { idFromName: () => 'x', get: () => ({ fetch: async () => { throw new Error('down'); } }) } }), authed());
    expect(response.status).toBe(429);
  });

  it('is marked private, never publicly cacheable', async () => {
    stubUpstream();
    const response = await get(SHORT_ID, env(), authed());
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toContain('private');
    expect(response.headers.get('Vary')).toBe('Authorization');
  });
});

describe('GET /api/paths/short-hub — what reaches Postgres', () => {
  it('reads with the caller\'s own token, never a service-role credential', async () => {
    const calls = stubUpstream();
    await get(SHORT_ID, env(), authed());
    const reads = [...rpcCalls(calls, 'get_cached_short_context'), ...rpcCalls(calls, 'get_cached_short_hub')];
    expect(reads).toHaveLength(2);
    for (const call of reads) {
      const headers = call.init.headers as Record<string, string>;
      expect(headers.Authorization).toBe(`Bearer ${CALLER_TOKEN}`);
      expect(JSON.stringify(headers)).not.toContain('service_role');
    }
  });

  it('accepts no caller input beyond the id: extra parameters never reach the RPC', async () => {
    const calls = stubUpstream();
    await worker.fetch(new Request(
      `https://immitrip.com/api/paths/short-hub?id=${SHORT_ID}&p_semantic=INJECTED&country=XX`, authed()), env(), ctx);
    const hub = rpcCalls(calls, 'get_cached_short_hub')[0];
    expect(String(hub.init.body)).not.toContain('INJECTED');
    expect(String(hub.init.body)).not.toContain('XX');
  });

  it('passes only validated semantic refs of hub types, never the Short itself', async () => {
    const calls = stubUpstream();
    await get(SHORT_ID, env(), authed());
    const body = JSON.parse(String(rpcCalls(calls, 'get_cached_short_hub')[0].init.body));
    expect(body.p_short_id).toBe(SHORT_ID);
    expect(body.p_semantic).toEqual([{ t: 'job', id: JOB_ID, s: 7.2 }]);
  });

  it('still answers when AI Search fails', async () => {
    aiSearch = { search: vi.fn(async () => { throw new Error('boom'); }) };
    const calls = stubUpstream();
    const response = await get(SHORT_ID, env(), authed());
    expect(response.status).toBe(200);
    expect(JSON.parse(String(rpcCalls(calls, 'get_cached_short_hub')[0].init.body)).p_semantic).toEqual([]);
  });

  it('never calls AI Search for a Short that is not public', async () => {
    const calls = stubUpstream({ found: false });
    const response = await get(SHORT_ID, env(), authed());
    expect(await response.json()).toEqual({ found: false });
    expect(aiSearch!.search).not.toHaveBeenCalled();
    expect(rpcCalls(calls, 'get_cached_short_hub')).toHaveLength(0);
  });

  it('answers 503, not 500, when the database is unavailable', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
      return new Response('{}', { status: 500 });
    }));
    expect((await get(SHORT_ID, env(), authed())).status).toBe(503);
  });
});

describe('GET /api/paths/short-hub — caching', () => {
  it('serves a hit without touching Postgres or AI Search (only the block check runs)', async () => {
    redis.get.mockImplementation(async (key: string) => (key === cacheKeys.shortHub(SHORT_ID) ? envelope(HUB, 60_000) : null));
    const calls = stubUpstream();
    const response = await get(SHORT_ID, env(CACHED), authed());
    expect(response.status).toBe(200);
    expect(rpcCalls(calls, 'get_cached_short_context')).toHaveLength(0);
    expect(rpcCalls(calls, 'get_cached_short_hub')).toHaveLength(0);
    expect(aiSearch!.search).not.toHaveBeenCalled();
    expect(rpcCalls(calls, 'rec_blocked_among')).toHaveLength(1);
    expect(background).toHaveLength(0);
  });

  it('serves a hub past its day at once and rebuilds it after the response (only the first open ever waits)', async () => {
    redis.get.mockImplementation(async (key: string) => (key === cacheKeys.shortHub(SHORT_ID) ? envelope(HUB, -1000) : null));
    const calls = stubUpstream();
    const response = await get(SHORT_ID, env(CACHED), authed());
    expect(response.status).toBe(200);
    expect((await response.json()).found).toBe(true);
    // Nothing was built before answering…
    expect(rpcCalls(calls, 'get_cached_short_hub')).toHaveLength(0);
    // …the rebuild runs in the background and stores a fresh day, kept for the stale window too.
    expect(background).toHaveLength(1);
    await settleBackground();
    expect(rpcCalls(calls, 'get_cached_short_hub')).toHaveLength(1);
    const write = redis.set.mock.calls.find((call) => call[0] === cacheKeys.shortHub(SHORT_ID))!;
    expect((write[1] as { f: number }).f).toBeGreaterThan(Date.now() + (TTL.SHORT_HUB - 60) * 1000);
    expect((write[2] as { ex: number }).ex).toBeGreaterThan(TTL.SHORT_HUB);
  });

  it('never serves a stale "not public" answer: a Short published since is seen on the next open', async () => {
    redis.get.mockImplementation(async (key: string) => (key === cacheKeys.shortHub(SHORT_ID) ? envelope({ found: false }, -1000) : null));
    const calls = stubUpstream();
    const response = await get(SHORT_ID, env(CACHED), authed());
    expect((await response.json()).found).toBe(true);
    expect(rpcCalls(calls, 'get_cached_short_hub')).toHaveLength(1);
  });

  it('asks both rate-limit windows at once, not one after the other', async () => {
    stubUpstream();
    let inFlight = 0;
    let peak = 0;
    const limiter = {
      idFromName: (name: string) => name,
      get: () => ({
        fetch: async (input: string, init: RequestInit) => {
          if (input.endsWith('/shared-read-rpc')) return rateLimiter().get().fetch(input, init);
          inFlight += 1;
          peak = Math.max(peak, inFlight);
          await new Promise((resolve) => setTimeout(resolve, 5));
          inFlight -= 1;
          return new Response(JSON.stringify({ allowed: true }), { status: 200 });
        },
      }),
    };
    expect((await get(SHORT_ID, env({ RATE_LIMITER: limiter }), authed())).status).toBe(200);
    expect(peak).toBe(2);
  });

  it('builds without AI Search when it is switched off, as production now runs (SEARCH_AI_ENABLED)', async () => {
    const calls = stubUpstream();
    expect((await get(SHORT_ID, env({ SEARCH_AI_ENABLED: 'false' }), authed())).status).toBe(200);
    expect(aiSearch!.search).not.toHaveBeenCalled();
    expect(JSON.parse(String(rpcCalls(calls, 'get_cached_short_hub')[0].init.body)).p_semantic).toEqual([]);
    expect(fs.readFileSync(path.join(process.cwd(), 'wrangler.worker.jsonc'), 'utf8')).toContain('"SEARCH_AI_ENABLED": "false"');
  });

  it('keys by the Short only — no user, no token — and writes both layers on a miss', async () => {
    stubUpstream();
    await get(SHORT_ID, env(CACHED), authed());
    await settleBackground();
    const keys = redis.set.mock.calls.map((call) => String(call[0])).filter((k) => !k.endsWith(':lock'));
    expect(keys).toContain(cacheKeys.shortHub(SHORT_ID));
    expect(keys).toContain(cacheKeys.shortHubContext(SHORT_ID));
    for (const key of keys) {
      expect(key).not.toContain(USER_ID);
      expect(key).not.toContain(CALLER_TOKEN.slice(0, 20));
    }
  });

  it('normalises the id, so case variants cannot mint extra cache entries', async () => {
    const calls = stubUpstream();
    await get(SHORT_ID.toUpperCase(), env(), authed());
    expect(JSON.parse(String(rpcCalls(calls, 'get_cached_short_hub')[0].init.body)).p_short_id).toBe(SHORT_ID);
  });
});

describe('GET /api/paths/short-hub — per-viewer blocking and privacy', () => {
  it('removes items whose owner the viewer blocked (or who blocked the viewer)', async () => {
    blockedResponse = [BLOCKED_OWNER];
    stubUpstream();
    const body = await (await get(SHORT_ID, env(), authed())).json() as any;
    const ids = body.sections.flatMap((s: any) => s.items.map((i: any) => i.id));
    expect(ids).not.toContain(JOB_ID);
    expect(ids).toContain(GROUP_ID);
    // An emptied section disappears instead of rendering an empty heading.
    expect(body.sections.map((s: any) => s.key)).toEqual(['community_group']);
  });

  it('hides the publisher card when its owner is blocked', async () => {
    blockedResponse = [PUBLISHER_OWNER];
    stubUpstream();
    const body = await (await get(SHORT_ID, env(), authed())).json() as any;
    expect(body.publisher).toBeNull();
  });

  it('never sends owner ids or the author id to the browser', async () => {
    stubUpstream();
    const text = await (await get(SHORT_ID, env(), authed())).text();
    for (const id of [BLOCKED_OWNER, OTHER_OWNER, PUBLISHER_OWNER]) expect(text).not.toContain(id);
    expect(text).not.toContain('"owner"');
  });

  it.each([
    ['an error from the check', () => new Response('{}', { status: 500 })],
    ['an answer that is not a list of ids', () => new Response(JSON.stringify({ blocked: [] }), { status: 200 })],
    ['a network failure', () => { throw new TypeError('fetch failed'); }],
  ])('%s answers 503 and never the unfiltered panel', async (_label, answer) => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/v1/user')) return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
      if (url.includes('/rest/v1/rpc/get_cached_short_context')) return new Response(JSON.stringify({ found: true, basis: 'video', query: 'q' }), { status: 200 });
      if (url.includes('/rest/v1/rpc/get_cached_short_hub')) return new Response(JSON.stringify(HUB), { status: 200 });
      if (url.includes('/rest/v1/rpc/rec_blocked_among')) return answer();
      return new Response('[]', { status: 200 });
    }));
    const response = await get(SHORT_ID, env(), authed());
    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain(JOB_ID);
  });

  it('sends every owner (items + publisher) to the block check in one call', async () => {
    const calls = stubUpstream();
    await get(SHORT_ID, env(), authed());
    const check = rpcCalls(calls, 'rec_blocked_among');
    expect(check).toHaveLength(1);
    // Replica-safe GET: p_ids arrives as a Postgres array literal in the query string.
    const raw = new URL(check[0].url).searchParams.get('p_ids') ?? '';
    const ids = raw.startsWith('{') && raw.endsWith('}')
      ? raw.slice(1, -1).split(',').filter(Boolean)
      : (JSON.parse(String(check[0].init.body)).p_ids as string[]);
    expect(new Set(ids)).toEqual(new Set([BLOCKED_OWNER, OTHER_OWNER, PUBLISHER_OWNER]));
  });
});

describe('the SQL behind the route', () => {
  it('answers only for public Shorts and requires a session', () => {
    for (const fn of ['get_cached_short_context', 'get_cached_short_hub']) {
      const body = MIGRATION.slice(MIGRATION.indexOf(`FUNCTION public.${fn}(`));
      expect(body).toMatch(/RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501'/);
      expect(body).toMatch(/v_short\.visibility <> 'public'/);
      expect(body).toMatch(/v_short\.moderation_status <> 'approved'/);
    }
  });

  it('serves only public, non-deleted documents of the search projection', () => {
    const hub = MIGRATION.slice(MIGRATION.indexOf('FUNCTION public.get_cached_short_hub('));
    const hydrated = hub.slice(hub.indexOf('hydrated AS ('), hub.indexOf('judged AS ('));
    expect(hydrated).toMatch(/d\.deleted_at IS NULL/);
    expect(hydrated).toMatch(/d\.visibility = 'public'/);
  });

  it('grants nothing to anon and keeps the new table closed', () => {
    expect(MIGRATION).toMatch(/REVOKE ALL ON FUNCTION public\.get_cached_short_hub\(uuid, jsonb\) FROM PUBLIC, anon/);
    expect(MIGRATION).toMatch(/REVOKE ALL ON FUNCTION public\.get_cached_short_context\(uuid\) FROM PUBLIC, anon/);
    expect(MIGRATION).toMatch(/ALTER TABLE public\.path_country_codes ENABLE ROW LEVEL SECURITY/);
    expect(MIGRATION).toMatch(/REVOKE ALL ON public\.path_country_codes FROM PUBLIC, anon, authenticated/);
  });

  it('bounds the semantic input it accepts', () => {
    const hub = MIGRATION.slice(MIGRATION.indexOf('FUNCTION public.get_cached_short_hub('));
    expect(hub).toMatch(/WHERE ord <= 40/);
  });
});
