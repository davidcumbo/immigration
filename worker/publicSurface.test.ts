import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Tests for the /api/public/ namespace — the routes that intentionally answer callers with no
 * session — plus the sitemap Pages Function that now consumes one of them.
 *
 * The through-line of every case below is the same question: can a logged-out visitor get what
 * they legitimately need, and nothing more, no matter what Redis is doing?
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
import { onRequest as sitemapOnRequest } from '../functions/sitemap.xml';
import { resetCircuitBreaker, resetRedisClient } from './cache/redis';
import { CACHE_NAMESPACE_PREFIX, cacheKeys } from './cache/keys';

const GEO = {
  continents: [
    { id: 'c1', name: 'Europa' },
    { id: 'c2', name: 'África' },
  ],
  countries: [
    { id: 'p1', name: 'Portugal', continent_id: 'c1' },
    { id: 'a1', name: 'Angola', continent_id: 'c2' },
  ],
};

const SITEMAP = {
  // public_sitemap_data lists a specialist by the OWNER's profile id: the page is the profile.
  specialists: [{ id: 'owner-1', lastmod: '2026-08-20T10:00:00Z' }],
  accommodations: [{ id: 'a-1', lastmod: '2026-08-19T10:00:00Z' }],
  blog_posts: [{ slug: 'moving-to-portugal', lastmod: '2026-08-18T10:00:00Z' }],
  jobs: [{ id: 'j-1', lastmod: '2026-08-17T10:00:00Z' }],
  events: [{ id: 'e-1', lastmod: '2026-08-16T10:00:00Z' }],
};

/** Env WITHOUT Upstash credentials — the cache reports itself disabled and everything falls
 *  through to Postgres. This is also exactly the local-development configuration. */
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

/** Stubs the upstream PostgREST RPC call and records what was sent. */
function stubRpc(payload: unknown, status = 200) {
  const calls: { url: string; init: RequestInit }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    calls.push({ url: String(input), init });
    return new Response(JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  }));
  return calls;
}

