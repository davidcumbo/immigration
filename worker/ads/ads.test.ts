import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../index';
import { ADS_RPC_ALLOWLIST, adsServiceRpc, handleAdsRequest, mapRpcError, type AdsDeps, type AdsEnv } from './api';
import { surfaceForUrl, adsCallbackUrl } from './hosts';
import {
  ADS_SESSION_COOKIE,
  csrfTokenFor,
  newSession,
  openSession,
  pkceChallenge,
  readCookie,
  sealSession,
  sessionCookie,
} from './session';
import { AdImageError, inspectAdImage } from './media';
import { TEST_LIVE_API_KEY } from '../billing/handypay/testkit';
import { paymentsHarness, rpcOk, rpcRaise, type PaymentsHarness, type PaymentsHarnessOptions, type RpcScript } from '../billing/payments/testkit';

const SECRET = 'ads-test-signing-secret-0123456789';
const USER = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
const CHECKOUT = '11111111-2222-4333-8444-555555555555';
const ADS = 'https://ads.immitrip.com';
const SOCIAL = 'https://immitrip.com';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function makeEnv(overrides: Partial<AdsEnv> = {}): AdsEnv & { puts: string[]; deletes: string[]; stored: Map<string, Uint8Array> } {
  const puts: string[] = [];
  const deletes: string[] = [];
  const stored = new Map<string, Uint8Array>();
  return {
    SUPABASE_URL: 'https://db.test',
    SUPABASE_ANON_KEY: 'anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'service-key',
    SIGNING_SECRET: SECRET,
    MEDIA: {
      put: async (key: string, value: Uint8Array) => { puts.push(key); stored.set(key, value); return null; },
      delete: async (key: string) => { deletes.push(key); },
    } as unknown as R2Bucket,
    puts,
    deletes,
    stored,
    ...overrides,
  };
}

function makeDeps(overrides: Partial<AdsDeps> = {}): AdsDeps & { limits: string[] } {
  const limits: string[] = [];
  return {
    securityHeaders: { 'X-Content-Type-Options': 'nosniff' },
    getUserId: async (token) => (token === 'ads-access' || token === 'ads-access-2' || token === 'social-token' ? USER : null),
    getBearerToken: (request) => {
      const auth = request.headers.get('Authorization') || '';
      return auth.startsWith('Bearer ') ? auth.slice(7) : null;
    },
    allowRateLimit: async (key, kind) => { limits.push(`${kind}:${key}`); return true; },
    readBoundedJson: async (request) => JSON.parse(await request.text()),
    readBoundedBody: async (request) => new Uint8Array(await request.arrayBuffer()),
    payments: paymentsHarness().deps,
    limits,
    ...overrides,
  };
}

async function sessionCookieHeader(exp = Math.floor(Date.now() / 1000) + 3600) {
  const session = newSession(USER, 'ads-access', 'ads-refresh', exp);
  return { session, cookie: `${ADS_SESSION_COOKIE}=${await sealSession(session, SECRET)}`, csrf: await csrfTokenFor(session, SECRET) };
}

