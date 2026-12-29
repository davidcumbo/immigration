import { beforeAll, describe, expect, it } from 'vitest';
import { handleConsoleRequest, PUBLIC_ORIGIN, type ConsoleDeps, type ConsoleEnv } from './index';
import { createTestAccess, TEST_AUD, TEST_TEAM_DOMAIN, type TestAccess } from './accessTestKit';
import { CONSOLE_LINK_HEADER, CONSOLE_SIGNIN_PATH, verifyConsoleLink } from './link';
import { bytesToBase64Url } from '../sso/core';

const HOST = 'k3x9-test.immitrip.com';
const ORIGIN = `https://${HOST}`;
const SECRET = 'console-link-secret-0123456789abcdef-0123456789';
const NOW = 1_800_000_000;

let access: TestAccess;
beforeAll(async () => {
  access = await createTestAccess();
});

interface Captured {
  api: Request[];
  realtime: Request[];
  backup: Request[];
  assets: Request[];
}

function setup(overrides: Partial<ConsoleEnv> = {}) {
  const captured: Captured = { api: [], realtime: [], backup: [], assets: [] };
  const files: Record<string, { body: string; type: string }> = {
    '/console': { body: '<!doctype html><title>console</title>', type: 'text/html' },
    '/assets/app-abc123.js': { body: 'console.log(1)', type: 'text/javascript' },
  };
  const env: ConsoleEnv = {
    ASSETS: {
      fetch: async (input: RequestInfo | URL) => {
        const request = new Request(input as RequestInfo);
        captured.assets.push(request);
        const file = files[new URL(request.url).pathname];
        return file ? new Response(file.body, { headers: { 'Content-Type': file.type, ETag: '"e1"' } }) : new Response('missing', { status: 404 });
      },
    } as unknown as Fetcher,
    API: { fetch: async (request: Request) => { captured.api.push(request); return Response.json({ ok: true }); } } as unknown as Fetcher,
    REALTIME: { fetch: async (request: Request) => { captured.realtime.push(request); return new Response(null, { status: 200 }); } } as unknown as Fetcher,
    BACKUP: { fetch: async (request: Request) => { captured.backup.push(request); return Response.json({ ok: true, service: 'backup' }); } } as unknown as Fetcher,
    SUPABASE_URL: 'https://himmih.supabase.co',
    CONSOLE_HOST: HOST,
    ACCESS_TEAM_DOMAIN: TEST_TEAM_DOMAIN,
    ACCESS_AUD: TEST_AUD,
    CONSOLE_LINK_SECRET: SECRET,
    ...overrides,
  };
  const deps: ConsoleDeps = { keySource: access.source(() => NOW * 1000), nowSeconds: () => NOW, log: () => undefined };
  return { env, deps, captured };
}

async function signed(path: string, init: RequestInit & { claims?: Record<string, unknown>; host?: string } = {}) {
  const headers = new Headers(init.headers);
  headers.set('Cf-Access-Jwt-Assertion', await access.token(NOW, init.claims));
  return new Request(`https://${init.host ?? HOST}${path}`, { ...init, headers });
}

const supabaseToken = (email: string) =>
  `Bearer ${bytesToBase64Url(new TextEncoder().encode('{"alg":"ES256"}'))}.${bytesToBase64Url(new TextEncoder().encode(JSON.stringify({ sub: 'u', email })))}.sig`;

describe('staff console Worker — nothing without Cloudflare Access', () => {
  it('refuses every path without a valid Access token, before any asset or API is touched', async () => {
    const { env, deps, captured } = setup();
    for (const path of ['/', '/employee', '/assets/app-abc123.js', '/api/social/x', CONSOLE_SIGNIN_PATH, '/robots.txt']) {
      const response = await handleConsoleRequest(new Request(`${ORIGIN}${path}`), env, deps);
      expect(response.status).toBe(403);
    }
    const forged = new Request(`${ORIGIN}/`, { headers: { 'Cf-Access-Jwt-Assertion': await access.token(NOW, {}, {}, true) } });
    expect((await handleConsoleRequest(forged, env, deps)).status).toBe(403);
    expect((await handleConsoleRequest(await signed('/', { claims: { aud: ['b'.repeat(64)] } }), env, deps)).status).toBe(403);
    expect(captured.assets.length + captured.api.length).toBe(0);
  });

  it('answers only on its own hostname', async () => {
    const { env, deps, captured } = setup();
    for (const host of ['immitrip.com', 'other.immitrip.com', 'himmih-console.example.workers.dev']) {
      expect((await handleConsoleRequest(await signed('/', { host }), env, deps)).status).toBe(404);
    }
    expect(captured.assets).toHaveLength(0);
  });

  it('fails closed when it is not configured', async () => {
    for (const missing of ['CONSOLE_HOST', 'ACCESS_TEAM_DOMAIN', 'ACCESS_AUD'] as const) {
      const { env, deps } = setup({ [missing]: undefined });
      expect((await handleConsoleRequest(await signed('/'), env, deps)).status).toBe(503);
    }
    const { env } = setup();
    expect((await handleConsoleRequest(await signed('/'), env, { keySource: null, nowSeconds: () => NOW, log: () => undefined })).status).toBe(503);
  });
});

