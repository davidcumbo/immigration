import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { latestMigrationDefinition } from '../src/test/migrations';

/**
 * Tests for GET /api/profile/view — the "someone else is viewing this profile" payload (see
 * worker/cache/profileView.ts). Never called for a profile owner's own view (enforced client
 * side, ProfilePage.tsx's `isOwnProfile` gate); this route itself has no concept of "owner" —
 * it always returns the public-safe subset, which is what makes it safe to share across every
 * caller who does request a given profile id.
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
import { CACHE_NAMESPACE_PREFIX, cacheKeys } from './cache/keys';

const USER_ID = 'a2f6b4d0-3333-4a11-9999-abcdefabcdef';
const PROFILE_ID = 'b3f6b4d0-4444-4a11-9999-abcdefabcdef';
// Shaped like a real access token (3 dot-separated base64url parts, ES256 header) so
// verifyAccessTokenLocally's structural checks pass and it falls through to "unknown"
// (unresolvable kid) rather than short-circuiting to "invalid" — getUserId then resolves
// identity via the stubbed /auth/v1/user fetch below, same as before local verification existed.
const encodeTestJwtPart = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const CALLER_TOKEN = `${encodeTestJwtPart({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${encodeTestJwtPart({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;

const PROFILE = { id: PROFILE_ID, username: 'maria', full_name: 'Maria' };
const POSTS = [{ id: 'p-1', author_id: PROFILE_ID, status: 'approved' }];
const VIEW = { profile: PROFILE, posts: POSTS, reposts: [], businessProfile: null };
/** The view's live body, provided migrations are the source of truth. */
const PROFILE_VIEW_SQL = latestMigrationDefinition(/create or replace function public\.get_cached_profile_view\(/i, /\n\$\$;/);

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

/** What users_are_blocked answers (a boolean, or the raw Response for a failure), and what get_cached_profile_view returns. */
function stubUpstream(blockAnswer: boolean | (() => Response) = false, view: Record<string, unknown> = VIEW) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/rest/v1/rpc/users_are_blocked')) {
      return typeof blockAnswer === 'function'
        ? blockAnswer()
        : new Response(JSON.stringify(blockAnswer), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/rest/v1/rpc/get_cached_profile_view')) {
      return new Response(JSON.stringify(view), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    // reposts, turismo_journeys, event_participants, business_profiles all default to empty.
    return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
  }));
  return calls;
}

function get(id: string | null, env: any = NO_CACHE_ENV, init: RequestInit = {}) {
  const url = id ? `https://immitrip.com/api/profile/view?id=${id}` : 'https://immitrip.com/api/profile/view';
  return worker.fetch(new Request(url, init), env, ctx);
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

/**
 * Every cache miss of this route queues on the one shared-read Durable Object, and the id is the
 * cache key. What one account may make that queue do is bounded, and an id that is not one is
 * refused before the cache, the block check or the limiter is asked anything.
 */
describe('GET /api/profile/view — one account cannot starve the shared-read queue', () => {
  it.each(['not-a-uuid', `${PROFILE_ID}x`, "' or 1=1 --"])('refuses the id %j before the cache is touched', async (id) => {
    const calls = stubUpstream();
    const response = await get(encodeURIComponent(id), CACHED_ENV, authed());
    expect(response.status).toBe(400);
    expect(redis.get).not.toHaveBeenCalled();
    expect(limiterChecks).toEqual([]);
    expect(calls.some((c) => c.url.includes('/rest/v1/'))).toBe(false);
  });

  it('answers 429 once the account is over its limit, before the block check or the cache', async () => {
    const calls = stubUpstream();
    limiterAllows = false;
    const response = await get(PROFILE_ID, CACHED_ENV, authed());
    expect(response.status).toBe(429);
    expect(redis.get).not.toHaveBeenCalled();
    expect(calls.some((c) => c.url.includes('/rest/v1/'))).toBe(false);
  });

  it('checks a per-minute and a per-hour window for the account', async () => {
    stubUpstream();
    expect((await get(PROFILE_ID, NO_CACHE_ENV, authed())).status).toBe(200);
    expect(limiterChecks.sort()).toEqual([`profile-view-burst:${USER_ID}`, `profile-view:${USER_ID}`]);
  });

  it('keeps one cache entry per profile, however the id is spelled', async () => {
    redis.get.mockResolvedValue(null);
    stubUpstream();
    await get(PROFILE_ID.toUpperCase(), CACHED_ENV, authed());
    expect(redis.set.mock.calls.map((call) => call[0])).toContain(cacheKeys.profileView(PROFILE_ID));
  });
});

describe('GET /api/profile/view — authorization and input', () => {
  it('refuses a caller with no Authorization header at all', async () => {
    stubUpstream();
    const response = await get(PROFILE_ID);
    expect(response.status).toBe(401);
  });

  it('answers 400 when the id param is missing', async () => {
    stubUpstream();
    const response = await get(null, NO_CACHE_ENV, authed());
    expect(response.status).toBe(400);
  });

  it('answers 405 rather than 404 on a wrong method', async () => {
    const response = await get(PROFILE_ID, NO_CACHE_ENV, { method: 'POST' });
    expect(response.status).toBe(405);
  });

  it('is marked private, never publicly cacheable', async () => {
    stubUpstream();
    const response = await get(PROFILE_ID, NO_CACHE_ENV, authed());
    expect(response.headers.get('Cache-Control')).toContain('private');
    expect(response.headers.get('Vary')).toBe('Authorization');
  });
});

describe('GET /api/profile/view — the RLS-leak-prevention filter', () => {
  it('forces status=eq.approved on the profile\'s posts regardless of who is asking', async () => {
    const calls = stubUpstream();
    await get(PROFILE_ID, NO_CACHE_ENV, authed());
    // The profile's posts WHERE clause restricts to the approved subset, whatever else it says
    // (the page-signed filter `business_id is null` leaves with one-profile-per-person).
    expect(PROFILE_VIEW_SQL).toMatch(/where p\.author_id = p_profile_id\b[^)]*\bp\.status = 'approved'/);
    expect(calls.filter((c) => c.url.includes('/rest/v1/rpc/get_cached_profile_view'))).toHaveLength(1);
  });

  it('reads with the CALLER\'S OWN token, never a service-role credential', async () => {
    const calls = stubUpstream();
    await get(PROFILE_ID, NO_CACHE_ENV, authed());
    const tableCalls = calls.filter((c) => c.url.includes('/rest/v1/rpc/get_cached_profile_view'));
    expect(tableCalls).toHaveLength(1);
    for (const call of tableCalls) {
      const headers = call.init.headers as Record<string, string>;
      expect(headers.Authorization).toBe(`Bearer ${CALLER_TOKEN}`);
      expect(JSON.stringify(headers)).not.toContain('service_role');
    }
  });
});

