import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * Local ES256 verification of Supabase access tokens.
 *
 * The property under test is not "does auth work" — it is that a token this Worker can prove is
 * not ours never reaches the network. Before this, every request carrying any token forced a
 * GET /auth/v1/user, so a flood of random junk tokens made the Worker an amplifier aimed at our
 * own Auth service. These tests pin both halves: junk is rejected locally with zero fetches, and
 * a genuine token is still confirmed remotely (so revocation/ban keeps working).
 */

vi.mock('@upstash/redis/cloudflare', () => ({
  Redis: class { get = async () => null; set = async () => 'OK'; del = async () => 1; },
}));

// The Worker caches JWKS keys and auth results at module scope, and deliberately rate-floors
// how often it will refetch the JWKS (so an unknown kid cannot be used to hammer that endpoint).
// That is correct in production but makes state leak between tests, so each test gets a freshly
// imported module rather than a weakened floor.
let worker: { fetch: (r: Request, e: any, c: any) => Promise<Response> };

const ctx: any = { waitUntil: vi.fn() };

// A real P-256 keypair, generated per run: the JWKS the Worker fetches is this key, so a token
// signed with it is genuinely valid and one signed with a different key genuinely is not.
let keyPair: CryptoKeyPair;
let jwk: JsonWebKey;
// A fresh kid per test. The Worker caches imported JWKS keys at module scope (as it should —
// that is the whole point), so reusing one kid across tests would verify this test's token
// against the previous test's key. Real Supabase kids are per-key uuids, so this matches
// production rather than working around it.
let KID = 'test-kid-1';

async function makeToken(
  payloadOverrides: Record<string, unknown> = {},
  opts: { header?: Record<string, unknown>; signWith?: CryptoKey; tamper?: boolean } = {},
) {
  const header = { alg: 'ES256', kid: KID, typ: 'JWT', ...(opts.header ?? {}) };
  const payload = {
    sub: '11111111-1111-4111-8111-111111111111',
    aud: 'authenticated',
    role: 'authenticated',
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...payloadOverrides,
  };
  const b64 = (o: unknown) =>
    btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const signingInput = `${b64(header)}.${b64(payload)}`;
  const sig = await crypto.subtle.sign(
    { name: 'ECDSA', hash: 'SHA-256' },
    opts.signWith ?? keyPair.privateKey,
    new TextEncoder().encode(signingInput),
  );
  let sigBytes = new Uint8Array(sig);
  if (opts.tamper) sigBytes[0] ^= 0xff;
  const sigB64 = btoa(String.fromCharCode(...sigBytes))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  return `${signingInput}.${sigB64}`;
}

/** Counts what actually left the Worker, split by endpoint. */
function stubFetch(userId: string | null = '11111111-1111-4111-8111-111111111111') {
  const calls = { jwks: 0, user: 0, other: 0 };
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    const url = String(input);
    if (url.includes('/.well-known/jwks.json')) {
      calls.jwks++;
      return new Response(JSON.stringify({ keys: [{ ...jwk, kid: KID, alg: 'ES256', use: 'sig' }] }), { status: 200 });
    }
    if (url.includes('/auth/v1/user')) {
      calls.user++;
      return userId
        ? new Response(JSON.stringify({ id: userId }), { status: 200 })
        : new Response('{}', { status: 401 });
    }
    calls.other++;
    return new Response('null', { status: 200 });
  }));
  return calls;
}

const ENV: any = {
  SUPABASE_URL: 'https://db.test',
  SUPABASE_ANON_KEY: 'anon-key-not-a-real-secret',
  SIGNING_SECRET: 'test-secret-123',
  RATE_LIMITER: {
    idFromName: (n: string) => n,
    get: () => ({ fetch: async () => new Response(JSON.stringify({ allowed: true }), { status: 200 }) }),
  },
};

/** Any authenticated route works as the probe; /api/chat 401s before doing anything expensive. */
function callWithToken(token: string) {
  return worker.fetch(
    new Request('https://immitrip.com/api/chat', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{"messages":[]}',
    }),
    ENV, ctx,
  );
}

