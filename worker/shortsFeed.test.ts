import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The viewer's Redis structures: the viral route never touches them, so they fail loudly if called. */
vi.mock('./cache/redisStructures', () => ({
  followingList: () => { throw new Error('redisStructures reached from the Shorts viral route'); },
  seenAmong: () => { throw new Error('redisStructures reached from the Shorts viral route'); },
  markSeen: () => { throw new Error('redisStructures reached from the Shorts viral route'); },
}));

/**
 * The edge driver is mocked, as in worker/feed/aggregator.test.ts: the security gate keeps every
 * import of worker/db/hyperdrive.ts to the transport and its four call sites, tests included. The
 * viral route runs as the caller, so it must never reach the edge at all.
 */
vi.mock('./db/hyperdrive', () => ({
  edgeDbAvailable: (env: { HYPERDRIVE?: unknown }) => Boolean(env.HYPERDRIVE),
  edgeDbCall: async () => { throw new Error('edgeDbCall reached on the request path'); },
}));

import { clearIsolateSharedLeavesForTests } from './feed/leaves';
import { SHORTS_VIRAL_ROUTE, handleShortsViral, shortsEdgeServes } from './shortsFeed';
import { setContentReach } from './trust/reach';
import { resetEdgeTransportForTests } from './db/transport';
import { rolloutBucket } from './platform/rollout';

const USER = 'a2f6b4d0-2222-4a11-9999-abcdefabcdef';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = Date.parse('2026-10-09T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

const LIKED = uuid(701);
const BLOCKED_AUTHOR = uuid(4003);
const EXCLUDED_BY_VECTOR = uuid(4007);

function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => { const raw = store.get(key); return raw ? JSON.parse(raw) : null; }),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
  };
}

const SETTINGS = { recommendations_enabled: true, weights: { home_feed: {}, stories: {} }, limits: {}, surfaces: {}, shorts_enabled: true, shorts_ranking: {} };
/** Shaped like the production pool, which was verified to carry the whole card. */
const POOL = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
  id: n === 1 ? LIKED : uuid(700 + n),
  business_page_id: uuid(3000 + n),
  author_user_id: n === 3 ? BLOCKED_AUTHOR : (n === 7 ? EXCLUDED_BY_VECTOR : uuid(4000 + n)),
  category: null, country_name: null, published_at: hoursAgo(n), created_at: hoursAgo(n),
  quality_score: 0.5 - n * 0.01, ranking_score: 0.5, is_sponsored: false,
  caption: `short ${n}`, page_name: `Page ${n}`, video_path: `shorts/final/${n}/video.mp4`,
  poster_path: 'p', likes_count: n, comments_count: 0, shares_count: 0, saves_count: 0, views_count: n,
}));
const VECTOR = {
  userId: USER, personalized: true, cold: false, topic: {}, country: {},
  followedBusinesses: [], followedUsers: [], joinedGroups: [], suppressedAuthors: [], suppressedCountries: [],
  suppressedTopics: [], suppressedEntities: [], excludedUsers: [EXCLUDED_BY_VECTOR], viewerCountry: null,
  seenPosts: [], seenStories: [], shortCategories: [], shortsHidden: [], likedShorts: [LIKED], savedShorts: [],
  storyAuthorsEngaged: {},
};

function fakeSupabase(overrides: Partial<Record<string, (body: any) => unknown>> = {}) {
  const calls: string[] = [];
  const handlers: Record<string, (body: any) => unknown> = {
    feed_ranker_settings: () => SETTINGS,
    feed_pool_shorts_viral: () => POOL,
    feed_viewer_vector: () => VECTOR,
    rec_blocked_among: () => [BLOCKED_AUTHOR],
    ...overrides,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const match = String(input).match(/\/rest\/v1\/rpc\/([a-z_]+)/);
    if (!match) return new Response('not found', { status: 404 });
    const fn = match[1];
    calls.push(fn);
    const handler = handlers[fn];
    if (!handler) return Response.json({ code: 'PGRST202', message: `no function ${fn}` }, { status: 404 });
    const result = handler(init?.body ? JSON.parse(String(init.body)) : {});
    if (result instanceof Response) return result;
    return Response.json(result);
  });
  return { calls, fetchMock };
}

