import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Tests for GET /api/business/suggestions — the suggestions rail on a specialist page.
 *
 * Same leak class as the feed and profile routes: `business_profiles` and `services` both
 * carry viewer-dependent RLS (`status='active' OR owner OR is_admin()`, plus staff policies),
 * so whoever warms a key would otherwise decide what every later visitor sees. These tests
 * pin the forced `status=eq.active` filters that make one shared entry safe.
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

const USER_ID = 'a2f6b4d0-6666-4a11-9999-abcdefabcdef';
// Shaped like a real access token (3 dot-separated base64url parts, ES256 header) so
// verifyAccessTokenLocally's structural checks pass and it falls through to "unknown"
// (unresolvable kid) rather than short-circuiting to "invalid" — getUserId then resolves
// identity via the stubbed /auth/v1/user fetch below, same as before local verification existed.
const encodeTestJwtPart = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const BUSINESS_ID = 'b7f6b4d0-7777-4a11-9999-abcdefabcdef';
const CALLER_TOKEN = `${encodeTestJwtPart({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${encodeTestJwtPart({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;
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

const ENV: any = {
  SUPABASE_URL: 'https://db.test',
  SUPABASE_ANON_KEY: 'anon-key-not-a-real-secret',
  SIGNING_SECRET: 'test-secret-123',
  RATE_LIMITER: rateLimiter(),
};

const CACHED_ENV: any = {
  ...ENV,
  UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'test-token-not-a-real-secret',
};

const ctx: any = { waitUntil: vi.fn() };

function stubUpstream(subjectCategories: string[] | null = ['Vistos']) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200 });
    }
    if (url.includes('/rest/v1/rpc/get_cached_business_suggestions')) {
      return new Response(JSON.stringify({ specialists: [
        { id: 'other-1', business_name: 'Dra. Ramos', logo_url: null },
        { id: 'other-2', business_name: 'Consultoria X', logo_url: null },
        { id: 'other-3', business_name: 'Vistos Já', logo_url: null },
      ], communities: [{ id: 'g-1', name: 'Angolanos em Lisboa' }],
      services: [{ id: 's-1', business_id: 'other-1', title: 'Consulta' }] }), { status: 200 });
    }
    return new Response('[]', { status: 200 });
  }));
  return calls;
}

function get(id: string | null, env: any = ENV, init: RequestInit = {}) {
  const url = id
    ? `https://immitrip.com/api/business/suggestions?id=${id}`
    : 'https://immitrip.com/api/business/suggestions';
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
 * refused before the cache or the limiter is asked anything.
 */
describe('GET /api/business/suggestions — one account cannot starve the shared-read queue', () => {
  it.each(['another-business', `${BUSINESS_ID}0`, '../../etc'])('refuses the id %j before the cache is touched', async (id) => {
    const calls = stubUpstream();
    const response = await get(encodeURIComponent(id), CACHED_ENV, authed());
    expect(response.status).toBe(400);
    expect(redis.get).not.toHaveBeenCalled();
    expect(limiterChecks).toEqual([]);
    expect(calls.some((c) => c.url.includes('/rest/v1/'))).toBe(false);
  });

  it('answers 429 once the account is over its limit, before the cache is read', async () => {
    const calls = stubUpstream();
    limiterAllows = false;
    const response = await get(BUSINESS_ID, CACHED_ENV, authed());
    expect(response.status).toBe(429);
    expect(redis.get).not.toHaveBeenCalled();
    expect(calls.some((c) => c.url.includes('/rest/v1/'))).toBe(false);
  });

  it('checks a per-minute and a per-hour window for the account', async () => {
    stubUpstream();
    expect((await get(BUSINESS_ID, ENV, authed())).status).toBe(200);
    expect(limiterChecks.sort()).toEqual([`business-suggestions-burst:${USER_ID}`, `business-suggestions:${USER_ID}`]);
  });

  it('keeps one cache entry per business, however the id is spelled', async () => {
    redis.get.mockResolvedValue(null);
    stubUpstream();
    await get(BUSINESS_ID.toUpperCase(), CACHED_ENV, authed());
    expect(redis.set.mock.calls.map((call) => call[0])).toContain(cacheKeys.businessSuggestions(BUSINESS_ID));
  });
});

