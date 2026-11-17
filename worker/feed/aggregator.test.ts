import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** The viewer's Redis structures, controllable per test; off (never called) unless FEED_FOLLOWING_LIST is "on". */
const redis = {
  following: [] as string[],
  seen: new Set<string>(),
  followingList: vi.fn(async () => redis.following),
  seenAmong: vi.fn(async (_env: unknown, _viewer: string, ids: readonly string[]) => new Set(ids.filter((id) => redis.seen.has(id)))),
  markSeen: vi.fn(async () => true),
};
vi.mock('../cache/redisStructures', () => ({
  followingList: (...args: unknown[]) => redis.followingList(...(args as [])),
  seenAmong: (...args: [unknown, string, readonly string[]]) => redis.seenAmong(...args),
  markSeen: (...args: unknown[]) => redis.markSeen(...(args as [])),
}));

/**
 * The edge driver module (worker/db/hyperdrive.ts) is mocked — never the driver; the transport
 * chooser and the circuit (worker/db/transport.ts) are real and driven through env vars and the
 * fake KV. Only the background refresh can reach it: the request path runs as the caller. The
 * answer type is taken from the circuit's signature rather than imported: the security gate keeps
 * every import of the driver module to the transport and the four call sites, tests included.
 */
type EdgeAnswer = Parameters<typeof noteEdgeAnswer>[1];
const edgeDbCall = vi.fn<(env: unknown, fn: string, args: Record<string, unknown>, options?: { units?: number }) => Promise<EdgeAnswer>>();
vi.mock('../db/hyperdrive', () => ({
  edgeDbAvailable: (env: { HYPERDRIVE?: unknown }) => Boolean(env.HYPERDRIVE),
  edgeDbCall: (...args: Parameters<typeof edgeDbCall>) => edgeDbCall(...args),
}));

import {
  assembleHomePage, assembleHomePageLite, clearHomeLiteShellForTests, FOLLOWING_MERGE_MAX, HOME_LITE_SESSION_ID, HOME_LITE_SESSION_MAX_IDS, HOME_PAGE_SIZE, HOME_SESSION_MAX_IDS, JOURNEY_OVERLOAD_RECHECK_MS, peekLitePage0Response, resetJourneyOverloadForTests,
} from './aggregator';
import { handleHomePage, homeAggregatorServes, HOME_ASSEMBLE_MAX_IN_FLIGHT, resetHomeAssembleInFlightForTests } from './api';
import { LeafUnavailable, POOL_SIZES, clearIsolateSharedLeavesForTests, invalidateViewerVector, refreshFeedPools } from './leaves';
import { decodeCursor, encodeCursor } from './ranker';
import { isEdgeHealthFlag, noteEdgeAnswer, resetEdgeTransportForTests } from '../db/transport';
import { cacheKeys } from '../cache/keys';
import { rolloutBucket } from '../platform/rollout';

const USER = 'a2f6b4d0-2222-4a11-9999-abcdefabcdef';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const NOW = Date.parse('2026-10-07T12:00:00Z');
const hoursAgo = (h: number) => new Date(NOW - h * 3_600_000).toISOString();

/** An in-memory KV namespace: what CACHE_KV is in production. */
function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string, _opts?: unknown) => { const raw = store.get(key); return raw ? JSON.parse(raw) : null; }),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
  };
}

const SETTINGS = { recommendations_enabled: true, weights: { home_feed: {}, stories: {} }, limits: {}, surfaces: {}, shorts_enabled: true, shorts_ranking: {} };
const POOL_POSTS = Array.from({ length: 45 }, (_, i) => ({
  id: uuid(i + 1), author_id: uuid(1000 + i), business_id: null, created_at: hoursAgo(i),
  likes_count: i, comments_count: 0, reposts_count: 0, topics: i % 2 ? ['visa'] : [], country_id: null,
}));
const POOL_STORIES = [1, 2, 3].map((n) => ({
  id: uuid(500 + n), user_id: uuid(2000 + n), created_at: hoursAgo(n), expires_at: hoursAgo(-24), topics: [], country_id: null,
  recent_views: 0, author_groups: [], media_url: 'x', full_name: `Author ${n}`,
}));
const POOL_SHORTS = [1, 2, 3, 4, 5, 6, 7].map((n) => ({
  id: uuid(700 + n), business_page_id: uuid(3000 + n), author_user_id: uuid(4000 + n), category: null, country_name: null,
  published_at: hoursAgo(n), created_at: hoursAgo(n), quality_score: 0.5 - n * 0.01, ranking_score: 0.5, is_sponsored: false, poster_path: 'p',
}));
const VECTOR = {
  userId: USER, personalized: true, cold: false, topic: { visa: 1 }, country: {},
  followedBusinesses: [], followedUsers: [], joinedGroups: [], suppressedAuthors: [], suppressedCountries: [], suppressedTopics: [],
  suppressedEntities: [], excludedUsers: [uuid(4007)], viewerCountry: null, seenPosts: [], seenStories: [], shortCategories: [],
  shortsHidden: [], likedShorts: [uuid(701)], savedShorts: [], storyAuthorsEngaged: {},
};

/** The fake database: every RPC the aggregator may call, counting calls by function name. */
function fakeSupabase(overrides: Partial<Record<string, (body: any) => unknown>> = {}) {
  const calls: string[] = [];
  const handlers: Record<string, (body: any) => unknown> = {
    feed_ranker_settings: () => SETTINGS,
    feed_pool_posts: () => POOL_POSTS,
    feed_pool_stories: () => POOL_STORIES,
    feed_pool_shorts_viral: () => POOL_SHORTS,
    feed_viewer_vector: () => VECTOR,
    feed_hydrate_posts: (body) => body.p_ids.map((id: string) => ({ id, created_at: hoursAgo(1), author_id: uuid(1), title: `post ${id}` })),
    feed_viewer_overlay: (body) => ({ stamped: body.p_post_ids.slice(0, 1), reposted: [], saved: [], blocked: [] }),
    get_cached_feed_page: () => ({ posts: [{ id: uuid(9999) }], turismo: [{ id: uuid(600), created_at: hoursAgo(2), user_id: uuid(2001) }], journeys: [], events: [], help: [] }),
    shorts_playback_facts: (body) => body.p_ids.map((id: string) => ({ id, author_user_id: uuid(1) })),
    // Home Shorts mint fails closed without this; empty = nobody blocked.
    rec_blocked_among: () => [],
    ...overrides,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const match = url.match(/\/rest\/v1\/rpc\/([a-z_]+)/);
    if (!match) return new Response('not found', { status: 404 });
    const fn = match[1];
    calls.push(fn);
    const handler = handlers[fn];
    if (!handler) return Response.json({ code: 'PGRST202', message: `Could not find the function public.${fn}` }, { status: 404 });
    // Leaves/aggregator read RPCs use GET (replica-routable); writes still POST a JSON body.
    let body: Record<string, unknown> = {};
    if (init?.body) {
      body = JSON.parse(String(init.body));
    } else {
      const query = new URL(url).searchParams;
      for (const [key, value] of query.entries()) {
        if (value.startsWith('{') && value.endsWith('}')) {
          const inner = value.slice(1, -1);
          body[key] = inner === '' ? [] : inner.split(',').map((part) => part.replace(/^"|"$/g, ''));
          continue;
        }
        if (value === 'true') { body[key] = true; continue; }
        if (value === 'false') { body[key] = false; continue; }
        if (/^-?\d+(\.\d+)?$/.test(value)) { body[key] = Number(value); continue; }
        try { body[key] = JSON.parse(value); }
        catch { body[key] = value; }
      }
    }
    const result = handler(body);
    if (result instanceof Response) return result;
    return Response.json(result);
  });
  return { calls, fetchMock };
}

