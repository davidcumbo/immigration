import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Tests for GET /api/home/sidebar — the one piece of the Home feed that is safe to serve from
 * a shared Redis cache (see worker/cache/homeSidebar.ts for the per-table RLS proof). The
 * personalized feed itself is untouched by this route; these tests are only about the
 * secondary, non-personalized rail.
 *
 * Mirrors the mocking conventions in publicSurface.test.ts, adapted for a route that (unlike
 * the /api/public/ namespace) requires a verified session before serving anything, cached or
 * not.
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

const USER_ID = 'a2f6b4d0-1111-4a11-9999-abcdefabcdef';
// Shaped like a real access token (3 dot-separated base64url parts, ES256 header) so
// verifyAccessTokenLocally's structural checks pass and it falls through to "unknown"
// (unresolvable kid) rather than short-circuiting to "invalid" — getUserId then resolves
// identity via the stubbed /auth/v1/user fetch below, same as before local verification existed.
const encodeTestJwtPart = (value: unknown) =>
  btoa(JSON.stringify(value)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const CALLER_TOKEN = `${encodeTestJwtPart({ alg: 'ES256', kid: 'legacy-test', typ: 'JWT' })}.${encodeTestJwtPart({ sub: USER_ID, exp: 4_102_444_800 })}.AA`;

const JOBS = [{ id: 'j-1', title: 'Consultor', city: 'Lisboa', country_code: 'PT', workplace: 'HYBRID', organization: { name: 'A Lda', verified: true } }];
const ACCOMMODATIONS = [{ id: 'a-1', title: 'Estúdio', price: 800, currency: 'EUR', location_city: 'Lisboa', location_country: 'Portugal', property_type: 'Estúdio', images: [] }];
const SPECIALISTS = [{ id: 's-1', owner_id: 'u-1', business_name: 'Dra. Ramos', categories: ['Vistos'], logo_url: null, is_verified: true }];
const BLOG = [{ id: 'b-1', title: 'Guia de vistos', slug: 'guia-vistos', category: 'Visas', cover_image: null, read_time: 4, is_news: false }];
const BLOG_NEWS = [{ id: 'n-1', title: 'Notícia', slug: 'noticia', category: 'Imigração', cover_image: null, read_time: 1, is_news: true }];

const SIDEBAR = { jobs: JOBS, accommodations: ACCOMMODATIONS, specialists: SPECIALISTS, blog: BLOG, blogNews: BLOG_NEWS };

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

/** Stubs auth verification + the 5 upstream table reads, and records every call made. */
function stubUpstream() {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.includes('/auth/v1/user')) {
      return new Response(JSON.stringify({ id: USER_ID }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/rest/v1/rpc/talent_list_open_jobs')) {
      return new Response(JSON.stringify({ enabled: true, jobs: JOBS }), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/rest/v1/accommodations')) {
      return new Response(JSON.stringify(ACCOMMODATIONS), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/rest/v1/business_profiles')) {
      return new Response(JSON.stringify(SPECIALISTS), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    if (url.includes('/rest/v1/blog_posts')) {
      // News and articles are two separate queries, told apart by their is_news filter.
      // Answering both with the same rows would hide the very bug this split exists to
      // fix, so the stub distinguishes them the way PostgREST would.
      const body = url.includes('is_news=eq.true') ? BLOG_NEWS : BLOG;
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return new Response('not found', { status: 404 });
  }));
  return calls;
}

function get(env: any = NO_CACHE_ENV, init: RequestInit = {}) {
  return worker.fetch(new Request('https://immitrip.com/api/home/sidebar', init), env, ctx);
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

describe('GET /api/home/sidebar — authorization', () => {
  it('refuses a caller with no Authorization header at all', async () => {
    stubUpstream();
    const response = await get();
    expect(response.status).toBe(401);
  });

  it('refuses a caller whose token Supabase Auth rejects', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain('/auth/v1/user');
      return new Response('invalid', { status: 401 });
    }));
    const response = await get(NO_CACHE_ENV, authed());
    expect(response.status).toBe(401);
  });

  it('answers 405 rather than 404 on a wrong method', async () => {
    const response = await get(NO_CACHE_ENV, { method: 'POST' });
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET');
  });

  it('is marked private, never publicly cacheable — this route is always session-gated', async () => {
    stubUpstream();
    const response = await get(NO_CACHE_ENV, authed());
    expect(response.headers.get('Cache-Control')).toContain('private');
    expect(response.headers.get('Vary')).toBe('Authorization');
  });
});

describe('GET /api/home/sidebar — payload and upstream calls', () => {
  it('returns the merged jobs/accommodations/specialists/blog payload', async () => {
    stubUpstream();
    const response = await get(NO_CACHE_ENV, authed());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SIDEBAR);
  });

  it('reads with the CALLER\'S OWN token, never a service-role credential', async () => {
    const calls = stubUpstream();
    await get(NO_CACHE_ENV, authed());

    const tableCalls = calls.filter((c) => c.url.includes('/rest/v1/'));
    expect(tableCalls.length).toBe(5);
    for (const call of tableCalls) {
      const headers = call.init.headers as Record<string, string>;
      expect(headers.Authorization).toBe(`Bearer ${CALLER_TOKEN}`);
      expect(JSON.stringify(headers)).not.toContain('service_role');
    }
  });

  it('filters accommodations and business_profiles to status=active, and blog_posts to is_published=true', async () => {
    const calls = stubUpstream();
    await get(NO_CACHE_ENV, authed());

    const accUrl = calls.find((c) => c.url.includes('/rest/v1/accommodations'))?.url ?? '';
    const bizUrl = calls.find((c) => c.url.includes('/rest/v1/business_profiles'))?.url ?? '';
    const blogUrls = calls.filter((c) => c.url.includes('/rest/v1/blog_posts')).map((c) => c.url);
    expect(accUrl).toContain('status=eq.active');
    expect(bizUrl).toContain('status=eq.active');
    // The rail opens a specialist at /profile/<owner>: the owner travels in the payload, and a
    // page nobody owns — no profile to open — is left out at the query, not at render time.
    expect(decodeURIComponent(bizUrl)).toContain('select=id,owner_id,business_name,categories,logo_url,is_verified');
    expect(bizUrl).toContain('owner_id=not.is.null');
    // BOTH blog queries must be filtered — an unfiltered one would put unpublished drafts
    // into a payload every authenticated caller shares.
    expect(blogUrls).toHaveLength(2);
    for (const url of blogUrls) expect(url).toContain('is_published=eq.true');
  });

  /**
   * Regression guard for a real production bug: news and articles shared one "newest 8
   * posts" query that the client split afterwards, so whichever type had the more recent
   * timestamps starved the other. The seeded SEO guides are future-dated, so every slot
   * was an article and a news item published that same day never reached the payload —
   * the rail read "Nenhuma notícia disponível" while the News Centre had a live post.
   */
  it('fetches news and articles as SEPARATE queries, so neither can crowd the other out', async () => {
    const calls = stubUpstream();
    // One request only: a second would double the cache writes another test counts.
    const payload = await (await get(NO_CACHE_ENV, authed())).json() as any;

    const blogUrls = calls.filter((c) => c.url.includes('/rest/v1/blog_posts')).map((c) => c.url);
    expect(blogUrls.some((url) => url.includes('is_news=eq.true'))).toBe(true);
    expect(blogUrls.some((url) => url.includes('is_news=eq.false'))).toBe(true);

    // And each lands in its own field, rather than being merged back into one list.
    expect(payload.blogNews).toEqual(BLOG_NEWS);
    expect(payload.blog).toEqual(BLOG);
  });

  it('bounds each list with a limit, so a page load can never pull an unbounded table scan', async () => {
    const calls = stubUpstream();
    await get(NO_CACHE_ENV, authed());
    for (const table of ['accommodations', 'business_profiles', 'blog_posts']) {
      const url = calls.find((c) => c.url.includes(`/rest/v1/${table}`))?.url ?? '';
      expect(url).toMatch(/limit=\d+/);
    }
    const talent = calls.find((c) => c.url.includes('/rest/v1/rpc/talent_list_open_jobs'));
    expect(JSON.parse(String(talent?.init.body))).toEqual({ p_limit: 3 });
    // The retired legacy jobs board is never read.
    expect(calls.some((c) => c.url.includes('/rest/v1/jobs'))).toBe(false);
  });
});

