import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../index';
import { BUSINESS_RPC_ALLOWLIST, handleBusinessRequest, mapBusinessRpcError, withNetworkLocation, type BusinessDeps, type BusinessEnv } from './api';
import { handleAdsRequest, type AdsDeps, type AdsEnv } from '../ads/api';
import { businessCallbackUrl, surfaceForUrl } from '../ads/hosts';
import { BUSINESS_SESSION_COOKIE, businessSessionCodec as codec } from './session';
import { adsSessionCodec } from '../ads/session';
import { pkceChallenge } from '../sso/core';
import { TEST_LIVE_API_KEY } from '../billing/handypay/testkit';
import { paymentsHarness, rpcOk, rpcRaise, type PaymentsHarness, type PaymentsHarnessOptions, type RpcScript } from '../billing/payments/testkit';

const SECRET = 'business-test-signing-secret-0123456789';
const USER = '11111111-1111-4111-8111-111111111111';
const ORG = '33333333-3333-4333-8333-333333333333';
const BUSINESS = 'https://business.immitrip.com';
const ADS = 'https://ads.immitrip.com';
const SOCIAL = 'https://immitrip.com';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeEnv(overrides: Partial<BusinessEnv> = {}): BusinessEnv {
  return {
    SUPABASE_URL: 'https://db.test',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key',
    SIGNING_SECRET: SECRET,
    ...overrides,
  };
}

function makeDeps(overrides: Partial<BusinessDeps> = {}): BusinessDeps & { limits: string[] } {
  const limits: string[] = [];
  return {
    securityHeaders: { 'X-Content-Type-Options': 'nosniff' },
    getUserId: async (token) => (token === 'biz-access' || token === 'biz-access-2' || token === 'social-token' ? USER : null),
    getBearerToken: (request) => {
      const auth = request.headers.get('Authorization') || '';
      return auth.startsWith('Bearer ') ? auth.slice(7) : null;
    },
    allowRateLimit: async (key, kind) => { limits.push(`${kind}:${key}`); return true; },
    readBoundedJson: async (request) => JSON.parse(await request.text()),
    readBoundedBody: async (request, maxBytes) => {
      const bytes = new Uint8Array(await request.arrayBuffer());
      if (bytes.byteLength > maxBytes) throw new RangeError('body too large');
      return bytes;
    },
    payments: paymentsHarness().deps,
    limits,
    ...overrides,
  };
}

async function sessionCookieHeader(exp = Math.floor(Date.now() / 1000) + 3600) {
  const session = codec.create(USER, 'biz-access', 'biz-refresh', exp);
  return { session, cookie: `${BUSINESS_SESSION_COOKIE}=${await codec.seal(session, SECRET)}`, csrf: await codec.csrfTokenFor(session, SECRET) };
}