describe('GET /api/profile/view — Redis behaviour', () => {
  it('serves a cached profile without re-querying Postgres for it, but still checks blocks and verifies the session', async () => {
    redis.get.mockResolvedValue({
      profile: PROFILE,
      posts: POSTS,
      reposts: [],
      businessProfile: null,
    });
    const calls = stubUpstream();

    const response = await get(PROFILE_ID, CACHED_ENV, authed());

    expect(response.status).toBe(200);
    // The block check (handleProfileView, "checked uncached on every request, BEFORE the
    // shared cache") is a real Postgres call that must run even on a cache hit — a blocked
    // viewer must never read a warm cache straight through. Specialist page-view counting
    // also fires once (fire-and-forget). The cached profile payload itself must not be
    // re-fetched — that is the invariant this test protects.
    const restCalls = calls.filter((c) => c.url.includes('/rest/v1/'));
    expect(restCalls.map((c) => c.url.replace(/^.*\/rpc\//, '').split('?')[0]).sort()).toEqual([
      'increment_specialist_profile_view',
      'users_are_blocked',
    ]);
    expect(calls.some((c) => c.url.includes('get_cached_profile_view'))).toBe(false);
    expect(calls.some((c) => c.url.includes('/auth/v1/user'))).toBe(true);
  });

  it('keys different profiles separately', async () => {
    redis.get.mockResolvedValue(null);
    stubUpstream();

    const otherId = 'c4f6b4d0-5555-4a11-9999-abcdefabcdef';
    await get(otherId, CACHED_ENV, authed());

    const written = redis.set.mock.calls.map((call) => call[0]);
    expect(written).toContain(cacheKeys.profileView(otherId));
    expect(cacheKeys.profileView(otherId)).not.toBe(cacheKeys.profileView(PROFILE_ID));
    // 'v3': the profile gained pinned_topic, so a v2 entry — five minutes long, without the card —
    // is never read by the new client.
    expect(cacheKeys.profileView(otherId)).toBe(`${CACHE_NAMESPACE_PREFIX}profile:view:v3:${otherId}`);
  });

  it('drops a cached post whose reach was limited, and keeps a repost whose post is gone', async () => {
    const limited = { id: 'post-limited', author_id: PROFILE_ID, status: 'approved' };
    redis.get.mockImplementation(async (key: string) => {
      if (key === cacheKeys.contentReach('post-limited')) return 0.1;
      return {
        profile: PROFILE,
        posts: [limited],
        reposts: [{ created_at: '2026-10-01T00:00:00Z', post: null }],
        businessProfile: null,
      };
    });
    stubUpstream();

    const response = await get(PROFILE_ID, CACHED_ENV, authed());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      profile: PROFILE,
      posts: [],
      reposts: [{ created_at: '2026-10-01T00:00:00Z', post: null }],
      businessProfile: null,
    });
  });

  it('falls back to Postgres when Redis is down (fail-open)', async () => {
    redis.get.mockRejectedValue(new Error('ECONNREFUSED'));
    redis.set.mockRejectedValue(new Error('ECONNREFUSED'));
    const calls = stubUpstream();

    const response = await get(PROFILE_ID, CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect(calls.filter((c) => c.url.includes('/rest/v1/')).length).toBeGreaterThan(0);
  });
});