describe('GET /api/business/suggestions — authorization and input', () => {
  it('refuses a caller with no session', async () => {
    stubUpstream();
    expect((await get(BUSINESS_ID)).status).toBe(401);
  });

  it('answers 400 without an id', async () => {
    stubUpstream();
    expect((await get(null, ENV, authed())).status).toBe(400);
  });

  it('answers 405 on a wrong method', async () => {
    expect((await get(BUSINESS_ID, ENV, { method: 'POST' })).status).toBe(405);
  });

  it('is marked private, never publicly cacheable', async () => {
    stubUpstream();
    const response = await get(BUSINESS_ID, ENV, authed());
    expect(response.headers.get('Cache-Control')).toContain('private');
    expect(response.headers.get('Vary')).toBe('Authorization');
  });
});

describe('GET /api/business/suggestions — the RLS-leak-prevention filters', () => {
  it('forces status=eq.active on every business_profiles read, whoever is asking', async () => {
    const calls = stubUpstream();
    await get(BUSINESS_ID, ENV, authed());

    expect(MIGRATION).toMatch(/b\.id <> p_business_id and b\.status = 'active'/);
    expect(calls.filter((c) => c.url.includes('/rest/v1/rpc/get_cached_business_suggestions'))).toHaveLength(1);
  });

  it('forces status=eq.active on the services read', async () => {
    stubUpstream();
    await get(BUSINESS_ID, ENV, authed());
    expect(MIGRATION).toMatch(/s\.status = 'active'/);
  });

  it('reads with the caller\'s own token, never a service-role credential', async () => {
    const calls = stubUpstream();
    await get(BUSINESS_ID, ENV, authed());
    const rpcCalls = calls.filter((c) => c.url.includes('/rest/v1/rpc/get_cached_business_suggestions'));
    expect(rpcCalls).toHaveLength(1);
    for (const call of rpcCalls) {
      const headers = call.init.headers as Record<string, string>;
      expect(headers.Authorization).toBe(`Bearer ${CALLER_TOKEN}`);
      expect(JSON.stringify(headers)).not.toContain('service_role');
    }
  });

  it('derives the category from the subject business, never from the caller', async () => {
    const calls = stubUpstream(['Vistos']);
    // A caller-supplied category would be the obvious cache-key poisoning vector, so the
    // route accepts no such parameter: this one is ignored entirely.
    await worker.fetch(
      new Request(`https://immitrip.com/api/business/suggestions?id=${BUSINESS_ID}&category=INJECTED`, authed()),
      ENV,
      ctx,
    );
    const suggestionCall = calls.find((c) => c.url.includes('/rest/v1/rpc/get_cached_business_suggestions'));
    expect(suggestionCall?.url).not.toContain('INJECTED');
    expect(JSON.parse(String(suggestionCall?.init.body))).toEqual({ p_business_id: BUSINESS_ID });
  });
});

describe('GET /api/business/suggestions — payload and caching', () => {
  it('returns the three lists the rail renders', async () => {
    stubUpstream();
    const response = await get(BUSINESS_ID, ENV, authed());
    expect(response.status).toBe(200);
    const body = await response.json() as any;
    expect(Array.isArray(body.specialists)).toBe(true);
    expect(Array.isArray(body.communities)).toBe(true);
    expect(Array.isArray(body.services)).toBe(true);
  });

  it('keys per business, and serves a hit without touching Postgres', async () => {
    redis.get.mockResolvedValue({ specialists: [], communities: [], services: [] });
    const calls = stubUpstream();

    const response = await get(BUSINESS_ID, CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect(calls.filter((c) => c.url.includes('/rest/v1/'))).toHaveLength(0);
    expect(cacheKeys.businessSuggestions(BUSINESS_ID))
      .not.toBe(cacheKeys.businessSuggestions('another-business'));
  });

  it('keys under its own v2 segment, so an entry written before the ISO-currency services is never read', () => {
    // Entries live up to ten minutes and the old ones carry currency labels ('Kwanza') that the
    // new client's Intl formatting throws on: the release orphans them instead of serving them.
    expect(cacheKeys.businessSuggestions(BUSINESS_ID)).toBe(`himmi:v2:business:suggestions:v2:${BUSINESS_ID}`);
  });
});
