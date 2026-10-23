import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The five public SEO detail routes: individual specialist, blog article, job,
 * accommodation and event pages — the only "single entity" surfaces that stay reachable
 * without a session, per the narrowed public-access architecture. Everything else about the
 * social product (feed, lists, search) requires authentication and is covered separately.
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
import { CACHE_NAMESPACE_PREFIX, cacheKeys } from './cache/keys';
import { TTL } from './cache/ttl';

const NO_CACHE_ENV: any = {
  SUPABASE_URL: 'https://db.test',
  SUPABASE_ANON_KEY: 'anon-key-not-a-real-secret',
  SIGNING_SECRET: 'test-secret-123',
};

const ctx: any = { waitUntil: vi.fn() };

function stubRpc(byFn: Record<string, unknown>) {
  const calls: { url: string; body: string }[] = [];
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const url = String(input);
    calls.push({ url, body: String(init.body ?? '') });
    const fn = Object.keys(byFn).find((name) => url.endsWith(`/rpc/${name}`));
    const value = fn ? byFn[fn] : undefined;
    // PostgREST returns a bare `null` body (200) for a SQL function that returned NULL —
    // not a 404. The Worker is what turns that into a 404 for the client.
    return new Response(JSON.stringify(value === undefined ? null : value), { status: 200 });
  }));
  return calls;
}

function get(path: string, env: any = NO_CACHE_ENV) {
  return worker.fetch(new Request(`https://immitrip.com${path}`, {}), env, ctx);
}