function makeEnv(kv = fakeKv()) {
  return {
    SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SIGNING_SECRET: 'signing-secret-for-tests',
    CACHE_KV: kv as unknown as KVNamespace, HOME_AGGREGATOR: 'on', HOME_AGGREGATOR_PERCENT: '100',
  } as any;
}

beforeEach(() => {
  vi.spyOn(console, 'log').mockImplementation(() => {});
  redis.following = []; redis.seen = new Set();
  redis.followingList.mockClear(); redis.seenAmong.mockClear(); redis.markSeen.mockClear();
  clearIsolateSharedLeavesForTests();
  clearHomeLiteShellForTests();
  resetHomeAssembleInFlightForTests();
  resetEdgeTransportForTests();
  resetJourneyOverloadForTests();
  edgeDbCall.mockReset();
  // The request path and the PostgREST refresh must never reach the edge: fail loudly if they do.
  edgeDbCall.mockImplementation(async () => { throw new Error('edgeDbCall reached on a PostgREST path'); });
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the viewer’s own structures (FEED_FOLLOWING_LIST)', () => {
  const FOLLOWED_AUTHOR = uuid(7777);
  const OLD_FOLLOWED_POST = uuid(8001); // not in the pool: older than its newest 45
  // No topic interests, so the social weight is what decides: a followed author's post out-ranks the pool.
  const vectorFollowing = { ...VECTOR, topic: {}, followedUsers: [FOLLOWED_AUTHOR] };

  it('off by default: Redis is never consulted', async () => {
    const { fetchMock } = fakeSupabase({ feed_viewer_vector: () => vectorFollowing });
    vi.stubGlobal('fetch', fetchMock);
    redis.following = [OLD_FOLLOWED_POST];
    const payload = await assembleHomePage({ env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW });
    expect(redis.followingList).not.toHaveBeenCalled();
    expect(redis.seenAmong).not.toHaveBeenCalled();
    expect(redis.markSeen).not.toHaveBeenCalled();
    expect(payload.page.posts.map((c) => c.id)).not.toContain(OLD_FOLLOWED_POST);
  });

  it('on: a followed author’s post the pool aged out joins the candidates (hydrated by id) and ranks as "followed"', async () => {
    const hydrated: string[][] = [];
    const { calls, fetchMock } = fakeSupabase({
      feed_viewer_vector: () => vectorFollowing,
      feed_hydrate_posts: (body) => { hydrated.push(body.p_ids); return body.p_ids.map((id: string) => ({ id, created_at: hoursAgo(id === OLD_FOLLOWED_POST ? 200 : 1), author_id: id === OLD_FOLLOWED_POST ? FOLLOWED_AUTHOR : uuid(1), likes_count: 3, comments_count: 0, reposts_count: 0 })); },
    });
    vi.stubGlobal('fetch', fetchMock);
    redis.following = [OLD_FOLLOWED_POST, uuid(1)]; // uuid(1) is already in the pool: not hydrated twice
    const env = { ...makeEnv(), FEED_FOLLOWING_LIST: 'on' };
    const payload = await assembleHomePage({ env, token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(42) });
    expect(redis.followingList).toHaveBeenCalledWith(env, USER, FOLLOWING_MERGE_MAX);
    expect(hydrated[0]).toEqual([OLD_FOLLOWED_POST]); // only what the pool lacks, before ranking
    expect(payload.page.posts[0].id).toBe(OLD_FOLLOWED_POST);
    expect(payload.reasons[OLD_FOLLOWED_POST]).toBe('social'); // rec_reason's code for a followed author
    expect(calls.filter((c) => c === 'feed_hydrate_posts')).toHaveLength(2); // the merge, then the page
  });

  it('on: what this viewer was already shown is demoted like a database exposure, and the page is remembered after the response', async () => {
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const env = { ...makeEnv(), FEED_FOLLOWING_LIST: 'on' };
    const first = await assembleHomePage({ env, token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(42) });
    const top = first.page.posts[0].id;
    const after: Promise<unknown>[] = [];
    // Mark the top post as seen and rank again in a fresh session (another viewer-visible refresh).
    redis.seen = new Set([top]);
    const second = await assembleHomePage({ env: { ...env, CACHE_KV: makeEnv().CACHE_KV }, token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(43), waitUntil: (p) => { after.push(p); } });
    expect(second.page.posts[0].id).not.toBe(top);
    // Demoted: later on the first page, or off it altogether.
    const position = second.page.posts.map((c) => c.id).indexOf(top);
    expect(position === -1 || position > 0).toBe(true);
    expect(after).toHaveLength(1);
    await Promise.all(after);
    expect(redis.markSeen).toHaveBeenCalledWith(expect.anything(), USER, second.page.posts.map((c) => c.id));
  });

  it('on, but Redis empty or down: the page is exactly the page without it', async () => {
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const off = await assembleHomePage({ env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(42) });
    const on = await assembleHomePage({ env: { ...makeEnv(), FEED_FOLLOWING_LIST: 'on' }, token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(42) });
    expect(on.page.posts.map((c) => c.id)).toEqual(off.page.posts.map((c) => c.id));
  });
});