describe('GET /api/home/sidebar — Redis behaviour', () => {
  it('serves a cache hit without querying Postgres, but still verifies the session', async () => {
    redis.get.mockResolvedValue(SIDEBAR);
    const calls = stubUpstream();

    const response = await get(CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SIDEBAR);
    // Exactly the auth check — zero table reads on a hit.
    expect(calls.filter((c) => c.url.includes('/rest/v1/'))).toHaveLength(0);
    expect(calls.some((c) => c.url.includes('/auth/v1/user'))).toBe(true);
  });

  it('writes to a global key with no user id in it, so two different callers share one entry', async () => {
    redis.get.mockResolvedValue(null);
    stubUpstream();

    await get(CACHED_ENV, authed());

    const written = redis.set.mock.calls.map((call) => call[0]);
    expect(written).toContain(cacheKeys.homeSidebar());
    expect(cacheKeys.homeSidebar()).toBe(`${CACHE_NAMESPACE_PREFIX}home:sidebar`);
    expect(cacheKeys.homeSidebar()).not.toContain(USER_ID);
  });

  it('falls back to Postgres when Redis is down (fail-open)', async () => {
    redis.get.mockRejectedValue(new Error('ECONNREFUSED'));
    redis.set.mockRejectedValue(new Error('ECONNREFUSED'));
    const calls = stubUpstream();

    const response = await get(CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SIDEBAR);
    expect(calls.filter((c) => c.url.includes('/rest/v1/')).length).toBe(5);
  });

  it('rejects a malformed cached payload and falls back to Postgres', async () => {
    redis.get.mockResolvedValue({ jobs: 'not-an-array' });
    stubUpstream();

    const response = await get(CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SIDEBAR);
    expect(redis.del).toHaveBeenCalledWith(cacheKeys.homeSidebar());
  });

  it('caches a genuinely empty result too (an empty list is a valid answer here, not a failed read)', async () => {
    redis.get.mockResolvedValue(null);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes('/auth/v1/user')) {
        return new Response(JSON.stringify({ id: USER_ID }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      return new Response('[]', { status: 200, headers: { 'Content-Type': 'application/json' } });
    }));

    const response = await get(CACHED_ENV, authed());

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      jobs: [], accommodations: [], specialists: [], blog: [], blogNews: [],
    });
    const written = redis.set.mock.calls.filter((call) => call[0] === cacheKeys.homeSidebar());
    expect(written).toHaveLength(1);
  });
});
