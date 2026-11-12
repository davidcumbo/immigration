import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * How a genuine token is confirmed against Supabase Auth at scale (AUTH_REMOTE_CHECK).
 *
 * localJwtVerification.test.ts pins that junk never reaches Auth. These tests pin the other
 * side: how often a GENUINE token does — per isolate ("always"), once per minute platform-wide
 * through a shared KV verdict ("shared"), or never for ordinary routes ("local") while the
 * routes that spend money keep confirming — and that a verdict Auth did not actually give (a
 * timeout, a 5xx) is never remembered.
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
function stubFetch(auth: 'ok' | 'revoked' | 'timeout' | 'down' = 'ok') {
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
    // Mirror Workers KV: default text; `{ type: 'json' }` / `'json'` returns parsed.
    get: vi.fn(async (key: string, typeOrOpts?: string | { type?: string }) => {
      const raw = store.get(key);
      if (raw == null) return null;
      const type = typeof typeOrOpts === 'string' ? typeOrOpts : typeOrOpts?.type;
      return type === 'json' ? JSON.parse(raw) : raw;
    }),
    put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => { store.delete(key); }),
  };
}

const verdictStoreSize = (kv: ReturnType<typeof fakeKv>) =>
  [...kv.store.keys()].filter((key) => key.startsWith('auth:v1:')).length;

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

/** The first fresh import of the whole Worker takes ~12 s alone — over the 20 s hook limit on a busy machine. */
const FRESH_WORKER_IMPORT_TIMEOUT_MS = 60_000;

beforeEach(async () => {
  vi.resetModules();
  worker = (await import('./index')).default as any;
  KID = `kid-${crypto.randomUUID()}`;
  keyPair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  jwk = (await crypto.subtle.exportKey('jwk', keyPair.publicKey)) as JsonWebKey;
  delete (jwk as any).key_ops;
  delete (jwk as any).ext;
  vi.spyOn(console, 'error').mockImplementation(() => {});
  vi.spyOn(console, 'log').mockImplementation(() => {});
}, FRESH_WORKER_IMPORT_TIMEOUT_MS);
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
    expect(verdictStoreSize(kv)).toBe(1);
    const key = [...kv.store.keys()].find((k) => k.startsWith('auth:v1:'))!;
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

  it('"local" refuses a denylisted user without calling Auth', async () => {
    const kv = fakeKv();
    kv.store.set(`auth:deny:u:${SUB}`, JSON.stringify({ r: 'ban' }));
    const calls = stubFetch('ok');
    const token = await makeToken();
    expect((await readRoute(token, env('local', kv))).status).toBe(401);
    expect(calls.user).toBe(0);
  });

  it('"local" refuses a denylisted session_id without calling Auth', async () => {
    const kv = fakeKv();
    const sessionId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    kv.store.set(`auth:deny:s:${sessionId}`, JSON.stringify({ r: 'revoke' }));
    const calls = stubFetch('ok');
    const token = await makeToken({ session_id: sessionId });
    expect((await readRoute(token, env('local', kv))).status).toBe(401);
    expect(calls.user).toBe(0);
  });

  it('a revoked token is refused in every mode that asks Auth, and the refusal is remembered', async () => {
    const calls = stubFetch('revoked');
    const token = await makeToken();
    const e = env('shared');
    expect((await readRoute(token, e)).status).toBe(401);
    expect((await readRoute(token, e)).status).toBe(401);
    expect(calls.user).toBe(1); // the definitive 401 is cached
    expect(verdictStoreSize(e.CACHE_KV as ReturnType<typeof fakeKv>)).toBe(0); // a refusal is never shared as a yes
  });

  it('an Auth timeout or 5xx refuses the request but is NOT remembered: the next request asks again', async () => {
    for (const failure of ['timeout', 'down'] as const) {
      vi.resetModules();
      worker = (await import('./index')).default as any;
      const calls = stubFetch(failure);
      const token = await makeToken();
      const e = env('always');
      expect((await readRoute(token, e)).status).toBe(401);
      expect((await readRoute(token, e)).status).toBe(401);
      expect(calls.user, `${failure}: both requests must have asked Auth`).toBe(2);
    }
  });
});

/**
 * One confirmation per token at a time (worker/index.ts, authInFlight). A page opening fires several
 * Worker requests together with the same token; when it had not been confirmed that minute, each one
 * used to send its own GET /auth/v1/user (five statements on the database). Auth here answers after
 * a delay, as it does in production, so the requests really overlap.
 */