const makeEnv = (kv = fakeKv(), overrides: Record<string, unknown> = {}) => ({
  SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon',
  CACHE_KV: kv as unknown as KVNamespace,
  SHORTS_EDGE: 'on', SHORTS_EDGE_PERCENT: '100',
  ...overrides,
}) as any;

const deps = (userId: string | null = USER) => ({
  getBearerToken: (request: Request) => request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null,
  getUserId: async () => userId,
  json: (body: unknown, status = 200) => Response.json(body as any, { status }),
});

const get = (query = '', token: string | null = 'jwt') => new Request(
  `https://immitrip.com${SHORTS_VIRAL_ROUTE}${query}`,
  { headers: token ? { Authorization: `Bearer ${token}` } : {} },
);

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  vi.useFakeTimers().setSystemTime(NOW);
  resetEdgeTransportForTests();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('authorization', () => {
  it('401 with no bearer token, and never touches the database', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleShortsViral(get('', null), makeEnv(), deps());
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('401 when the token resolves to nobody', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleShortsViral(get(), makeEnv(), deps(null));
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });
});

describe('the switch', () => {
  it('is off unless it says exactly "on"', () => {
    for (const value of [undefined, '', 'off', 'yes', 'true', 'onn']) {
      expect(shortsEdgeServes(makeEnv(fakeKv(), { SHORTS_EDGE: value }), USER)).toBe(false);
    }
    for (const value of ['on', 'ON', ' on ']) {
      expect(shortsEdgeServes(makeEnv(fakeKv(), { SHORTS_EDGE: value }), USER)).toBe(true);
    }
  });

  it('404 SHORTS_EDGE_OFF while off, with no database call, so the client falls back', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleShortsViral(get(), makeEnv(fakeKv(), { SHORTS_EDGE: 'off' }), deps());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'SHORTS_EDGE_OFF' });
    expect(calls).toEqual([]);
  });

  it('excludes an account outside the rollout share', async () => {
    const bucket = rolloutBucket('shorts_edge', USER);
    expect(shortsEdgeServes(makeEnv(fakeKv(), { SHORTS_EDGE_PERCENT: String(bucket) }), USER)).toBe(false);
    expect(shortsEdgeServes(makeEnv(fakeKv(), { SHORTS_EDGE_PERCENT: String(bucket + 1) }), USER)).toBe(true);
  });
});