function get(path: string, env: any = NO_CACHE_ENV, init: RequestInit = {}) {
  return worker.fetch(new Request(`https://immitrip.com${path}`, init), env, ctx);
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

// ── §23 public geography ──────────────────────────────────────────────────────────────────

describe('public geography — anonymous access', () => {
  it('serves a logged-out caller with no Authorization header at all', async () => {
    stubRpc(GEO);
    const response = await get('/api/public/reference/geo');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(GEO);
  });

  it('never forwards a caller token upstream, so the answer cannot vary by caller', async () => {
    const calls = stubRpc(GEO);
    // A signed-in browser would send this. The route must ignore it.
    await get('/api/public/reference/geo', NO_CACHE_ENV, {
      headers: { Authorization: 'Bearer some-user-jwt' },
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://db.test/rest/v1/rpc/public_reference_geo');
    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer anon-key-not-a-real-secret');
    expect(headers.Authorization).not.toContain('some-user-jwt');
  });

  it('returns only the allowlisted public fields', async () => {
    stubRpc(GEO);
    const body = await (await get('/api/public/reference/geo')).json() as typeof GEO;

    expect(Object.keys(body).sort()).toEqual(['continents', 'countries']);
    for (const continent of body.continents) {
      expect(Object.keys(continent).sort()).toEqual(['id', 'name']);
    }
    for (const country of body.countries) {
      expect(Object.keys(country).sort()).toEqual(['continent_id', 'id', 'name']);
    }
  });

  it('is publicly cacheable, because the payload has no per-caller component', async () => {
    stubRpc(GEO);
    const cacheControl = (await get('/api/public/reference/geo')).headers.get('Cache-Control') ?? '';

    expect(cacheControl).toContain('public');
    expect(cacheControl).toContain('s-maxage=');
    expect(cacheControl).not.toContain('no-store');
  });

  it('keeps the authenticated geography route private and session-gated', async () => {
    // The public route must not have loosened its authenticated sibling.
    stubRpc({}, 401);
    const response = await get('/api/reference/geo');

    expect(response.status).toBe(401);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('answers 405 rather than 404 on a wrong method', async () => {
    const response = await get('/api/public/reference/geo', NO_CACHE_ENV, { method: 'POST' });
    expect(response.status).toBe(405);
    expect(response.headers.get('Allow')).toBe('GET');
  });
});

describe('public geography — Redis behaviour', () => {
  it('serves a cache hit without querying Postgres at all', async () => {
    redis.get.mockResolvedValue(GEO);
    const calls = stubRpc(GEO);

    const response = await get('/api/public/reference/geo', CACHED_ENV);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(GEO);
    expect(calls).toHaveLength(0);
  });

  it('writes to the dedicated public key, never the authenticated one', async () => {
    redis.get.mockResolvedValue(null);
    stubRpc(GEO);

    await get('/api/public/reference/geo', CACHED_ENV);

    const written = redis.set.mock.calls.map((call) => call[0]);
    expect(written).toContain(cacheKeys.publicReferenceGeo());
    expect(written).not.toContain(cacheKeys.referenceGeo());
    expect(cacheKeys.publicReferenceGeo()).toBe(`${CACHE_NAMESPACE_PREFIX}public:reference:geo`);
  });

  it('falls back to Postgres when Redis is down', async () => {
    redis.get.mockRejectedValue(new Error('ECONNREFUSED'));
    redis.set.mockRejectedValue(new Error('ECONNREFUSED'));
    const calls = stubRpc(GEO);

    const response = await get('/api/public/reference/geo', CACHED_ENV);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(GEO);
    expect(calls.length).toBeGreaterThan(0);
  });

  it('rejects a malformed cached payload and falls back to Postgres', async () => {
    redis.get.mockResolvedValue({ continents: 'not-an-array', countries: null });
    const calls = stubRpc(GEO);

    const response = await get('/api/public/reference/geo', CACHED_ENV);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(GEO);
    expect(calls.length).toBeGreaterThan(0);
    expect(redis.del).toHaveBeenCalledWith(cacheKeys.publicReferenceGeo());
  });

  it('refuses to cache an empty geography result', async () => {
    // An empty payload is what a failed upstream read degrades into. Caching it would blank
    // every country dropdown on the platform for the whole TTL.
    redis.get.mockResolvedValue(null);
    stubRpc({ continents: [], countries: [] });

    await get('/api/public/reference/geo', CACHED_ENV);

    const written = redis.set.mock.calls
      .filter((call) => call[0] === cacheKeys.publicReferenceGeo());
    expect(written).toHaveLength(0);
  });
});

// ── §24 sitemap ───────────────────────────────────────────────────────────────────────────

describe('public sitemap data route', () => {
  it('serves anonymous callers from the audited public RPC', async () => {
    const calls = stubRpc(SITEMAP);
    const response = await get('/api/public/sitemap-data');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SITEMAP);
    // The public-visibility filter lives in this one function, not in query-string filters.
    expect(calls[0].url).toBe('https://db.test/rest/v1/rpc/public_sitemap_data');
  });

  it('exposes only URL-construction fields — no titles, owners or status values', async () => {
    stubRpc(SITEMAP);
    const body = await (await get('/api/public/sitemap-data')).json() as typeof SITEMAP;

    for (const list of Object.values(body)) {
      for (const entry of list) {
        for (const field of Object.keys(entry)) {
          expect(['id', 'slug', 'lastmod']).toContain(field);
        }
      }
    }
  });

  it('never sends a service-role or user credential upstream', async () => {
    const calls = stubRpc(SITEMAP);
    await get('/api/public/sitemap-data');

    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.apikey).toBe('anon-key-not-a-real-secret');
    expect(headers.Authorization).toBe('Bearer anon-key-not-a-real-secret');
    expect(JSON.stringify(headers)).not.toContain('service_role');
  });
});

// ── ad inventory (HIMMIH Ads delivery v2) ─────────────────────────────────────────────────

const AD_UNIT = {
  id: '11111111-1111-4111-8111-111111111111',
  ad_set_id: '22222222-2222-4222-8222-222222222222',
  advertiser: { name: 'Escola Lisboa', verified: true },
  format: 'IMAGE', headline: 'Estude em Lisboa', body: 'Cursos de português', cta: 'LEARN_MORE',
  destination_url: 'https://escola.example/cursos', destination_host: 'escola.example',
  image: { url: '/media/ads/a.webp', width: 1080, height: 1080 }, video: null,
  placements: ['FEED'], billing_event: 'CPM', bid_cents: 500, frequency_cap_per_day: 3,
  targeting: { destinations: ['PT'], viewer_countries: [], languages: ['pt'], contexts: [] },
  high_risk: false, preview: false, created_at: '2026-10-03T10:00:00Z',
};

const INVENTORY = {
  version: 2,
  generated_at: '2026-10-03T10:00:00Z',
  preview: false,
  config: { feed_spacing_min: 8, feed_spacing_max: 12 },
  units: [AD_UNIT],
};

describe('public ad inventory route', () => {
  it('serves anonymous callers from the audited public RPC', async () => {
    const calls = stubRpc(INVENTORY);
    const response = await get('/api/public/ad-inventory');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(INVENTORY);
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe('https://db.test/rest/v1/rpc/public_ad_inventory');
  });

  it('never forwards the caller token nor uses a service-role credential', async () => {
    // One copy is served to every visitor, so nothing about the caller may shape it.
    const calls = stubRpc(INVENTORY);
    await get('/api/public/ad-inventory', NO_CACHE_ENV, {
      headers: { Authorization: 'Bearer some-user-jwt' },
    });

    const headers = calls[0].init.headers as Record<string, string>;
    expect(headers.apikey).toBe('anon-key-not-a-real-secret');
    expect(headers.Authorization).toBe('Bearer anon-key-not-a-real-secret');
    expect(JSON.stringify(headers)).not.toContain('some-user-jwt');
    expect(JSON.stringify(headers)).not.toContain('service_role');
  });

  it('caches an inventory with no units — "nothing running" is the ordinary state', async () => {
    redis.get.mockResolvedValue(null);
    stubRpc({ ...INVENTORY, units: [] });

    const response = await get('/api/public/ad-inventory', CACHED_ENV);

    expect(response.status).toBe(200);
    expect(((await response.json()) as typeof INVENTORY).units).toEqual([]);
    expect(redis.set.mock.calls.map((call) => call[0])).toContain(cacheKeys.publicAdInventory());
    expect(cacheKeys.publicAdInventory()).toBe(`${CACHE_NAMESPACE_PREFIX}public:ad-inventory`);
  });

  it('serves a cache hit without querying Postgres', async () => {
    redis.get.mockResolvedValue(INVENTORY);
    const calls = stubRpc(INVENTORY);

    const response = await get('/api/public/ad-inventory', CACHED_ENV);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(INVENTORY);
    expect(calls).toHaveLength(0);
  });

  it('refuses a payload that is not the v2 shape — neither cached nor served publicly', async () => {
    redis.get.mockResolvedValue(null);
    stubRpc([{ id: 'legacy-v1-row' }]);

    const response = await get('/api/public/ad-inventory', CACHED_ENV);

    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(redis.set.mock.calls.filter((call) => call[0] === cacheKeys.publicAdInventory())).toHaveLength(0);
  });

  it('does not answer 200 when the upstream read fails', async () => {
    stubRpc({ message: 'permission denied' }, 401);
    const response = await get('/api/public/ad-inventory');
    expect(response.status).toBeGreaterThanOrEqual(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('is publicly cacheable, but only briefly, so a stopped ad leaves screens within minutes', async () => {
    stubRpc(INVENTORY);
    const cacheControl = (await get('/api/public/ad-inventory')).headers.get('Cache-Control') ?? '';

    expect(cacheControl).toContain('public');
    const edge = Number(/s-maxage=(\d+)/.exec(cacheControl)?.[1]);
    const browser = Number(/(?:^|[ ,])max-age=(\d+)/.exec(cacheControl)?.[1]);
    expect(edge).toBeGreaterThan(0);
    expect(edge).toBeLessThanOrEqual(120);
    expect(browser).toBeLessThanOrEqual(60);
    expect(cacheControl).not.toContain('stale-while-revalidate');
  });

  it('answers 405 to a non-GET request', async () => {
    stubRpc(INVENTORY);
    const response = await get('/api/public/ad-inventory', NO_CACHE_ENV, { method: 'POST' });
    expect(response.status).toBe(405);
  });
});

describe('retired v1 feed ads route', () => {
  it('answers an empty list without reading anything, so a stale v1 bundle shows no ads', async () => {
    // v1 ignored multi-country targeting; an old cached client must not keep serving with it.
    const calls = stubRpc([{ id: 'ad-1' }]);
    const response = await get('/api/public/ads');

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
    expect(calls).toHaveLength(0);
  });

  it('still answers 405 to a non-GET request', async () => {
    const response = await get('/api/public/ads', NO_CACHE_ENV, { method: 'POST' });
    expect(response.status).toBe(405);
  });
});

describe('sitemap.xml Pages Function', () => {
  function sitemapEnv(response: Response | Error) {
    return {
      API: {
        fetch: vi.fn(async () => {
          if (response instanceof Error) throw response;
          return response;
        }),
      },
    } as any;
  }

  async function renderSitemap(env: any): Promise<{ status: number; xml: string }> {
    const result = await (sitemapOnRequest as any)({
      request: new Request('https://immitrip.com/sitemap.xml'),
      env,
    });
    return { status: result.status, xml: await result.text() };
  }

  it('returns 200 and valid XML containing the dynamic public URLs', async () => {
    const { status, xml } = await renderSitemap(
      sitemapEnv(new Response(JSON.stringify(SITEMAP), { status: 200 }))
    );

    expect(status).toBe(200);
    expect(xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true);
    expect(xml).toContain('<urlset');
    // A specialist is indexed at their profile — never at /specialists/<page>, which only redirects.
    expect(xml).toContain('https://immitrip.com/profile/owner-1');
    expect(xml).not.toContain('/specialists/');
    expect(xml).toContain('https://immitrip.com/accommodations/a-1');
    expect(xml).toContain('https://immitrip.com/blog/moving-to-portugal');
    expect(xml).not.toContain('/blog?slug=');
    expect(xml).toContain('https://immitrip.com/jobs/j-1');
    expect(xml).toContain('<lastmod>2026-08-20</lastmod>');
  });

  it('keeps the public legal pages in the sitemap', async () => {
    const { xml } = await renderSitemap(
      sitemapEnv(new Response(JSON.stringify(SITEMAP), { status: 200 }))
    );
    expect(xml).toContain('https://immitrip.com/terms');
    expect(xml).toContain('https://immitrip.com/privacy');
    expect(xml).toContain('https://immitrip.com/cookies');
  });

  it('emits only canonical production URLs — no pages.dev, localhost or admin paths', async () => {
    const { xml } = await renderSitemap(
      sitemapEnv(new Response(JSON.stringify(SITEMAP), { status: 200 }))
    );

    const locs = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
    expect(locs.length).toBeGreaterThan(0);
    for (const loc of locs) {
      expect(loc.startsWith('https://immitrip.com/')).toBe(true);
    }
    expect(xml).not.toContain('pages.dev');
    expect(xml).not.toContain('localhost');
    for (const privatePath of ['/admin', '/messages', '/settings', '/dashboard', '/bookings', '/checkout']) {
      expect(locs.some((loc) => loc.startsWith(`https://immitrip.com${privatePath}`))).toBe(false);
    }
  });

  it('contains no duplicate URLs and no session tokens in query strings', async () => {
    const { xml } = await renderSitemap(
      sitemapEnv(new Response(JSON.stringify(SITEMAP), { status: 200 }))
    );

    const locs = Array.from(xml.matchAll(/<loc>([^<]+)<\/loc>/g), (m) => m[1]);
    expect(new Set(locs).size).toBe(locs.length);
    for (const loc of locs) {
      expect(loc).not.toMatch(/[?&](access_token|token|jwt|apikey|session)=/i);
    }
  });

  it('skips entities the RPC did not return rather than emitting a broken URL', async () => {
    // A row with neither id nor slug cannot build a URL; it must be dropped, not rendered.
    const { xml } = await renderSitemap(sitemapEnv(new Response(JSON.stringify({
      specialists: [{ lastmod: '2026-08-20T10:00:00Z' }],
      accommodations: [],
      blog_posts: [],
      jobs: [],
    }), { status: 200 })));

    expect(xml).not.toContain('/profile/undefined');
    expect(xml).not.toContain('/profile/null');
  });

  it('degrades to the static route list when the Worker binding fails', async () => {
    // A smaller sitemap costs crawl coverage; a 500 tells Google the URL is broken.
    const { status, xml } = await renderSitemap(sitemapEnv(new Error('binding unavailable')));

    expect(status).toBe(200);
    expect(xml).toContain('https://immitrip.com/terms');
    expect(xml).toContain('https://immitrip.com/privacy');
    expect(xml).not.toContain('/profile/owner-1');
  });

  it('degrades safely when the Worker returns an error status', async () => {
    const { status, xml } = await renderSitemap(sitemapEnv(new Response('nope', { status: 500 })));

    expect(status).toBe(200);
    expect(xml).toContain('<urlset');
    expect(xml).not.toContain('/profile/owner-1');
  });

  it('holds no database credentials of its own', async () => {
    // The Pages project used to carry SUPABASE_ANON_KEY for this file. It forwards over an
    // internal binding now, so an empty env must still produce a valid response.
    const { status } = await renderSitemap({ API: { fetch: vi.fn(async () => new Response('{}', { status: 200 })) } } as any);
    expect(status).toBe(200);
  });
});