describe('GET /api/profile/view — the block check fails closed', () => {
  const CACHED_PAYLOAD = { profile: PROFILE, posts: POSTS, reposts: [], businessProfile: null };

  it('a block in either direction answers the empty view', async () => {
    redis.get.mockResolvedValue(CACHED_PAYLOAD);
    stubUpstream(true);
    const response = await get(PROFILE_ID, CACHED_ENV, authed());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ profile: null, posts: [], reposts: [], businessProfile: null });
  });

  it.each([
    ['an error from the check', () => new Response('boom', { status: 500 })],
    ['an answer that is not a boolean', () => new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } })],
    ['a network failure', () => { throw new TypeError('fetch failed'); }],
  ])('%s answers 503 and never the cached profile', async (_label, answer) => {
    redis.get.mockResolvedValue(CACHED_PAYLOAD);
    stubUpstream(answer);
    const response = await get(PROFILE_ID, CACHED_ENV, authed());
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain('maria');
  });

  it('the owner viewing their own profile needs no block check', async () => {
    const calls = stubUpstream(() => new Response('boom', { status: 500 }));
    const response = await get(USER_ID, NO_CACHE_ENV, authed());
    expect(response.status).toBe(200);
    expect(calls.some((c) => c.url.includes('users_are_blocked'))).toBe(false);
  });
});

/**
 * A moderation decision is staff data (20261015190000_post_moderation_record.sql). Before that
 * migration this view serialized the whole posts row — the note, the moderator's id and the time
 * included, null or not — for the profile's posts AND the posts it reposted, and a view cached
 * then still carries them. The Worker strips them from every post row before serving or storing
 * the view (worker/cache/sharedPostRow.ts), whatever SQL is live.
 */
describe('GET /api/profile/view — staff-only fields never travel in the shared entry', () => {
  const NOTE = { moderation_note: 'nota-privada', moderated_by: USER_ID, moderated_at: '2026-10-01T00:00:00Z' };
  const EMPTY_NOTE = { moderation_note: null, moderated_by: null, moderated_at: null };
  const REPOSTED = { id: 'p-9', author_id: USER_ID, status: 'approved' };
  const CLEAN = { ...VIEW, reposts: [{ created_at: '2026-10-01T00:00:00Z', post: REPOSTED }] };
  const withStaff = (staff: Record<string, unknown>) => ({
    ...VIEW,
    posts: [{ ...POSTS[0], ...staff }],
    reposts: [{ created_at: '2026-10-01T00:00:00Z', post: { ...REPOSTED, ...staff } }],
  });
  const KEY = cacheKeys.profileView(PROFILE_ID);
  const viewRpcCalls = (calls: { url: string }[]) => calls.filter((c) => c.url.includes('/rest/v1/rpc/get_cached_profile_view'));

  it.each([['with a note', NOTE], ['all null', EMPTY_NOTE]])("the old SQL's post rows (staff keys %s), own and reposted, are served without them, and cached without them", async (_label, staff) => {
    redis.get.mockResolvedValue(null);
    stubUpstream(false, withStaff(staff));

    const response = await get(PROFILE_ID, CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(CLEAN);
    expect(redis.set).toHaveBeenCalledWith(KEY, CLEAN, expect.anything());
  });

  it('a cached view carrying a note is served without it and stored again without it — no database read', async () => {
    redis.get.mockResolvedValue(withStaff(NOTE));
    const calls = stubUpstream();

    const response = await get(PROFILE_ID, CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(CLEAN);
    expect(viewRpcCalls(calls)).toHaveLength(0);
    expect(redis.set).toHaveBeenCalledWith(KEY, CLEAN, expect.anything());
  });

  it('a repost whose post is gone (null) is served as it is, and a clean view is not written again', async () => {
    const view = { ...VIEW, reposts: [{ created_at: '2026-10-01T00:00:00Z', post: null }] };
    redis.get.mockResolvedValue(view);
    const calls = stubUpstream();

    const response = await get(PROFILE_ID, CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(view);
    expect(viewRpcCalls(calls)).toHaveLength(0);
    expect(redis.set.mock.calls.map((call) => call[0])).not.toContain(KEY);
  });
});