describe('staff console Worker — what an identified person gets', () => {
  it('serves the console document for every navigation, never cacheable, with the console policy', async () => {
    const { env, deps, captured } = setup();
    for (const path of ['/', '/employee', '/anything/deep?tab=financial']) {
      const response = await handleConsoleRequest(await signed(path), env, deps);
      expect(response.status).toBe(200);
      expect(await response.text()).toContain('<title>console</title>');
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
      expect(response.headers.get('X-Robots-Tag')).toContain('noindex');
      const csp = response.headers.get('Content-Security-Policy')!;
      expect(csp).toContain("script-src 'self';");
      expect(csp).toContain("connect-src 'self' https://himmih.supabase.co wss://himmih.supabase.co;");
      expect(csp).toContain("frame-ancestors 'none'");
      expect(csp).not.toMatch(/googleapis|gstatic|challenges\.cloudflare|youtube\.com\/embed|maptiler|openstreetmap/);
    }
    expect(captured.assets.map((request) => new URL(request.url).pathname)).toEqual(['/console', '/console', '/console']);
  });

  it('serves hashed assets as private and immutable, and a missing file as a plain 404', async () => {
    const { env, deps } = setup();
    const asset = await handleConsoleRequest(await signed('/assets/app-abc123.js'), env, deps);
    expect(asset.status).toBe(200);
    expect(asset.headers.get('Cache-Control')).toBe('private, max-age=31536000, immutable');
    const missing = await handleConsoleRequest(await signed('/assets/gone-zzz.js'), env, deps);
    expect(missing.status).toBe(404);
    expect(await missing.text()).not.toContain('<title>');
  });

  it('only reads pages: other methods on non-API paths are refused', async () => {
    const { env, deps } = setup();
    expect((await handleConsoleRequest(await signed('/', { method: 'POST', body: 'x' }), env, deps)).status).toBe(405);
  });

  it('tells the page who Access identified, and tells robots nothing', async () => {
    const { env, deps } = setup();
    const identity = await handleConsoleRequest(await signed('/api/console/identity'), env, deps);
    expect(await identity.json()).toEqual({ email: 'ana@example.com' });
    expect(identity.headers.get('Cache-Control')).toBe('no-store');
    const robots = await handleConsoleRequest(await signed('/robots.txt'), env, deps);
    expect(await robots.text()).toBe('User-agent: *\nDisallow: /\n');
  });

  it('signs out by wiping the console origin and ending the Access session', async () => {
    const { env, deps } = setup();
    const response = await handleConsoleRequest(await signed('/api/console/signout'), env, deps);
    expect(response.status).toBe(302);
    expect(response.headers.get('Location')).toBe('/cdn-cgi/access/logout');
    expect(response.headers.get('Clear-Site-Data')).toBe('"cache", "storage"');

    // What the console's own sign-out button sends (location.assign): a top-level navigation.
    const navigation = await handleConsoleRequest(
      await signed('/api/console/signout', { headers: { 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'document', 'Sec-Fetch-Site': 'same-origin' } }),
      env,
      deps,
    );
    expect(navigation.status).toBe(302);
    expect(navigation.headers.get('Clear-Site-Data')).toBe('"cache", "storage"');
  });

  it('never signs out for a subresource: a member picture stored as the sign-out path ends nobody\'s session', async () => {
    const { env, deps } = setup();
    for (const headers of [
      // <img src="/api/console/signout"> on the People or Business list.
      { 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'image', 'Sec-Fetch-Site': 'same-origin' },
      { 'Sec-Fetch-Mode': 'cors', 'Sec-Fetch-Dest': 'empty' },
      { 'Sec-Fetch-Mode': 'no-cors', 'Sec-Fetch-Dest': 'script' },
      // A frame is a navigation, but never the page itself.
      { 'Sec-Fetch-Mode': 'navigate', 'Sec-Fetch-Dest': 'iframe' },
      { 'Sec-Fetch-Dest': 'image' },
      { 'Sec-Fetch-Mode': 'same-origin' },
    ]) {
      const response = await handleConsoleRequest(await signed('/api/console/signout', { headers }), env, deps);
      expect(response.status, JSON.stringify(headers)).toBe(403);
      expect(response.headers.get('Clear-Site-Data')).toBeNull();
      expect(response.headers.get('Location')).toBeNull();
    }
    const posted = await handleConsoleRequest(await signed('/api/console/signout', { method: 'POST', body: '' }), env, deps);
    expect(posted.status).toBe(403);
    expect(posted.headers.get('Clear-Site-Data')).toBeNull();
  });
});