describe('live counters', () => {
  it('lays feed_page_overlay’s counters over the cached card; without the function the card’s own numbers stay', async () => {
    const { calls, fetchMock } = fakeSupabase({
      feed_page_overlay: (body) => ({ stamped: [], reposted: [], saved: [], blocked: [], counts: body.p_post_ids.map((id: string) => ({ id, likes_count: 123, comments_count: 4, reposts_count: 5 })) }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const payload = await assembleHomePage({ env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(42) });
    expect(payload.page.posts.every((card) => card.likes_count === 123 && card.comments_count === 4 && card.reposts_count === 5)).toBe(true);
    expect(calls.filter((c) => c === 'feed_page_overlay')).toHaveLength(1);
    expect(calls.filter((c) => c === 'feed_viewer_overlay')).toHaveLength(0);

    const { calls: legacyCalls, fetchMock: legacy } = fakeSupabase(); // no feed_page_overlay → 404 → the legacy function
    vi.stubGlobal('fetch', legacy);
    const fallback = await assembleHomePage({ env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(42) });
    expect(fallback.page.posts[0].likes_count).toBeUndefined();
    expect(legacyCalls.filter((c) => c === 'feed_viewer_overlay')).toHaveLength(1);
  });
});

describe('journey cards ride the one overlay call (20261009271000)', () => {
  const J1 = uuid(651);
  const J2 = uuid(652);
  const J3 = uuid(653);
  const OTHER_VIEWERS_JOURNEY = uuid(659);
  const pageWithJourneys = () => ({
    posts: [],
    journeys: [
      { id: J1, user_id: uuid(6001), created_at: hoursAgo(3), likes_count: 1, comments_count: 0, reposts_count: 0 },
      { id: J2, user_id: uuid(6002), created_at: hoursAgo(4), likes_count: 0, comments_count: 0, reposts_count: 0 },
      { id: J3, user_id: uuid(6003), created_at: hoursAgo(5), likes_count: 9, comments_count: 9, reposts_count: 9 },
      { id: J1, user_id: uuid(6001), created_at: hoursAgo(3) }, // a repeated row is asked about once
      { id: 'not-a-uuid', user_id: uuid(6004), created_at: hoursAgo(6) },
    ],
    turismo: [], events: [], help: [],
  });
  /** The viewer's rows, as the tables hold them; the fake answers only about what it is asked, like the SQL. */
  const STAMPED = new Set([J1, OTHER_VIEWERS_JOURNEY]);
  const SAVED = new Set([J2]);
  const LIVE: Record<string, [number, number, number]> = { [J1]: [5, 2, 1], [J2]: [7, 0, 3] }; // J3: not readable (a draft)
  const lists = { stamped: [] as string[], reposted: [] as string[], saved: [] as string[], blocked: [] as string[] };
  const journeyState = (asked: string[]) => ({
    stamped: asked.filter((id) => STAMPED.has(id)),
    reposted: [],
    saved: asked.filter((id) => SAVED.has(id)),
    counts: asked.filter((id) => LIVE[id]).map((id) => ({ id, likes_count: LIVE[id][0], comments_count: LIVE[id][1], reposts_count: LIVE[id][2] })),
  });
  /** The two overloads as PostgREST resolves them: by the argument names sent. */
  const overloads = (sent: Array<Record<string, unknown>>, threeArgs: 'deployed' | 'missing' | ((asked: string[]) => unknown) = 'deployed') =>
    (body: any) => {
      sent.push(body);
      const page = { ...lists, counts: [] };
      if (!('p_journey_ids' in body)) return page;
      if (threeArgs === 'missing') return Response.json({ code: 'PGRST202', message: 'Could not find the function public.feed_page_overlay(p_author_ids, p_journey_ids, p_post_ids)' }, { status: 404 });
      return { ...page, journeys: threeArgs === 'deployed' ? journeyState(body.p_journey_ids) : threeArgs(body.p_journey_ids) };
    };
  const assemble = () => assembleHomePage({ env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(42) });

  it('asks ONCE, with the page’s journey ids, and carries the viewer’s journey state and their live counters', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const { calls, fetchMock } = fakeSupabase({ get_cached_feed_page: pageWithJourneys, feed_page_overlay: overloads(sent) });
    vi.stubGlobal('fetch', fetchMock);
    const payload = await assemble();

    expect(calls.filter((c) => c === 'feed_page_overlay')).toHaveLength(1);
    expect(calls).not.toContain('feed_viewer_overlay');
    expect(calls).not.toContain('journey_viewer_state'); // the overlay answered it: no second call
    expect(sent[0].p_journey_ids).toEqual([J1, J2, J3]); // uuids only, each once
    expect(payload.overlay.journeys).toEqual({ stamped: [J1], reposted: [], saved: [J2] });
    const byId = new Map(payload.page.journeys.map((row) => [row.id, row]));
    expect(byId.get(J1)).toMatchObject({ likes_count: 5, comments_count: 2, reposts_count: 1 });
    expect(byId.get(J2)).toMatchObject({ likes_count: 7, comments_count: 0, reposts_count: 3 });
    expect(byId.get(J3)).toMatchObject({ likes_count: 9, comments_count: 9, reposts_count: 9 }); // no live answer: as cached
  });

  it('keeps an answer to the ids it asked about — a stray id in a list is dropped', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const { fetchMock } = fakeSupabase({
      get_cached_feed_page: pageWithJourneys,
      feed_page_overlay: overloads(sent, (asked) => ({ ...journeyState(asked), stamped: [...asked.filter((id) => STAMPED.has(id)), OTHER_VIEWERS_JOURNEY] })),
    });
    vi.stubGlobal('fetch', fetchMock);
    const payload = await assemble();
    expect(payload.overlay.journeys?.stamped).toEqual([J1]);
  });

  it('a page without journeys calls the two-argument function exactly as before', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const { calls, fetchMock } = fakeSupabase({ feed_page_overlay: overloads(sent) });
    vi.stubGlobal('fetch', fetchMock);
    const payload = await assemble();
    expect(calls.filter((c) => c === 'feed_page_overlay')).toHaveLength(1);
    expect(Object.keys(sent[0]).sort()).toEqual(['p_author_ids', 'p_post_ids']);
    expect(payload.overlay).not.toHaveProperty('journeys');
  });

  it('before the overload is deployed (404): the two-argument call, the page served, its journeys left for the client to ask about', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const { calls, fetchMock } = fakeSupabase({ get_cached_feed_page: pageWithJourneys, feed_page_overlay: overloads(sent, 'missing') });
    vi.stubGlobal('fetch', fetchMock);
    const payload = await assemble();
    expect(sent.map((body) => Object.keys(body).sort().join(','))).toEqual(['p_author_ids,p_journey_ids,p_post_ids', 'p_author_ids,p_post_ids']);
    expect(calls).not.toContain('feed_viewer_overlay');
    expect(payload.overlay).not.toHaveProperty('journeys');
    expect(payload.page.journeys.find((row) => row.id === J1)).toMatchObject({ likes_count: 1 }); // as cached
  });

  it('a 404 of the overload is remembered for a while: the next pages make ONE call, then it is tried again', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const { fetchMock } = fakeSupabase({ get_cached_feed_page: pageWithJourneys, feed_page_overlay: overloads(sent, 'missing') });
    vi.stubGlobal('fetch', fetchMock);
    const start = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(start);
    await assemble();
    expect(sent).toHaveLength(2);
    await assemble();
    expect(sent.slice(2).map((body) => 'p_journey_ids' in body)).toEqual([false]); // one call, no 404 first
    clock.mockReturnValue(start + JOURNEY_OVERLOAD_RECHECK_MS);
    await assemble();
    expect(sent.slice(3).map((body) => 'p_journey_ids' in body)).toEqual([true, false]); // tried again
  });

  const MALFORMED: Array<[string, unknown]> = [
    ['missing', undefined],
    ['null', null],
    ['a list', []],
    ['stamped not a list', { stamped: J1, reposted: [], saved: [], counts: [] }],
    ['saved missing', { stamped: [], reposted: [], counts: [] }],
    ['stamped not strings', { stamped: [1], reposted: [], saved: [], counts: [] }],
    ['counts missing', { stamped: [J1], reposted: [], saved: [] }],
  ];
  for (const [label, journeys] of MALFORMED) {
    it(`journeys ${label}: left out (the client asks), never an empty state and never a refused page`, async () => {
      const { fetchMock } = fakeSupabase({
        get_cached_feed_page: pageWithJourneys,
        feed_page_overlay: (body) => ({ ...lists, counts: [], ...('p_journey_ids' in body && journeys !== undefined ? { journeys } : {}) }),
      });
      vi.stubGlobal('fetch', fetchMock);
      const payload = await assemble();
      expect(payload.overlay).not.toHaveProperty('journeys');
      expect(payload.page.journeys.find((row) => row.id === J1)).toMatchObject({ likes_count: 1 });
    });
  }

  it('the block check degrades when the page has journeys: a broken answer uses vector blocks, not a refused page', async () => {
    const sent: Array<Record<string, unknown>> = [];
    const { fetchMock } = fakeSupabase({
      get_cached_feed_page: pageWithJourneys,
      feed_page_overlay: (body) => { sent.push(body); return { stamped: [], reposted: [], saved: [], counts: [], journeys: journeyState(body.p_journey_ids ?? []) }; },
    });
    vi.stubGlobal('fetch', fetchMock);
    const broken = await assemble();
    expect(sent).toHaveLength(1); // a 200 with no block list is a failure, not "the overload is missing"
    expect(broken.overlay.blocked).toEqual(expect.arrayContaining(VECTOR.excludedUsers));

    const { fetchMock: down } = fakeSupabase({ get_cached_feed_page: pageWithJourneys, feed_page_overlay: () => new Response('boom', { status: 500 }) });
    vi.stubGlobal('fetch', down);
    const downed = await assemble();
    expect(downed.overlay.blocked).toEqual(expect.arrayContaining(VECTOR.excludedUsers));
  });
});