describe('the feed it serves', () => {
  it('ranks the shared pool and answers cards, reading the pool ONCE for everyone', async () => {
    const kv = fakeKv();
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);

    const first = await handleShortsViral(get('?limit=5'), makeEnv(kv), deps());
    expect(first.status).toBe(200);
    const items = await first.json() as any[];
    expect(items.length).toBeGreaterThan(0);
    expect(items[0]).toHaveProperty('video_path');
    expect(items[0]).toHaveProperty('page_name');

    // Second request: the shared pool and the settings come from KV, only the per-viewer
    // block check goes to the database again.
    const second = await handleShortsViral(get('?limit=5'), makeEnv(kv), deps());
    expect(second.status).toBe(200);
    const poolReads = calls.filter((c) => c === 'feed_pool_shorts_viral').length;
    expect(poolReads).toBe(1);
  });

  it('takes viewer_liked from the cached vector, never from a shared cache entry', async () => {
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleShortsViral(get('?limit=10'), makeEnv(), deps());
    const items = await res.json() as any[];
    const liked = items.find((i) => i.id === LIKED);
    expect(liked).toBeDefined();
    expect(liked.viewer_liked).toBe(true);
    for (const item of items.filter((i) => i.id !== LIKED)) expect(item.viewer_liked).toBe(false);
  });

  it('drops a Short whose reach was limited, and keeps it for its author', async () => {
    const kv = fakeKv();
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const limitedId = uuid(702);
    await setContentReach(makeEnv(kv), limitedId, 0.1);

    const viewer = await handleShortsViral(get('?limit=10'), makeEnv(kv), deps());
    const viewerIds = (await viewer.json() as Array<{ id: string }>).map((item) => item.id);
    expect(viewerIds).not.toContain(limitedId);

    const authorId = uuid(4002);
    const authorDeps = {
      getBearerToken: () => 'token',
      getUserId: async () => authorId,
      json: (body: unknown, status = 200) => Response.json(body, { status }),
    };
    const author = await handleShortsViral(get('?limit=10'), makeEnv(kv), authorDeps);
    const authorIds = (await author.json() as Array<{ id: string }>).map((item) => item.id);
    expect(authorIds).toContain(limitedId);
  });

  it('drops a blocked author, and an author the vector excludes (blocks AND mutes)', async () => {
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleShortsViral(get('?limit=10'), makeEnv(), deps());
    const authors = (await res.json() as any[]).map((i) => i.author_user_id);
    expect(authors).not.toContain(BLOCKED_AUTHOR);
    expect(authors).not.toContain(EXCLUDED_BY_VECTOR);
  });

  it('honours exclude for session dedup', async () => {
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleShortsViral(get(`?limit=10&exclude=${LIKED}`), makeEnv(), deps());
    const items = await res.json() as any[];
    expect(items.map((i) => i.id)).not.toContain(LIKED);
  });

  it('ignores junk in exclude rather than failing', async () => {
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleShortsViral(get('?limit=10&exclude=not-a-uuid,,%20'), makeEnv(), deps());
    expect(res.status).toBe(200);
  });

  it('clamps limit instead of trusting it', async () => {
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    for (const query of ['?limit=9999', '?limit=0', '?limit=-5', '?limit=abc', '']) {
      const res = await handleShortsViral(get(query), makeEnv(), deps());
      expect(res.status).toBe(200);
      expect((await res.json() as any[]).length).toBeLessThanOrEqual(30);
    }
  });
});

describe('when something is unavailable', () => {
  it('404s rather than 500s when a leaf cannot be read, so the client falls back', async () => {
    clearIsolateSharedLeavesForTests();
    const { fetchMock } = fakeSupabase({
      feed_pool_shorts_viral: () => new Response('boom', { status: 500 }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleShortsViral(get(), makeEnv(), deps());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'SHORTS_EDGE_OFF' });
  });

  /**
   * This test caught a real bug in the first version of the route. `callUserRpc` RESOLVES on a
   * non-2xx rather than throwing, so a 500 from the block check arrived as `{ok: false}` and the
   * code returned an empty "blocked" set — i.e. "nobody is blocked", which would have shown a
   * blocked author's video. Both shapes of failure are covered here so it cannot regress.
   */
  it('never guesses the block state: a non-2xx answer 404s instead of showing everyone', async () => {
    const { fetchMock } = fakeSupabase({
      rec_blocked_among: () => new Response('boom', { status: 500 }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleShortsViral(get('?limit=10'), makeEnv(), deps());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'SHORTS_EDGE_OFF' });
  });

  it('nor when the block check answers something that is not a list (callUserRpc turns bad JSON into {})', async () => {
    const { fetchMock } = fakeSupabase({ rec_blocked_among: () => ({ not: 'a list' }) });
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleShortsViral(get('?limit=10'), makeEnv(), deps());
    expect(res.status).toBe(404);
  });

  it('serves normally when the block check answers an empty list, which is a real answer', async () => {
    const { fetchMock } = fakeSupabase({ rec_blocked_among: () => [] });
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleShortsViral(get('?limit=10'), makeEnv(), deps());
    expect(res.status).toBe(200);
    expect((await res.json() as any[]).length).toBeGreaterThan(0);
  });
});
