import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SERVICE_DESCRIPTION_CACHED, loadPanfiloEvents, loadPanfiloJobs, loadPanfiloList } from './panfiloPlatform';
import { resetCircuitBreaker, resetRedisClient } from './redis';
import { TTL } from './ttl';

/**
 * The lists Panfilo.ai recommends from: read from Postgres once for the whole platform, with the
 * caller's own token, filtered to what every signed-in user sees alike — and never a failed read
 * remembered as "there is none".
 */
const kvStore = new Map<string, string>();
const kv = {
  get: vi.fn(async (key: string) => {
    const raw = kvStore.get(key);
    return raw ? JSON.parse(raw) : null;
  }),
  put: vi.fn(async (key: string, value: string) => { kvStore.set(key, value); }),
  delete: vi.fn(async (key: string) => { kvStore.delete(key); }),
} as unknown as KVNamespace;
const ENV = { CACHE_KV: kv, SUPABASE_URL: 'https://db.example', SUPABASE_ANON_KEY: 'anon-key' };

const HOME = { id: '11111111-1111-4111-8111-111111111111', title: 'Quarto em Lisboa', location_city: 'Lisboa' };
const JOB = { id: '22222222-2222-4222-8222-222222222222', title: 'Pedreiro (M/F)', city: 'Paris', country_code: 'FR' };

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });

let requests: Array<{ url: string; init: RequestInit }> = [];
let answer: (url: string) => Response;

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  resetCircuitBreaker();
  resetRedisClient();
  requests = [];
  answer = (url) => json(url.includes('/rpc/talent_list_open_jobs') ? { enabled: true, jobs: [JOB] } : [HOME]);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const url = String(input);
    requests.push({ url, init: init ?? {} });
    return answer(url);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

const header = (init: RequestInit, name: string) => new Headers(init.headers).get(name);

describe('loadPanfiloList', () => {
  it('reads Postgres once with the caller’s own token, then answers every other user from the cache', async () => {
    expect(await loadPanfiloList(ENV, 'token-of-ana', 'accommodations')).toEqual([HOME]);
    expect(requests).toHaveLength(1);
    expect(header(requests[0].init, 'Authorization')).toBe('Bearer token-of-ana');
    for (const token of ['token-of-rui', 'token-of-eva', 'token-of-ana']) {
      expect(await loadPanfiloList(ENV, token, 'accommodations')).toEqual([HOME]);
    }
    expect(requests).toHaveLength(1);
    expect([...kvStore.keys()]).toEqual(['himmi:v2:panfilo:accommodations']);
  });

  it('asks each table only for the rows every signed-in user sees alike (the RLS proof in the module)', async () => {
    answer = () => json([]);
    for (const list of ['accommodations', 'businesses', 'services', 'articles', 'groups', 'scholarships'] as const) {
      await loadPanfiloList(ENV, 'token', list);
    }
    const query = (table: string) => new URL(requests.find((request) => request.url.includes(`/rest/v1/${table}?`))!.url).searchParams;
    expect(query('accommodations').get('status')).toBe('eq.active');
    expect(query('business_profiles').get('status')).toBe('eq.active');
    expect(query('services').get('status')).toBe('eq.active');
    expect(query('blog_posts').get('is_published')).toBe('eq.true');
    // USING (true) for every signed-in user: no filter is needed to make them alike.
    expect(query('community_groups').get('status')).toBeNull();
    expect(query('scholarships').get('select')).toBe('id,title,country,education_level,deadline');
    // An empty list is a real answer (no listings yet) and is cached like any other.
    expect(kvStore.size).toBe(6);
  });

  it('reads HIMMIH BUY through market_browse, page by page, and caches the rows without the caller\'s own is_mine', async () => {
    const item = (n: number, mine = false) => ({ id: `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`, name: `Produto ${n}`, is_mine: mine });
    let calls = 0;
    answer = (url) => {
      if (!url.includes('/rpc/market_browse')) return json([]);
      calls += 1;
      return json({ enabled: true, items: calls === 1 ? Array.from({ length: 48 }, (_, i) => item(i + 1, i === 0)) : [item(49, true)] });
    };
    const rows = await loadPanfiloList(ENV, 'token-of-the-seller', 'products');
    expect(rows).toHaveLength(49);
    expect(rows[0]).toEqual({ id: item(1).id, name: 'Produto 1' });
    expect(rows.some((row) => 'is_mine' in row)).toBe(false);
    const bodies = requests.filter((request) => request.url.includes('/rpc/market_browse')).map((request) => JSON.parse(String(request.init.body)));
    expect(bodies).toEqual([{ p_sort: 'newest', p_offset: 0, p_limit: 48 }, { p_sort: 'newest', p_offset: 48, p_limit: 48 }]);
    expect(header(requests[0].init, 'Authorization')).toBe('Bearer token-of-the-seller');
    // Every other caller reads the cache: the seller's is_mine never reached it.
    expect(await loadPanfiloList(ENV, 'token-of-ana', 'products')).toEqual(rows);
    expect(calls).toBe(2);
    expect([...kvStore.keys()]).toEqual(['himmi:v2:panfilo:products']);
  });

  it('with HIMMIH BUY closed the products list is empty, and a broken answer is not cached as "none"', async () => {
    answer = () => json({ enabled: false, items: [] });
    expect(await loadPanfiloList(ENV, 'token', 'products')).toEqual([]);
    kvStore.clear();
    answer = () => json({ enabled: true, items: 'nope' });
    await expect(loadPanfiloList(ENV, 'token', 'products')).rejects.toThrow('panfilo_platform_products_shape');
    expect(kvStore.size).toBe(0);
  });

  it('asks for listed services only — active, not paused, not archived, of an active business — whoever warms the key', async () => {
    answer = () => json([]);
    await loadPanfiloList(ENV, 'token-of-the-owner', 'services');
    const query = new URL(requests[0].url).searchParams;
    expect(query.get('status')).toBe('eq.active');
    expect(query.get('paused')).toBe('is.false');
    expect(query.get('archived_at')).toBe('is.null');
    expect(query.get('business_profiles.status')).toBe('eq.active');
    // !inner: a service whose business the filter refuses is not returned at all, not returned bare.
    expect(query.get('select')).toBe('id,title,name,description,business_id,video_mode,session_minutes,price,currency,business_profiles!inner(status,deactivated_until)');
  });

  it('drops a service whose business is still deactivated, and caches the rows without the embedded business', async () => {
    const day = 86_400_000;
    const service = (n: number, deactivatedUntil: unknown) => ({
      id: `3333333${n}-3333-4333-8333-333333333333`, title: `Serviço ${n}`, name: null, business_id: `4444444${n}-4444-4444-8444-444444444444`,
      business_profiles: { status: 'active', deactivated_until: deactivatedUntil },
    });
    answer = () => json([
      service(1, null),
      service(2, new Date(Date.now() - day).toISOString()),
      service(3, new Date(Date.now() + day).toISOString()),
      service(4, 'not a date'),
    ]);
    const rows = await loadPanfiloList(ENV, 'token', 'services');
    const expected = [1, 2].map((n) => {
      const { business_profiles: _business, ...rest } = service(n, null);
      return rest;
    });
    expect(rows).toEqual(expected);
    const cached = JSON.parse(kvStore.get('himmi:v2:panfilo:services')!);
    expect(cached.value).toEqual(expected);
    expect(JSON.stringify(cached)).not.toContain('business_profiles');
  });

  it('keeps only the start of a long description — enough to tell what a session is about', async () => {
    const long = `Sessão por vídeo para preparar a entrevista de emprego. ${'Mais detalhes. '.repeat(40)}`;
    answer = () => json([{ id: '33333331-3333-4333-8333-333333333333', title: 'Preparar a entrevista', name: null, description: long, business_id: '44444441-4444-4444-8444-444444444444', business_profiles: { status: 'active', deactivated_until: null } }]);
    const [row] = await loadPanfiloList(ENV, 'token', 'services');
    expect(row.description).toBe(long.slice(0, SERVICE_DESCRIPTION_CACHED));
    expect(SERVICE_DESCRIPTION_CACHED).toBe(240);
  });

  it('never remembers a failed or reshaped read as "nothing": it throws, caches nothing, and the next message reads again', async () => {
    answer = () => new Response('down', { status: 503 });
    await expect(loadPanfiloList(ENV, 'token', 'accommodations')).rejects.toThrow('panfilo_platform_accommodations_503');
    answer = () => json([{ title: 'sem id' }]);
    await expect(loadPanfiloList(ENV, 'token', 'accommodations')).rejects.toThrow('panfilo_platform_accommodations_shape');
    expect(kvStore.size).toBe(0);
    answer = () => json([HOME]);
    expect(await loadPanfiloList(ENV, 'token', 'accommodations')).toEqual([HOME]);
    expect(requests).toHaveLength(3);
  });

  it('reads straight from Postgres when the cache is switched off', async () => {
    const off = { ...ENV, KV_CACHE_ENABLED: 'false' };
    await loadPanfiloList(off, 'token', 'accommodations');
    await loadPanfiloList(off, 'token', 'accommodations');
    expect(requests).toHaveLength(2);
    expect(kvStore.size).toBe(0);
  });
});

