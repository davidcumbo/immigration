import { afterEach, describe, expect, it, vi } from 'vitest';
import { handleOrgPage, isOrgPage, parseOrgPageQuery, type OrgPageDeps } from './orgPage';

const ORG = '33333333-3333-4333-8333-333333333333';
const USER = '11111111-1111-4111-8111-111111111111';
const ENV = { SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon-key' };
const PAGE = {
  organization: { id: ORG, name: 'The Kubiiko', verified: true, logo_url: null, cover_url: null },
  viewer_is_member: false, shop_open: true,
  stats: { sales: 3, products: 1, open_jobs: 0 },
  categories: [{ id: 'relogios_acessorios', count: 1 }],
  products: [{ id: 'p1', name: 'Watch', is_mine: false }], has_more: false, jobs: [],
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function deps(overrides: Partial<OrgPageDeps> = {}): OrgPageDeps & { limits: string[] } {
  const limits: string[] = [];
  return {
    getBearerToken: (request) => {
      const auth = request.headers.get('Authorization') || '';
      return auth.startsWith('Bearer ') ? auth.slice(7) : null;
    },
    getUserId: async (token) => (token === 'user-token' ? USER : null),
    allowRateLimit: async (userId, kind) => { limits.push(`${kind}:${userId}`); return true; },
    json: (body, status = 200, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers } }),
    limits,
    ...overrides,
  };
}

const get = (query: string, token = 'user-token') => {
  const request = new Request(`https://immitrip.com/api/org/page?${query}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} });
  return { request, url: new URL(request.url) };
};

describe('the inputs of an organization page', () => {
  it('takes a valid id, an optional search, category and offset', () => {
    expect(parseOrgPageQuery(new URL(`https://x/api/org/page?id=${ORG.toUpperCase()}`))).toEqual({ id: ORG, query: null, category: null, offset: 0 });
    expect(parseOrgPageQuery(new URL(`https://x/api/org/page?id=${ORG}&q=%20rel%C3%B3gio%20&category=relogios_acessorios&offset=24`)))
      .toEqual({ id: ORG, query: 'relógio', category: 'relogios_acessorios', offset: 24 });
  });

  it('refuses a bad id, a category that is not one, an offset that is not a page', () => {
    for (const query of ['id=x', `id=${ORG}&category=../x`, `id=${ORG}&category=ROUPA`, `id=${ORG}&offset=-1`, `id=${ORG}&offset=1.5`, `id=${ORG}&offset=10001`, `id=${ORG}&offset=abc`]) {
      expect(parseOrgPageQuery(new URL(`https://x/api/org/page?${query}`))).toBeNull();
    }
  });

  it('removes control characters from the search and cuts it where the database stops reading', () => {
    expect(parseOrgPageQuery(new URL(`https://x/api/org/page?id=${ORG}&q=${encodeURIComponent('a\u0000b​c')}`))?.query).toBe('abc');
    expect(parseOrgPageQuery(new URL(`https://x/api/org/page?id=${ORG}&q=${'é'.repeat(200)}`))?.query).toBe('é'.repeat(80));
    expect(parseOrgPageQuery(new URL(`https://x/api/org/page?id=${ORG}&q=%20%20`))?.query).toBeNull();
  });
});

describe('GET /api/org/page', () => {
  it('needs a verified session', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    for (const token of ['', 'stolen-token']) {
      const { request, url } = get(`id=${ORG}`, token);
      expect((await handleOrgPage(request, url, ENV, deps())).status).toBe(401);
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('asks the database once, as the viewer, with the bounded inputs, and answers privately', async () => {
    const calls: Array<{ url: string; auth: string; body: unknown }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push({ url: String(input), auth: (init?.headers as Record<string, string>).Authorization, body: JSON.parse(String(init?.body)) });
      return new Response(JSON.stringify(PAGE), { status: 200 });
    }));
    const d = deps();
    const { request, url } = get(`id=${ORG}&q=watch&category=relogios_acessorios&offset=24`);
    const response = await handleOrgPage(request, url, ENV, d);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual(PAGE);
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=30');
    expect(response.headers.get('Vary')).toBe('Authorization');
    expect(calls).toEqual([{
      url: 'https://db.test/rest/v1/rpc/org_public_page',
      auth: 'Bearer user-token',
      body: { p_org_id: ORG, p_query: 'watch', p_subcategory: 'relogios_acessorios', p_offset: 24 },
    }]);
    expect(d.limits).toEqual([`org-page-burst:${USER}`, `org-page:${USER}`]);
  });

  it('refuses bad inputs before the limiter and the database', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const d = deps();
    const { request, url } = get('id=not-a-uuid');
    expect((await handleOrgPage(request, url, ENV, d)).status).toBe(400);
    expect(d.limits).toEqual([]);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('stops at the rate limit without asking the database', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);
    const { request, url } = get(`id=${ORG}`);
    const response = await handleOrgPage(request, url, ENV, deps({ allowRateLimit: async () => false }));
    expect(response.status).toBe(429);
    expect(response.headers.get('Retry-After')).toBe('60');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('is a 404 for an organization the database does not show, never a page', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'P0002', message: 'business: not found' }), { status: 404 })));
    const { request, url } = get(`id=${ORG}`);
    const response = await handleOrgPage(request, url, ENV, deps());
    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: 'Not found.' });
  });

  it('is a 503 — not an empty shop — when the database fails, times out or answers something else', async () => {
    const answers: Array<() => Promise<Response>> = [
      async () => new Response(JSON.stringify({ message: 'boom' }), { status: 500 }),
      async () => { throw new DOMException('timeout', 'TimeoutError'); },
      async () => new Response('{}', { status: 200 }),
      async () => new Response(JSON.stringify({ ...PAGE, products: null }), { status: 200 }),
      async () => new Response('not json', { status: 200 }),
    ];
    for (const answer of answers) {
      vi.stubGlobal('fetch', vi.fn(answer));
      const { request, url } = get(`id=${ORG}`);
      const response = await handleOrgPage(request, url, ENV, deps());
      expect(response.status).toBe(503);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  it('treats a refused session at the database as a session problem', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: '42501' }), { status: 403 })));
    const { request, url } = get(`id=${ORG}`);
    expect((await handleOrgPage(request, url, ENV, deps())).status).toBe(401);
  });
});

describe('the page shape', () => {
  it('accepts only an organization with its id, name and four lists', () => {
    expect(isOrgPage(PAGE)).toBe(true);
    expect(isOrgPage({ ...PAGE, organization: { name: 'x' } })).toBe(false);
    expect(isOrgPage({ ...PAGE, jobs: undefined })).toBe(false);
    expect(isOrgPage([PAGE])).toBe(false);
    expect(isOrgPage(null)).toBe(false);
  });
});