function rpcRequest(name: string, body: unknown, headers: Record<string, string>, origin = BUSINESS) {
  return new Request(`${origin}/api/biz/rpc/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: origin, 'Sec-Fetch-Site': 'same-origin', ...headers },
    body: JSON.stringify(body),
  });
}

const call = (request: Request, env = makeEnv(), deps = makeDeps()) => handleBusinessRequest(request, new URL(request.url), env, deps);

describe('host policy', () => {
  it('derives the Business surface only from the exact routed host', () => {
    expect(surfaceForUrl(new URL('https://business.immitrip.com/x'))).toBe('business');
    expect(surfaceForUrl(new URL('https://business.localhost/x'))).toBe('business');
    expect(surfaceForUrl(new URL('https://business.immitrip.com.evil.org/x'))).toBe('social');
    expect(surfaceForUrl(new URL('https://evil-business.immitrip.com/x'))).toBe('social');
    expect(surfaceForUrl(new URL('https://ads.immitrip.com/x'))).toBe('ads');
  });

  it('builds the SSO callback from a constant, not from the request host', () => {
    expect(businessCallbackUrl(new URL('https://immitrip.com/api/biz/sso/start'))).toBe('https://business.immitrip.com/auth/callback');
    expect(businessCallbackUrl(new URL('https://evil.example/api/biz/sso/start'))).toBe('https://business.immitrip.com/auth/callback');
  });

  it('serves only Business, public GET data and media on the Business host', async () => {
    for (const [method, path] of [
      ['POST', '/api/chat'], ['POST', '/api/social/message'], ['POST', '/api/upload'], ['GET', '/api/feed/page'],
      ['GET', '/private/avatars/x.png'], ['GET', '/shorts-media/x'], ['POST', '/api/credits/webhook'], ['POST', '/api/public/ads'],
      ['POST', '/api/social/ad-events'], ['GET', '/api/sign'],
    ] as const) {
      const response = await call(new Request(`${BUSINESS}${path}`, { method }));
      expect(response?.status, `${method} ${path}`).toBe(404);
    }
    for (const path of ['/api/public/ads', '/media/x.png', '/', '/members']) {
      expect(await call(new Request(`${BUSINESS}${path}`)), path).toBeNull();
    }
  });

  it('closes every Ads route on the Business host, including the Ads SSO start', async () => {
    const adsEnv = { ...makeEnv(), MEDIA: {} as R2Bucket } as AdsEnv;
    const adsDeps = { ...makeDeps(), readBoundedBody: async () => new Uint8Array() } as AdsDeps;
    for (const path of ['/api/ads/session', '/api/ads/sso/start', '/api/ads/sso/exchange', '/api/ads/rpc/ads_bootstrap']) {
      const request = new Request(`${BUSINESS}${path}`, { method: 'POST', headers: { Origin: SOCIAL, 'Content-Type': 'application/json' }, body: '{}' });
      expect((await handleAdsRequest(request, new URL(request.url), adsEnv, adsDeps))?.status, path).toBe(404);
    }
  });

  it('answers Business routes only on the Business host (Ads host and social host get 404)', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not reach Supabase'); }));
    expect((await call(rpcRequest('business_bootstrap', {}, { Cookie: cookie, 'X-CSRF-Token': csrf }, SOCIAL)))?.status).toBe(404);
    expect((await call(new Request(`${SOCIAL}/api/biz/session`)))?.status).toBe(404);
    expect((await call(new Request(`${SOCIAL}/api/biz/sso/exchange`, { method: 'POST' })))?.status).toBe(404);
  });

  it('is wired into the Worker before every other route', async () => {
    const env: any = { SIGNING_SECRET: SECRET, SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon' };
    for (const [host, path] of [[BUSINESS, '/api/chat'], [ADS, '/api/biz/session'], [BUSINESS, '/api/ads/session']]) {
      const response = await worker.fetch(new Request(`${host}${path}`, { method: 'POST', body: '{}' }), env, {} as ExecutionContext);
      expect(response.status, `${host}${path}`).toBe(404);
      expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
    }
  });
});

describe('session separation', () => {
  it('does not accept an Ads cookie, even renamed to the Business cookie', async () => {
    const adsSession = adsSessionCodec.create(USER, 'biz-access', 'r', Math.floor(Date.now() / 1000) + 3600);
    const sealed = await adsSessionCodec.seal(adsSession, SECRET);
    const request = new Request(`${BUSINESS}/api/biz/session`, { headers: { Cookie: `${BUSINESS_SESSION_COOKIE}=${sealed}` } });
    const response = await call(request);
    expect(await response?.json()).toEqual({ authenticated: false });
    expect(response?.headers.get('Set-Cookie')).toContain('Max-Age=0');
  });

  it('reports the session with a CSRF token and never the access token', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const response = await call(new Request(`${BUSINESS}/api/biz/session`, { headers: { Cookie: cookie } }));
    const body = await response?.json();
    expect(body).toEqual({ authenticated: true, user_id: USER, csrf_token: csrf });
    expect(JSON.stringify(body)).not.toContain('biz-access');
  });

  it('refreshes an expiring access token and rewrites the cookie', async () => {
    const { cookie } = await sessionCookieHeader(Math.floor(Date.now() / 1000) + 10);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain('/auth/v1/token?grant_type=refresh_token');
      return new Response(JSON.stringify({ access_token: 'biz-access-2', refresh_token: 'biz-refresh-2', expires_in: 3600 }), { status: 200 });
    }));
    const response = await call(new Request(`${BUSINESS}/api/biz/session`, { headers: { Cookie: cookie } }));
    const value = (response?.headers.get('Set-Cookie') || '').split(';')[0].split('=')[1];
    expect((await codec.open(value, SECRET))?.at).toBe('biz-access-2');
  });
});

describe('CSRF and origin enforcement', () => {
  it('refuses writes without the exact Business origin, from cross-site contexts, or without the token', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not reach Supabase'); }));
    for (const headers of [
      { Cookie: cookie, 'X-CSRF-Token': csrf, Origin: 'https://evil.example' },
      { Cookie: cookie, 'X-CSRF-Token': csrf, Origin: ADS },
      { Cookie: cookie, 'X-CSRF-Token': csrf, Origin: SOCIAL },
      { Cookie: cookie, 'X-CSRF-Token': csrf, Origin: 'https://business.immitrip.com.evil.org' },
      { Cookie: cookie, 'X-CSRF-Token': csrf, 'Sec-Fetch-Site': 'same-site' },
      { Cookie: cookie },
      { Cookie: cookie, 'X-CSRF-Token': 'forged' },
    ] as Array<Record<string, string>>) {
      expect([401, 403]).toContain((await call(rpcRequest('business_bootstrap', {}, headers)))?.status);
    }
    // An Ads CSRF token for the same session id is not a Business CSRF token.
    const { session } = await sessionCookieHeader();
    const adsToken = await adsSessionCodec.csrfTokenFor(session, SECRET);
    expect((await call(rpcRequest('business_bootstrap', {}, { Cookie: cookie, 'X-CSRF-Token': adsToken })))?.status).toBe(403);
  });

  it('refuses a simple (non-JSON) form post even with a valid session', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const request = new Request(`${BUSINESS}/api/biz/rpc/business_bootstrap`, {
      method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: BUSINESS, Cookie: cookie, 'X-CSRF-Token': csrf }, body: '{}',
    });
    expect((await call(request))?.status).toBe(415);
  });

  it('proxies an allowed RPC with the Business session token, rate-limited per category, with no CORS', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://db.test/rest/v1/rpc/business_get_organization');
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer biz-access');
      expect(JSON.parse(String(init?.body))).toEqual({ p_org_id: ORG });
      return new Response(JSON.stringify({ id: ORG }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const deps = makeDeps();
    const response = await call(rpcRequest('business_get_organization', { p_org_id: ORG }, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), deps);
    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({ data: { id: ORG } });
    expect(response?.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(response?.headers.get('Cache-Control')).toBe('no-store');
    expect(deps.limits).toContain(`business-read:${USER}`);
  });

  it('puts tax-ID reveals and organization creation on their own tight budgets', async () => {
    expect(BUSINESS_RPC_ALLOWLIST.business_reveal_tax_id).toBe('sensitive');
    expect(BUSINESS_RPC_ALLOWLIST.business_update_tax_id).toBe('sensitive');
    expect(BUSINESS_RPC_ALLOWLIST.business_create_organization).toBe('create');
  });

  it('never exposes internal, service-role or Ads functions through the gateway', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not reach Supabase'); }));
    for (const name of ['platform_sso_redeem', 'platform_sso_issue', 'business_require', 'business_audit', 'business_flag',
                        'business_is_open', 'ads_bootstrap', 'ads_sso_redeem', 'is_admin', 'toString', '__proto__', 'constructor']) {
      expect((await call(rpcRequest(name, {}, { Cookie: cookie, 'X-CSRF-Token': csrf })))?.status, name).toBe(404);
    }
    expect(Object.keys(BUSINESS_RPC_ALLOWLIST).every((name) => name.startsWith('business_'))).toBe(true);
  });

  it('reaches the first-visit guide only through its own Business functions, never the shared ones', () => {
    expect(BUSINESS_RPC_ALLOWLIST.business_guide_get).toBe('read');
    expect(BUSINESS_RPC_ALLOWLIST.business_guide_set).toBe('write');
    for (const shared of ['first_visit_guide_get', 'first_visit_guide_set', 'first_visit_guide_scoped', 'ads_guide_set']) {
      expect(Object.prototype.hasOwnProperty.call(BUSINESS_RPC_ALLOWLIST, shared), shared).toBe(false);
    }
  });

  it('rejects argument names that are not plain p_ parameters', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not reach Supabase'); }));
    expect((await call(rpcRequest('business_list_members', { p_org_id: ORG, select: '*' }, { Cookie: cookie, 'X-CSRF-Token': csrf })))?.status).toBe(400);
  });

  it('returns 429 when the category limiter refuses', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const response = await call(rpcRequest('business_bootstrap', {}, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), makeDeps({ allowRateLimit: async () => false }));
    expect(response?.status).toBe(429);
  });
});

describe('error redaction', () => {
  it('shows only messages the Business migrations authored', () => {
    expect(mapBusinessRpcError(400, { code: '22023', message: 'business: enter a valid tax ID for the selected country' }))
      .toEqual({ status: 400, error: 'Enter a valid tax ID for the selected country' });
    expect(mapBusinessRpcError(400, { code: 'P0002', message: 'business: not found' }).status).toBe(404);
    expect(mapBusinessRpcError(409, { code: '23505', message: 'business: an organization with this tax ID is already on HIMMIH Business' }).status).toBe(409);
    const leaked = mapBusinessRpcError(409, { code: '23505', message: 'duplicate key value violates unique constraint "organization_tax_ids_unique"', details: 'Key (country_code, tax_id)=(PT, 123456789) already exists.' });
    expect(leaked.error).not.toMatch(/constraint|tax_id|123456789/);
    // An Ads message is not a Business message.
    expect(mapBusinessRpcError(400, { code: '22023', message: 'ads: insufficient balance' }).error).toBe('Some of the information is not valid.');
  });
});

describe('SSO handoff', () => {
  it('start: requires a HIMMIH origin and session, asks for the business audience, returns a constant callback', async () => {
    const challenge = await pkceChallenge('v'.repeat(64));
    const start = (headers: Record<string, string>) => new Request(`${SOCIAL}/api/biz/sso/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ challenge }),
    });
    expect((await call(start({ Origin: 'https://evil.example', Authorization: 'Bearer social-token' })))?.status).toBe(403);
    expect((await call(start({ Origin: BUSINESS, Authorization: 'Bearer social-token' })))?.status).toBe(403);
    expect((await call(start({ Origin: SOCIAL })))?.status).toBe(401);

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://db.test/rest/v1/rpc/platform_sso_issue');
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer social-token');
      const args = JSON.parse(String(init?.body));
      expect(args).toMatchObject({ p_audience: 'business', p_challenge: challenge });
      expect(args.p_code_hash).toMatch(/^[0-9a-f]{64}$/);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }));
    const response = await call(start({ Origin: SOCIAL, Authorization: 'Bearer social-token' }));
    const body = await response?.json() as { callback_url: string; code: string };
    expect(body.callback_url).toBe('https://business.immitrip.com/auth/callback');
    expect(body.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('start: surfaces the database refusal while Business is closed', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: '42501', message: 'business: HIMMIH Business is not open yet' }), { status: 403 })));
    const request = new Request(`${SOCIAL}/api/biz/sso/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: SOCIAL, Authorization: 'Bearer social-token' },
      body: JSON.stringify({ challenge: await pkceChallenge('v'.repeat(64)) }),
    });
    const response = await call(request);
    expect(response?.status).toBe(403);
    expect(await response?.json()).toEqual({ error: 'HIMMIH Business is not open yet' });
  });

  it('exchange: redeems for the business audience and mints a separate session into the host-only cookie', async () => {
    const verifier = 'v'.repeat(64);
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/rpc/platform_sso_redeem')) {
        const args = JSON.parse(String(init?.body));
        expect(args.p_audience).toBe('business');
        expect(args.p_verifier_challenge).toBe(await pkceChallenge(verifier));
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer service-key');
        return new Response(JSON.stringify({ user_id: USER, email: 'a@b.org' }), { status: 200 });
      }
      if (url.endsWith('/auth/v1/admin/generate_link')) return new Response(JSON.stringify({ id: USER, hashed_token: 'hash', verification_type: 'magiclink' }), { status: 200 });
      if (url.endsWith('/auth/v1/verify')) {
        return new Response(JSON.stringify({ access_token: 'biz-access', refresh_token: 'biz-refresh', expires_in: 3600, user: { id: USER } }), { status: 200 });
      }
      throw new Error(`unexpected ${url}`);
    }));
    const deps = makeDeps();
    const request = new Request(`${BUSINESS}/api/biz/sso/exchange`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BUSINESS, 'CF-Connecting-IP': '203.0.113.9' },
      body: JSON.stringify({ code: 'c'.repeat(43), verifier }),
    });
    const response = await call(request, makeEnv(), deps);
    expect(response?.status).toBe(200);
    const setCookie = response?.headers.get('Set-Cookie') || '';
    expect(setCookie).toMatch(/^__Host-himmih_business=[A-Za-z0-9_-]+; Path=\/; Max-Age=43200; HttpOnly; Secure; SameSite=Strict$/);
    expect(JSON.stringify(await response?.json())).not.toContain('biz-access');
    expect(deps.limits).toContain('business-sso_exchange_ip:ip:203.0.113.9');
    expect(calls).toHaveLength(3);
    // The cookie is a Business session, not an Ads one.
    const value = setCookie.split(';')[0].split('=')[1];
    expect(await adsSessionCodec.open(value, SECRET)).toBeNull();
    expect((await codec.open(value, SECRET))?.uid).toBe(USER);
  });

  it('exchange: refuses a mismatched minted user, a redeemed code and a cross-origin exchange', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/rpc/platform_sso_redeem')) return new Response(JSON.stringify({ user_id: USER, email: 'a@b.org' }), { status: 200 });
      return new Response(JSON.stringify({ id: '99999999-9999-4999-8999-999999999999', hashed_token: 'h' }), { status: 200 });
    }));
    const exchange = (origin: string) => new Request(`${BUSINESS}/api/biz/sso/exchange`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ code: 'c'.repeat(43), verifier: 'v'.repeat(64) }),
    });
    let response = await call(exchange(BUSINESS));
    expect(response?.status).toBe(400);
    expect(response?.headers.get('Set-Cookie')).toBeNull();

    vi.stubGlobal('fetch', vi.fn(async () => new Response('null', { status: 200 })));
    response = await call(exchange(BUSINESS));
    expect(response?.status).toBe(400);
    response = await call(exchange(ADS));
    expect(response?.status).toBe(403);
    response = await call(exchange('https://evil.example'));
    expect(response?.status).toBe(403);
  });

  it('logout revokes only the Business session and clears the cookie', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      calls.push(String(input));
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer biz-access');
      return new Response('{}', { status: 204 });
    }));
    const request = new Request(`${BUSINESS}/api/biz/session/logout`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: BUSINESS, Cookie: cookie, 'X-CSRF-Token': csrf }, body: '{}',
    });
    const response = await call(request);
    expect(response?.status).toBe(200);
    expect(calls).toEqual(['https://db.test/auth/v1/logout?scope=local']);
    expect(response?.headers.get('Set-Cookie')).toContain('Max-Age=0');
  });
});

describe('Talent CV download', () => {
  const APP = '44444444-4444-4444-8444-444444444444';
  const KEY = `private/talent-cv/${USER}/55555555-5555-4555-8555-555555555555.pdf`;
  const cvRequest = (headers: Record<string, string>, query = `org=${ORG}&application=${APP}`) =>
    new Request(`${BUSINESS}/api/biz/talent/cv?${query}`, { headers });
  const mediaEnv = (gets: string[]) => makeEnv({ MEDIA: { get: async (key: string) => { gets.push(key); return { body: '%PDF-1.7' }; } } as unknown as R2Bucket });

  it('asks the database with the reviewer\'s token and streams only the key it returns, as a sandboxed download', async () => {
    const { cookie } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://db.test/rest/v1/rpc/business_talent_cv_key');
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer biz-access');
      expect(JSON.parse(String(init?.body))).toEqual({ p_org_id: ORG, p_application_id: APP });
      return new Response(JSON.stringify(KEY), { status: 200 });
    }));
    const gets: string[] = [];
    const response = await call(cvRequest({ Cookie: cookie, 'Sec-Fetch-Site': 'same-origin' }), mediaEnv(gets));
    expect(response?.status).toBe(200);
    expect(gets).toEqual([KEY]);
    expect(response?.headers.get('Content-Disposition')).toBe('attachment; filename="cv.pdf"');
    expect(response?.headers.get('Content-Security-Policy')).toContain('sandbox');
    expect(response?.headers.get('Cache-Control')).toBe('private, no-store');
    expect(response?.headers.get('X-Content-Type-Options')).toBe('nosniff');
  });

  it('refuses without a session, cross-site, with bad ids, or when the database refuses', async () => {
    const { cookie } = await sessionCookieHeader();
    const gets: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: 'P0002', message: 'business: not found' }), { status: 400 })));
    expect((await call(cvRequest({}), mediaEnv(gets)))?.status).toBe(401);
    expect((await call(cvRequest({ Cookie: cookie, 'Sec-Fetch-Site': 'cross-site' }), mediaEnv(gets)))?.status).toBe(403);
    expect((await call(cvRequest({ Cookie: cookie }, `org=x&application=${APP}`), mediaEnv(gets)))?.status).toBe(400);
    expect((await call(cvRequest({ Cookie: cookie }), mediaEnv(gets)))?.status).toBe(404);
    expect(gets).toEqual([]);
  });

  it('never streams a key outside the CV prefix, even if one were returned', async () => {
    const { cookie } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify('private/journey/u/passport.pdf'), { status: 200 })));
    const gets: string[] = [];
    expect((await call(cvRequest({ Cookie: cookie }), mediaEnv(gets)))?.status).toBe(404);
    expect(gets).toEqual([]);
  });
});

describe('HIMMIH Partners offer images', () => {
  /** A PNG whose IHDR claims `side` × `side` pixels: enough for the profile to measure it. */
  const png = (side: number) => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]);
    new DataView(bytes.buffer).setUint32(16, side);
    new DataView(bytes.buffer).setUint32(20, side);
    return bytes;
  };
  /** A lossless WebP of 100 × 100 (VP8L header), what the IMAGES binding hands back. */
  const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 30, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 10, 0, 0, 0, 0x2f, 0x63, 0xc0, 0x18, 0x00, 0, 0, 0, 0, 0, 0, 0]);
  /** The CHECK on partner_offers.image_url and business_partner_save_offer's own test, for this organization. */
  const SAVED_SHAPE = new RegExp(`^/media/partner-offers/${ORG}/[0-9a-f-]{36}\\.(jpg|png|webp)$`);
  async function imageRequest(headers: Record<string, string>, bytes: Uint8Array = png(800), type = 'image/png', query = `org=${ORG}`) {
    const form = new FormData();
    form.set('file', new File([bytes], 'offer.png', { type }));
    const draft = new Request(`${BUSINESS}/api/biz/partners/image?${query}`, { method: 'POST', body: form, headers: { Origin: BUSINESS, 'Sec-Fetch-Site': 'same-origin', ...headers } });
    const body = await draft.arrayBuffer();
    const sized = new Headers(draft.headers);
    sized.set('Content-Length', String(body.byteLength));
    return new Request(draft.url, { method: 'POST', headers: sized, body });
  }
  type Put = { key: string; type?: string; bytes: number };
  const mediaEnv = (puts: Put[], images?: BusinessEnv['IMAGES']) => makeEnv({
    MEDIA: { put: async (key: string, body: Uint8Array, options?: { httpMetadata?: { contentType?: string } }) => { puts.push({ key, type: options?.httpMetadata?.contentType, bytes: body.byteLength }); return null; } } as unknown as R2Bucket,
    IMAGES: images,
  });
  const reencoder = (decoded: unknown[] = []) => ({
    input: (source: unknown) => { decoded.push(source); return { transform: () => ({ output: async () => ({ response: () => new Response(WEBP) }) }) }; },
  }) as unknown as BusinessEnv['IMAGES'];
  const allowingDb = () => vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(String(input)).toBe('https://db.test/rest/v1/rpc/business_partner_can_upload');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer biz-access');
    expect(JSON.parse(String(init?.body))).toEqual({ p_org_id: ORG });
    return new Response('true', { status: 200 });
  }));

  it('asks the database first, then stores an in-profile image as sent under the organization prefix', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    allowingDb();
    const puts: Put[] = [];
    const response = await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }), mediaEnv(puts));
    expect(response?.status).toBe(200);
    const body = await response!.json() as { data: { url: string } };
    expect(body.data.url).toMatch(SAVED_SHAPE);
    expect(body.data.url).toMatch(/\.png$/);
    expect(puts).toEqual([{ key: body.data.url.slice('/media/'.length), type: 'image/png', bytes: png(800).byteLength }]);
  });

  it('re-encodes an image outside the profile and stores only the re-encoded output', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    allowingDb();
    const puts: Put[] = [];
    const response = await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, png(4000)), mediaEnv(puts, reencoder()));
    expect(response?.status).toBe(200);
    const body = await response!.json() as { data: { url: string } };
    // The stored format is the measured output's, and still one the offer may be saved with.
    expect(body.data.url).toMatch(SAVED_SHAPE);
    expect(body.data.url).toMatch(/\.webp$/);
    expect(puts).toEqual([{ key: body.data.url.slice('/media/'.length), type: 'image/webp', bytes: WEBP.byteLength }]);
  });

  it('refuses what it cannot measure or re-encode, and never hands a decompression bomb to a decoder', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    allowingDb();
    const puts: Put[] = [];
    // A PNG signature with nothing measurable behind it is not an image.
    const headerOnly = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]);
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, headerOnly), mediaEnv(puts)))?.status).toBe(415);
    // Out of profile with no re-encoder: refused, the oversized original is never the fallback.
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, png(4000)), mediaEnv(puts)))?.status).toBe(415);
    const decoded: unknown[] = [];
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, png(20000)), mediaEnv(puts, reencoder(decoded))))?.status).toBe(415);
    expect(decoded).toEqual([]);
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 100, 0, 100, 0, 0, 0, 0, 0, 0, 0]);
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, gif, 'image/gif'), mediaEnv(puts, reencoder())))?.status).toBe(415);
    expect(puts).toEqual([]);
  });

  it("spends the member's daily upload budget with the bytes that arrived", async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    allowingDb();
    const puts: Put[] = [];
    const asked: Array<{ kind: string; max: number; cost?: number }> = [];
    const deps = makeDeps({
      allowRateLimit: async (_key, kind, _window, max, cost) => { asked.push({ kind, max, cost }); return kind !== 'business-upload-bytes'; },
    });
    const response = await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }), mediaEnv(puts), deps);
    expect(response?.status).toBe(429);
    expect(asked).toContainEqual({ kind: 'business-upload-bytes', max: 200 * 1024 * 1024, cost: png(800).byteLength });
    expect(puts).toEqual([]);
  });

  it('refuses without CSRF, cross-site, a disguised file, a bad organization id, or when the database refuses', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const puts: Put[] = [];
    vi.stubGlobal('fetch', vi.fn(async () => new Response('true', { status: 200 })));
    expect((await call(await imageRequest({ Cookie: cookie }), mediaEnv(puts)))?.status).toBe(403);
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf, Origin: 'https://evil.example' }), mediaEnv(puts)))?.status).toBe(403);
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, new TextEncoder().encode('<svg onload=alert(1)>'), 'image/png'), mediaEnv(puts)))?.status).toBe(415);
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, png(800), 'image/png', 'org=x'), mediaEnv(puts)))?.status).toBe(400);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: '42501', message: 'business: offers open once HIMMIH approves your partnership' }), { status: 403 })));
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }), mediaEnv(puts)))?.status).toBe(403);
    expect(puts).toEqual([]);
  });
});

describe('HIMMIH BUY product photos', () => {
  /** A PNG whose IHDR claims `side` × `side` pixels: enough for the profile to measure it. */
  const png = (side: number) => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]);
    new DataView(bytes.buffer).setUint32(16, side);
    new DataView(bytes.buffer).setUint32(20, side);
    return bytes;
  };
  /** A lossless WebP of 100 × 100 (VP8L header), what the IMAGES binding hands back. */
  const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 30, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 10, 0, 0, 0, 0x2f, 0x63, 0xc0, 0x18, 0x00, 0, 0, 0, 0, 0, 0, 0]);
  function imageRequest(headers: Record<string, string>, bytes: Uint8Array = png(800), type = 'image/png', query = `org=${ORG}`) {
    const form = new FormData();
    form.set('file', new File([bytes], 'product.png', { type }));
    return new Request(`${BUSINESS}/api/biz/market/image?${query}`, { method: 'POST', body: form, headers: { Origin: BUSINESS, 'Sec-Fetch-Site': 'same-origin', ...headers } });
  }
  const withLength = async (request: Request) => {
    const body = await request.arrayBuffer();
    const headers = new Headers(request.headers);
    headers.set('Content-Length', String(body.byteLength));
    return new Request(request.url, { method: 'POST', headers, body });
  };
  const mediaEnv = (puts: Array<{ key: string; type?: string; bytes: number }>, images?: BusinessEnv['IMAGES']) => makeEnv({
    MEDIA: { put: async (key: string, body: Uint8Array, options?: { httpMetadata?: { contentType?: string } }) => { puts.push({ key, type: options?.httpMetadata?.contentType, bytes: body.byteLength }); return null; } } as unknown as R2Bucket,
    IMAGES: images,
  });
  const allowingDb = () => vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    expect(String(input)).toBe('https://db.test/rest/v1/rpc/business_market_can_upload');
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer biz-access');
    return new Response('true', { status: 200 });
  }));

  it('asks the database first, then stores an in-profile image as sent under the organization prefix', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    allowingDb();
    const puts: Array<{ key: string; type?: string; bytes: number }> = [];
    const response = await call(await withLength(imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf })), mediaEnv(puts));
    expect(response?.status).toBe(200);
    const body = await response!.json() as { data: { url: string } };
    expect(body.data.url).toMatch(new RegExp(`^/media/market-listings/${ORG}/[0-9a-f-]{36}\\.png$`));
    expect(puts).toEqual([{ key: body.data.url.slice('/media/'.length), type: 'image/png', bytes: png(800).byteLength }]);
  });

  it('re-encodes an image outside the profile and stores only the re-encoded output', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    allowingDb();
    const puts: Array<{ key: string; type?: string; bytes: number }> = [];
    const images = { input: () => ({ transform: () => ({ output: async () => ({ response: () => new Response(WEBP) }) }) }) } as unknown as BusinessEnv['IMAGES'];
    const response = await call(await withLength(imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, png(4000))), mediaEnv(puts, images));
    expect(response?.status).toBe(200);
    const body = await response!.json() as { data: { url: string } };
    expect(body.data.url).toMatch(/\.webp$/);
    expect(puts).toEqual([{ key: body.data.url.slice('/media/'.length), type: 'image/webp', bytes: WEBP.byteLength }]);
  });

  it('refuses an image it cannot re-encode rather than storing the oversized original', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    allowingDb();
    const puts: Array<{ key: string; type?: string; bytes: number }> = [];
    expect((await call(await withLength(imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, png(4000))), mediaEnv(puts)))?.status).toBe(415);
    // A file whose claimed dimensions alone are an attack on the decoder is never handed to one.
    const decoded: unknown[] = [];
    const images = { input: (source: unknown) => { decoded.push(source); return { transform: () => ({ output: async () => ({ response: () => new Response(WEBP) }) }) }; } } as unknown as BusinessEnv['IMAGES'];
    expect((await call(await withLength(imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, png(20000))), mediaEnv(puts, images)))?.status).toBe(415);
    expect(decoded).toEqual([]);
    // A still picture only: an animation is refused as well.
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 100, 0, 100, 0, 0, 0, 0, 0, 0, 0]);
    expect((await call(await withLength(imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, gif, 'image/gif')), mediaEnv(puts, images)))?.status).toBe(415);
    expect(puts).toEqual([]);
  });

  it('counts the bytes as they arrive, not the header, and refuses what is not multipart', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    allowingDb();
    const puts: Array<{ key: string; type?: string; bytes: number }> = [];
    const big = new Uint8Array(16 * 1024 * 1024);
    big.set(png(800));
    const lying = new Request(`${BUSINESS}/api/biz/market/image?org=${ORG}`, {
      method: 'POST', body: (() => { const f = new FormData(); f.set('file', new File([big], 'p.png', { type: 'image/png' })); return f; })(),
      headers: { Origin: BUSINESS, 'Sec-Fetch-Site': 'same-origin', Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Length': '1024' },
    });
    expect((await call(lying, mediaEnv(puts)))?.status).toBe(413);
    const json = new Request(`${BUSINESS}/api/biz/market/image?org=${ORG}`, {
      method: 'POST', body: '{}', headers: { 'Content-Type': 'application/json', 'Content-Length': '2', Origin: BUSINESS, 'Sec-Fetch-Site': 'same-origin', Cookie: cookie, 'X-CSRF-Token': csrf },
    });
    expect((await call(json, mediaEnv(puts)))?.status).toBe(415);
    expect(puts).toEqual([]);
  });

  it('refuses without CSRF, cross-site, a disguised file, a bad organization id, or when the database refuses', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const puts: Array<{ key: string; type?: string; bytes: number }> = [];
    vi.stubGlobal('fetch', vi.fn(async () => new Response('true', { status: 200 })));
    expect((await call(await withLength(imageRequest({ Cookie: cookie })), mediaEnv(puts)))?.status).toBe(403);
    expect((await call(await withLength(imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf, Origin: 'https://evil.example' })), mediaEnv(puts)))?.status).toBe(403);
    expect((await call(await withLength(imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, new TextEncoder().encode('<svg onload=alert(1)>'), 'image/png')), mediaEnv(puts)))?.status).toBe(415);
    expect((await call(await withLength(imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, png(800), 'image/png', 'org=x')), mediaEnv(puts)))?.status).toBe(400);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: '42501', message: 'business: your role in this organization does not allow this action' }), { status: 403 })));
    expect((await call(await withLength(imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf })), mediaEnv(puts)))?.status).toBe(403);
    expect(puts).toEqual([]);
  });
});

describe("the organization's logo and cover (its page on HIMMIH)", () => {
  const png = (side: number) => {
    const bytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 0, 0, 0, 0, 0, 8, 6, 0, 0, 0]);
    new DataView(bytes.buffer).setUint32(16, side);
    new DataView(bytes.buffer).setUint32(20, side);
    return bytes;
  };
  const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 30, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c, 10, 0, 0, 0, 0x2f, 0x63, 0xc0, 0x18, 0x00, 0, 0, 0, 0, 0, 0, 0]);
  async function imageRequest(headers: Record<string, string>, bytes: Uint8Array = png(600), type = 'image/png', query = `org=${ORG}`) {
    const form = new FormData();
    form.set('file', new File([bytes], 'logo.png', { type }));
    const draft = new Request(`${BUSINESS}/api/biz/org/image?${query}`, { method: 'POST', body: form, headers: { Origin: BUSINESS, 'Sec-Fetch-Site': 'same-origin', ...headers } });
    const body = await draft.arrayBuffer();
    const sized = new Headers(draft.headers);
    sized.set('Content-Length', String(body.byteLength));
    return new Request(draft.url, { method: 'POST', headers: sized, body });
  }
  const mediaEnv = (puts: Array<{ key: string; type?: string }>, images?: BusinessEnv['IMAGES']) => makeEnv({
    MEDIA: { put: async (key: string, _body: Uint8Array, options?: { httpMetadata?: { contentType?: string } }) => { puts.push({ key, type: options?.httpMetadata?.contentType }); return null; } } as unknown as R2Bucket,
    IMAGES: images,
  });

  it('asks the database whether the caller may brand the organization, then stores the measured picture under its own prefix', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const asked: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      asked.push(String(input));
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer biz-access');
      expect(JSON.parse(String(init?.body))).toEqual({ p_org_id: ORG });
      return new Response('true', { status: 200 });
    }));
    const puts: Array<{ key: string; type?: string }> = [];
    const response = await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }), mediaEnv(puts));
    expect(response?.status).toBe(200);
    const body = await response!.json() as { data: { url: string } };
    expect(asked).toEqual(['https://db.test/rest/v1/rpc/business_org_can_brand']);
    // Exactly the shape business_set_org_branding (and its CHECK) accepts for this organization.
    expect(body.data.url).toMatch(new RegExp(`^/media/org-branding/${ORG}/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\\.png$`));
    expect(puts).toEqual([{ key: body.data.url.slice('/media/'.length), type: 'image/png' }]);
  });

  it('re-encodes a picture outside the profile and never stores the original', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => new Response('true', { status: 200 })));
    const puts: Array<{ key: string; type?: string }> = [];
    const images = { input: () => ({ transform: () => ({ output: async () => ({ response: () => new Response(WEBP) }) }) }) } as unknown as BusinessEnv['IMAGES'];
    const response = await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, png(4000)), mediaEnv(puts, images));
    expect(response?.status).toBe(200);
    expect(puts).toEqual([{ key: expect.stringMatching(/^org-branding\/.+\.webp$/), type: 'image/webp' }]);
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, png(4000)), mediaEnv([])))?.status).toBe(415);
  });

  it('refuses without CSRF, cross-site, a disguised file, a bad organization id, or when the database refuses', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const puts: Array<{ key: string; type?: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async () => new Response('true', { status: 200 })));
    expect((await call(await imageRequest({ Cookie: cookie }), mediaEnv(puts)))?.status).toBe(403);
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf, Origin: 'https://evil.example' }), mediaEnv(puts)))?.status).toBe(403);
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, new TextEncoder().encode('<svg onload=alert(1)>'), 'image/png'), mediaEnv(puts)))?.status).toBe(415);
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }, png(600), 'image/png', 'org=x'), mediaEnv(puts)))?.status).toBe(400);
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ code: '42501', message: 'business: your role in this organization does not allow this action' }), { status: 403 })));
    expect((await call(await imageRequest({ Cookie: cookie, 'X-CSRF-Token': csrf }), mediaEnv(puts)))?.status).toBe(403);
    expect(puts).toEqual([]);
  });

  it('lets the settings save the pictures through the gateway, as an ordinary write', () => {
    expect(BUSINESS_RPC_ALLOWLIST.business_set_org_branding).toBe('write');
    // The permission check is the Worker's own call before a store, never something the browser asks.
    expect(Object.prototype.hasOwnProperty.call(BUSINESS_RPC_ALLOWLIST, 'business_org_can_brand')).toBe(false);
  });
});

describe('creating an organization: the network location comes from the gateway', () => {
  const request = (cf?: Record<string, unknown>) => Object.assign(new Request('https://business.immitrip.com/api/biz/rpc/business_create_organization'), { cf });

  it("replaces whatever the browser sent with Cloudflare's own country and city", () => {
    const args = withNetworkLocation(request({ country: 'AO', city: 'Luanda' }), { p_name: 'Kubiiko', p_network_country: 'PT', p_network_city: 'Lisboa' });
    expect(args).toMatchObject({ p_name: 'Kubiiko', p_network_country: 'AO', p_network_city: 'Luanda' });
  });

  it('sends nothing it cannot vouch for', () => {
    expect(withNetworkLocation(request(), { p_network_country: 'PT' })).toMatchObject({ p_network_country: null, p_network_city: null });
    expect(withNetworkLocation(request({ country: 'angola', city: 42 }), {})).toMatchObject({ p_network_country: null, p_network_city: null });
  });

  it('lets staff open a verification request and members save their preferences, nothing more', () => {
    expect(BUSINESS_RPC_ALLOWLIST.business_admin_verification_detail).toBe('admin');
    expect(BUSINESS_RPC_ALLOWLIST.business_set_preferences).toBe('write');
  });
});

describe('plans: the gateway (card payments go through the platform processor\'s routes only)', () => {
  it('keeps the card functions and the internals out of the gateway, and the Stripe-era card routes are gone', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not reach Supabase'); }));
    for (const path of ['/api/biz/billing/checkout', '/api/biz/billing/credits', '/api/biz/billing/webhook']) {
      const response = await call(new Request(`${BUSINESS}${path}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Origin: BUSINESS, 'Sec-Fetch-Site': 'same-origin', Cookie: cookie, 'X-CSRF-Token': csrf },
        body: JSON.stringify({ org_id: ORG, plan_code: 'visa', pack_code: 'starter' }),
      }));
      expect(response === null || response.status === 404, path).toBe(true);
    }
    for (const name of ['business_plan_begin_checkout', 'business_plan_attach_checkout', 'business_plan_complete_checkout', 'business_plan_expire_checkout',
      'business_plan_record_reversal', 'business_plan_card_reversal', 'business_credit_card_reversal', 'business_plan_extend', 'business_plan_grant_trial',
      'business_plans_daily', 'business_plan_require',
      'payment_begin_business_checkout', 'payment_card_catalog_business', 'payment_card_gate_business', 'payment_apply_session', 'payment_my_checkout']) {
      expect((await call(rpcRequest(name, {}, { Cookie: cookie, 'X-CSRF-Token': csrf })))?.status, name).toBe(404);
    }
    expect(BUSINESS_RPC_ALLOWLIST.business_plan_status).toBe('read');
    expect(BUSINESS_RPC_ALLOWLIST.business_plan_overview).toBe('read');
    expect(BUSINESS_RPC_ALLOWLIST.business_plan_request_transfer).toBe('billing');
    expect(BUSINESS_RPC_ALLOWLIST.business_plan_cancel_request).toBe('billing');
    expect(BUSINESS_RPC_ALLOWLIST.business_relocation_invite_employee).toBe('invite');
    expect(BUSINESS_RPC_ALLOWLIST.business_relocation_open_from_person).toBe('invite');
    for (const name of ['business_admin_plans', 'business_admin_save_plan', 'business_admin_set_plan_settings', 'business_admin_review_plan_request',
      'business_admin_grant_plan', 'business_admin_end_plan', 'business_admin_find_organizations']) {
      expect(BUSINESS_RPC_ALLOWLIST[name], name).toBe('admin');
    }
  });
});