describe('staff console Worker — forwarding to the platform API', () => {
  it('re-addresses every API and media request to the public origin, so the console name never reaches the backend URL', async () => {
    const { env, deps, captured } = setup();
    for (const path of ['/api/upload?bucket=posts', '/api/trust/staff-board', '/media/a.jpg', '/private/k', '/shorts-media/x', '/story-media/y']) {
      await handleConsoleRequest(await signed(path, { headers: { Authorization: supabaseToken('ana@example.com') } }), env, deps);
    }
    expect(captured.api.map((request) => request.url)).toEqual([
      `${PUBLIC_ORIGIN}/api/upload?bucket=posts`,
      `${PUBLIC_ORIGIN}/api/trust/staff-board`,
      `${PUBLIC_ORIGIN}/media/a.jpg`,
      `${PUBLIC_ORIGIN}/private/k`,
      `${PUBLIC_ORIGIN}/shorts-media/x`,
      `${PUBLIC_ORIGIN}/story-media/y`,
    ]);
  });

  it("keeps the method and body, and strips Access's own credentials", async () => {
    const { env, deps, captured } = setup();
    const request = await signed('/api/social/comment', {
      method: 'POST',
      body: '{"text":"olá"}',
      headers: { 'Content-Type': 'application/json', Cookie: 'CF_Authorization=abc; theme=dark; CF_Binding=x', Authorization: supabaseToken('ana@example.com') },
    });
    await handleConsoleRequest(request, env, deps);
    const sent = captured.api[0];
    expect(sent.method).toBe('POST');
    expect(await sent.text()).toBe('{"text":"olá"}');
    expect(sent.headers.get('Cf-Access-Jwt-Assertion')).toBeNull();
    expect(sent.headers.get('Cookie')).toBe('theme=dark');
  });

  it("refuses a Supabase session that belongs to someone other than the Access identity", async () => {
    const { env, deps, captured } = setup();
    const other = await handleConsoleRequest(await signed('/api/social/x', { headers: { Authorization: supabaseToken('boss@example.com') } }), env, deps);
    expect(other.status).toBe(403);
    const garbage = await handleConsoleRequest(await signed('/api/social/x', { headers: { Authorization: 'Bearer nonsense' } }), env, deps);
    expect(garbage.status).toBe(401);
    expect(captured.api).toHaveLength(0);
  });

  it('sends backup API calls to the dedicated backup Worker, not the main API', async () => {
    const { env, deps, captured } = setup();
    await handleConsoleRequest(
      await signed('/api/backup/runs', { headers: { Authorization: supabaseToken('ana@example.com') } }),
      env,
      deps,
    );
    expect(captured.backup).toHaveLength(1);
    expect(captured.backup[0].url).toBe(`${PUBLIC_ORIGIN}/api/backup/runs`);
    expect(captured.api).toHaveLength(0);
  });

  it('sends the chat socket to the realtime Worker', async () => {
    const { env, deps, captured } = setup();
    await handleConsoleRequest(await signed('/api/realtime/connect', { headers: { Upgrade: 'websocket' } }), env, deps);
    expect(captured.realtime).toHaveLength(1);
    expect(captured.api).toHaveLength(0);
  });

  it('has no public sign-in, sign-up or recovery', async () => {
    const { env, deps, captured } = setup();
    for (const path of ['/api/auth/signin', '/api/auth/signup', '/api/auth/recover', '/api/console/other']) {
      expect((await handleConsoleRequest(await signed(path, { method: 'POST', body: '{}' }), env, deps)).status).toBe(404);
    }
    expect(captured.api).toHaveLength(0);
  });

  it("signs the console sign-in with a link naming this host and the Access person — never the browser's word", async () => {
    const { env, deps, captured } = setup();
    const request = await signed(CONSOLE_SIGNIN_PATH, {
      method: 'POST',
      body: JSON.stringify({ email: 'ana@example.com', password: 'p' }),
      headers: { 'Content-Type': 'application/json', Origin: ORIGIN, [CONSOLE_LINK_HEADER]: 'v1.forged', Authorization: 'Bearer x.y.z' },
    });
    await handleConsoleRequest(request, env, deps);
    const sent = captured.api[0];
    expect(sent.url).toBe(`${PUBLIC_ORIGIN}${CONSOLE_SIGNIN_PATH}`);
    expect(sent.headers.get('Origin')).toBe(ORIGIN);
    expect(sent.headers.get('Authorization')).toBeNull();
    const link = await verifyConsoleLink(sent.headers.get(CONSOLE_LINK_HEADER), [SECRET], { method: 'POST', path: CONSOLE_SIGNIN_PATH }, NOW);
    expect(link).toEqual({ host: HOST, email: 'ana@example.com' });
  });

  it('cannot sign without its link secret', async () => {
    const { env, deps, captured } = setup({ CONSOLE_LINK_SECRET: undefined });
    const response = await handleConsoleRequest(await signed(CONSOLE_SIGNIN_PATH, { method: 'POST', body: '{}' }), env, deps);
    expect(response.status).toBe(503);
    expect(captured.api).toHaveLength(0);
  });
});