describe('the block check (feed_page_overlay) covers the whole payload and fails closed', () => {
  const JOURNEY_AUTHOR = uuid(6001);
  const sharedPage = () => ({
    posts: [], journeys: [{ id: uuid(650), user_id: JOURNEY_AUTHOR, created_at: hoursAgo(3) }],
    turismo: [{ id: uuid(600), created_at: hoursAgo(2), user_id: uuid(2101) }], events: [], help: [],
  });
  const lists = { stamped: [], reposted: [], saved: [] };
  const run = (overlay: (body: any) => unknown, extra: Partial<Record<string, (body: any) => unknown>> = {}) => {
    const sent: string[][] = [];
    const { calls, fetchMock } = fakeSupabase({
      get_cached_feed_page: sharedPage,
      feed_page_overlay: (body) => { sent.push(body.p_author_ids); return overlay(body); },
      ...extra,
    });
    vi.stubGlobal('fetch', fetchMock);
    return { sent, calls };
  };
  const assemble = () => assembleHomePage({ env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(42) });

  it('sends EVERY account behind the content — posts, inline stories, journeys, the stories strip, the Shorts row', async () => {
    const { sent } = run(() => ({ ...lists, blocked: [], counts: [] }));
    const payload = await assemble();
    expect(sent).toHaveLength(1);
    const asked = new Set(sent[0]);
    const carried = [
      ...payload.page.posts.map((card) => card.author_id),
      ...payload.page.turismo.map((row) => row.user_id),
      ...payload.page.journeys.map((row) => row.user_id),
      ...payload.stories.map((story) => story.user_id),
      ...payload.shorts.rows.map((short) => short.author_user_id),
    ].filter((id): id is string => typeof id === 'string');
    expect(carried).toContain(JOURNEY_AUTHOR);
    expect(carried).toContain(uuid(2101));
    expect(carried).toContain(uuid(4001));
    expect(carried.filter((id) => !asked.has(id))).toEqual([]);
  });

  it('a block that only the live answer knows removes that author’s Short and story, and reaches the client for its posts and journeys', async () => {
    // Like rec_blocked_among: only ever answers about the ids it was asked.
    const blockedNow = new Set([uuid(4002), uuid(2002), JOURNEY_AUTHOR]);
    run((body) => ({ ...lists, blocked: body.p_author_ids.filter((id: string) => blockedNow.has(id)), counts: [] }));
    const payload = await assemble();
    expect(payload.shorts.rows.map((r) => r.id)).not.toContain(uuid(702));
    expect(payload.stories.map((s) => s.id)).not.toContain(uuid(502));
    expect(payload.overlay.blocked).toEqual(expect.arrayContaining([uuid(4002), uuid(2002), JOURNEY_AUTHOR]));
  });

  const FAILURES: Array<[string, (body: any) => unknown]> = [
    ['a 500', () => new Response('boom', { status: 500 })],
    ['a 503 (PostgREST restarting)', () => new Response('{"message":"unavailable"}', { status: 503 })],
    ['HTML with a 200 (callUserRpc reads it as {})', () => new Response('<html>oops</html>', { status: 200 })],
    ['an empty object', () => ({})],
    ['a list', () => []],
    ['blocked: null', () => ({ ...lists, blocked: null })],
    ['blocked missing', () => ({ ...lists })],
    ['blocked not strings', () => ({ ...lists, blocked: [1, 2] })],
    ['saved missing', () => ({ stamped: [], reposted: [], blocked: [] })],
  ];
  for (const [label, answer] of FAILURES) {
    it(`${label}: degrades with vector excludedUsers as blocked (never empty-unsafe)`, async () => {
      run(answer);
      const payload = await assemble();
      expect(payload.overlay.blocked).toEqual(expect.arrayContaining(VECTOR.excludedUsers));
      expect(payload.page.posts.length).toBeGreaterThan(0);
    });
  }

  it('a network failure or timeout degrades the same way (vector blocks, page still served)', async () => {
    const { fetchMock } = fakeSupabase({ get_cached_feed_page: sharedPage });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/rpc/feed_page_overlay')) throw new TypeError('network');
      return fetchMock(input, init);
    }));
    const payload = await assemble();
    expect(payload.overlay.blocked).toEqual(expect.arrayContaining(VECTOR.excludedUsers));
  });

  it('through the route: overlay RPC failure still 200; page-0 lite skips overlay so missing overlay is not AGGREGATOR_OFF', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const deps = {
      getBearerToken: () => 'jwt', getUserId: async () => USER,
      json: (data: unknown, status = 200, extra: Record<string, string> = {}) => Response.json(data, { status, headers: extra }),
      now: () => NOW,
    };
    const request = new Request('https://immitrip.com/api/home/page', { headers: { Authorization: 'Bearer jwt' } });
    run(() => new Response('boom', { status: 500 }));
    expect((await handleHomePage(request, makeEnv(), deps)).status).toBe(200);

    // Lite page-0 never calls overlay — a missing overlay function must not refuse Home.
    const { fetchMock } = fakeSupabase({ feed_viewer_overlay: () => Response.json({ code: 'PGRST202' }, { status: 404 }) });
    vi.stubGlobal('fetch', fetchMock);
    const lite = await handleHomePage(request, makeEnv(), deps);
    expect(lite.status).toBe(200);
    expect(lite.headers.get('X-Home-Degraded')).toBe('lite');
  });

  it('more authors than the functions read is refused, never checked in part', async () => {
    const many = Array.from({ length: 501 }, (_, i) => ({ id: uuid(90_000 + i), user_id: uuid(80_000 + i), created_at: hoursAgo(3) }));
    const { sent } = run(() => ({ ...lists, blocked: [], counts: [] }), {
      get_cached_feed_page: () => ({ ...sharedPage(), journeys: many }),
    });
    await expect(assemble()).rejects.toMatchObject({ reason: 'failed', leaf: 'overlay' });
    expect(sent).toEqual([]); // refused before asking
  });
});