describe('Panfilo.ai for business: the routes', () => {
  const JOB_ID = '66666666-6666-4666-8666-666666666666';
  const CONTEXT = {
    organization: { name: 'A Travel', type: 'TRAVEL_AGENCY', country: 'PT' },
    my_role: 'OWNER',
    talent: { open_jobs: [{ id: JOB_ID, title: 'Tour guide', applications: 2 }] },
    products_on: { talent: true, market: false, relocation: false, ads: false },
  };

  function panfiloRequest(path: string, body: unknown, headers: Record<string, string>, origin = BUSINESS) {
    return new Request(`${BUSINESS}/api/biz/panfilo/${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin, 'Sec-Fetch-Site': 'same-origin', ...headers },
      body: JSON.stringify(body),
    });
  }

  /** The member's business object (a real one, in SQLite), the model chain (one streamed answer) and waitUntil. */
  async function panfiloHarness() {
    const { AiAssistant, AI_USER_HEADER } = await import('../ai/assistant');
    const { sqliteState } = await import('../ai/testSupport');
    const object = new AiAssistant(sqliteState());
    const background: Promise<unknown>[] = [];
    const prompts: Array<Array<{ role: string; content: string }>> = [];
    const objects: string[] = [];
    const sse = (text: string) => new Response(
      `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\ndata: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 800, completion_tokens: 20 } })}\n\ndata: [DONE]\n\n`,
      { status: 200 },
    );
    const panfilo: NonNullable<BusinessDeps['panfilo']> = {
      configured: () => true,
      assistant: (userId) => (op, init = {}) => {
        objects.push(userId);
        const query = new URLSearchParams(init.params ?? {}).toString();
        return object.fetch(new Request(`https://ai-assistant${op}${query ? `?${query}` : ''}`, {
          method: init.method ?? 'GET',
          headers: { [AI_USER_HEADER]: userId, 'Content-Type': 'application/json' },
          body: init.body === undefined ? undefined : JSON.stringify(init.body),
        }));
      },
      models: async () => ({
        modelId: '@cf/zai-org/glm-5.3-flash',
        callModel: async ({ conversation }) => {
          prompts.push(conversation);
          return { upstream: sse(`Olá! [Vaga](/jobs/${JOB_ID}) e [fora](https://evil.example).`), stage: 'primary:journey', modelId: '@cf/zai-org/glm-5.3-flash' };
        },
        callModelWithTools: async () => ({ ok: true, calls: [], text: null, usage: null }),
      }),
      boundHistory: (messages) => messages,
      waitUntil: (promise) => { background.push(promise); },
    };
    return { panfilo, prompts, objects, object, settle: () => Promise.all(background) };
  }

  it('answers 503 when Panfilo.ai is not wired in, before anything else', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not reach Supabase'); }));
    const response = await call(panfiloRequest('turn', { org_id: ORG, message: 'Olá' }, { Cookie: cookie, 'X-CSRF-Token': csrf }));
    expect(response?.status).toBe(503);
    expect(await response?.json()).toEqual({ error: 'Panfilo.ai is not available right now.' });
  });

  it('refuses without the Business origin, the CSRF token or a valid body', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const { panfilo } = await panfiloHarness();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not reach Supabase'); }));
    const deps = makeDeps({ panfilo });
    expect((await call(panfiloRequest('turn', { org_id: ORG, message: 'Olá' }, { Cookie: cookie }), makeEnv(), deps))?.status).toBe(403);
    expect((await call(panfiloRequest('turn', { org_id: ORG, message: 'Olá' }, { Cookie: cookie, 'X-CSRF-Token': csrf }, 'https://evil.example'), makeEnv(), deps))?.status).toBe(403);
    expect((await call(panfiloRequest('turn', { org_id: 'nope', message: 'Olá' }, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), deps))?.status).toBe(400);
    expect((await call(panfiloRequest('turn', { org_id: ORG, message: '   ' }, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), deps))?.status).toBe(400);
  });

  it('shows the database’s refusal before any lock, money or model', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const { panfilo, prompts, objects } = await panfiloHarness();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ code: '42501', message: 'business: your plan does not include this' }), { status: 403 }));
    vi.stubGlobal('fetch', fetchMock);
    const response = await call(panfiloRequest('turn', { org_id: ORG, message: 'Olá' }, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), makeDeps({ panfilo }));
    expect(response?.status).toBe(403);
    expect(await response?.json()).toEqual({ error: 'Your plan does not include this' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(prompts).toEqual([]);
    expect(objects).toEqual([]);
  });

  it('streams a turn on the organization’s allowance and keeps it in the member’s business conversation', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const { panfilo, prompts, objects, settle } = await panfiloHarness();
    const rpcs: Array<{ fn: string; body: any; auth: string }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const fn = url.replace('https://db.test/rest/v1/rpc/', '');
      rpcs.push({ fn, body: JSON.parse(String(init?.body ?? '{}')), auth: (init?.headers as Record<string, string>).Authorization });
      if (fn === 'business_panfilo_context') return new Response(JSON.stringify(CONTEXT), { status: 200 });
      if (fn === 'business_ai_begin_turn') return new Response(JSON.stringify({ success: true, reservation_id: '99999999-9999-4999-8999-999999999999', held_units: 4, source: 'plan', status: {} }), { status: 200 });
      if (fn === 'business_ai_settle_turn') return new Response(JSON.stringify({ success: true, settled_units: 1, returned_units: 3, already_settled: false, usage: { session: { percent: 1 } } }), { status: 200 });
      throw new Error(`unexpected ${url}`);
    }));
    const deps = makeDeps({ panfilo });
    const response = await call(panfiloRequest('turn', { org_id: ORG, message: 'Como estão as vagas?', language: 'pt' }, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), deps);
    expect(response?.status).toBe(200);
    expect(response?.headers.get('Content-Type')).toBe('text/event-stream');
    const events = (await response!.text()).split('\n\n').filter((chunk) => chunk.startsWith('data: ')).map((chunk) => JSON.parse(chunk.slice(6)));
    await settle();
    expect(events[0].type).toBe('start');
    expect(events.at(-1)).toMatchObject({ type: 'done', usage: { session: { percent: 1 } } });
    // The outside link becomes its words; the organization's own job stays a link.
    expect(events.at(-1).text).toBe(`Olá! [Vaga](/jobs/${JOB_ID}) e fora.`);

    expect(rpcs.map((r) => r.fn)).toEqual(['business_panfilo_context', 'business_ai_begin_turn', 'business_ai_settle_turn']);
    expect(rpcs.every((r) => r.auth === 'Bearer biz-access')).toBe(true);
    expect(rpcs[1].body).toMatchObject({ p_org_id: ORG, p_feature: 'glm_chat', p_model_id: '@cf/zai-org/glm-5.3-flash' });
    expect(rpcs[2].body).toMatchObject({ p_reservation_id: '99999999-9999-4999-8999-999999999999', p_input_tokens: 800, p_output_tokens: 20 });
    expect(prompts[0][0].content).toContain('A Travel');
    expect(prompts[0][0].content).toContain('Write in European Portuguese');
    expect(objects.every((id) => id === USER)).toBe(true);
    expect(deps.limits).toEqual(expect.arrayContaining([`business-panfilo:${USER}`, `business-panfilo_burst:${USER}`]));

    // The page reads it back with the organization's status.
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ enabled: true, can_use: true, planned: true, usage: null, packs: [] }), { status: 200 })));
    const read = await call(panfiloRequest('conversation', { org_id: ORG }, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), deps);
    const body = await read?.json() as any;
    expect(body.data.status.enabled).toBe(true);
    expect(body.data.conversation.kind).toBe(`biz_${ORG.replace(/-/g, '').slice(0, 28)}`);
    expect(body.data.conversation.messages.map((m: any) => m.role)).toEqual(['assistant', 'user', 'assistant']);

    // "New conversation": the member's own conversation goes.
    const reset = await call(panfiloRequest('reset', { conversation_id: body.data.conversation.id }, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), deps);
    expect(reset?.status).toBe(200);
    const after = await call(panfiloRequest('conversation', { org_id: ORG }, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), deps);
    expect(((await after?.json()) as any).data.conversation).toBeNull();
  });

  it('reads no conversation for a member Panfilo.ai is closed to', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const { panfilo, objects } = await panfiloHarness();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ enabled: true, can_use: false, planned: true, usage: null }), { status: 200 })));
    const response = await call(panfiloRequest('conversation', { org_id: ORG }, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), makeDeps({ panfilo }));
    expect(((await response?.json()) as any).data).toMatchObject({ conversation: null, status: { can_use: false } });
    expect(objects).toEqual([]);
  });

  it('runs a confirmed job draft through the same executor, for this organization', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const { panfilo } = await panfiloHarness();
    const draft = { title: 'Tour guide in Lisbon', description: 'Guide groups of travellers in Lisbon in English and Portuguese, flexible hours.', employment_type: 'FULL_TIME', workplace: 'ONSITE', country_code: 'PT' };
    const saved: any[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const fn = String(input).replace('https://db.test/rest/v1/rpc/', '');
      if (fn === 'business_panfilo_context') return new Response(JSON.stringify(CONTEXT), { status: 200 });
      if (fn === 'business_talent_save_job') {
        saved.push(JSON.parse(String(init?.body)));
        return new Response(JSON.stringify({ id: JOB_ID }), { status: 200 });
      }
      throw new Error(`unexpected ${fn}`);
    }));
    const deps = makeDeps({ panfilo });
    const proposed = await call(panfiloRequest('tool', { org_id: ORG, tool: 'save_job_draft', args: draft }, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), deps);
    const proposal = ((await proposed?.json()) as any).data;
    expect(proposal.status).toBe('confirmation_required');
    expect(saved).toEqual([]);
    const confirmed = await call(panfiloRequest('tool', { org_id: ORG, tool: 'save_job_draft', args: draft, confirmToken: proposal.token }, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), deps);
    expect(confirmed?.status).toBe(200);
    expect(((await confirmed?.json()) as any).data.result).toEqual({ id: JOB_ID, status: 'DRAFT', link: `/jobs/${JOB_ID}/edit` });
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ p_org_id: ORG, p_title: draft.title });
    const forged = await call(panfiloRequest('tool', { org_id: ORG, tool: 'save_job_draft', args: { ...draft, title: 'Something else entirely' }, confirmToken: proposal.token }, { Cookie: cookie, 'X-CSRF-Token': csrf }), makeEnv(), deps);
    expect(forged?.status).toBe(400);
    expect(saved).toHaveLength(1);
  });

  it('keeps the turn’s money, what the assistant reads and card payments out of the gateway', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not reach Supabase'); }));
    for (const name of ['business_panfilo_context', 'business_ai_begin_turn', 'business_ai_settle_turn', 'business_ai_release_turn', 'business_ai_move_credits',
      'business_credit_begin_checkout', 'business_credit_attach_checkout', 'business_credit_complete_checkout', 'business_credit_record_reversal',
      'business_credit_record_purchase', 'business_panfilo_require', 'business_ai_usage_state',
      'business_audience_insights', 'business_audience_refresh', 'business_audience_daily', 'business_audience_state',
      'business_panfilo_community_pulse']) {
      expect((await call(rpcRequest(name, {}, { Cookie: cookie, 'X-CSRF-Token': csrf })))?.status, name).toBe(404);
    }
    expect(BUSINESS_RPC_ALLOWLIST.business_panfilo_status).toBe('read');
    expect(BUSINESS_RPC_ALLOWLIST.business_panfilo_list_cases).toBe('read');
    expect(BUSINESS_RPC_ALLOWLIST.business_panfilo_list_approvals).toBe('read');
    expect(BUSINESS_RPC_ALLOWLIST.business_panfilo_decide_approval).toBe('write');
    expect(BUSINESS_RPC_ALLOWLIST.business_panfilo_execute_approved).toBe('write');
    expect(BUSINESS_RPC_ALLOWLIST.business_credit_request_transfer).toBe('billing');
    expect(BUSINESS_RPC_ALLOWLIST.business_credit_cancel_request).toBe('billing');
    for (const name of ['business_admin_panfilo', 'business_admin_save_credit_pack', 'business_admin_set_plan_ai', 'business_admin_review_credit_request', 'business_admin_grant_credits',
      'business_admin_audience', 'business_admin_audience_refresh']) {
      expect(BUSINESS_RPC_ALLOWLIST[name], name).toBe('admin');
    }
  });

});