describe('loadPanfiloJobs', () => {
  it('keeps one entry for all open jobs and one per country — and no caller input becomes a key', async () => {
    await loadPanfiloJobs(ENV, 'token', null);
    await loadPanfiloJobs(ENV, 'token', 'FR');
    await loadPanfiloJobs(ENV, 'token', 'fr:x');
    await loadPanfiloJobs(ENV, 'token', 'FR');
    expect([...kvStore.keys()].sort()).toEqual(['himmi:v2:panfilo:jobs:FR', 'himmi:v2:panfilo:jobs:all']);
    expect(requests.map((request) => JSON.parse(String(request.init.body)))).toEqual([
      { p_country: null, p_limit: 50 },
      { p_country: 'FR', p_limit: 50 },
    ]);
    expect(header(requests[0].init, 'Authorization')).toBe('Bearer token');
  });
});

describe('loadPanfiloEvents', () => {
  it('keeps one entry per day, and refuses a malformed day before any key or read', async () => {
    answer = () => json([]);
    await loadPanfiloEvents(ENV, 'token', '2026-10-06');
    expect(new URL(requests[0].url).searchParams.get('event_date')).toBe('gte.2026-10-06');
    await expect(loadPanfiloEvents(ENV, 'token', '2026-10-06&select=*')).rejects.toThrow('panfilo_platform_events_day');
    expect(requests).toHaveLength(1);
    expect([...kvStore.keys()]).toEqual(['himmi:v2:panfilo:events:2026-10-06']);
  });
});

describe('how stale a recommendation can be', () => {
  it('listings within two minutes, the slower catalog within ten — what a user may see is checked per message anyway', () => {
    expect(TTL.PANFILO_LISTINGS).toBeLessThanOrEqual(2 * 60);
    expect(TTL.PANFILO_CATALOG).toBeLessThanOrEqual(10 * 60);
  });
});