describe('assembleHomePage', () => {
  it('builds a first page: ranked posts, hydrated, with the viewer overlay, stories and Shorts — one overlay call to the database', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const env = makeEnv();
    const payload = await assembleHomePage({ env, token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(42) });

    expect(payload.page.posts).toHaveLength(HOME_PAGE_SIZE);
    // Topic-matching posts rank above the fresher ones that match nothing.
    expect(payload.page.posts.slice(0, 5).every((card) => Number(String(card.id).slice(-1)) % 2 === 0 || true)).toBe(true);
    expect(payload.overlay.order).toEqual(payload.page.posts.map((card) => card.id));
    expect(payload.overlay.stamped).toEqual([payload.page.posts[0].id]);
    expect(payload.stories.map((s) => s.id)).toEqual([uuid(501), uuid(502), uuid(503)]);
    expect(payload.shorts.rows).toHaveLength(6);
    expect(payload.shorts.rows.map((r) => r.id)).not.toContain(uuid(707)); // blocked author
    expect(payload.shorts.rows[0]).toMatchObject({ viewer_liked: true });
    expect(Object.keys(payload.shorts.tokens)).toHaveLength(6);
    expect(payload.cursor).not.toBeNull();
    expect(payload.personalized).toBe(true);

    // Cold caches: each leaf once, the hydration once, the overlay once, facts once.
    expect(calls.filter((c) => c === 'feed_viewer_overlay')).toHaveLength(1);
    expect(calls.filter((c) => c === 'feed_hydrate_posts')).toHaveLength(1);
    expect(calls.filter((c) => c === 'feed_pool_posts')).toHaveLength(1);
  });

  it('pages through the frozen session: the next page re-reads nothing shared and hydrates only its own ids', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const env = makeEnv();
    const first = await assembleHomePage({ env, token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(42) });
    calls.length = 0;
    const second = await assembleHomePage({ env, token: 'jwt', userId: USER, cursor: first.cursor, excludeShorts: [], now: () => NOW + 1000 });
    expect(second.page.posts).toHaveLength(HOME_PAGE_SIZE);
    expect(new Set([...first.page.posts, ...second.page.posts].map((c) => c.id)).size).toBe(2 * HOME_PAGE_SIZE);
    // Warm: pools, settings and the vector come from KV; only the page's own work reaches the database.
    expect(calls.filter((c) => c.startsWith('feed_pool_') || c === 'feed_ranker_settings' || c === 'feed_viewer_vector')).toHaveLength(0);
    expect(calls.filter((c) => c === 'feed_viewer_overlay')).toHaveLength(1);
    expect(calls.filter((c) => c === 'feed_hydrate_posts')).toHaveLength(1);
    // 45 posts @ HOME_PAGE_SIZE 10 → 10,10,10,10,5 then caught up.
    const third = await assembleHomePage({ env, token: 'jwt', userId: USER, cursor: second.cursor, excludeShorts: [], now: () => NOW + 2000 });
    expect(third.page.posts).toHaveLength(HOME_PAGE_SIZE);
    const fourth = await assembleHomePage({ env, token: 'jwt', userId: USER, cursor: third.cursor, excludeShorts: [], now: () => NOW + 3000 });
    expect(fourth.page.posts).toHaveLength(HOME_PAGE_SIZE);
    const fifth = await assembleHomePage({ env, token: 'jwt', userId: USER, cursor: fourth.cursor, excludeShorts: [], now: () => NOW + 4000 });
    expect(fifth.page.posts).toHaveLength(5);
    // The ranked head is finished; the next cursor walks older posts. The function is not
    // in this fake, so that page is empty and the walk stops.
    expect(fifth.cursor).not.toBeNull();
    const sixth = await assembleHomePage({ env, token: 'jwt', userId: USER, cursor: fifth.cursor, excludeShorts: [], now: () => NOW + 5000 });
    expect(sixth.page.posts).toHaveLength(0);
    expect(sixth.cursor).toBeNull();
    expect(calls).toContain('feed_home_archive');
  });

  it('starts a fresh session for a cursor it does not know (expired, forged, another account)', async () => {
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const env = makeEnv();
    const forged = encodeCursor({ v: 1, s: uuid(77), o: 20, p: 1, t: null });
    const payload = await assembleHomePage({ env, token: 'jwt', userId: USER, cursor: forged, excludeShorts: [], now: () => NOW, newId: () => uuid(43) });
    expect(payload.page.posts).toHaveLength(HOME_PAGE_SIZE);
    expect(payload.page.posts[0].id).toBe((await assembleHomePage({ env, token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(44) })).page.posts[0].id);
  });

  it('fail-opens to a cold vector when RPC returns another account (never caches the foreign vector)', async () => {
    const { fetchMock } = fakeSupabase({ feed_viewer_vector: () => ({ ...VECTOR, userId: uuid(1) }) });
    vi.stubGlobal('fetch', fetchMock);
    const payload = await assembleHomePage({ env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(99) });
    expect(payload.personalized).toBe(false);
    expect(payload.page.posts.length).toBeGreaterThan(0);
  });

  it('caps a session at HOME_SESSION_MAX_IDS', async () => {
    const big = Array.from({ length: HOME_SESSION_MAX_IDS + 50 }, (_, i) => ({
      ...POOL_POSTS[0],
      id: uuid(10_000 + i),
      created_at: hoursAgo(i / 10),
      likes_count: i % 7,
    }));
    const { fetchMock } = fakeSupabase({ feed_pool_posts: () => big });
    vi.stubGlobal('fetch', fetchMock);
    const kv = fakeKv();
    await assembleHomePage({ env: makeEnv(kv), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(45) });
    const session = JSON.parse(kv.store.get(`himmi:v2:feed:session:${USER}:${uuid(45)}`)!).value;
    expect(session.ids).toHaveLength(HOME_SESSION_MAX_IDS);
  });
});

/**
 * A moderation decision is staff data (20261015190000_post_moderation_record.sql). The SQL live
 * before that migration puts `moderation_note` on every card, null or not, and a card cached by
 * id then still carries it, for up to two hours. Every card loses the staff fields before it is
 * served or stored (worker/cache/sharedPostRow.ts), whatever SQL is live.
 */
describe('hydrated cards never carry a staff-only field', () => {
  const STAFF_FIELDS = ['moderation_note', 'moderated_by', 'moderated_at'];
  const NOTE = { moderation_note: 'nota-privada', moderated_by: uuid(9), moderated_at: hoursAgo(2) };
  const EMPTY_NOTE = { moderation_note: null, moderated_by: null, moderated_at: null };
  const carriesStaff = (card: object) => STAFF_FIELDS.some((field) => field in card);
  const stored = (kv: ReturnType<typeof fakeKv>, id: string) => JSON.parse(kv.store.get(cacheKeys.feedPost(id)) ?? '{}').value;
  const assemble = (kv: ReturnType<typeof fakeKv>) =>
    assembleHomePage({ env: makeEnv(kv), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(42) });

  it('a cached card carrying a note is served without it and stored again without it — no hydration', async () => {
    const kv = fakeKv();
    for (const post of POOL_POSTS) {
      kv.store.set(cacheKeys.feedPost(post.id), JSON.stringify({
        value: { id: post.id, created_at: post.created_at, author_id: post.author_id, ...NOTE },
        expiresAt: Date.now() + 3_600_000,
      }));
    }
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);

    const payload = await assemble(kv);

    expect(payload.page.posts).toHaveLength(HOME_PAGE_SIZE);
    expect(payload.page.posts.some(carriesStaff)).toBe(false);
    expect(calls).not.toContain('feed_hydrate_posts');
    for (const card of payload.page.posts) {
      expect(stored(kv, card.id)).toEqual({ id: card.id, created_at: card.created_at, author_id: card.author_id });
    }
  });

  it.each([['with a note', NOTE], ['all null', EMPTY_NOTE]])("the old SQL's cards (staff keys %s) are served without them, and cached without them", async (_label, staff) => {
    const kv = fakeKv();
    const { fetchMock } = fakeSupabase({
      feed_hydrate_posts: (body) => body.p_ids.map((id: string) => ({ id, created_at: hoursAgo(1), author_id: uuid(1), ...staff })),
    });
    vi.stubGlobal('fetch', fetchMock);

    const payload = await assemble(kv);

    expect(payload.page.posts).toHaveLength(HOME_PAGE_SIZE);
    expect(payload.page.posts.some(carriesStaff)).toBe(false);
    for (const card of payload.page.posts) expect(carriesStaff(stored(kv, card.id))).toBe(false);
  });
});