/** The first fresh import of the whole Worker takes ~12 s alone — over the 20 s hook limit on a busy machine. */
const FRESH_WORKER_IMPORT_TIMEOUT_MS = 60_000;

beforeEach(async () => {
  vi.resetModules();
  worker = (await import('./index')).default as any;
  KID = `test-kid-${crypto.randomUUID()}`;
  keyPair = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
  jwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  delete (jwk as any).key_ops;
  delete (jwk as any).ext;
  vi.spyOn(console, 'error').mockImplementation(() => {});
}, FRESH_WORKER_IMPORT_TIMEOUT_MS);

afterEach(() => vi.unstubAllGlobals());

describe('junk tokens are rejected without touching Supabase Auth', () => {
  it('a token signed by a DIFFERENT key never reaches /auth/v1/user', async () => {
    const attacker = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const forged = await makeToken({}, { signWith: attacker.privateKey });
    const calls = stubFetch();

    const response = await callWithToken(forged);

    expect(response.status).toBe(401);
    expect(calls.user, 'a forged token must cost zero Auth calls').toBe(0);
  });

  it('a tampered signature never reaches /auth/v1/user', async () => {
    const tampered = await makeToken({}, { tamper: true });
    const calls = stubFetch();
    expect((await callWithToken(tampered)).status).toBe(401);
    expect(calls.user).toBe(0);
  });

  it('an expired token never reaches /auth/v1/user', async () => {
    const expired = await makeToken({ exp: Math.floor(Date.now() / 1000) - 60 });
    const calls = stubFetch();
    expect((await callWithToken(expired)).status).toBe(401);
    expect(calls.user).toBe(0);
  });

  it('structurally malformed garbage never reaches /auth/v1/user', async () => {
    const calls = stubFetch();
    for (const junk of ['not-a-jwt', 'a.b', 'a.b.c.d', '...', 'eyJhbGciOiJFUzI1NiJ9.@@@.xx']) {
      expect((await callWithToken(junk)).status).toBe(401);
    }
    expect(calls.user).toBe(0);
    expect(calls.jwks, 'malformed input must not trigger JWKS fetches either').toBe(0);
  });

  it('a flood of 50 forged tokens costs zero Auth calls', async () => {
    const attacker = (await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'])) as CryptoKeyPair;
    const calls = stubFetch();
    for (let i = 0; i < 50; i++) {
      const forged = await makeToken({ sub: `user-${i}` }, { signWith: attacker.privateKey });
      expect((await callWithToken(forged)).status).toBe(401);
    }
    expect(calls.user, 'this is the amplification vector — it must stay at zero').toBe(0);
  });
});

describe('algorithm confusion is not possible', () => {
  it('does not accept alg:none locally', async () => {
    const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
    const unsigned = `${b64({ alg: 'none', kid: KID, typ: 'JWT' })}.${b64({ sub: 'attacker', exp: Math.floor(Date.now() / 1000) + 3600 })}.`;
    const calls = stubFetch(null);
    expect((await callWithToken(unsigned)).status).toBe(401);
    expect(calls.user).toBe(0);
    expect(calls.jwks).toBe(0);
  });

  it('an ES256-signed body relabelled as HS256 is never locally trusted', async () => {
    const token = await makeToken({}, { header: { alg: 'HS256' } });
    const calls = stubFetch(null);
    expect((await callWithToken(token)).status).toBe(401);
    expect(calls.user).toBe(0);
  });

  it('an unknown kid is rejected after one JWKS lookup without calling Auth', async () => {
    const token = await makeToken();
    KID = `different-${crypto.randomUUID()}`;
    const calls = stubFetch(null);
    expect((await callWithToken(token)).status).toBe(401);
    expect(calls.jwks).toBe(1);
    expect(calls.user).toBe(0);
  });

});

describe('genuine tokens still get a real Auth check, then are briefly cached', () => {
  it('confirms a valid token against /auth/v1/user', async () => {
    const token = await makeToken();
    const calls = stubFetch();
    const response = await callWithToken(token);
    // handleChat checks auth BEFORE the AI-provider config, so 401 means auth rejected the token
    // and anything else means it passed. This env has no provider, hence 503 rather than 400.
    expect(response.status).not.toBe(401);
    expect(calls.user, 'revocation must still be checked at least once').toBe(1);
  });

  it('a repeated valid token is served from cache — one Auth call, not five', async () => {
    const token = await makeToken();
    const calls = stubFetch();
    for (let i = 0; i < 5; i++) await callWithToken(token);
    expect(calls.user).toBe(1);
  });

  it('a user Auth no longer vouches for is rejected', async () => {
    const token = await makeToken({ sub: '22222222-2222-4222-8222-222222222222' });
    stubFetch(null);   // banned/revoked/deleted
    expect((await callWithToken(token)).status).toBe(401);
  });

  it('reuses the JWKS across requests instead of refetching per token', async () => {
    const calls = stubFetch();
    for (let i = 0; i < 4; i++) await callWithToken(await makeToken({ sub: `1111111${i}-1111-4111-8111-111111111111` }));
    expect(calls.jwks).toBeLessThanOrEqual(1);
  });
});


describe('JWT audit regressions', () => {
  it.each([false, true])('shares an in-flight JWKS load before rejecting concurrent forged tokens (refresh=%s)', async (refresh) => {
    const calls = stubFetch();
    if (refresh) expect((await callWithToken(await makeToken())).status).not.toBe(401);
    const forged = await makeToken({}, { tamper: true });
    const initialAuthCalls = calls.user;
    const initialJwksCalls = calls.jwks;
    const originalFetch = globalThis.fetch;
    let releaseJwks!: () => void;
    let markJwksStarted!: () => void;
    const jwksPaused = new Promise<void>((resolve) => { releaseJwks = resolve; });
    const jwksStarted = new Promise<void>((resolve) => { markJwksStarted = resolve; });
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input).includes('/.well-known/jwks.json')) {
        markJwksStarted();
        await jwksPaused;
      }
      return originalFetch(input, init);
    }));
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + (refresh ? 600001 : 0));
    try {
      const first = callWithToken(forged);
      await jwksStarted;
      const second = callWithToken(forged);
      // Let the concurrent request progress while the upstream key response is still paused.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
      const authCallsDuringLoad = calls.user;
      releaseJwks();
      const responses = await Promise.all([first, second]);
      expect(authCallsDuringLoad).toBe(initialAuthCalls);
      expect(responses.map((response) => response.status)).toEqual([401, 401]);
      expect(calls.user).toBe(initialAuthCalls);
      expect(calls.jwks).toBe(initialJwksCalls + 1);
    } finally {
      releaseJwks();
      clock.mockRestore();
    }
  });

  it.each([undefined, null, '9999999999'])('rejects invalid expiry %s before network access', async (exp) => {
    const calls = stubFetch();
    expect((await callWithToken(await makeToken({ exp }))).status).toBe(401);
    expect(calls.jwks).toBe(0);
    expect(calls.user).toBe(0);
  });
  it('rejects a JSON null header without throwing a server error', async () => {
    const calls = stubFetch();
    expect((await callWithToken('bnVsbA.e30.AA')).status).toBe(401);
    expect(calls.jwks).toBe(0);
  });
  it('refreshes known keys after ten minutes and rejects a removed key', async () => {
    const token = await makeToken();
    const calls = stubFetch();
    expect((await callWithToken(token)).status).not.toBe(401);
    const now = Date.now();
    const clock = vi.spyOn(Date, 'now').mockReturnValue(now + 600001);
    try {
      KID = 'replacement-key';
      expect((await callWithToken(token)).status).toBe(401);
      expect(calls.jwks).toBe(2);
      expect(calls.user).toBe(1);
    } finally { clock.mockRestore(); }
  });
});
