import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * What GET /api/config/bundle costs Supabase Auth, measured on the REAL Worker module (default
 * export, ES256 tokens, AUTH_REMOTE_CHECK "shared" as in production, Auth answering in 30 ms).
 *
 * The direct browser → PostgREST config read never confirmed the token with Auth; the route does,
 * through getUserId. One confirmation is GET /auth/v1/user = five statements on the database
 * (sessions, mfa_amr_claims, mfa_factors, identities, users). These tests pin when the route pays
 * one, which is why CONFIG_BUNDLE ships "off" (wrangler.worker.jsonc; docs/lembretes-de-carga.md §10).
 */

vi.mock('@upstash/redis/cloudflare', () => ({
  Redis: class { get = async () => null; set = async () => 'OK'; del = async () => 1; },
}));

type WorkerModule = { fetch: (r: Request, e: any, c: any) => Promise<Response> };
const ctx: any = { waitUntil: vi.fn() };
let keyPair: CryptoKeyPair;
let jwk: JsonWebKey;
let KID = 'kid';
const SUB = '11111111-1111-4111-8111-111111111111';
const REC = { enabled: true, learning: true, personalizationAllowed: true, surfaces: { home_feed: true }, onboarded: true, homeFeedSessions: false };

async function loadWorker(): Promise<WorkerModule> {
  vi.resetModules();
  return (await import('./index')).default as unknown as WorkerModule;
}

async function makeToken() {
  const header = { alg: 'ES256', kid: KID, typ: 'JWT' };
  const payload = { sub: SUB, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600 };
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const input = `${b64(header)}.${b64(payload)}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keyPair.privateKey, new TextEncoder().encode(input)));
  return `${input}.${btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

/** Supabase as seen from the Worker: Auth (30 ms) and PostgREST; every call counted. */
function stubSupabase() {
  const calls = { auth: 0, rpc: [] as string[] };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/.well-known/jwks.json')) {
      return new Response(JSON.stringify({ keys: [{ ...jwk, kid: KID, alg: 'ES256', use: 'sig' }] }), { status: 200 });
    }
    if (url.includes('/auth/v1/user')) {
      calls.auth++;
      await new Promise((resolve) => setTimeout(resolve, 30));
      return Response.json({ id: SUB });
    }
    const rpc = /\/rest\/v1\/rpc\/([a-z_]+)/.exec(url);
    if (rpc) {
      calls.rpc.push(rpc[1]);
      if (rpc[1] === 'rec_get_config') return Response.json(REC);
    }
    return new Response('null', { status: 200 });
  }));
  return calls;
}

function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    get: vi.fn(async (key: string) => { const raw = store.get(key); return raw ? JSON.parse(raw) : null; }),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
  };
}

const env = (configBundle: 'on' | 'off', kv = fakeKv()) => ({
  SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SIGNING_SECRET: 'test-secret-123',
  CACHE_KV: kv, AUTH_REMOTE_CHECK: 'shared',
  CONFIG_BUNDLE: configBundle, CONFIG_BUNDLE_PERCENT: '100', CONFIG_RATE_LIMIT: { limit: async () => ({ success: true }) },
  RATE_LIMITER: { idFromName: (n: string) => n, get: () => ({ fetch: async () => Response.json({ allowed: true }) }) },
}) as any;

const get = (worker: WorkerModule, path: string, token: string, e: any) =>
  worker.fetch(new Request(`https://immitrip.com${path}`, { headers: { Authorization: `Bearer ${token}` } }), e, ctx);
/** The Worker requests a Home opening sends together (useHomeFeed.ts + Feed.tsx). */
const homePage = (w: WorkerModule, t: string, e: any) => get(w, '/api/home/page', t, e);
const sidebar = (w: WorkerModule, t: string, e: any) => get(w, '/api/home/sidebar', t, e);
const configRec = (w: WorkerModule, t: string, e: any) => get(w, '/api/config/bundle?parts=rec', t, e);

beforeEach(async () => {
  KID = `kid-${crypto.randomUUID()}`;
  keyPair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  jwk = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey;
  delete (jwk as any).key_ops;
  delete (jwk as any).ext;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('the configuration route and Supabase Auth', () => {
  it('a Home opening (aggregator, sidebar, configuration together, one fresh token) is ONE Auth call in an isolate', async () => {
    const worker = await loadWorker();
    const calls = stubSupabase();
    const token = await makeToken();
    const e = env('on');
    const [, , config] = await Promise.all([homePage(worker, token, e), sidebar(worker, token, e), configRec(worker, token, e)]);
    expect(config.status).toBe(200);
    expect(await config.json()).toEqual({ v: 1, rec: REC });
    expect(calls.auth).toBe(1);
    expect(calls.rpc.filter((fn) => fn === 'rec_get_config')).toHaveLength(1);
  });

  it('switched off, the client\'s probe is a 404 BEFORE the token is confirmed: no Auth call, no database call', async () => {
    const worker = await loadWorker();
    const calls = stubSupabase();
    const token = await makeToken();
    const response = await configRec(worker, token, env('off'));
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ code: 'CONFIG_BUNDLE_OFF' });
    expect(calls.auth).toBe(0);
    expect(calls.rpc).toEqual([]);
  });

  it('switched on, a configuration read in a minute where nothing else confirmed the token costs an Auth call the direct read never made', async () => {
    const worker = await loadWorker();
    const calls = stubSupabase();
    const token = await makeToken();
    expect((await configRec(worker, token, env('on'))).status).toBe(200);
    expect(calls.auth).toBe(1); // the direct read: 0
    expect(calls.rpc).toEqual(['rec_get_config']); // the same statement either way
  });

  it('two isolates confirming the same fresh token at the same instant still make two Auth calls (the KV verdict lands after both asked)', async () => {
    const isolateA = await loadWorker();
    const isolateB = await loadWorker();
    const calls = stubSupabase();
    const token = await makeToken();
    const kv = fakeKv();
    await Promise.all([homePage(isolateA, token, env('on', kv)), configRec(isolateB, token, env('on', kv))]);
    expect(calls.auth).toBe(2);
    // Once the verdict is in KV, a third isolate reuses it.
    const isolateC = await loadWorker();
    await configRec(isolateC, token, env('on', kv));
    expect(calls.auth).toBe(2);
  });
});
