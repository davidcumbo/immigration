import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * How a genuine token is confirmed against Supabase Auth at scale (AUTH_REMOTE_CHECK).
 *
 * localJwtVerification.test.ts pins that junk never reaches Auth. These tests pin the other
 * side: how often a GENUINE token does — per isolate ("always"), once per minute platform-wide
 * through a shared KV verdict ("shared"), or never for ordinary routes ("local") while the
 * routes that spend money keep confirming — and that a verdict Auth did not actually give (a
 * timeout / 5xx / 429) fails open for signature-valid tokens on read routes (Auth brownout
 * must not become a 401 storm) and is remembered only in the isolate — never as a shared "yes".
 */

vi.mock('@upstash/redis/cloudflare', () => ({
  Redis: class { get = async () => null; set = async () => 'OK'; del = async () => 1; },
}));

let worker: { fetch: (r: Request, e: any, c: any) => Promise<Response> };
const ctx: any = { waitUntil: vi.fn() };
let keyPair: CryptoKeyPair;
let jwk: JsonWebKey;
let KID = 'kid';
const SUB = '11111111-1111-4111-8111-111111111111';

async function makeToken(overrides: Record<string, unknown> = {}) {
  const header = { alg: 'ES256', kid: KID, typ: 'JWT' };
  const payload = { sub: SUB, aud: 'authenticated', role: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, ...overrides };
  const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const input = `${b64(header)}.${b64(payload)}`;
  const sig = new Uint8Array(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, keyPair.privateKey, new TextEncoder().encode(input)));
  return `${input}.${btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')}`;
}

/** Auth answers as told; everything else answers an empty 200 so routes stop early. */
function stubFetch(auth: 'ok' | 'revoked' | 'timeout' | 'down' | 'rate_limited' = 'ok') {
  const calls = { user: 0 };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/.well-known/jwks.json')) {
      return new Response(JSON.stringify({ keys: [{ ...jwk, kid: KID, alg: 'ES256', use: 'sig' }] }), { status: 200 });
    }
    if (url.includes('/auth/v1/user')) {
      calls.user++;
      if (auth === 'ok') return new Response(JSON.stringify({ id: SUB }), { status: 200 });
      if (auth === 'revoked') return new Response('{}', { status: 401 });
      if (auth === 'down') return new Response('bad gateway', { status: 502 });
      if (auth === 'rate_limited') return new Response('too many', { status: 429 });
      throw new DOMException('timeout', 'TimeoutError');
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

function env(mode: string | undefined, kv = fakeKv()) {
  return {
    SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon', SIGNING_SECRET: 'test-secret-123',
    CACHE_KV: kv, AUTH_REMOTE_CHECK: mode,
    RATE_LIMITER: { idFromName: (n: string) => n, get: () => ({ fetch: async () => Response.json({ allowed: true }) }) },
  } as any;
}

/** A read route: the first thing it does with a token is getUserId. */
const readRoute = (token: string, e: any) => worker.fetch(new Request('https://immitrip.com/api/reference/geo', { headers: { Authorization: `Bearer ${token}` } }), e, ctx);
/** A route that spends storage: getUserIdFresh. */
const uploadRoute = (token: string, e: any) => worker.fetch(new Request('https://immitrip.com/api/upload', { method: 'POST', headers: { Authorization: `Bearer ${token}` } }), e, ctx);

beforeEach(async () => {
  vi.resetModules();
  worker = (await import('./index')).default as any;
  KID = `kid-${crypto.randomUUID()}`;
  keyPair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  jwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  delete (jwk as any).key_ops;
  delete (jwk as any).ext;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => vi.unstubAllGlobals());

describe('AUTH_REMOTE_CHECK', () => {
  it('"always" (and unset) confirms a genuine token with Auth once per minute per isolate', async () => {
    const calls = stubFetch('ok');
    const token = await makeToken();
    for (const mode of [undefined, 'always', 'nonsense']) {
      const e = env(mode);
      await readRoute(token, e);
      await readRoute(token, e);
    }
    // One isolate (this module instance): the first call confirms, the rest come from the cache.
    expect(calls.user).toBe(1);
  });

  it('"shared" reuses a verdict another isolate stored in KV this minute, and stores its own', async () => {
    const kv = fakeKv();
    const token = await makeToken();
    const calls = stubFetch('ok');

    // Isolate A confirms and shares.
    await readRoute(token, env('shared', kv));
    expect(calls.user).toBe(1);
    expect(kv.store.size).toBe(1);
    const [key] = kv.store.keys();
    expect(key.startsWith('auth:v1:')).toBe(true);
    expect(key).not.toContain(token.slice(0, 20)); // the digest, never the token

    // Isolate B (a fresh module) finds the shared verdict: zero Auth calls.
    vi.resetModules();
    worker = (await import('./index')).default as any;
    const response = await readRoute(token, env('shared', kv));
    expect(response.status).not.toBe(401);
    expect(calls.user).toBe(1);
  });

  it('"shared" ignores a KV verdict that names a different account', async () => {
    const kv = fakeKv();
    const token = await makeToken();
    const digest = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(token)))).map((b) => b.toString(16).padStart(2, '0')).join('');
    kv.store.set(`auth:v1:${digest}`, JSON.stringify({ u: '22222222-2222-4222-8222-222222222222' }));
    const calls = stubFetch('ok');
    await readRoute(token, env('shared', kv));
    expect(calls.user).toBe(1);
  });

  it('"local" trusts the verified signature on a read route and never calls Auth for it', async () => {
    const calls = stubFetch('ok');
    const token = await makeToken();
    const response = await readRoute(token, env('local'));
    expect(response.status).not.toBe(401);
    expect(calls.user).toBe(0);
  });

  it('"local" still confirms with Auth on a route that spends storage', async () => {
    const calls = stubFetch('ok');
    const token = await makeToken();
    await uploadRoute(token, env('local'));
    expect(calls.user).toBe(1);
  });

  it('a revoked token is refused in every mode that asks Auth, and the refusal is remembered', async () => {
    const calls = stubFetch('revoked');
    const token = await makeToken();
    const e = env('shared');
    expect((await readRoute(token, e)).status).toBe(401);
    expect((await readRoute(token, e)).status).toBe(401);
    expect(calls.user).toBe(1); // the definitive 401 is cached
    expect((e.CACHE_KV as ReturnType<typeof fakeKv>).store.size).toBe(0); // a refusal is never shared as a yes
  });

  it('an Auth timeout / 5xx / 429 on a signature-valid token fails OPEN (not 401) and is remembered locally so Auth is not stampeded', async () => {
    for (const failure of ['timeout', 'down', 'rate_limited'] as const) {
      vi.resetModules();
      worker = (await import('./index')).default as any;
      const calls = stubFetch(failure);
      const token = await makeToken();
      const e = env('shared');
      expect((await readRoute(token, e)).status, failure).not.toBe(401);
      expect((await readRoute(token, e)).status, failure).not.toBe(401);
      // First request saw the brownout; the isolate cache must stop the second Auth hit.
      expect(calls.user, `${failure}: second request must use the local fail-open cache`).toBe(1);
      expect((e.CACHE_KV as ReturnType<typeof fakeKv>).store.size, `${failure}: never share a non-definitive miss`).toBe(0);
    }
  });
});