type AuthAnswer = 'ok' | 'revoked' | 'timeout' | 'down';

function stubSlowAuth(answerFor: (token: string) => AuthAnswer, delayMs = 30) {
  const calls = { user: 0, tokens: [] as string[] };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.includes('/.well-known/jwks.json')) {
      return new Response(JSON.stringify({ keys: [{ ...jwk, kid: KID, alg: 'ES256', use: 'sig' }] }), { status: 200 });
    }
    if (url.includes('/auth/v1/user')) {
      calls.user++;
      const token = String((init?.headers as Record<string, string>)?.Authorization ?? '').replace(/^Bearer /, '');
      calls.tokens.push(token);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      const answer = answerFor(token);
      if (answer === 'ok') return new Response(JSON.stringify({ id: JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub }), { status: 200 });
      if (answer === 'revoked') return new Response('{}', { status: 401 });
      if (answer === 'down') return new Response('bad gateway', { status: 502 });
      throw new DOMException('timeout', 'TimeoutError');
    }
    return new Response('null', { status: 200 });
  }));
  return calls;
}

const together = (count: number, send: () => Promise<Response>) => Promise.all(Array.from({ length: count }, send));
const statuses = (responses: Response[]) => responses.map((response) => response.status);

describe('concurrent confirmations of the SAME token share one Auth call', () => {
  for (const mode of ['shared', 'always'] as const) {
    it(`"${mode}": two simultaneous requests with one fresh token make exactly ONE /auth/v1/user call`, async () => {
      const calls = stubSlowAuth(() => 'ok');
      const token = await makeToken();
      const e = env(mode);
      const responses = await together(2, () => readRoute(token, e));
      expect(statuses(responses).every((status) => status !== 401)).toBe(true);
      expect(calls.user).toBe(1);
    });

    it(`"${mode}": ten simultaneous requests with one fresh token make exactly ONE /auth/v1/user call`, async () => {
      const calls = stubSlowAuth(() => 'ok');
      const token = await makeToken();
      const e = env(mode);
      const responses = await together(10, () => readRoute(token, e));
      expect(statuses(responses).every((status) => status !== 401)).toBe(true);
      expect(calls.user).toBe(1);
      // And the verdict it left serves the next request of the minute without asking again.
      await readRoute(token, e);
      expect(calls.user).toBe(1);
    });
  }

  it('"shared": the ten share one KV read and one KV write of the verdict as well', async () => {
    stubSlowAuth(() => 'ok');
    const kv = fakeKv();
    const token = await makeToken();
    await together(10, () => readRoute(token, env('shared', kv)));
    const verdictKeys = (calls: unknown[][]) => calls.map(([key]) => String(key)).filter((key) => key.startsWith('auth:v1:'));
    expect(verdictKeys(kv.get.mock.calls)).toHaveLength(1);
    expect(verdictKeys(kv.put.mock.calls)).toHaveLength(1);
    expect([...kv.store.keys()].every((key) => !key.includes(token.slice(0, 40)))).toBe(true);
  });

  it('different tokens are NOT merged: each is confirmed on its own and keeps its own verdict', async () => {
    const first = await makeToken();
    const second = await makeToken({ sub: '22222222-2222-4222-8222-222222222222' });
    const third = await makeToken({ iat: Math.floor(Date.now() / 1000) - 5 }); // same account, another token
    const calls = stubSlowAuth((token) => (token === second ? 'revoked' : 'ok'));
    const e = env('shared');
    const [a1, b1, c1, a2, b2, c2] = await Promise.all([
      readRoute(first, e), readRoute(second, e), readRoute(third, e),
      readRoute(first, e), readRoute(second, e), readRoute(third, e),
    ]);
    expect(calls.user).toBe(3);
    expect(new Set(calls.tokens)).toEqual(new Set([first, second, third]));
    expect([a1.status, a2.status, c1.status, c2.status].every((status) => status !== 401)).toBe(true);
    expect([b1.status, b2.status]).toEqual([401, 401]);
  });

  it('a rejected token stays rejected: ten together are ONE Auth call and ten 401s, and it is not asked again that minute', async () => {
    const calls = stubSlowAuth(() => 'revoked');
    const kv = fakeKv();
    const token = await makeToken();
    const e = env('shared', kv);
    expect(statuses(await together(10, () => readRoute(token, e)))).toEqual(Array(10).fill(401));
    expect(calls.user).toBe(1);
    expect(statuses(await together(3, () => readRoute(token, e)))).toEqual([401, 401, 401]);
    expect(calls.user).toBe(1);
    expect(verdictStoreSize(kv)).toBe(0); // a refusal is never shared as a yes
  });

  for (const failure of ['timeout', 'down'] as const) {
    it(`an Auth ${failure} answers every waiter 401 and is NOT remembered: the next request asks again`, async () => {
      let answer: AuthAnswer = failure;
      const calls = stubSlowAuth(() => answer);
      const token = await makeToken();
      const e = env('shared');
      expect(statuses(await together(5, () => readRoute(token, e)))).toEqual(Array(5).fill(401));
      expect(calls.user).toBe(1);
      answer = 'ok';
      expect((await readRoute(token, e)).status).not.toBe(401);
      expect(calls.user).toBe(2);
    });
  }

  /**
   * In workerd, when the request that started a confirmation is torn down with its Auth call
   * outstanding, that call is cancelled and its promise never settles (scratchpad
   * wave1r3/configs/workerd-xreq). Here: the first Auth call never answers.
   */
  function stubAuthFirstCallLost() {
    const calls = { user: 0 };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/.well-known/jwks.json')) {
        return new Response(JSON.stringify({ keys: [{ ...jwk, kid: KID, alg: 'ES256', use: 'sig' }] }), { status: 200 });
      }
      if (url.includes('/auth/v1/user')) {
        calls.user++;
        if (calls.user === 1) return new Promise<Response>(() => {}); // lost with its request
        await new Promise((resolve) => setTimeout(resolve, 30));
        const token = String((init?.headers as Record<string, string>)?.Authorization ?? '').replace(/^Bearer /, '');
        return Response.json({ id: JSON.parse(atob(token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).sub });
      }
      return new Response('null', { status: 200 });
    }));
    return calls;
  }

  it('a confirmation that never answers delays a waiter by at most 3 s, then it confirms on its own; the token is never blocked', async () => {
    const calls = stubAuthFirstCallLost();
    const token = await makeToken();
    const e = env('shared');
    void readRoute(token, e); // the starter, whose Auth call is lost
    await new Promise((resolve) => setTimeout(resolve, 50));
    const startedAt = Date.now();
    const waiter = await readRoute(token, e);
    const waited = Date.now() - startedAt;
    expect(waiter.status).not.toBe(401);
    expect(waited).toBeGreaterThanOrEqual(2_800);
    expect(waited).toBeLessThan(4_500);
    expect(calls.user).toBe(2);
    // Its own confirmation was remembered: the next request is immediate and asks nobody.
    const next = Date.now();
    expect((await readRoute(token, e)).status).not.toBe(401);
    expect(Date.now() - next).toBeLessThan(1_000);
    expect(calls.user).toBe(2);
  }, 20_000);

  it('a confirmation older than 3 s is never joined: late requests replace it at once, and share the replacement', async () => {
    const calls = stubAuthFirstCallLost();
    const token = await makeToken();
    const e = env('shared');
    void readRoute(token, e); // lost
    await new Promise((resolve) => setTimeout(resolve, 3_100));
    const startedAt = Date.now();
    const late = await together(2, () => readRoute(token, e));
    expect(Date.now() - startedAt).toBeLessThan(1_000);
    expect(statuses(late).every((status) => status !== 401)).toBe(true);
    expect(calls.user).toBe(2); // the lost one, then ONE replacement for both late requests
  }, 20_000);

  it('getUserIdFresh (money, storage) is unchanged: it confirms on its own, never joining a check in flight', async () => {
    const calls = stubSlowAuth(() => 'ok');
    const token = await makeToken();
    const e = env('shared');
    // Two uploads together: each confirms with Auth itself, as before this change.
    await together(2, () => uploadRoute(token, e));
    expect(calls.user).toBe(2);

    // A read route's confirmation in flight is not borrowed by an upload with the same token.
    vi.resetModules();
    worker = (await import('./index')).default as any;
    const fresh = stubSlowAuth(() => 'ok');
    const other = await makeToken({ iat: Math.floor(Date.now() / 1000) - 7 });
    await Promise.all([readRoute(other, e), uploadRoute(other, e)]);
    expect(fresh.user).toBe(2);

    // And in "local" mode it still asks Auth while a read route does not.
    vi.resetModules();
    worker = (await import('./index')).default as any;
    const local = stubSlowAuth(() => 'ok');
    const third = await makeToken({ iat: Math.floor(Date.now() / 1000) - 9 });
    await Promise.all([readRoute(third, env('local')), uploadRoute(third, env('local'))]);
    expect(local.user).toBe(1);
  });
});