async function rpcRequest(name: string, body: unknown, headers: Record<string, string>) {
  return new Request(`${ADS}/api/ads/rpc/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ADS, 'Sec-Fetch-Site': 'same-origin', ...headers },
    body: JSON.stringify(body),
  });
}

describe('host policy', () => {
  it('derives the surface only from the routed URL, never from forwarding headers', () => {
    expect(surfaceForUrl(new URL('https://ads.immitrip.com/x'))).toBe('ads');
    expect(surfaceForUrl(new URL('https://immitrip.com/x'))).toBe('social');
    expect(surfaceForUrl(new URL('https://www.immitrip.com/x'))).toBe('social');
    // Look-alikes are never the Ads surface.
    expect(surfaceForUrl(new URL('https://ads.immitrip.com.evil.org/x'))).toBe('social');
    expect(surfaceForUrl(new URL('https://evil-ads.immitrip.com/x'))).toBe('social');
    expect(surfaceForUrl(new URL('https://immi7.pages.dev/x'))).toBe('social');
  });

  it('builds the SSO callback from a constant, not from the request host', () => {
    expect(adsCallbackUrl(new URL('https://immitrip.com/api/ads/sso/start'))).toBe('https://ads.immitrip.com/auth/callback');
    expect(adsCallbackUrl(new URL('https://evil.example/api/ads/sso/start'))).toBe('https://ads.immitrip.com/auth/callback');
  });

  it('ignores X-Forwarded-Host when the Worker routes a request', async () => {
    const env = makeEnv();
    const request = new Request(`${SOCIAL}/api/ads/rpc/ads_bootstrap`, {
      method: 'POST',
      headers: { 'X-Forwarded-Host': 'ads.immitrip.com', Host: 'ads.immitrip.com', Origin: ADS, 'Content-Type': 'application/json' },
      body: '{}',
    });
    const response = await handleAdsRequest(request, new URL(request.url), env, makeDeps());
    expect(response?.status).toBe(404);
  });

  it('serves only Ads, public GET data and media on the Ads host', async () => {
    const env = makeEnv();
    const deps = makeDeps();
    for (const [method, path] of [
      ['POST', '/api/chat'], ['POST', '/api/social/message'], ['POST', '/api/upload'], ['GET', '/api/feed/page'],
      ['GET', '/private/avatars/x.png'], ['GET', '/shorts-media/x'], ['POST', '/api/credits/webhook'], ['POST', '/api/public/ads'],
      // Delivery is a social-surface concern: an Ads Manager page must not be able to report
      // events, file reports or read the staff preview with the reader's session.
      ['POST', '/api/social/ad-events'], ['POST', '/api/social/ad-report'],
      ['GET', '/api/social/ad-context'], ['GET', '/api/social/ad-inventory-preview'],
      ['POST', '/api/public/ad-inventory'],
    ] as const) {
      const request = new Request(`${ADS}${path}`, { method });
      const response = await handleAdsRequest(request, new URL(request.url), env, deps);
      expect(response?.status, `${method} ${path}`).toBe(404);
    }
    for (const path of ['/api/public/ads', '/api/public/ad-inventory', '/media/ads/x.png', '/', '/campaigns']) {
      const request = new Request(`${ADS}${path}`);
      expect(await handleAdsRequest(request, new URL(request.url), env, deps), path).toBeNull();
    }
  });

  it('limits the social host to the SSO start route', async () => {
    const request = new Request(`${SOCIAL}/api/ads/session`);
    const response = await handleAdsRequest(request, new URL(request.url), makeEnv(), makeDeps());
    expect(response?.status).toBe(404);
  });

  it('is wired into the Worker before every other route', async () => {
    const env: any = { SIGNING_SECRET: SECRET, SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon' };
    const response = await worker.fetch(new Request(`${ADS}/api/chat`, { method: 'POST', body: '{}' }), env, {} as ExecutionContext);
    expect(response.status).toBe(404);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBeNull();
  });
});

describe('session cookie', () => {
  it('round-trips and is host-only, HttpOnly, Secure and SameSite=Strict', async () => {
    const session = newSession(USER, 'a', 'r', 2_000_000_000);
    const sealed = await sealSession(session, SECRET);
    expect(await openSession(sealed, SECRET)).toMatchObject({ uid: USER, at: 'a', rt: 'r' });
    const cookie = sessionCookie(sealed, 100);
    expect(cookie.startsWith('__Host-himmih_ads=')).toBe(true);
    expect(cookie).toContain('Path=/');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('SameSite=Strict');
    expect(cookie).not.toMatch(/Domain=/i);
  });

  it('rejects tampered, foreign-key and expired cookies', async () => {
    const session = newSession(USER, 'a', 'r', 2_000_000_000);
    const sealed = await sealSession(session, SECRET);
    const flipped = sealed.slice(0, 20) + (sealed[20] === 'A' ? 'B' : 'A') + sealed.slice(21);
    expect(await openSession(flipped, SECRET)).toBeNull();
    expect(await openSession(sealed, 'another-secret-entirely-000000')).toBeNull();
    expect(await openSession(sealed, SECRET, session.abs + 1)).toBeNull();
    expect(await openSession('not base64 !!', SECRET)).toBeNull();
    expect(await openSession('', SECRET)).toBeNull();
  });

  it('treats duplicated cookie names (cookie tossing) as absent', () => {
    expect(readCookie('__Host-himmih_ads=a; other=b', ADS_SESSION_COOKIE)).toBe('a');
    expect(readCookie('__Host-himmih_ads=a; __Host-himmih_ads=b', ADS_SESSION_COOKIE)).toBeNull();
  });
});

describe('CSRF and origin enforcement', () => {
  it('refuses writes without the exact Ads origin, from cross-site contexts, or without the token', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const env = makeEnv();
    const deps = makeDeps();
    const cases: Array<Record<string, string>> = [
      { Cookie: cookie, 'X-CSRF-Token': csrf, Origin: 'https://evil.example' },
      { Cookie: cookie, 'X-CSRF-Token': csrf, Origin: SOCIAL },
      { Cookie: cookie, 'X-CSRF-Token': csrf, Origin: 'https://ads.immitrip.com.evil.org' },
      { Cookie: cookie, 'X-CSRF-Token': csrf, 'Sec-Fetch-Site': 'cross-site' },
      { Cookie: cookie, 'X-CSRF-Token': csrf, 'Sec-Fetch-Site': 'same-site' },
      { Cookie: cookie },
      { Cookie: cookie, 'X-CSRF-Token': 'forged' },
    ];
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not reach Supabase'); }));
    for (const headers of cases) {
      const request = await rpcRequest('ads_bootstrap', {}, headers);
      const response = await handleAdsRequest(request, new URL(request.url), env, deps);
      expect([401, 403]).toContain(response?.status);
    }
    const missingOrigin = new Request(`${ADS}/api/ads/rpc/ads_bootstrap`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Cookie: cookie, 'X-CSRF-Token': csrf }, body: '{}',
    });
    expect((await handleAdsRequest(missingOrigin, new URL(missingOrigin.url), env, deps))?.status).toBe(403);
  });

  it('refuses a simple (non-JSON) form post even with a valid session', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const request = new Request(`${ADS}/api/ads/rpc/ads_bootstrap`, {
      method: 'POST', headers: { 'Content-Type': 'text/plain', Origin: ADS, Cookie: cookie, 'X-CSRF-Token': csrf }, body: '{}',
    });
    expect((await handleAdsRequest(request, new URL(request.url), makeEnv(), makeDeps()))?.status).toBe(415);
  });

  it('proxies an allowed RPC with the Ads session token and emits no CORS headers', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://db.test/rest/v1/rpc/ads_account_summary');
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer ads-access');
      expect(JSON.parse(String(init?.body))).toEqual({ p_account_id: ACCOUNT });
      return new Response(JSON.stringify({ ok: 1 }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const request = await rpcRequest('ads_account_summary', { p_account_id: ACCOUNT }, { Cookie: cookie, 'X-CSRF-Token': csrf });
    const deps = makeDeps();
    const response = await handleAdsRequest(request, new URL(request.url), makeEnv(), deps);
    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({ data: { ok: 1 } });
    expect(response?.headers.get('Access-Control-Allow-Origin')).toBeNull();
    expect(response?.headers.get('Cache-Control')).toBe('no-store');
    expect(deps.limits).toContain(`ads-read:${USER}`);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('never exposes internal or service-role functions through the gateway', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not reach Supabase'); }));
    for (const name of ['ads_ledger_post', 'ads_sso_redeem', 'ads_complete_deposit', 'ads_record_spend', 'ads_register_media_asset',
                        'ads_lifecycle_tick', 'is_admin', 'toString', '__proto__', 'constructor']) {
      const request = await rpcRequest(name, {}, { Cookie: cookie, 'X-CSRF-Token': csrf });
      expect((await handleAdsRequest(request, new URL(request.url), makeEnv(), makeDeps()))?.status, name).toBe(404);
    }
    expect(Object.keys(ADS_RPC_ALLOWLIST).every((name) => name.startsWith('ads_'))).toBe(true);
  });

  it('reaches the first-visit guide only through its own Ads functions, never the shared ones', () => {
    expect(ADS_RPC_ALLOWLIST.ads_guide_get).toBe('read');
    expect(ADS_RPC_ALLOWLIST.ads_guide_set).toBe('write');
    for (const shared of ['first_visit_guide_get', 'first_visit_guide_set', 'first_visit_guide_scoped', 'business_guide_set']) {
      expect(Object.prototype.hasOwnProperty.call(ADS_RPC_ALLOWLIST, shared), shared).toBe(false);
    }
  });

  it('rejects argument names that are not plain p_ parameters', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not reach Supabase'); }));
    const request = await rpcRequest('ads_list_campaigns', { p_account_id: ACCOUNT, 'select': '*' }, { Cookie: cookie, 'X-CSRF-Token': csrf });
    expect((await handleAdsRequest(request, new URL(request.url), makeEnv(), makeDeps()))?.status).toBe(400);
  });

  it('returns 429 when the category limiter refuses', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const request = await rpcRequest('ads_bootstrap', {}, { Cookie: cookie, 'X-CSRF-Token': csrf });
    const deps = makeDeps({ allowRateLimit: async () => false });
    expect((await handleAdsRequest(request, new URL(request.url), makeEnv(), deps))?.status).toBe(429);
  });

  it('refreshes an expiring Ads access token and rewrites the cookie', async () => {
    const { cookie } = await sessionCookieHeader(Math.floor(Date.now() / 1000) + 10);
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain('/auth/v1/token?grant_type=refresh_token');
      return new Response(JSON.stringify({ access_token: 'ads-access-2', refresh_token: 'ads-refresh-2', expires_in: 3600 }), { status: 200 });
    }));
    const request = new Request(`${ADS}/api/ads/session`, { headers: { Cookie: cookie } });
    const response = await handleAdsRequest(request, new URL(request.url), makeEnv(), makeDeps());
    const body = await response?.json() as { authenticated: boolean; csrf_token: string };
    expect(body.authenticated).toBe(true);
    const setCookie = response?.headers.get('Set-Cookie') || '';
    const value = setCookie.split(';')[0].split('=')[1];
    expect((await openSession(value, SECRET))?.at).toBe('ads-access-2');
  });

  it('logs out when the session was revoked upstream', async () => {
    const { cookie } = await sessionCookieHeader();
    const request = new Request(`${ADS}/api/ads/session`, { headers: { Cookie: cookie } });
    const response = await handleAdsRequest(request, new URL(request.url), makeEnv(), makeDeps({ getUserId: async () => null }));
    expect(await response?.json()).toEqual({ authenticated: false });
    expect(response?.headers.get('Set-Cookie')).toContain('Max-Age=0');
  });
});

describe('error redaction', () => {
  it('shows only messages the Ads migrations authored', () => {
    expect(mapRpcError(400, { code: '22023', message: 'ads: insufficient balance' })).toEqual({ status: 400, error: 'Insufficient balance' });
    expect(mapRpcError(400, { code: 'P0002', message: 'ads: not found' }).status).toBe(404);
    const leaked = mapRpcError(400, { code: '23514', message: 'new row violates check constraint "ad_campaigns_dates" on table ad_campaigns', details: 'Failing row contains (...)' });
    expect(leaked.error).not.toMatch(/constraint|ad_campaigns|row/);
    const internal = mapRpcError(500, { code: 'XX000', message: 'relation "x" does not exist at character 15' });
    expect(internal).toEqual({ status: 502, error: 'The request could not be completed. Try again.' });
  });
});

describe('SSO handoff', () => {
  it('start: requires a HIMMIH origin and a HIMMIH session, and returns a constant callback', async () => {
    const env = makeEnv();
    const challenge = await pkceChallenge('v'.repeat(64));
    const start = (headers: Record<string, string>) => new Request(`${SOCIAL}/api/ads/sso/start`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify({ challenge }),
    });
    let request = start({ Origin: 'https://evil.example', Authorization: 'Bearer social-token' });
    expect((await handleAdsRequest(request, new URL(request.url), env, makeDeps()))?.status).toBe(403);
    request = start({ Origin: SOCIAL });
    expect((await handleAdsRequest(request, new URL(request.url), env, makeDeps()))?.status).toBe(401);

    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe('https://db.test/rest/v1/rpc/ads_sso_issue');
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer social-token');
      const args = JSON.parse(String(init?.body));
      expect(args.p_challenge).toBe(challenge);
      expect(args.p_code_hash).toMatch(/^[0-9a-f]{64}$/);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }));
    request = start({ Origin: SOCIAL, Authorization: 'Bearer social-token' });
    const response = await handleAdsRequest(request, new URL(request.url), env, makeDeps());
    const body = await response?.json() as { callback_url: string; code: string };
    expect(body.callback_url).toBe('https://ads.immitrip.com/auth/callback');
    expect(body.code).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('exchange: mints a separate session into the host-only cookie', async () => {
    const env = makeEnv();
    const verifier = 'v'.repeat(64);
    const calls: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      calls.push(url);
      if (url.endsWith('/rpc/ads_sso_redeem')) {
        const args = JSON.parse(String(init?.body));
        expect(args.p_verifier_challenge).toBe(await pkceChallenge(verifier));
        return new Response(JSON.stringify({ user_id: USER, email: 'a@b.org' }), { status: 200 });
      }
      if (url.endsWith('/auth/v1/admin/generate_link')) {
        expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer service-key');
        return new Response(JSON.stringify({ id: USER, hashed_token: 'hash', verification_type: 'magiclink' }), { status: 200 });
      }
      if (url.endsWith('/auth/v1/verify')) {
        return new Response(JSON.stringify({ access_token: 'ads-access', refresh_token: 'ads-refresh', expires_in: 3600, user: { id: USER } }), { status: 200 });
      }
      throw new Error(`unexpected ${url}`);
    }));
    const request = new Request(`${ADS}/api/ads/sso/exchange`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ADS, 'CF-Connecting-IP': '203.0.113.9' },
      body: JSON.stringify({ code: 'c'.repeat(43), verifier }),
    });
    const deps = makeDeps();
    const response = await handleAdsRequest(request, new URL(request.url), env, deps);
    expect(response?.status).toBe(200);
    const setCookie = response?.headers.get('Set-Cookie') || '';
    expect(setCookie).toMatch(/^__Host-himmih_ads=[A-Za-z0-9_-]+; Path=\/; Max-Age=43200; HttpOnly; Secure; SameSite=Strict$/);
    expect(JSON.stringify(await response?.json())).not.toContain('ads-access');
    expect(deps.limits).toContain('ads-sso_exchange_ip:ip:203.0.113.9');
    expect(calls).toHaveLength(3);
  });

  it('exchange: retries verification once with the "email" type when "magiclink" is refused', async () => {
    const types: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith('/rpc/ads_sso_redeem')) return new Response(JSON.stringify({ user_id: USER, email: 'a@b.org' }), { status: 200 });
      if (url.endsWith('/auth/v1/admin/generate_link')) return new Response(JSON.stringify({ id: USER, hashed_token: 'hash', verification_type: 'magiclink' }), { status: 200 });
      const type = JSON.parse(String(init?.body)).type;
      types.push(type);
      return type === 'email'
        ? new Response(JSON.stringify({ access_token: 'ads-access', refresh_token: 'r', expires_in: 3600, user: { id: USER } }), { status: 200 })
        : new Response(JSON.stringify({ error: 'invalid type' }), { status: 400 });
    }));
    const request = new Request(`${ADS}/api/ads/sso/exchange`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: ADS }, body: JSON.stringify({ code: 'c'.repeat(43), verifier: 'v'.repeat(64) }),
    });
    const response = await handleAdsRequest(request, new URL(request.url), makeEnv(), makeDeps());
    expect(response?.status).toBe(200);
    expect(types).toEqual(['magiclink', 'email']);
  });

  it('exchange: refuses a redeemed/wrong code and a cross-origin exchange', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('null', { status: 200 })));
    const exchange = (origin: string) => new Request(`${ADS}/api/ads/sso/exchange`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ code: 'c'.repeat(43), verifier: 'v'.repeat(64) }),
    });
    let request = exchange(ADS);
    let response = await handleAdsRequest(request, new URL(request.url), makeEnv(), makeDeps());
    expect(response?.status).toBe(400);
    expect(response?.headers.get('Set-Cookie')).toBeNull();
    request = exchange('https://evil.example');
    response = await handleAdsRequest(request, new URL(request.url), makeEnv(), makeDeps());
    expect(response?.status).toBe(403);
  });
});

// ── Image fixtures ───────────────────────────────────────────────────────────────────────
function u32(n: number) { return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255]; }
function le32(n: number) { return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255]; }
function str(s: string) { return Array.from(s, (c) => c.charCodeAt(0)); }
function pngChunk(type: string, data: number[]) { return [...u32(data.length), ...str(type), ...data, 0, 0, 0, 0]; }
function png(width: number, height: number, extra: number[][] = []) {
  return new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...pngChunk('IHDR', [...u32(width), ...u32(height), 8, 2, 0, 0, 0]),
    ...extra.flat(),
    ...pngChunk('IDAT', [1, 2, 3]),
    ...pngChunk('IEND', []),
  ]);
}
function jpeg(width: number, height: number, trailing: number[] = []) {
  const seg = (marker: number, data: number[]) => [0xff, marker, ((data.length + 2) >> 8) & 255, (data.length + 2) & 255, ...data];
  return new Uint8Array([
    0xff, 0xd8,
    ...seg(0xe0, [...str('JFIF'), 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]),
    ...seg(0xe1, [...str('Exif'), 0, 0, ...str('GPS-SECRET-LOCATION')]),
    ...seg(0xfe, str('comment with camera serial')),
    ...seg(0xc0, [8, (height >> 8) & 255, height & 255, (width >> 8) & 255, width & 255, 1, 1, 0x11, 0]),
    ...seg(0xda, [1, 1, 0, 0, 0x3f, 0]),
    0x12, 0x34, 0x56,
    0xff, 0xd9,
    ...trailing,
  ]);
}
function webp(width: number, height: number, flags = 0x08, extraChunks: number[][] = []) {
  const vp8x = [...str('VP8X'), ...le32(10), flags, 0, 0, 0, (width - 1) & 255, ((width - 1) >> 8) & 255, 0, (height - 1) & 255, ((height - 1) >> 8) & 255, 0];
  const exif = [...str('EXIF'), ...le32(4), ...str('GPS!')];
  const vp8 = [...str('VP8 '), ...le32(10), 0, 0, 0, 0x9d, 0x01, 0x2a, width & 255, (width >> 8) & 63, height & 255, (height >> 8) & 63];
  const body = [...str('WEBP'), ...vp8x, ...exif, ...extraChunks.flat(), ...vp8];
  return new Uint8Array([...str('RIFF'), ...le32(body.length), ...body]);
}
const text = (bytes: Uint8Array) => new TextDecoder('latin1').decode(bytes);

describe('advertiser image inspection', () => {
  it('strips EXIF/GPS and comments from JPEG and discards trailing polyglot bytes', () => {
    const image = inspectAdImage(jpeg(1200, 628, str('<script>alert(1)</script>')));
    expect(image).toMatchObject({ type: 'image/jpeg', width: 1200, height: 628, extension: 'jpg' });
    expect(text(image.bytes)).not.toContain('GPS-SECRET');
    expect(text(image.bytes)).not.toContain('camera serial');
    expect(text(image.bytes)).not.toContain('<script>');
    expect(text(image.bytes)).toContain('JFIF');
    expect(Array.from(image.bytes.slice(-2))).toEqual([0xff, 0xd9]);
  });

  it('strips PNG text chunks and refuses animated PNG', () => {
    const image = inspectAdImage(png(1080, 1080, [pngChunk('tEXt', str('Author\0secret')), pngChunk('eXIf', str('gps'))]));
    expect(image).toMatchObject({ type: 'image/png', width: 1080, height: 1080 });
    expect(text(image.bytes)).not.toContain('secret');
    expect(text(image.bytes)).not.toContain('eXIf');
    expect(() => inspectAdImage(png(1080, 1080, [pngChunk('acTL', [0, 0, 0, 2, 0, 0, 0, 0])]))).toThrow(AdImageError);
  });

  it('strips WebP EXIF, clears the VP8X flag and fixes the RIFF size', () => {
    const image = inspectAdImage(webp(1080, 1350));
    expect(image).toMatchObject({ type: 'image/webp', width: 1080, height: 1350 });
    expect(text(image.bytes)).not.toContain('GPS!');
    expect(image.bytes[20] & 0x08).toBe(0);
    const riff = image.bytes[4] | (image.bytes[5] << 8) | (image.bytes[6] << 16) | (image.bytes[7] << 24);
    expect(riff + 8).toBe(image.bytes.length);
    expect(() => inspectAdImage(webp(1080, 1080, 0x02))).toThrow(/Animated/);
  });

  it('trusts magic bytes, not names or declared types, and refuses script-capable formats', () => {
    for (const payload of [
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
      '<!doctype html><script>alert(1)</script>',
      'GIF89a....',
      '%PDF-1.7',
    ]) {
      expect(() => inspectAdImage(new TextEncoder().encode(payload))).toThrow(/JPEG, PNG or WebP/);
    }
  });

  it('enforces size, dimension and aspect bounds', () => {
    expect(() => inspectAdImage(png(100, 100))).toThrow(/at least/);
    expect(() => inspectAdImage(png(9000, 9000))).toThrow(/too large/);
    expect(() => inspectAdImage(png(3000, 500))).toThrow(/aspect/);
    expect(() => inspectAdImage(new Uint8Array(6 * 1024 * 1024))).toThrow(/5 MB/);
    expect(() => inspectAdImage(png(1080, 1920))).not.toThrow();
  });
});

describe('creative upload route', () => {
  async function upload(file: Uint8Array, env = makeEnv(), fetchImpl?: (url: string) => Response) {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (fetchImpl ? fetchImpl(String(input)) : new Response(JSON.stringify({ id: 'asset-1' }), { status: 200 }))));
    const form = new FormData();
    form.set('account_id', ACCOUNT);
    form.set('file', new File([file], 'photo.png', { type: 'image/png' }));
    const request = new Request(`${ADS}/api/ads/creatives/upload`, { method: 'POST', headers: { Origin: ADS, Cookie: cookie, 'X-CSRF-Token': csrf }, body: form });
    return { env, response: await handleAdsRequest(request, new URL(request.url), env, makeDeps()) };
  }

  it('stores the stripped bytes under the account prefix and registers them', async () => {
    const { env, response } = await upload(png(1080, 1080, [pngChunk('tEXt', str('gps-here'))]));
    expect(response?.status).toBe(200);
    expect(env.puts[0]).toMatch(new RegExp(`^ads/${ACCOUNT}/[0-9a-f-]{36}\\.png$`));
    expect(text(env.stored.get(env.puts[0])!)).not.toContain('gps-here');
  });

  it('rejects an HTML file declared as PNG before anything is stored', async () => {
    const { env, response } = await upload(new TextEncoder().encode('<html><script>alert(1)</script></html>'));
    expect(response?.status).toBe(415);
    expect(env.puts).toHaveLength(0);
  });

  it('removes the object again when the database refuses the registration', async () => {
    const { env, response } = await upload(png(1080, 1080), makeEnv(), () => new Response(JSON.stringify({ code: 'P0002', message: 'ads: not found' }), { status: 400 }));
    expect(response?.status).toBe(404);
    expect(env.deletes).toEqual(env.puts);
  });
});

// ── Card deposits and bank-transfer deposits through the gateway (HandyPay) ────────────────

describe('card deposit routes', () => {
  interface Ask { key: string; kind: string; windowSeconds: number; max: number }
  const BEGIN = { checkout_id: CHECKOUT, purpose: 'ad_deposit', amount_minor: 5000, currency: 'usd', livemode: false, name_key: 'ads_balance', snapshot: {}, reused: false, checkout_url: null };
  let pay: PaymentsHarness;
  let asks: Ask[];

  async function ready(options: PaymentsHarnessOptions = {}, depsOverrides: Partial<AdsDeps> = {}) {
    pay = paymentsHarness(options);
    pay.stubGlobalFetch();
    asks = [];
    const session = newSession(pay.member.userId, pay.member.token, 'ads-refresh', Math.floor(Date.now() / 1000) + 3600);
    const env = makeEnv({ ...pay.env });
    const deps = makeDeps({
      getUserId: async (token) => (token === pay.member.token ? pay.member.userId : null),
      allowRateLimit: async (key, kind, windowSeconds, max) => { asks.push({ key, kind, windowSeconds, max }); return true; },
      payments: pay.deps,
      ...depsOverrides,
    });
    return { env, deps, cookie: `${ADS_SESSION_COOKIE}=${await sealSession(session, SECRET)}`, csrf: await csrfTokenFor(session, SECRET) };
  }

  const post = (path: string, body: unknown, headers: Record<string, string>) => new Request(`${ADS}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ADS, 'Sec-Fetch-Site': 'same-origin', 'CF-Connecting-IP': '203.0.113.7', ...headers },
    body: JSON.stringify(body),
  });
  const run = (request: Request, env: AdsEnv, deps: AdsDeps) => handleAdsRequest(request, new URL(request.url), env, deps);
  const scriptDeposit = (begin: RpcScript = rpcOk(BEGIN)) => {
    pay.rpc.script('payment_begin_checkout', begin);
    pay.rpc.script('payment_attach_session', rpcOk({ ok: true, status: 'open' }));
    pay.rpc.script('payment_fail_checkout', rpcOk({ ok: true, status: 'failed' }));
    pay.rpc.script('payment_record_provider_failure', rpcOk({ ok: true, status: 'ok', degraded_until: null }));
  };

  afterEach(() => pay.verify());

  it('deposit: the advertiser\'s session starts a checkout as themselves and gets the hosted URL in { data }', async () => {
    const { env, deps, cookie, csrf } = await ready();
    scriptDeposit();
    const response = await run(post('/api/ads/billing/deposit', { account_id: ACCOUNT, amount_cents: 5000 }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(response?.status).toBe(200);
    const body = await response?.json() as { data: { url: string; checkout_id: string; reused: boolean } };
    expect(body.data.checkout_id).toBe(CHECKOUT);
    expect(body.data.url.startsWith('https://')).toBe(true);
    expect(body.data.reused).toBe(false);
    expect(response?.headers.get('Cache-Control')).toBe('no-store');
    expect(response?.headers.get('Access-Control-Allow-Origin')).toBeNull();

    const begin = pay.rpc.callsOf('payment_begin_checkout')[0];
    expect(begin.credential).toBe('member');
    expect(begin.userId).toBe(pay.member.userId);
    expect(begin.args).toEqual({ p_purpose: 'ad_deposit', p_ad_account_id: ACCOUNT, p_amount_minor: 5000, p_livemode: false });
    expect(pay.handypay.requests[0].body).toMatchObject({
      success_url: `https://ads.immitrip.com/billing?payment=return&checkout=${CHECKOUT}`,
      cancel_url: `https://ads.immitrip.com/billing?payment=cancelled&checkout=${CHECKOUT}`,
    });
  });

  it('deposit: spends the per-advertiser and the per-address budgets before anything else', async () => {
    const { env, deps, cookie, csrf } = await ready();
    scriptDeposit();
    await run(post('/api/ads/billing/deposit', { account_id: ACCOUNT, amount_cents: 5000 }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(asks).toEqual([
      { key: pay.member.userId, kind: 'ads-deposit', windowSeconds: 3600, max: 10 },
      { key: '203.0.113.7', kind: 'ads-deposit-ip', windowSeconds: 3600, max: 20 },
    ]);
  });

  it.each([['ads-deposit'], ['ads-deposit-ip']])('deposit: %s over budget is 429 and nothing is called', async (exhausted) => {
    const { env, deps, cookie, csrf } = await ready();
    const limited = { ...deps, allowRateLimit: async (_key: string, kind: string) => kind !== exhausted };
    const response = await run(post('/api/ads/billing/deposit', { account_id: ACCOUNT, amount_cents: 5000 }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, limited);
    expect(response?.status).toBe(429);
    expect(pay.outbound).toHaveLength(0);
  });

  it('deposit: no session, no CSRF token, a foreign origin or a form post never reach the payments module', async () => {
    const { env, deps, cookie, csrf } = await ready();
    const body = { account_id: ACCOUNT, amount_cents: 5000 };
    expect((await run(post('/api/ads/billing/deposit', body, {}), env, deps))?.status).toBe(401);
    expect((await run(post('/api/ads/billing/deposit', body, { Cookie: cookie }), env, deps))?.status).toBe(403);
    expect((await run(post('/api/ads/billing/deposit', body, { Cookie: cookie, 'X-CSRF-Token': 'forged' }), env, deps))?.status).toBe(403);
    expect((await run(post('/api/ads/billing/deposit', body, { Cookie: cookie, 'X-CSRF-Token': csrf, Origin: SOCIAL }), env, deps))?.status).toBe(403);
    expect((await run(post('/api/ads/billing/deposit', body, { Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'text/plain' }), env, deps))?.status).toBe(415);
    expect(pay.outbound).toHaveLength(0);
  });

  it.each([
    ['an account that is not a uuid', { account_id: 'x', amount_cents: 5000 }],
    ['no account', { amount_cents: 5000 }],
    ['an amount in a string', { account_id: ACCOUNT, amount_cents: '5000' }],
    ['a fractional amount', { account_id: ACCOUNT, amount_cents: 50.5 }],
    ['an array', [ACCOUNT, 5000]],
    ['null', null],
  ])('deposit: %s is a 400 before any call', async (_name, body) => {
    const { env, deps, cookie, csrf } = await ready();
    const response = await run(post('/api/ads/billing/deposit', body, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(response?.status).toBe(400);
    expect(pay.outbound).toHaveLength(0);
  });

  it('deposit: a session the identity provider no longer vouches for cannot spend, whatever the cached lookup says', async () => {
    const { env, deps, cookie, csrf } = await ready();
    const revoked = { ...deps, payments: { ...pay.deps, getUserIdFresh: async () => null } };
    const response = await run(post('/api/ads/billing/deposit', { account_id: ACCOUNT, amount_cents: 5000 }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, revoked);
    expect(response?.status).toBe(401);
    expect(pay.outbound).toHaveLength(0);
  });

  it('deposit: without the HandyPay secrets it is the existing "not configured" sentence, with the code, and no database call', async () => {
    const { env, deps, cookie, csrf } = await ready({ apiKey: null });
    const response = await run(post('/api/ads/billing/deposit', { account_id: ACCOUNT, amount_cents: 5000 }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(response?.status).toBe(503);
    expect(await response?.json()).toEqual({ error: 'Card payments are not configured yet.', code: 'card_unavailable' });
    expect(pay.outbound).toHaveLength(0);
  });

  it('deposit: the database refusing the card (EUR account, switch off) is 409 with the new Ads sentence, never a 5xx', async () => {
    const { env, deps, cookie, csrf } = await ready();
    scriptDeposit(rpcRaise('PT400', 'card_unavailable'));
    const response = await run(post('/api/ads/billing/deposit', { account_id: ACCOUNT, amount_cents: 5000 }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(response?.status).toBe(409);
    expect(await response?.json()).toEqual({ error: 'Card payment is not available for this account.', code: 'card_unavailable' });
    expect(pay.handypay.requests).toHaveLength(0);
  });

  it('deposit: too many attempts carries Retry-After and the retry_after field', async () => {
    const { env, deps, cookie, csrf } = await ready();
    scriptDeposit(rpcRaise('PT400', 'too_many_attempts'));
    const response = await run(post('/api/ads/billing/deposit', { account_id: ACCOUNT, amount_cents: 5000 }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(response?.status).toBe(429);
    expect(response?.headers.get('Retry-After')).toBe('3600');
    expect(await response?.json()).toEqual({ error: 'Too many requests. Please wait a moment and try again.', code: 'rate_limited', retry_after: 3600 });
  });

  it('methods: a GET with the session cookie and no CSRF token, wrapped in { data }', async () => {
    const { env, deps, cookie } = await ready({ apiKey: TEST_LIVE_API_KEY });
    pay.rpc.script('payment_card_catalog', rpcOk({
      open: true,
      is_admin: false,
      items: [{ item_id: ACCOUNT, open: true, amount_minor: null, currency: 'usd', reason: null }],
      ads: { min_cents: 2000, max_cents: 1_000_000, manual_open: true },
    }));
    const request = new Request(`${ADS}/api/ads/billing/methods?account_id=${ACCOUNT}`, { headers: { Cookie: cookie } });
    const response = await run(request, env, deps);
    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({ data: { account_id: ACCOUNT, card: { open: true, currency: 'usd' }, manual: { open: true }, min_cents: 2000, max_cents: 1_000_000 } });
    expect(asks).toEqual([{ key: pay.member.userId, kind: 'ads-read', windowSeconds: 60, max: 300 }]);
    expect(pay.rpc.callsOf('payment_card_catalog')[0].credential).toBe('member');
  });

  it('methods: no session is 401, a bad or missing account is 400, a POST is not a route', async () => {
    const { env, deps, cookie, csrf } = await ready();
    const get = (query: string, headers: Record<string, string> = {}) => run(new Request(`${ADS}/api/ads/billing/methods${query}`, { headers }), env, deps);
    expect((await get(`?account_id=${ACCOUNT}`))?.status).toBe(401);
    expect((await get('?account_id=nope', { Cookie: cookie }))?.status).toBe(400);
    expect((await get('', { Cookie: cookie }))?.status).toBe(400);
    expect((await run(post('/api/ads/billing/methods', {}, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps))?.status).toBe(404);
    expect(pay.outbound).toHaveLength(0);
  });

  it('methods: an unreadable answer is a non-200, which the page reads as both ways closed', async () => {
    const { env, deps, cookie } = await ready({ apiKey: TEST_LIVE_API_KEY });
    pay.rpc.script('payment_card_catalog', rpcOk('garbage'));
    const response = await run(new Request(`${ADS}/api/ads/billing/methods?account_id=${ACCOUNT}`, { headers: { Cookie: cookie } }), env, deps);
    expect(response?.status).toBe(503);
  });

  const mine = (purpose: string) => ({ id: CHECKOUT, purpose, status: 'completed', amount_minor: 5000, currency: 'usd', completed_at: '2026-11-01T12:00:00Z', failure_code: null, superseded_request: false });

  it('confirm: the advertiser asks about their own deposit, with the confirm budget (30 per 10 minutes)', async () => {
    const { env, deps, cookie, csrf } = await ready();
    pay.rpc.script('payment_my_checkout', rpcOk(mine('ad_deposit')));
    const response = await run(post('/api/ads/billing/confirm', { checkout_id: CHECKOUT }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps);
    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({ data: { checkout: expect.objectContaining({ id: CHECKOUT, purpose: 'ad_deposit', state: 'completed' }), settled: true } });
    expect(asks).toEqual([{ key: pay.member.userId, kind: 'ads-confirm', windowSeconds: 600, max: 30 }]);
    expect(pay.rpc.callsOf('payment_my_checkout')[0].credential).toBe('member');
  });

  it('confirm: another purpose is 404, a bad id is 400, no CSRF token is 403, an exhausted budget is 429', async () => {
    const { env, deps, cookie, csrf } = await ready();
    pay.rpc.script('payment_my_checkout', rpcOk(mine('credit_pack')));
    expect((await run(post('/api/ads/billing/confirm', { checkout_id: CHECKOUT }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps))?.status).toBe(404);
    expect((await run(post('/api/ads/billing/confirm', { checkout_id: 'x' }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, deps))?.status).toBe(400);
    expect((await run(post('/api/ads/billing/confirm', { checkout_id: CHECKOUT }, { Cookie: cookie }), env, deps))?.status).toBe(403);
    const calls = pay.rpc.calls.length;
    const limited = { ...deps, allowRateLimit: async () => false };
    expect((await run(post('/api/ads/billing/confirm', { checkout_id: CHECKOUT }, { Cookie: cookie, 'X-CSRF-Token': csrf }), env, limited))?.status).toBe(429);
    expect(pay.rpc.calls).toHaveLength(calls);
  });

  it('the webhook is not an Ads route: 404 on the Ads host, and there is no Stripe route left', async () => {
    const { env, deps } = await ready();
    for (const path of ['/api/credits/webhook', '/api/ads/billing/webhook', '/api/ads/billing/stripe']) {
      const response = await run(post(path, {}, {}), env, deps);
      expect(response?.status, path).toBe(404);
    }
  });
});

describe('Ads gateway allowlists after HandyPay', () => {
  it('reaches the six bank-transfer RPCs with their rate classes', () => {
    expect(Object.fromEntries(Object.entries(ADS_RPC_ALLOWLIST).filter(([name]) => name.includes('manual_deposit')))).toEqual({
      ads_request_manual_deposit: 'submit',
      ads_cancel_manual_deposit: 'write',
      ads_list_manual_deposits: 'read',
      ads_admin_list_manual_deposits: 'admin',
      ads_admin_confirm_manual_deposit: 'admin_money',
      ads_admin_reject_manual_deposit: 'admin_money',
    });
  });

  it('never reaches a card function: not as an RPC and not as a service call', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not reach Supabase'); }));
    const names = ['ads_attach_payment_session', 'ads_complete_deposit', 'ads_expire_deposit', 'ads_fail_deposit', 'ads_record_payment_reversal', 'ads_hold_account', 'ads_begin_deposit', 'payment_begin_checkout'];
    for (const name of names) {
      const request = await rpcRequest(name, {}, { Cookie: cookie, 'X-CSRF-Token': csrf });
      expect((await handleAdsRequest(request, new URL(request.url), makeEnv(), makeDeps()))?.status, name).toBe(404);
      await expect(adsServiceRpc(makeEnv(), name, {}), name).rejects.toThrow('ads service rpc not allowed');
    }
  });

  it.each([
    ['ads_request_manual_deposit', 'ads-submit', 30, 3600],
    ['ads_cancel_manual_deposit', 'ads-write', 60, 60],
    ['ads_list_manual_deposits', 'ads-read', 300, 60],
    ['ads_admin_list_manual_deposits', 'ads-admin', 300, 60],
    ['ads_admin_confirm_manual_deposit', 'ads-admin_money', 30, 3600],
    ['ads_admin_reject_manual_deposit', 'ads-admin_money', 30, 3600],
  ])('%s goes through the gateway as the advertiser, on the %s budget', async (name, kind, max, windowSeconds) => {
    const { cookie, csrf } = await sessionCookieHeader();
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(`https://db.test/rest/v1/rpc/${name}`);
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer ads-access');
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    const asked: Array<[string, number, number]> = [];
    const deps = makeDeps({ allowRateLimit: async (_key, k, w, m) => { asked.push([k, m, w]); return true; } });
    const request = await rpcRequest(name, { p_deposit_id: ACCOUNT }, { Cookie: cookie, 'X-CSRF-Token': csrf });
    expect((await handleAdsRequest(request, new URL(request.url), makeEnv(), deps))?.status).toBe(200);
    expect(asked).toEqual([[kind, max, windowSeconds]]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

// ── Media profile and video creatives (AGENTS.md "Media Uploads") ─────────────────────────

/** A fake bucket that also answers ranged reads, as probeMp4 needs. */
function mediaEnv(overrides: Partial<AdsEnv> = {}) {
  const env = makeEnv(overrides);
  (env.MEDIA as unknown as { get: unknown }).get = async (key: string, options?: { range?: { offset: number; length: number } }) => {
    const bytes = env.stored.get(key);
    if (!bytes) return null;
    const offset = options?.range?.offset ?? 0;
    const length = options?.range?.length ?? bytes.byteLength - offset;
    const slice = bytes.slice(offset, offset + length);
    return { arrayBuffer: async () => slice.buffer.slice(slice.byteOffset, slice.byteOffset + slice.byteLength) };
  };
  return env;
}

function mp4Box(type: string, ...payloads: Uint8Array[]): Uint8Array {
  const body = payloads.reduce((total, part) => total + part.byteLength, 0);
  const out = new Uint8Array(8 + body);
  new DataView(out.buffer).setUint32(0, 8 + body);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  let offset = 8;
  for (const part of payloads) { out.set(part, offset); offset += part.byteLength; }
  return out;
}
function mp4U32(value: number): Uint8Array { const out = new Uint8Array(4); new DataView(out.buffer).setUint32(0, value); return out; }
function mp4Concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.byteLength; }
  return out;
}
function mp4Track(width: number, height: number, codec = 'avc1'): Uint8Array {
  const matrix = new Uint8Array(36);
  new DataView(matrix.buffer).setInt32(0, 65536);
  new DataView(matrix.buffer).setInt32(32, 0x40000000);
  const tkhd = mp4Box('tkhd', mp4Concat(mp4U32(0), mp4U32(0), mp4U32(0), mp4U32(1), mp4U32(0), mp4U32(0)), new Uint8Array(16), matrix,
    mp4U32(width * 65536), mp4U32(height * 65536));
  const stbl = mp4Box('stbl', mp4Box('stsd', mp4U32(0), mp4U32(1), mp4Box(codec, new Uint8Array(70))), mp4Box('stsz', mp4U32(0), mp4U32(0), mp4U32(300)));
  const mdia = mp4Box('mdia', mp4Box('mdhd', mp4Concat(mp4U32(0), mp4U32(0), mp4U32(0), mp4U32(600), mp4U32(6000), mp4U32(0))), mp4Box('minf', stbl));
  return mp4Box('trak', tkhd, mdia);
}
/** ftyp + moov (mvhd, a video track, a `udta` carrying a location) + mdat. */
function mp4(options: { seconds?: number; width?: number; height?: number; codec?: string; moovAtEnd?: boolean; fragmented?: boolean } = {}) {
  const { seconds = 15, width = 720, height = 1280, codec = 'avc1', moovAtEnd = false, fragmented = false } = options;
  const ftyp = mp4Box('ftyp', new TextEncoder().encode('isom'), mp4U32(512), new TextEncoder().encode('isomavc1'));
  const mvhd = mp4Box('mvhd', mp4Concat(mp4U32(0), mp4U32(0), mp4U32(0), mp4U32(600), mp4U32(seconds * 600), new Uint8Array(80)));
  const udta = mp4Box('udta', mp4Box('©xyz', new TextEncoder().encode('+38.7223-009.1393/')));
  const mvex = fragmented ? [mp4Box('mvex', mp4Box('trex', mp4U32(0), mp4U32(1), mp4U32(1), mp4U32(512), mp4U32(0), mp4U32(0)))] : [];
  const moov = mp4Box('moov', mvhd, mp4Track(width, height, codec), ...mvex, udta);
  const mdat = mp4Box('mdat', new Uint8Array(4096));
  return moovAtEnd ? mp4Concat(ftyp, mdat, moov) : mp4Concat(ftyp, moov, mdat);
}

describe('creative image upload follows the platform image profile', () => {
  async function uploadImage(file: Uint8Array, env: ReturnType<typeof makeEnv>) {
    const { cookie, csrf } = await sessionCookieHeader();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ id: 'asset-1' }), { status: 200 })));
    const form = new FormData();
    form.set('account_id', ACCOUNT);
    form.set('file', new File([file], 'photo.png', { type: 'image/png' }));
    const request = new Request(`${ADS}/api/ads/creatives/upload`, { method: 'POST', headers: { Origin: ADS, Cookie: cookie, 'X-CSRF-Token': csrf }, body: form });
    return handleAdsRequest(request, new URL(request.url), env, makeDeps());
  }

  it('re-encodes an out-of-profile image on the server and stores THAT, never the original', async () => {
    const normalized = png(1600, 1600);
    const images = { input: () => ({ transform: () => ({ output: async () => ({ response: () => new Response(normalized) }) }) }) };
    const env = makeEnv({ IMAGES: images as unknown as AdsEnv['IMAGES'] });
    const response = await uploadImage(png(3000, 3000), env);
    expect(response?.status).toBe(200);
    expect(env.stored.get(env.puts[0])!.byteLength).toBe(inspectAdImage(normalized).bytes.byteLength);
  });

  it('refuses an out-of-profile image it cannot re-encode — nothing is stored', async () => {
    const env = makeEnv();
    const response = await uploadImage(png(3000, 3000), env);
    expect(response?.status).toBe(415);
    expect(env.puts).toHaveLength(0);
  });
});

describe('creative video upload route', () => {
  const POSTER = '33333333-3333-4333-8333-333333333333';
  async function uploadVideo(file: Uint8Array, env = mediaEnv(), options: { poster?: string | null; db?: (url: string, body: unknown) => Response } = {}) {
    const { cookie, csrf } = await sessionCookieHeader();
    const calls: Array<{ url: string; body: any }> = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url: String(input), body });
      return options.db ? options.db(String(input), body) : new Response(JSON.stringify({ id: 'video-1' }), { status: 200 });
    }));
    // The MP4 is the body; the account and the poster are in the query (see the route).
    const query = new URLSearchParams({ account_id: ACCOUNT });
    if (options.poster !== null) query.set('poster_asset_id', options.poster ?? POSTER);
    const request = new Request(`${ADS}/api/ads/creatives/upload-video?${query}`, {
      method: 'POST',
      headers: { Origin: ADS, Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'video/mp4' },
      body: file,
    });
    return { env, calls, response: await handleAdsRequest(request, new URL(request.url), env, makeDeps()) };
  }

  it('refuses a video larger than the ceiling before reading it all', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const query = new URLSearchParams({ account_id: ACCOUNT, poster_asset_id: POSTER });
    const request = new Request(`${ADS}/api/ads/creatives/upload-video?${query}`, {
      method: 'POST',
      headers: { Origin: ADS, Cookie: cookie, 'X-CSRF-Token': csrf, 'Content-Type': 'video/mp4' },
      body: mp4(),
    });
    const env = mediaEnv();
    const deps = { ...makeDeps(), readBoundedBody: async () => { throw new RangeError('Request body too large.'); } };
    const response = await handleAdsRequest(request, new URL(request.url), env, deps);
    expect(response?.status).toBe(413);
    expect(env.puts).toHaveLength(0);
  });

  it('refuses an account or poster that is not an id', async () => {
    for (const poster of ['not-an-id', '']) {
      const { env, response } = await uploadVideo(mp4(), mediaEnv(), { poster });
      expect(response?.status, poster).toBe(400);
      expect(env.puts).toHaveLength(0);
    }
  });

  it('stores a delivery-profile video without the uploader location and registers its duration and poster', async () => {
    const { env, calls, response } = await uploadVideo(mp4());
    expect(response?.status).toBe(200);
    expect(env.puts[0]).toMatch(new RegExp(`^ads/${ACCOUNT}/[0-9a-f-]{36}\\.mp4$`));
    expect(text(env.stored.get(env.puts[0])!)).not.toContain('udta');
    expect(text(env.stored.get(env.puts[0])!)).toContain('free');
    const register = calls.find((call) => call.url.includes('/rpc/ads_register_video_asset'));
    expect(register?.body).toMatchObject({ p_account_id: ACCOUNT, p_width: 720, p_height: 1280, p_duration_ms: 15000, p_poster_asset_id: POSTER });
    expect(await response!.json()).toMatchObject({ data: { duration_ms: 15000 } });
  });

  it('refuses a file that is not an MP4 before anything is stored', async () => {
    const { env, response } = await uploadVideo(new TextEncoder().encode('<html><script>alert(1)</script></html>'));
    expect(response?.status).toBe(415);
    expect(env.puts).toHaveLength(0);
  });

  it('refuses a video without a thumbnail', async () => {
    const { env, response } = await uploadVideo(mp4(), mediaEnv(), { poster: null });
    expect(response?.status).toBe(400);
    expect(await response!.json()).toMatchObject({ error: 'A thumbnail is required for every video ad.' });
    expect(env.puts).toHaveLength(0);
  });

  it('returns the thumbnail asset id with a successful video upload', async () => {
    const { response } = await uploadVideo(mp4());
    expect(response?.status).toBe(200);
    expect(await response!.json()).toMatchObject({
      data: { duration_ms: 15000, poster_asset_id: POSTER },
    });
  });

  const refused: Array<[string, Uint8Array]> = [
    ['a fragmented file', mp4({ fragmented: true })],
    ['an index at the end (no fast start)', mp4({ moovAtEnd: true })],
    ['a codec phones cannot all play (HEVC)', mp4({ codec: 'hvc1' })],
    ['more than 720p', mp4({ width: 1080, height: 1920 })],
    ['longer than the ads limit', mp4({ seconds: 181 })],
    ['a shape outside 9:16..16:9', mp4({ width: 720, height: 240 })],
  ];
  for (const [label, file] of refused) {
    it(`deletes ${label} instead of keeping it`, async () => {
      const { env, calls, response } = await uploadVideo(file);
      expect(response?.status).toBe(415);
      expect(env.deletes).toEqual(env.puts);
      expect(calls.some((call) => call.url.includes('ads_register_video_asset'))).toBe(false);
    });
  }

  it('removes the object again when the database refuses the registration', async () => {
    const { env, response } = await uploadVideo(mp4(), mediaEnv(), {
      db: () => new Response(JSON.stringify({ code: '22023', message: 'ads: the poster must be an image uploaded to this account' }), { status: 400 }),
    });
    expect(response?.status).toBe(400);
    expect(env.deletes).toEqual(env.puts);
  });
});