beforeEach(() => {
  redis.get.mockReset();
  redis.set.mockReset();
  redis.del.mockReset();
  redis.set.mockResolvedValue('OK');
  resetCircuitBreaker();
  resetRedisClient();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => vi.unstubAllGlobals());

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const PAGE_ID = '55555555-5555-4555-8555-555555555555';
/**
 * public_specialist_profile's envelope (supabase/migrations/20261023102000): the person, then
 * the professional extension of their profile. One profile per person — the page is reached at
 * /profile/<owner_id>, and the RPC answers for the owner's id or for the legacy page id alike.
 */
const SPECIALIST = {
  profile: {
    id: OWNER_ID, full_name: 'Sandra Vistos', avatar_url: null, poster_url: null, poster_background_id: null,
    bio: 'Bio', profession: null, country: 'Portugal', current_city: 'Lisboa',
    created_at: '2026-01-01T00:00:00Z', companions_count: 40,
  },
  specialist: {
    id: PAGE_ID, owner_id: OWNER_ID, public_id: 'EDX-BUS-000001', categories: ['Vistos'], category: 'Vistos',
    address: 'Lisboa', continent_id: 'c1', country_id: 'p1', is_verified: true, status: 'active',
    has_menu: false, rating: 4.8, reviews: 12,
  },
};

const BLOG_POST = {
  id: 'bp-1', title: 'Moving to Portugal', slug: 'moving-to-portugal', content: '# Hello',
  summary: 'Summary', cover_image: null, category: 'Guides', author_name: 'HIMMIH',
  read_time: 5, urgency: null, created_at: '2026-01-01T00:00:00Z',
};

describe('specialist detail — GET /api/public/specialist', () => {
  it('serves a logged-out caller the { profile, specialist } envelope, with no Authorization header', async () => {
    stubRpc({ public_specialist_profile: SPECIALIST });
    const response = await get(`/api/public/specialist?id=${OWNER_ID}`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(SPECIALIST);
  });

  it('asks public_specialist_profile by p_id, for a profile id and for a legacy page id alike', async () => {
    // An old /specialists/<page> link still resolves: the RPC accepts either id, so the Worker
    // forwards whichever it was given and never has to know which kind it is.
    const calls = stubRpc({ public_specialist_profile: SPECIALIST });
    for (const id of [OWNER_ID, PAGE_ID]) {
      expect((await get(`/api/public/specialist?id=${id}`)).status).toBe(200);
    }
    expect(calls.map((call) => call.url.endsWith('/rpc/public_specialist_profile'))).toEqual([true, true]);
    expect(calls.map((call) => JSON.parse(call.body))).toEqual([{ p_id: OWNER_ID }, { p_id: PAGE_ID }]);
  });

  it('never returns contact details — email and phone are in neither half of the envelope', async () => {
    stubRpc({ public_specialist_profile: SPECIALIST });
    const body = await (await get(`/api/public/specialist?id=${OWNER_ID}`)).json() as typeof SPECIALIST;
    for (const half of [body.profile, body.specialist]) {
      expect(half).not.toHaveProperty('email');
      expect(half).not.toHaveProperty('phone');
    }
    // The owner is named on purpose: it is the profile id the page lives under, public by construction.
    expect(body.specialist.owner_id).toBe(body.profile.id);
  });

  it('renders a pending or missing page as 404 by either id, not a 500 or an empty 200', async () => {
    // A page still in review answers NULL from the RPC whether it is asked for by the owner's
    // profile id or by the page id — "pending" and "absent" are the same 404, by design.
    stubRpc({ public_specialist_profile: null });
    for (const id of [OWNER_ID, PAGE_ID]) {
      expect((await get(`/api/public/specialist?id=${id}`)).status).toBe(404);
    }
  });

  it('caps the id length before it reaches Redis or Postgres', async () => {
    const calls = stubRpc({ public_specialist_profile: SPECIALIST });
    const response = await get(`/api/public/specialist?id=${'a'.repeat(500)}`);
    expect(response.status).toBe(404);
    expect(calls).toHaveLength(0);
  });

  it('renders a malformed (non-uuid) id as a cacheable 404, never a 500, without reaching the RPC', async () => {
    // A uuid-keyed entity cast a junk id in Postgres (22P02) and surfaced as a 500. Because a
    // 500 is not cached, a flood of unique junk ids bypassed the edge tier and hit the database
    // on every request. The id is now rejected as an ordinary 404 before any Redis/Postgres call.
    const calls = stubRpc({ public_specialist_profile: SPECIALIST });
    const response = await get('/api/public/specialist?id=deadbeef-not-a-uuid');
    expect(response.status).toBe(404);
    expect(calls).toHaveLength(0);
    expect(response.headers.get('Cache-Control')).toContain('max-age=');
  });

  it('answers 405 on a wrong method', async () => {
    const response = await worker.fetch(
      new Request(`https://immitrip.com/api/public/specialist?id=${OWNER_ID}`, { method: 'POST' }),
      NO_CACHE_ENV, ctx,
    );
    expect(response.status).toBe(405);
  });
});

describe('blog article detail — GET /api/public/blog', () => {
  it('serves the published article by slug', async () => {
    stubRpc({ public_blog_post: BLOG_POST });
    const response = await get('/api/public/blog?slug=moving-to-portugal');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(BLOG_POST);
  });

  it('passes the slug as the RPC argument, not an id', async () => {
    const calls = stubRpc({ public_blog_post: BLOG_POST });
    await get('/api/public/blog?slug=moving-to-portugal');
    expect(calls[0].url).toContain('/rpc/public_blog_post');
    expect(JSON.parse(calls[0].body)).toEqual({ p_slug: 'moving-to-portugal' });
  });

  it('renders an unpublished or unknown slug as 404', async () => {
    stubRpc({ public_blog_post: null });
    const response = await get('/api/public/blog?slug=still-a-draft');
    expect(response.status).toBe(404);
  });
});

describe('job detail — GET /api/public/job (HIMMIH Talent)', () => {
  it('returns the open Talent job with organization name and verification only', async () => {
    stubRpc({ talent_get_public_job: {
      id: '22222222-2222-4222-8222-222222222222', title: 'Consultant', city: 'Lisboa', country_code: 'PT',
      description: 'desc', published_at: '2026-01-01T00:00:00Z', my_application: null,
      organization: { id: 'o-1', name: 'A Lda', org_type: 'COMPANY', verified: true },
    } });
    const body = await (await get('/api/public/job?id=22222222-2222-4222-8222-222222222222')).json() as any;
    expect(body.organization).toEqual({ id: 'o-1', name: 'A Lda', org_type: 'COMPANY', verified: true });
    expect(body).not.toHaveProperty('author_id');
    expect(body).not.toHaveProperty('created_by');
  });

  it('404s a job id that is not open', async () => {
    stubRpc({ talent_get_public_job: null });
    expect((await get('/api/public/job?id=99999999-9999-4999-8999-999999999999')).status).toBe(404);
  });
});

describe('accommodation detail — GET /api/public/accommodation', () => {
  it('never returns contact_email or contact_phone', async () => {
    stubRpc({ public_accommodation: {
      id: 'a-1', title: 'Studio', description: 'desc', price: 800, security_deposit: 800,
      currency: 'EUR', location_country: 'Portugal', location_city: 'Lisboa',
      property_type: 'apartment', rooms: 1, bathrooms: 1, amenities: [],
      expenses_included: true, rental_contract: true, images: [], created_at: '2026-01-01T00:00:00Z',
    } });
    const body = await (await get('/api/public/accommodation?id=33333333-3333-4333-8333-333333333333')).json() as Record<string, unknown>;
    expect(body).not.toHaveProperty('contact_email');
    expect(body).not.toHaveProperty('contact_phone');
    expect(body).not.toHaveProperty('owner_id');
  });

  it('404s a suspended or unknown listing', async () => {
    stubRpc({ public_accommodation: null });
    expect((await get('/api/public/accommodation?id=99999999-9999-4999-8999-999999999999')).status).toBe(404);
  });
});

describe('event detail — GET /api/public/event', () => {
  it('returns event fields with only the organizer display name', async () => {
    stubRpc({ public_event: {
      id: 'e-1', title: 'Meetup', category: 'social', description: 'desc',
      country_id: 'p1', country_name: 'Portugal', city: 'Lisboa', venue_name: 'Hub',
      address: null, event_date: '2026-09-01', start_time: '18:00', end_time: '20:00',
      timezone: 'Europe/Lisbon', max_participants: 50, participant_count: 10,
      contributions_enabled: false, contribution_currency: null, contribution_minimum: null,
      created_at: '2026-01-01T00:00:00Z', organizer: { full_name: 'João' },
    } });
    const body = await (await get('/api/public/event?id=44444444-4444-4444-8444-444444444444')).json() as any;
    expect(body.organizer).toEqual({ full_name: 'João' });
    expect(body).not.toHaveProperty('organizer_id');
  });

  it('404s an unknown event id', async () => {
    stubRpc({ public_event: null });
    expect((await get('/api/public/event?id=99999999-9999-4999-8999-999999999999')).status).toBe(404);
  });
});

describe('negative caching for SEO detail routes', () => {
  it('caches a miss far more briefly than a hit', async () => {
    stubRpc({ talent_get_public_job: null });
    const response = await get('/api/public/job?id=99999999-9999-4999-8999-999999999999');
    const cacheControl = response.headers.get('Cache-Control') ?? '';
    const maxAge = Number(/max-age=(\d+)/.exec(cacheControl)?.[1] ?? 'NaN');
    expect(maxAge).toBe(TTL.NEGATIVE);
    expect(maxAge).toBeLessThan(TTL.PUBLIC_SEO_DETAIL);
  });

  it('does not let a hidden id be told apart from an absent one', async () => {
    // Both a row that exists-but-is-not-public and a row that never existed produce NULL from
    // the RPC (the predicate excludes both), so the Worker cannot and does not distinguish them.
    stubRpc({ talent_get_public_job: null });
    const [hiddenResponse, absentResponse] = await Promise.all([
      get('/api/public/job?id=aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'),
      get('/api/public/job?id=bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'),
    ]);
    expect(hiddenResponse.status).toBe(absentResponse.status);
    expect(await hiddenResponse.text()).toBe(await absentResponse.text());
  });
});

describe('SEO detail caching, keys and Redis behaviour', () => {
  it('uses one namespaced key per entity type and id', async () => {
    redis.get.mockResolvedValue(null);
    stubRpc({ talent_get_public_job: { id: '22222222-2222-4222-8222-222222222222', title: 'X', city: null, country_code: 'PT', description: 'd', organization: { id: 'o', name: 'O', org_type: 'OTHER', verified: false } } });

    const cachedEnv = { ...NO_CACHE_ENV, UPSTASH_REDIS_REST_URL: 'https://x.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'tok' };
    await get('/api/public/job?id=22222222-2222-4222-8222-222222222222', cachedEnv);

    expect(cacheKeys.publicSeoDetail('job', '22222222-2222-4222-8222-222222222222')).toBe(`${CACHE_NAMESPACE_PREFIX}public:job:22222222-2222-4222-8222-222222222222`);
    const written = redis.set.mock.calls.map((call) => call[0]);
    expect(written).toContain(`${CACHE_NAMESPACE_PREFIX}public:job:22222222-2222-4222-8222-222222222222`);
  });

  it('keys the specialist under its own v2 segment, so an envelope the previous RPC cached is never served', async () => {
    // The old RPC cached a bare business row for ten minutes. The new client reads
    // { profile, specialist }; a versioned key means it never meets the old shape, and the four
    // other entities keep the keys they launched with — nothing else is orphaned by the switch.
    redis.get.mockResolvedValue(null);
    stubRpc({ public_specialist_profile: SPECIALIST });

    const cachedEnv = { ...NO_CACHE_ENV, UPSTASH_REDIS_REST_URL: 'https://x.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'tok' };
    await get(`/api/public/specialist?id=${OWNER_ID}`, cachedEnv);

    const written = redis.set.mock.calls.map((call) => call[0]);
    expect(written).toContain(`${CACHE_NAMESPACE_PREFIX}public:specialist:v2:${OWNER_ID}`);
    expect(written).not.toContain(`${CACHE_NAMESPACE_PREFIX}public:specialist:${OWNER_ID}`);
    expect(cacheKeys.publicSeoDetail('specialist', OWNER_ID, 'v2')).toBe(`${CACHE_NAMESPACE_PREFIX}public:specialist:v2:${OWNER_ID}`);
    for (const entity of ['blog', 'job', 'accommodation', 'event']) {
      expect(cacheKeys.publicSeoDetail(entity, 'x')).toBe(`${CACHE_NAMESPACE_PREFIX}public:${entity}:x`);
    }
  });

  it('falls back to Postgres when Redis is down', async () => {
    const cachedEnv = { ...NO_CACHE_ENV, UPSTASH_REDIS_REST_URL: 'https://x.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'tok' };
    redis.get.mockRejectedValue(new Error('down'));
    redis.set.mockRejectedValue(new Error('down'));
    stubRpc({ talent_get_public_job: { id: '22222222-2222-4222-8222-222222222222', title: 'X', city: null, country_code: 'PT', description: 'd', organization: { id: 'o', name: 'O', org_type: 'OTHER', verified: false } } });

    const response = await get('/api/public/job?id=22222222-2222-4222-8222-222222222222', cachedEnv);
    expect(response.status).toBe(200);
  });

  it('rejects a malformed cache envelope and re-derives from Postgres', async () => {
    const cachedEnv = { ...NO_CACHE_ENV, UPSTASH_REDIS_REST_URL: 'https://x.upstash.io', UPSTASH_REDIS_REST_TOKEN: 'tok' };
    redis.get.mockResolvedValue({ found: 'not-a-boolean' });
    const calls = stubRpc({ talent_get_public_job: { id: '22222222-2222-4222-8222-222222222222', title: 'X', city: null, country_code: 'PT', description: 'd', organization: { id: 'o', name: 'O', org_type: 'OTHER', verified: false } } });

    const response = await get('/api/public/job?id=22222222-2222-4222-8222-222222222222', cachedEnv);
    expect(response.status).toBe(200);
    expect(calls.length).toBeGreaterThan(0);
  });
});

/**
 * Minimal stand-in for the Workers Cache API (`caches.default`), keyed by request URL like
 * the real one. Node/vitest has no `caches` global at all, so without this the edge-cache
 * branch in worker/index.ts silently no-ops (`if (!edge) return produce()`) — which is itself
 * covered by the first test below, and is why production behaviour needs this stub to observe.
 */
function installFakeEdgeCache() {
  const store = new Map<string, Response>();
  const fakeCache = {
    match: async (req: Request) => {
      const hit = store.get(req.url);
      return hit ? hit.clone() : undefined;
    },
    put: async (req: Request, res: Response) => {
      store.set(req.url, res.clone());
    },
  };
  vi.stubGlobal('caches', { default: fakeCache });
  return store;
}

describe('the public entity map is a closed set', () => {
  it('routes only the five intended entities under /api/public/*', async () => {
    // Nothing calls an RPC by name from the request — handlePublicSeoDetail only ever picks
    // one of five hardcoded {rpc, arg} pairs. A path segment outside that set (an attempt to
    // reach an arbitrary table/RPC by guessing a name) must 404, not dispatch to anything.
    stubRpc({});
    for (const guess of ['profiles', 'admin', 'business_profiles', 'services', 'anything']) {
      const response = await get(`/api/public/${guess}?id=x`);
      expect(response.status, `unexpected route dispatch for /api/public/${guess}`).toBe(404);
    }
  });

  it('answers 404 for the bare namespace with nothing after it', async () => {
    const response = await get('/api/public/');
    expect(response.status).toBe(404);
  });
});

describe('security validation — allowlisted fields across all five entities', () => {
  // Contact details never leave, and neither does a row's owner — except the specialist's,
  // whose owner IS the public profile the page lives under (/profile/<owner_id>).
  const NEVER_RETURNED = ['author_id', 'organizer_id', 'email', 'phone', 'contact_email', 'contact_phone'];
  const NEVER_RETURNED_NOR_OWNER = [...NEVER_RETURNED, 'owner_id'];

  const CASES: Array<{ path: string; rpc: string; row: Record<string, unknown>; never: string[] }> = [
    { path: `/api/public/specialist?id=${OWNER_ID}`, rpc: 'public_specialist_profile', row: SPECIALIST, never: NEVER_RETURNED },
    { path: '/api/public/blog?slug=moving-to-portugal', rpc: 'public_blog_post', row: BLOG_POST, never: NEVER_RETURNED_NOR_OWNER },
    { path: '/api/public/job?id=22222222-2222-4222-8222-222222222222', rpc: 'talent_get_public_job', row: {
      id: '22222222-2222-4222-8222-222222222222', title: 'X', city: null, country_code: 'PT', description: 'd',
      published_at: null, my_application: null, organization: { id: 'o', name: 'O', org_type: 'OTHER', verified: false },
    }, never: NEVER_RETURNED_NOR_OWNER },
    { path: '/api/public/accommodation?id=33333333-3333-4333-8333-333333333333', rpc: 'public_accommodation', row: {
      id: 'a-1', title: 'X', description: null, price: null, security_deposit: null,
      currency: null, location_country: null, location_city: null, property_type: null,
      rooms: null, bathrooms: null, amenities: [], expenses_included: null,
      rental_contract: null, images: [], created_at: null,
    }, never: NEVER_RETURNED_NOR_OWNER },
    { path: '/api/public/event?id=44444444-4444-4444-8444-444444444444', rpc: 'public_event', row: {
      id: 'e-1', title: 'X', category: null, description: null, country_id: null,
      country_name: null, city: null, venue_name: null, address: null, event_date: null,
      start_time: null, end_time: null, timezone: null, max_participants: null,
      participant_count: null, contributions_enabled: null, contribution_currency: null,
      contribution_minimum: null, created_at: null, organizer: { full_name: 'A' },
    }, never: NEVER_RETURNED_NOR_OWNER },
  ];

  it.each(CASES)('$rpc never returns a privileged field, even nested', async ({ path, rpc, row, never }) => {
    stubRpc({ [rpc]: row });
    const body = await (await get(path)).json();
    const serialized = JSON.stringify(body);
    for (const field of never) {
      expect(serialized, `${rpc} leaked "${field}"`).not.toContain(`"${field}"`);
    }
  });

  it("the specialist's owner_id is the profile id the page lives under — public by construction", async () => {
    stubRpc({ public_specialist_profile: SPECIALIST });
    const body = await (await get(`/api/public/specialist?id=${OWNER_ID}`)).json() as typeof SPECIALIST;
    expect(body.specialist.owner_id).toBe(OWNER_ID);
    expect(body.profile.id).toBe(OWNER_ID);
  });
});

describe('edge cache tier (Cloudflare Cache API)', () => {
  it('without a caches binding (this test environment), calls straight through with no crash', async () => {
    stubRpc({ talent_get_public_job: { id: '22222222-2222-4222-8222-222222222222', title: 'X', city: null, country_code: 'PT', description: 'd', organization: { id: 'o', name: 'O', org_type: 'OTHER', verified: false } } });
    const response = await get('/api/public/job?id=22222222-2222-4222-8222-222222222222');
    expect(response.status).toBe(200);
    expect(response.headers.has('X-Edge-Cache')).toBe(false);
  });

  it('MISSes then HITs the edge on a repeat request, without a second Postgres/Redis round trip', async () => {
    installFakeEdgeCache();
    const calls = stubRpc({ talent_get_public_job: { id: '22222222-2222-4222-8222-222222222222', title: 'X', city: null, country_code: 'PT', description: 'd', organization: { id: 'o', name: 'O', org_type: 'OTHER', verified: false } } });

    const first = await get('/api/public/job?id=22222222-2222-4222-8222-222222222222');
    expect(first.headers.get('X-Edge-Cache')).toBe('MISS');
    expect(calls.length).toBe(1);

    const second = await get('/api/public/job?id=22222222-2222-4222-8222-222222222222');
    expect(second.headers.get('X-Edge-Cache')).toBe('HIT');
    // The defining property of the edge tier: a second identical request never reaches the
    // origin (Redis or Postgres) at all.
    expect(calls.length).toBe(1);
    expect(await second.json()).toEqual(await first.clone().json());
  });

  it('is applied to public routes and not to the authenticated one', async () => {
    installFakeEdgeCache();
    stubRpc({ talent_get_public_job: { id: '22222222-2222-4222-8222-222222222222', title: 'X', city: null, country_code: 'PT', description: 'd', organization: { id: 'o', name: 'O', org_type: 'OTHER', verified: false } } });
    const publicResponse = await get('/api/public/job?id=22222222-2222-4222-8222-222222222222');
    expect(publicResponse.headers.has('X-Edge-Cache')).toBe(true);

    const authResponse = await get('/api/reference/geo');
    expect(authResponse.headers.has('X-Edge-Cache')).toBe(false);
    // Authenticated responses stay no-store — the shared edge tier must never hold them.
    expect(authResponse.headers.get('Cache-Control')).toBe('no-store');
  });

  it('never varies by an Authorization header, since the public payload never does', async () => {
    installFakeEdgeCache();
    stubRpc({ talent_get_public_job: { id: '22222222-2222-4222-8222-222222222222', title: 'X', city: null, country_code: 'PT', description: 'd', organization: { id: 'o', name: 'O', org_type: 'OTHER', verified: false } } });
    const anon = await worker.fetch(new Request('https://immitrip.com/api/public/job?id=22222222-2222-4222-8222-222222222222'), NO_CACHE_ENV, ctx);
    const withToken = await worker.fetch(
      new Request('https://immitrip.com/api/public/job?id=22222222-2222-4222-8222-222222222222', { headers: { Authorization: 'Bearer some-jwt' } }),
      NO_CACHE_ENV, ctx,
    );
    expect(await anon.text()).toBe(await withToken.text());
  });

  it('a failed cache write never turns a successful response into an error', async () => {
    vi.stubGlobal('caches', { default: {
      match: async () => { throw new Error('cache read failed'); },
      put: async () => { throw new Error('cache write failed'); },
    } });
    stubRpc({ talent_get_public_job: { id: '22222222-2222-4222-8222-222222222222', title: 'X', city: null, country_code: 'PT', description: 'd', organization: { id: 'o', name: 'O', org_type: 'OTHER', verified: false } } });

    const response = await get('/api/public/job?id=22222222-2222-4222-8222-222222222222');
    expect(response.status).toBe(200);
  });
});
