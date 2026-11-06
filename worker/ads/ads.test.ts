import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../index';
import { ADS_RPC_ALLOWLIST, handleAdsRequest, handleAdsStripeEvent, mapRpcError, type AdsDeps, type AdsEnv } from './api';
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

const SECRET = 'ads-test-signing-secret-0123456789';
const USER = '11111111-1111-4111-8111-111111111111';
const ACCOUNT = '22222222-2222-4222-8222-222222222222';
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
    STRIPE_SECRET_KEY: 'sk_test_x',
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

  it('routes the bank-transfer deposit through the card deposit budget, and its confirmation through the staff money budget', async () => {
    const { cookie, csrf } = await sessionCookieHeader();
    const called: string[] = [];
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      called.push(String(input).split('/rpc/')[1]);
      expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer ads-access');
      return new Response(JSON.stringify({ id: 'x', reference: 'HA-1A2B3C4D', status: 'PENDING' }), { status: 200 });
    }));
    const deps = makeDeps();
    for (const [name, args] of [
      ['ads_request_transfer_deposit', { p_account_id: ACCOUNT, p_amount_cents: 5000 }],
      ['ads_cancel_transfer_deposit', { p_account_id: ACCOUNT, p_deposit_id: ACCOUNT }],
      ['ads_admin_transfer_deposits', { p_status: 'PENDING', p_query: 'HA-1A2B' }],
      ['ads_admin_review_transfer_deposit', { p_deposit_id: ACCOUNT, p_confirm: true, p_note: null }],
    ] as const) {
      const request = await rpcRequest(name, args, { Cookie: cookie, 'X-CSRF-Token': csrf });
      expect((await handleAdsRequest(request, new URL(request.url), makeEnv(), deps))?.status, name).toBe(200);
    }
    expect(called).toEqual(['ads_request_transfer_deposit', 'ads_cancel_transfer_deposit', 'ads_admin_transfer_deposits', 'ads_admin_review_transfer_deposit']);
    expect(deps.limits).toEqual([`ads-deposit:${USER}`, `ads-write:${USER}`, `ads-admin:${USER}`, `ads-admin_money:${USER}`]);

    // The card's own limiter refuses a transfer request too: one budget for adding funds.
    const refused = await rpcRequest('ads_request_transfer_deposit', { p_account_id: ACCOUNT, p_amount_cents: 5000 }, { Cookie: cookie, 'X-CSRF-Token': csrf });
    const limited = makeDeps({ allowRateLimit: async (_key, kind) => kind !== 'ads-deposit' });
    expect((await handleAdsRequest(refused, new URL(refused.url), makeEnv(), limited))?.status).toBe(429);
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
    expect(mapRpcError(400, { code: '42501', message: 'ads: bank transfer deposits are not available' }))
      .toEqual({ status: 403, error: 'Bank transfer deposits are not available' });
    expect(mapRpcError(400, { code: '54000', message: 'ads: too many transfer requests today; try again tomorrow' }).status).toBe(429);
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

describe('Stripe deposit events', () => {
  const completed = (metadata: Record<string, string>, extra: Record<string, unknown> = {}) => ({
    type: 'checkout.session.completed',
    data: { object: { object: 'checkout.session', id: 'cs_test_abc123456', payment_status: 'paid', amount_total: 5000, currency: 'eur', payment_intent: 'pi_1', metadata, ...extra } },
  });

  it('credits an Ads deposit from the amount Stripe collected', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toContain('/rpc/ads_complete_deposit');
      expect(JSON.parse(String(init?.body))).toMatchObject({ p_amount_cents: 5000, p_currency: 'eur', p_session_id: 'cs_test_abc123456' });
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    expect(await handleAdsStripeEvent(completed({ purpose: 'ad_deposit', ad_payment_id: ACCOUNT }), makeEnv())).toBe('handled');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('leaves credit-pack purchases to the existing flow', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new Error('must not be called'); }));
    expect(await handleAdsStripeEvent(completed({ package_id: 'x', user_id: USER }), makeEnv())).toBe('not_ads');
  });

  it('does nothing for an unpaid session and asks Stripe to retry on a database failure', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    expect(await handleAdsStripeEvent(completed({ purpose: 'ad_deposit', ad_payment_id: ACCOUNT }, { payment_status: 'unpaid' }), makeEnv())).toBe('handled');
    expect(await handleAdsStripeEvent(completed({ purpose: 'ad_deposit', ad_payment_id: ACCOUNT }), makeEnv())).toBe('retry');
  });

  it('matches refunds by PaymentIntent and falls through for non-Ads charges', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ ok: false, reason: 'unknown_payment' }), { status: 200 })));
    const refund = { type: 'charge.refunded', data: { object: { id: 'ch_1', payment_intent: 'pi_9', amount_refunded: 2000 } } };
    expect(await handleAdsStripeEvent(refund, makeEnv())).toBe('not_ads');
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

  it('refuses a video without a poster', async () => {
    const { env, response } = await uploadVideo(mp4(), mediaEnv(), { poster: null });
    expect(response?.status).toBe(400);
    expect(env.puts).toHaveLength(0);
  });

  const refused: Array<[string, Uint8Array]> = [
    ['a fragmented file', mp4({ fragmented: true })],
    ['an index at the end (no fast start)', mp4({ moovAtEnd: true })],
    ['a codec phones cannot all play (HEVC)', mp4({ codec: 'hvc1' })],
    ['more than 720p', mp4({ width: 1080, height: 1920 })],
    ['longer than the ads limit', mp4({ seconds: 45 })],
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
