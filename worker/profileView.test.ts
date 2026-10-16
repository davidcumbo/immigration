import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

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
import { cacheKeys } from './cache/keys';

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
const MIGRATION = fs.readFileSync(path.join(process.cwd(), 'supabase/migrations/20260901133000_cached_shared_read_rpcs.sql'), 'utf8');

const NO_CACHE_ENV: any = {
  SUPABASE_URL: 'https://db.test',
  SUPABASE_ANON_KEY: 'anon-key-not-a-real-secret',
  SIGNING_SECRET: 'test-secret-123',
};

const CACHED_ENV: any = {
  ...NO_CACHE_ENV,
  UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'test-token-not-a-real-secret',
};

const ctx: any = { waitUntil: vi.fn() };

/** What users_are_blocked answers: a boolean, or the raw Response for a failure. */
function stubUpstream(blockAnswer: boolean | (() => Response) = false) {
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
      return new Response(JSON.stringify({
        profile: PROFILE, posts: POSTS, reposts: [], journeys: [],
        businessProfile: null,
      }), { status: 200, headers: { 'Content-Type': 'application/json' } });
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
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => vi.unstubAllGlobals());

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
    expect(MIGRATION).toMatch(/p\.author_id = p_profile_id and p\.business_id is null and p\.status = 'approved'/);
    expect(calls.filter((c) => c.url.includes('/rest/v1/rpc/get_cached_profile_view'))).toHaveLength(1);
  });

  it('forces the published-or-null filter on the profile\'s journeys regardless of who is asking', async () => {
    stubUpstream();
    await get(PROFILE_ID, NO_CACHE_ENV, authed());
    expect(MIGRATION).toMatch(/j\.status = 'published' or j\.status is null/);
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
      journeys: [],
      businessProfile: null,
    });
    const calls = stubUpstream();

    const response = await get(PROFILE_ID, CACHED_ENV, authed());

    expect(response.status).toBe(200);
    // The block check (handleProfileView, "checked uncached on every request, BEFORE the
    // shared cache") is a real Postgres call that must run even on a cache hit — a blocked
    // viewer must never read a warm cache straight through. This asserts that specific call
    // and nothing else touches Postgres: the cached profile payload itself must not be
    // re-fetched, which is the invariant this test actually exists to protect.
    const restCalls = calls.filter((c) => c.url.includes('/rest/v1/'));
    expect(restCalls).toHaveLength(1);
    expect(restCalls[0].url).toContain('users_are_blocked');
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
  const CACHED_PAYLOAD = { profile: PROFILE, posts: POSTS, reposts: [], journeys: [], businessProfile: null };

  it('a block in either direction answers the empty view', async () => {
    redis.get.mockResolvedValue(CACHED_PAYLOAD);
    stubUpstream(true);
    const response = await get(PROFILE_ID, CACHED_ENV, authed());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ profile: null, posts: [], reposts: [], journeys: [], businessProfile: null });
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