// ── Card payments for plans and Panfilo.ai credits (HandyPay), through the gateway ──────────

describe('card payment routes', () => {
  interface Ask { key: string; kind: string; windowSeconds: number; max: number }
  const CHECKOUT = '11111111-2222-4333-8444-555555555555';
  const BEGIN = {
    checkout_id: CHECKOUT, purpose: 'business_plan', amount_minor: 24900, currency: 'usd', livemode: false, name_key: 'business_plan',
    snapshot: { code: 'visa', name: 'VISA', months: 12 }, reused: false, checkout_url: null,
  };
  let pay: PaymentsHarness;
  let asks: Ask[];

  async function ready(options: PaymentsHarnessOptions = {}) {
    pay = paymentsHarness(options);
    pay.stubGlobalFetch();
    asks = [];
    const session = codec.create(pay.member.userId, pay.member.token, 'biz-refresh', Math.floor(Date.now() / 1000) + 3600);
    const env = makeEnv({ ...pay.env });
    const deps = makeDeps({
      getUserId: async (token) => (token === pay.member.token ? pay.member.userId : null),
      allowRateLimit: async (key, kind, windowSeconds, max) => { asks.push({ key, kind, windowSeconds, max }); return true; },
      payments: pay.deps,
    });
    return { env, deps, cookie: `${BUSINESS_SESSION_COOKIE}=${await codec.seal(session, SECRET)}`, csrf: await codec.csrfTokenFor(session, SECRET) };
  }

  const post = (path: string, body: unknown, headers: Record<string, string>) => new Request(`${BUSINESS}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: BUSINESS, 'Sec-Fetch-Site': 'same-origin', 'CF-Connecting-IP': '203.0.113.7', ...headers },
    body: JSON.stringify(body),
  });
  const scriptStart = (begin: RpcScript = rpcOk(BEGIN)) => {
    pay.rpc.script('payment_begin_business_checkout', begin);
    pay.rpc.script('payment_attach_session', rpcOk({ ok: true, status: 'open' }));
    pay.rpc.script('payment_fail_checkout', rpcOk({ ok: true, status: 'failed' }));
    pay.rpc.script('payment_record_provider_failure', rpcOk({ ok: true, status: 'ok', degraded_until: null }));
  };
  const START = { org_id: ORG, purpose: 'business_plan', code: 'visa' };

  afterEach(() => pay.verify());

  it('start: the member\'s session starts a checkout as themselves and gets the hosted URL in { data }', async () => {
    const { env, deps, cookie, csrf } = await ready();
    scriptStart();
    const response = await call(post('/api/biz/billing/card', START, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(response?.status).toBe(200);
    const body = await response?.json() as { data: { url: string; checkout_id: string; reused: boolean } };
    expect(body.data).toMatchObject({ checkout_id: CHECKOUT, reused: false });
    expect(body.data.url.startsWith('https://')).toBe(true);
    expect(response?.headers.get('Cache-Control')).toBe('no-store');
    expect(response?.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const begin = pay.rpc.callsOf('payment_begin_business_checkout')[0];
    expect(begin.credential).toBe('member');
    expect(begin.userId).toBe(pay.member.userId);
    expect(begin.args).toEqual({ p_purpose: 'business_plan', p_org_id: ORG, p_code: 'visa', p_livemode: false });
    expect(pay.handypay.requests[0].body).toMatchObject({
      success_url: `https://business.immitrip.com/plan?payment=return&checkout=${CHECKOUT}`,
      cancel_url: `https://business.immitrip.com/plan?payment=cancelled&checkout=${CHECKOUT}`,
    });
  });

  it('start: credits come back to the Panfilo.ai page', async () => {
    const { env, deps, cookie, csrf } = await ready();
    scriptStart(rpcOk({ ...BEGIN, purpose: 'business_credits', name_key: 'business_credits', amount_minor: 500, snapshot: { code: 'starter', name: 'Starter', credits: 2500 } }));
    const response = await call(post('/api/biz/billing/card', { org_id: ORG, purpose: 'business_credits', code: 'starter' }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(response?.status).toBe(200);
    expect(pay.handypay.requests[0].body).toMatchObject({ success_url: `https://business.immitrip.com/panfilo?payment=return&checkout=${CHECKOUT}` });
  });

  it('start: spends the per-member and the per-address budgets before anything else', async () => {
    const { env, deps, cookie, csrf } = await ready();
    scriptStart();
    await call(post('/api/biz/billing/card', START, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(asks.slice(0, 2)).toEqual([
      { key: pay.member.userId, kind: 'business-card', windowSeconds: 3600, max: 10 },
      { key: '203.0.113.7', kind: 'business-card-ip', windowSeconds: 3600, max: 20 },
    ]);
  });

  it.each([['business-card'], ['business-card-ip']])('start: %s over budget is 429 and nothing is called', async (exhausted) => {
    const { env, deps, cookie, csrf } = await ready();
    const limited = { ...deps, allowRateLimit: async (_key: string, kind: string) => kind !== exhausted };
    expect((await call(post('/api/biz/billing/card', START, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, limited))?.status).toBe(429);
    expect(pay.outbound).toHaveLength(0);
  });

  it('start: no session, no CSRF token, a foreign origin, a cross-site fetch or a form post never reach the payments module', async () => {
    const { env, deps, cookie, csrf } = await ready();
    expect((await call(post('/api/biz/billing/card', START, {}), env, deps))?.status).toBe(401);
    expect((await call(post('/api/biz/billing/card', START, { Cookie: cookie }), env, deps))?.status).toBe(403);
    expect((await call(post('/api/biz/billing/card', START, { Cookie: cookie, 'X-CSRF-Token': 'forged' }), env, deps))?.status).toBe(403);
    expect((await call(post('/api/biz/billing/card', START, { Cookie: cookie, 'X-CSRF-Token': csrf, Origin: ADS }), env, deps))?.status).toBe(403);
    expect((await call(post('/api/biz/billing/card', START, { Cookie: cookie, 'X-CSRF-Token': csrf, 'Sec-Fetch-Site': 'cross-site' }), env, deps))?.status).toBe(403);
    expect((await call(post('/api/biz/billing/card', START, { Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'text/plain' }), env, deps))?.status).toBe(415);
    expect(pay.outbound).toHaveLength(0);
  });

  it.each([
    ['an organization that is not a uuid', { ...START, org_id: 'x' }],
    ['no code', { org_id: ORG, purpose: 'business_plan' }],
    ['a code that is not a code', { ...START, code: 'VISA' }],
    ['an amount instead of a code', { org_id: ORG, purpose: 'business_plan', amount_cents: 100 }],
    ['an Ads purpose', { ...START, purpose: 'ad_deposit' }],
    ['a HIMMIH purpose', { ...START, purpose: 'ai_plan' }],
    ['an array', [ORG, 'visa']],
    ['null', null],
  ])('start: %s is a 400 before any call', async (_name, body) => {
    const { env, deps, cookie, csrf } = await ready();
    expect((await call(post('/api/biz/billing/card', body, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps))?.status).toBe(400);
    expect(pay.outbound).toHaveLength(0);
  });

  it('start: a session the identity provider no longer vouches for cannot spend, whatever the cached lookup says', async () => {
    const { env, deps, cookie, csrf } = await ready();
    const revoked = { ...deps, payments: { ...pay.deps, getUserIdFresh: async () => null } };
    expect((await call(post('/api/biz/billing/card', START, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, revoked))?.status).toBe(401);
    expect(pay.outbound).toHaveLength(0);
  });

  it('start: without the HandyPay secrets it is "not configured", with the code, and no database call', async () => {
    const { env, deps, cookie, csrf } = await ready({ apiKey: null });
    const response = await call(post('/api/biz/billing/card', START, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(response?.status).toBe(503);
    expect(await response?.json()).toEqual({ error: 'Card payments are not configured yet.', code: 'card_unavailable' });
    expect(pay.outbound).toHaveLength(0);
  });

  it('start: the database refusing the card (purpose off, a role that does not pay) is 409, never a 5xx', async () => {
    const { env, deps, cookie, csrf } = await ready();
    scriptStart(rpcRaise('PT400', 'card_unavailable'));
    const response = await call(post('/api/biz/billing/card', START, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(response?.status).toBe(409);
    expect(await response?.json()).toEqual({ error: 'Card payment is not available for this organization.', code: 'card_unavailable' });
    expect(pay.handypay.requests).toHaveLength(0);
  });

  it('start: too many attempts carries Retry-After and the retry_after field', async () => {
    const { env, deps, cookie, csrf } = await ready();
    scriptStart(rpcRaise('PT400', 'too_many_attempts'));
    const response = await call(post('/api/biz/billing/card', START, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(response?.status).toBe(429);
    expect(response?.headers.get('Retry-After')).toBe('3600');
    expect(await response?.json()).toEqual({ error: 'Too many requests. Please wait a moment and try again.', code: 'rate_limited', retry_after: 3600 });
  });

  it('methods: a GET with the session cookie and no CSRF token, wrapped in { data }', async () => {
    const { env, deps, cookie } = await ready({ apiKey: TEST_LIVE_API_KEY });
    pay.rpc.script('payment_card_catalog_business', rpcOk({
      open: true, is_admin: false,
      items: [{ code: 'trip', open: true, amount_minor: 14900, currency: 'usd', reason: null }, { code: 'visa', open: false, amount_minor: null, currency: null, reason: null }],
    }));
    const response = await call(new Request(`${BUSINESS}/api/biz/billing/methods?org_id=${ORG}&purpose=business_plan`, { headers: { Cookie: cookie } }), env, deps);
    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({ data: {
      organization_id: ORG, purpose: 'business_plan', card: { open: true, items: { trip: { amount_minor: 14900, currency: 'usd' } } },
    } });
    expect(asks).toEqual([{ key: pay.member.userId, kind: 'business-read', windowSeconds: 60, max: 300 }]);
    expect(pay.rpc.callsOf('payment_card_catalog_business')[0]).toMatchObject({ credential: 'member', args: { p_purpose: 'business_plan', p_org_id: ORG } });
  });

  it('methods: no session is 401, a bad organization or purpose is 400, a POST is not a route', async () => {
    const { env, deps, cookie, csrf } = await ready();
    const get = (query: string, headers: Record<string, string> = {}) => call(new Request(`${BUSINESS}/api/biz/billing/methods${query}`, { headers }), env, deps);
    expect((await get(`?org_id=${ORG}&purpose=business_plan`))?.status).toBe(401);
    expect((await get('?org_id=nope&purpose=business_plan', { Cookie: cookie }))?.status).toBe(400);
    expect((await get(`?org_id=${ORG}&purpose=ad_deposit`, { Cookie: cookie }))?.status).toBe(400);
    expect((await get(`?org_id=${ORG}`, { Cookie: cookie }))?.status).toBe(400);
    expect((await call(post('/api/biz/billing/methods', {}, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps))?.status).toBe(404);
    expect(pay.outbound).toHaveLength(0);
  });

  const mine = (purpose: string) => ({ id: CHECKOUT, purpose, status: 'completed', amount_minor: 24900, currency: 'usd', completed_at: '2026-11-06T12:00:00Z', failure_code: null, superseded_request: false });

  it('confirm: the member asks about their own payment, with the confirm budget (30 per 10 minutes)', async () => {
    const { env, deps, cookie, csrf } = await ready();
    pay.rpc.script('payment_my_checkout', rpcOk(mine('business_plan')));
    const response = await call(post('/api/biz/billing/confirm', { checkout_id: CHECKOUT }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({ data: { checkout: expect.objectContaining({ id: CHECKOUT, purpose: 'business_plan', state: 'completed' }), settled: true } });
    expect(asks).toEqual([{ key: pay.member.userId, kind: 'business-card_confirm', windowSeconds: 600, max: 30 }]);
    expect(pay.rpc.callsOf('payment_my_checkout')[0].credential).toBe('member');
  });

  it('confirm: another purpose is 404 with its code, a bad id is 400, no CSRF token is 403, an exhausted budget is 429', async () => {
    const { env, deps, cookie, csrf } = await ready();
    pay.rpc.script('payment_my_checkout', rpcOk(mine('ad_deposit')));
    const other = await call(post('/api/biz/billing/confirm', { checkout_id: CHECKOUT }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(other?.status).toBe(404);
    expect(await other?.json()).toEqual({ error: 'Not found.', code: 'not_found' });
    expect((await call(post('/api/biz/billing/confirm', { checkout_id: 'x' }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps))?.status).toBe(400);
    expect((await call(post('/api/biz/billing/confirm', { checkout_id: CHECKOUT }, { Cookie: cookie }), env, deps))?.status).toBe(403);
    const calls = pay.rpc.calls.length;
    const limited = { ...deps, allowRateLimit: async () => false };
    expect((await call(post('/api/biz/billing/confirm', { checkout_id: CHECKOUT }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, limited))?.status).toBe(429);
    expect(pay.rpc.calls).toHaveLength(calls);
  });

  it('the card routes exist on the Business host only', async () => {
    const { env, deps, cookie, csrf } = await ready();
    const social = new Request(`${SOCIAL}/api/biz/billing/card`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: SOCIAL, Cookie: cookie, 'X-CSRF-Token': csrf }, body: JSON.stringify(START) });
    expect((await call(social, env, deps))?.status).toBe(404);
    expect(pay.outbound).toHaveLength(0);
  });
});