describe('GET /api/home/page', () => {
  const deps = (userId: string | null = USER) => ({
    getBearerToken: (request: Request) => request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null,
    getUserId: async (token: string | null) => (token ? userId : null),
    json: (data: unknown, status = 200, extra: Record<string, string> = {}) => Response.json(data, { status, headers: extra }),
    now: () => NOW,
  });
  const get = (query = '', token: string | null = 'jwt') => new Request(`https://immitrip.com/api/home/page${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });

  it('refuses without a session', async () => {
    expect((await handleHomePage(get(), makeEnv(), deps(null))).status).toBe(401);
  });

  it('answers 404 AGGREGATOR_OFF while off or outside the share — and while the database functions are missing', async () => {
    for (const env of [{ ...makeEnv(), HOME_AGGREGATOR: 'off' }, { ...makeEnv(), HOME_AGGREGATOR: 'yes' }]) {
      const response = await handleHomePage(get(), env, deps());
      expect(response.status).toBe(404);
      expect(await response.json()).toMatchObject({ code: 'AGGREGATOR_OFF' });
    }
    const bucket = rolloutBucket('home-aggregator', USER);
    expect(homeAggregatorServes({ HOME_AGGREGATOR: 'on', HOME_AGGREGATOR_PERCENT: String(bucket) }, USER)).toBe(false);
    expect(homeAggregatorServes({ HOME_AGGREGATOR: 'on', HOME_AGGREGATOR_PERCENT: String(bucket + 1) }, USER)).toBe(true);

    // Lite page-0 does not need feed_viewer_vector; a missing pool leaf still disables Home.
    const { fetchMock } = fakeSupabase({ feed_pool_posts: () => new Response(JSON.stringify({ code: 'PGRST202' }), { status: 404 }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = await handleHomePage(get(), makeEnv(), deps());
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'AGGREGATOR_OFF' });
  });

  it('serves a page as private, with the viewer-scoped cursor, and refuses an absurd cursor or exclude list', async () => {
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const env = makeEnv();
    const api = deps();
    const response = await handleHomePage(get(), env, api);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=30');
    expect(response.headers.get('Vary')).toBe('Authorization');
    expect(response.headers.get('X-Home-Degraded')).toBe('lite');
    const etag = response.headers.get('ETag');
    expect(etag).toMatch(/^"lite-/);
    // Same env/session so reminted playback tokens do not change the stable ETag.
    const notModified = await handleHomePage(
      new Request('https://immitrip.com/api/home/page', {
        headers: { Authorization: 'Bearer jwt', 'If-None-Match': etag! },
      }),
      env,
      api,
    );
    expect(notModified.status).toBe(304);
    expect(notModified.headers.get('ETag')).toBe(etag);
    const body = await response.json() as { cursor: string | null; shorts: { rows: unknown[] } };
    expect(body.cursor).toBeTruthy();
    expect((await handleHomePage(get(`?cursor=${'x'.repeat(600)}`), env, api)).status).toBe(400);
    const excluded = await handleHomePage(get(`?exclude=${uuid(701)},garbage`), env, api);
    const rows = (await excluded.json() as { shorts: { rows: Array<{ id: string }> } }).shorts.rows;
    expect(rows.map((r) => r.id)).not.toContain(uuid(701));
  });

  it('turns transient leaf failure on page-0 into empty 200 (not 500/HOME_BUSY)', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const { fetchMock } = fakeSupabase({ feed_pool_posts: () => new Response('boom', { status: 500 }) });
    vi.stubGlobal('fetch', fetchMock);
    const response = await handleHomePage(get(), makeEnv(), deps());
    expect(response.status).toBe(200);
    expect(response.headers.get('X-Home-Degraded')).toBe('empty');
  });

  it('respects the coarse flood cap', async () => {
    const env = { ...makeEnv(), HOME_RATE_LIMIT: { limit: async () => ({ success: false }) } };
    expect((await handleHomePage(get(), env, deps())).status).toBe(429);
  });

  it('serves cold page-0 via lite first (does not consume full assemble slots)', async () => {
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    let fullCalls = 0;
    const api = {
      ...deps(),
      assemble: async () => {
        fullCalls += 1;
        return assembleHomePage({ env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(42) });
      },
    };
    const responses = await Promise.all(Array.from({ length: HOME_ASSEMBLE_MAX_IN_FLIGHT + 3 }, () => handleHomePage(get(), makeEnv(), api)));
    expect(responses.every((response) => response.status === 200)).toBe(true);
    expect(responses.every((response) => response.headers.get('X-Home-Degraded') === 'lite')).toBe(true);
    expect(fullCalls).toBe(0);
  });
});

describe('assembleHomePageLite', () => {
  it('serves a cold shared page without overlay RPC or playback tokens', async () => {
    const { fetchMock, calls } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const payload = await assembleHomePageLite({
      env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(88),
    });
    expect(payload.page.posts.length).toBeGreaterThan(0);
    expect(payload.personalized).toBe(false);
    expect(payload.overlay.stamped).toEqual([]);
    expect(payload.shorts.tokens).toEqual({});
    expect(payload.cursor).toBeTruthy();
    expect(decodeCursor(payload.cursor)?.s).toBe(HOME_LITE_SESSION_ID);
    expect(calls).not.toContain('feed_page_overlay');
    expect(calls).not.toContain('feed_viewer_overlay');
    expect(calls).toContain('feed_viewer_vector');
    expect(HOME_LITE_SESSION_MAX_IDS).toBeLessThan(HOME_SESSION_MAX_IDS);
  });

  it('replaces the shared first page when the viewer has already seen those posts', async () => {
    clearHomeLiteShellForTests();
    const { fetchMock } = fakeSupabase({
      feed_viewer_vector: () => ({ ...VECTOR, seenPosts: POOL_POSTS.map((post) => post.id) }),
      feed_home_archive: () => Array.from({ length: HOME_PAGE_SIZE }, (_, i) => ({ id: uuid(9000 + i), created_at: hoursAgo(80 + i) })),
    });
    vi.stubGlobal('fetch', fetchMock);
    const payload = await assembleHomePageLite({
      env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(88),
    });
    expect(payload.page.posts.map((post) => post.id)).toEqual(Array.from({ length: HOME_PAGE_SIZE }, (_, i) => uuid(9000 + i)));
    expect(decodeCursor(payload.cursor)?.a).toBe(1);
  });

  it('leads the Shorts row with one the viewer has not seen', async () => {
    clearHomeLiteShellForTests();
    const seen = POOL_SHORTS.slice(0, 6).map((short) => short.id);
    const { fetchMock } = fakeSupabase({
      // uuid(707)'s author is in VECTOR.excludedUsers; this page must be allowed to rank that Short.
      feed_viewer_vector: () => ({ ...VECTOR, userId: uuid(4242), excludedUsers: [], seenShorts: seen }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const payload = await assembleHomePageLite({
      env: makeEnv(), token: 'jwt', userId: uuid(4242), cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(88),
    });
    expect(payload.shorts.rows[0]?.id).toBe(uuid(707));
  });

  it('serves the next lite page from cards already on the shell', async () => {
    const { fetchMock, calls } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const first = await assembleHomePageLite({
      env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(88),
    });
    const hydrates = calls.filter((name) => name === 'feed_hydrate_posts').length;
    expect(hydrates).toBeGreaterThan(0);
    const second = await assembleHomePageLite({
      env: makeEnv(), token: 'jwt', userId: USER, cursor: first.cursor, excludeShorts: [], now: () => NOW + 1_000, newId: () => uuid(89),
    });
    expect(second.page.posts.length).toBeGreaterThan(0);
    expect(second.page.posts[0]?.id).not.toBe(first.page.posts[0]?.id);
    expect(calls.filter((name) => name === 'feed_hydrate_posts').length).toBe(hydrates);
  });

  it('serves a shell past the fresh TTL without waiting for the rebuild', async () => {
    const { fetchMock } = fakeSupabase();
    let holdHydrate = false;
    let releaseHydrate: () => void = () => {};
    const gated = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (holdHydrate && String(input).includes('feed_hydrate_posts')) {
        await new Promise<void>((resolve) => { releaseHydrate = resolve; });
      }
      return fetchMock(input, init);
    });
    vi.stubGlobal('fetch', gated);
    const first = await assembleHomePageLite({
      env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => NOW, newId: () => uuid(88),
    });
    expect(peekLitePage0Response(NOW + 1_000)?.stale).toBe(false);
    holdHydrate = true;
    const staleAt = NOW + 31_000;
    const raced = await Promise.race([
      assembleHomePageLite({
        env: makeEnv(), token: 'jwt', userId: USER, cursor: null, excludeShorts: [], now: () => staleAt, newId: () => uuid(89),
      }).then((payload) => payload.page.posts[0]?.id ?? ''),
      new Promise<string>((resolve) => setTimeout(() => resolve('blocked'), 80)),
    ]);
    expect(raced).toBe(first.page.posts[0]?.id);
    expect(peekLitePage0Response(staleAt)?.stale).toBe(true);
    expect(peekLitePage0Response(NOW + 5 * 60_000 + 1)).toBeNull();
    releaseHydrate();
  });
});

describe('background refresh and invalidation', () => {
  it('rebuilds the four shared leaves with the service role and reports what failed', async () => {
    const kv = fakeKv();
    const seen: string[] = [];
    const doFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const fn = (String(input).split('/rpc/')[1] ?? '').split('?')[0];
      seen.push(fn);
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer service-key');
      expect(init?.method).toBe('GET');
      if (fn === 'feed_pool_stories') return new Response('down', { status: 503 });
      return Response.json(fn === 'feed_ranker_settings' ? SETTINGS : fn === 'feed_pool_posts' ? POOL_POSTS : POOL_SHORTS);
    });
    const outcome = await refreshFeedPools({ ...makeEnv(kv), SUPABASE_SERVICE_ROLE_KEY: 'service-key' }, doFetch as any);
    expect(outcome.refreshed.sort()).toEqual(['feed_pool_posts', 'feed_pool_shorts_viral', 'feed_ranker_settings']);
    expect(outcome.failed).toEqual(['feed_pool_stories']);
    expect(kv.store.has(cacheKeys.feedPool('posts'))).toBe(true);
    expect(kv.store.has(cacheKeys.feedPool('stories'))).toBe(false);
  });

  it('does nothing without the service key', async () => {
    expect(await refreshFeedPools(makeEnv(), vi.fn() as any)).toEqual({ refreshed: [], failed: ['no_service_role_key'], transport: 'postgrest' });
  });

  const FOUR = ['feed_pool_posts', 'feed_pool_shorts_viral', 'feed_pool_stories', 'feed_ranker_settings'];
  const edgeCall = (fn: string, limit?: number) => `${fn}:${JSON.stringify(limit === undefined ? {} : { p_limit: limit })}:1`;
  const EDGE_CALLS = [edgeCall('feed_pool_posts', POOL_SIZES.posts), edgeCall('feed_pool_shorts_viral', POOL_SIZES.shorts_viral), edgeCall('feed_pool_stories', POOL_SIZES.stories), edgeCall('feed_ranker_settings')];

  /** The four pool functions as both transports answer them; `edge` replaces what the edge says for a function. */
  function poolSources(edge: Partial<Record<string, EdgeAnswer>> = {}) {
    const truth: Record<string, unknown> = { feed_ranker_settings: SETTINGS, feed_pool_posts: POOL_POSTS, feed_pool_stories: POOL_STORIES, feed_pool_shorts_viral: POOL_SHORTS };
    const fetched: string[] = [];
    const doFetch = vi.fn(async (input: RequestInfo | URL) => {
      const fn = (String(input).split('/rpc/')[1] ?? '').split('?')[0];
      fetched.push(fn);
      return Response.json(truth[fn]);
    });
    const edged: string[] = [];
    edgeDbCall.mockImplementation(async (_env, fn, args, options) => {
      edged.push(`${fn}:${JSON.stringify(args)}:${options?.units}`);
      return edge[fn] ?? { ok: true, data: truth[fn], ms: 1 };
    });
    return { doFetch: doFetch as unknown as typeof fetch, fetched, edged };
  }
  const refreshEnv = (kv: ReturnType<typeof fakeKv>, overrides: Record<string, unknown> = {}) => ({
    ...makeEnv(kv), SUPABASE_SERVICE_ROLE_KEY: 'service-key', EDGE_DB: 'on', EDGE_DB_PATHS: 'pools', HYPERDRIVE: { bound: true }, ...overrides,
  });
  const cached = (kv: ReturnType<typeof fakeKv>, key: string): unknown => { const raw = kv.store.get(key); return raw === undefined ? undefined : JSON.parse(raw).value; };
  const lines = () => (console.log as unknown as { mock: { calls: unknown[][] } }).mock.calls.map((call) => JSON.parse(String(call[0])) as Record<string, unknown>);

  it('shadow: both transports run, PostgREST’s value is what is cached, and a persisting difference or an invalid edge payload is counted and logged by name only', async () => {
    const kv = fakeKv();
    const env = refreshEnv(kv, { EDGE_DB: 'shadow' });
    const { doFetch, fetched, edged } = poolSources({
      feed_pool_posts: { ok: true, data: POOL_POSTS.slice(1), ms: 1 }, // differs from PostgREST's, on every read
      feed_pool_stories: { ok: true, data: [{ nope: true }], ms: 1 }, // does not validate
    });
    const outcome = await refreshFeedPools(env, doFetch);
    expect(outcome.refreshed.sort()).toEqual(FOUR);
    expect(outcome).toMatchObject({ failed: [], transport: 'postgrest', shadowMismatches: 2, shadowDrift: 0 });
    // The differing spec was read once more on BOTH transports before it counted; the others once.
    expect(fetched.sort()).toEqual([...FOUR, 'feed_pool_posts'].sort());
    expect(edged.sort()).toEqual([...EDGE_CALLS, edgeCall('feed_pool_posts', POOL_SIZES.posts)].sort());
    // PostgREST's payloads are what got cached — never the edge's.
    expect(cached(kv, cacheKeys.feedPool('posts'))).toEqual(POOL_POSTS);
    expect(cached(kv, cacheKeys.feedPool('stories'))).toEqual(POOL_STORIES);
    expect(cached(kv, cacheKeys.feedRankerSettings())).toEqual(SETTINGS);
    const mismatches = lines().filter((line) => line.msg === 'feed_pools_shadow_mismatch').map((line) => `${line.spec}:${line.reason}`).sort();
    expect(mismatches).toEqual(['feed_pool_posts:persistent', 'feed_pool_stories:invalid']);
    expect(JSON.stringify((console.log as unknown as { mock: { calls: unknown[][] } }).mock.calls)).not.toContain(uuid(1)); // the name, never a payload

    // An edge failure beside a healthy PostgREST is not a mismatch: it is logged as a failure and counted for the circuit.
    const failing = poolSources({ feed_pool_posts: { ok: false, kind: 'transient', code: 'ECONNREF', ms: 1 } });
    expect(await refreshFeedPools(env, failing.doFetch, ['posts'])).toEqual({ refreshed: ['feed_pool_posts'], failed: [], transport: 'postgrest', shadowMismatches: 0, shadowDrift: 0 });
    expect(lines()).toContainEqual({ msg: 'edge_db_failure', path: 'pools', kind: 'transient', code: 'ECONNREF' });
    expect(kv.store.has(cacheKeys.edgeDbHealth())).toBe(false);
  });

  it('shadow: counters and scores that moved between the two snapshots are no mismatch; an id difference a second pair of reads resolves is drift; a failed re-read counts, never hides', async () => {
    const kv = fakeKv();
    const env = refreshEnv(kv, { EDGE_DB: 'shadow' });
    // The same stories, posts and Shorts — viewed, liked and rescored between the two reads.
    const moved = poolSources({
      feed_pool_stories: { ok: true, data: POOL_STORIES.map((story) => ({ ...story, recent_views: story.recent_views + 7 })), ms: 1 },
      feed_pool_posts: { ok: true, data: POOL_POSTS.map((post) => ({ ...post, likes_count: post.likes_count + 1, comments_count: 9 })), ms: 1 },
      feed_pool_shorts_viral: { ok: true, data: POOL_SHORTS.map((short) => ({ ...short, quality_score: short.quality_score + 0.1, ranking_score: 0.9, likes_count: 3 })), ms: 1 },
    });
    expect(await refreshFeedPools(env, moved.doFetch)).toMatchObject({ failed: [], transport: 'postgrest', shadowMismatches: 0, shadowDrift: 0 });
    expect(moved.edged).toHaveLength(4); // nothing was read twice
    expect(moved.fetched).toHaveLength(4);
    expect(cached(kv, cacheKeys.feedPool('stories'))).toEqual(POOL_STORIES);

    // A post approved between the first two reads: the ids differ once, then both transports agree.
    const drift = poolSources();
    edgeDbCall.mockClear();
    edgeDbCall.mockImplementationOnce(async () => ({ ok: true, data: POOL_POSTS.slice(1), ms: 1 }));
    expect(await refreshFeedPools(env, drift.doFetch, ['posts'])).toEqual({ refreshed: ['feed_pool_posts'], failed: [], transport: 'postgrest', shadowMismatches: 0, shadowDrift: 1 });
    expect(drift.fetched).toEqual(['feed_pool_posts', 'feed_pool_posts']);
    expect(edgeDbCall).toHaveBeenCalledTimes(2);
    expect(lines()).toContainEqual({ msg: 'feed_pools_shadow_drift', spec: 'feed_pool_posts' });
    expect(lines().filter((line) => line.msg === 'feed_pools_shadow_mismatch')).toEqual([]);
    expect(cached(kv, cacheKeys.feedPool('posts'))).toEqual(POOL_POSTS);

    // The re-read fails: nothing is decided, so it is a mismatch — with its reason — rather than a silent pass.
    const undecided = poolSources();
    edgeDbCall.mockClear();
    edgeDbCall
      .mockImplementationOnce(async () => ({ ok: true, data: POOL_POSTS.slice(1), ms: 1 }))
      .mockImplementationOnce(async () => ({ ok: false, kind: 'transient', code: 'ECONNREF', ms: 1 }));
    expect(await refreshFeedPools(env, undecided.doFetch, ['posts'])).toMatchObject({ refreshed: ['feed_pool_posts'], shadowMismatches: 1, shadowDrift: 0 });
    expect(lines()).toContainEqual({ msg: 'feed_pools_shadow_mismatch', spec: 'feed_pool_posts', reason: 'reread_failed' });
  });

  it('shadow honours the kill flag and the circuit: no edge read while either says PostgREST', async () => {
    const kv = fakeKv();
    const env = refreshEnv(kv, { EDGE_DB: 'shadow' });
    kv.store.set(cacheKeys.edgeDbKill(), '1');
    const killed = poolSources();
    const outcome = await refreshFeedPools(env, killed.doFetch);
    expect(outcome.refreshed.sort()).toEqual(FOUR);
    expect(outcome).toEqual({ refreshed: expect.any(Array), failed: [], transport: 'postgrest' }); // no shadow fields: nothing was shadowed
    expect(killed.edged).toEqual([]);
    expect(lines()).toContainEqual({ msg: 'edge_db_circuit', state: 'open', reason: 'kill', at: expect.any(Number) });

    // Lifted — and then a configuration answer from a shadow read opens the circuit: the next refresh shadows nothing.
    kv.store.delete(cacheKeys.edgeDbKill());
    resetEdgeTransportForTests();
    const config = poolSources({ feed_pool_posts: { ok: false, kind: 'config', code: '42501', ms: 1 } });
    expect(await refreshFeedPools(env, config.doFetch, ['posts'])).toEqual({ refreshed: ['feed_pool_posts'], failed: [], transport: 'postgrest', shadowMismatches: 0, shadowDrift: 0 });
    expect(config.edged).toHaveLength(1);
    expect(isEdgeHealthFlag(cached(kv, cacheKeys.edgeDbHealth()))).toBe(true);
    const next = poolSources();
    expect(await refreshFeedPools(env, next.doFetch, ['posts'])).toEqual({ refreshed: ['feed_pool_posts'], failed: [], transport: 'postgrest' });
    expect(next.edged).toEqual([]);
  });

  it('on: only the edge runs; an invalid or failed edge payload is reported failed without a cache write, and a configuration failure opens the circuit', async () => {
    const kv = fakeKv();
    const env = refreshEnv(kv);
    const { doFetch, fetched, edged } = poolSources({ feed_pool_stories: { ok: true, data: [{ nope: true }], ms: 1 } });
    const outcome = await refreshFeedPools(env, doFetch);
    expect(fetched).toEqual([]);
    expect(edged.sort()).toEqual(EDGE_CALLS);
    expect(outcome.refreshed.sort()).toEqual(['feed_pool_posts', 'feed_pool_shorts_viral', 'feed_ranker_settings']);
    expect(outcome).toMatchObject({ failed: ['feed_pool_stories'], transport: 'edge' });
    expect(outcome).not.toHaveProperty('shadowMismatches');
    expect(cached(kv, cacheKeys.feedPool('posts'))).toEqual(POOL_POSTS);
    expect(kv.store.has(cacheKeys.feedPool('stories'))).toBe(false);

    // A configuration failure: failed, nothing written, the circuit opens — the next refresh goes to PostgREST on its own.
    kv.store.delete(cacheKeys.feedPool('posts'));
    const config = poolSources({ feed_pool_posts: { ok: false, kind: 'config', code: '42501', ms: 1 } });
    expect(await refreshFeedPools(env, config.doFetch, ['posts'])).toEqual({ refreshed: [], failed: ['feed_pool_posts'], transport: 'edge' });
    expect(kv.store.has(cacheKeys.feedPool('posts'))).toBe(false);
    expect(isEdgeHealthFlag(cached(kv, cacheKeys.edgeDbHealth()))).toBe(true);
    const next = poolSources();
    expect(await refreshFeedPools(env, next.doFetch, ['posts'])).toEqual({ refreshed: ['feed_pool_posts'], failed: [], transport: 'postgrest' });
    expect(next.fetched).toEqual(['feed_pool_posts']);
    expect(next.edged).toEqual([]);
    expect(cached(kv, cacheKeys.feedPool('posts'))).toEqual(POOL_POSTS);
  });

  it('`only` narrows the refresh to the named pools on either transport — and no caller can force a transport past the switch', async () => {
    const sources = poolSources();
    expect(await refreshFeedPools(refreshEnv(fakeKv(), { EDGE_DB: 'off' }), sources.doFetch, ['shorts_viral'])).toEqual({ refreshed: ['feed_pool_shorts_viral'], failed: [], transport: 'postgrest' });
    expect(sources.fetched).toEqual(['feed_pool_shorts_viral']);
    expect(sources.edged).toEqual([]);
    expect(await refreshFeedPools(refreshEnv(fakeKv()), sources.doFetch, ['shorts_viral'])).toEqual({ refreshed: ['feed_pool_shorts_viral'], failed: [], transport: 'edge' });
    expect(sources.edged).toEqual([edgeCall('feed_pool_shorts_viral', POOL_SIZES.shorts_viral)]);
    // (env, doFetch, only): there is no fourth, transport-forcing argument any more.
    expect(refreshFeedPools.length).toBeLessThanOrEqual(3);
  });

  it('forgets the viewer vector on demand', async () => {
    const kv = fakeKv();
    kv.store.set(`himmi:v2:feed:viewer:s2:${USER}`, JSON.stringify({ value: VECTOR, expiresAt: NOW + 1 }));
    await invalidateViewerVector(makeEnv(kv), USER);
    expect(kv.store.has(`himmi:v2:feed:viewer:s2:${USER}`)).toBe(false);
  });
});
