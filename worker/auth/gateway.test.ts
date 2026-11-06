import { describe, expect, it } from 'vitest';
import { AUTH_LIMITS, handleAuthRequest, type AuthGatewayDeps, type AuthGatewayEnv } from './gateway';
import { applyAuthGuard, type AuthGuardState } from './guard';
import { CONSOLE_LINK_HEADER, CONSOLE_SIGNIN_PATH, signConsoleLink } from '../console/link';

const ORIGIN = 'https://immitrip.com';
const ENV: AuthGatewayEnv = {
  SUPABASE_URL: 'https://project.supabase.co',
  SUPABASE_SERVICE_ROLE_KEY: 'service-role-key',
  TURNSTILE_SECRET_KEY: 'turnstile-secret',
  SIGNING_SECRET: 'signing-secret',
};
const GEO = {
  continents: [{ id: 'eu', name: 'Europa' }],
  countries: [{ id: 'pt', name: 'Portugal', continent_id: 'eu' }],
};

interface Harness {
  deps: AuthGatewayDeps;
  calls: { siteverify: number; gotrue: Array<{ url: string; init: RequestInit }> };
  clock: { now: number };
  siteverify: { success: boolean; hostname: string; action?: string } | 'down';
  gotrue: (url: string, body: any) => { status: number; body: unknown };
}

function harness(overrides: Partial<Pick<Harness, 'siteverify' | 'gotrue'>> = {}): Harness {
  const guardStore = new Map<string, AuthGuardState>();
  const quotaStore = new Map<string, number>();
  const h = {
    calls: { siteverify: 0, gotrue: [] as Array<{ url: string; init: RequestInit }> },
    clock: { now: 1_000_000 },
    siteverify: overrides.siteverify ?? { success: true, hostname: 'immitrip.com', action: 'signin' },
    gotrue: overrides.gotrue ?? (() => ({ status: 200, body: { access_token: 'at', refresh_token: 'rt', expires_in: 3600 } })),
  } as Harness;
  h.deps = {
    securityHeaders: { 'X-Content-Type-Options': 'nosniff' },
    readBoundedJson: async (request) => JSON.parse(await request.text()),
    guard: async (key, op) => {
      const { state, result } = applyAuthGuard(guardStore.get(key), op, h.clock.now);
      guardStore.set(key, state);
      return result;
    },
    quota: async (key, kind, _windowSeconds, max) => {
      const used = (quotaStore.get(`${kind}:${key}`) ?? 0) + 1;
      quotaStore.set(`${kind}:${key}`, used);
      return used <= max;
    },
    loadGeo: async () => GEO,
    fetch: (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('turnstile/v0/siteverify')) {
        h.calls.siteverify += 1;
        if (h.siteverify === 'down') throw new Error('network');
        return Response.json(h.siteverify);
      }
      h.calls.gotrue.push({ url, init: init! });
      const { status, body } = h.gotrue(url, JSON.parse(String(init?.body ?? '{}')));
      return Response.json(body, { status });
    }) as typeof fetch,
    log: () => undefined,
  };
  return h;
}

function post(path: string, body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return new Request(`${ORIGIN}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: ORIGIN, 'CF-Connecting-IP': '203.0.113.7', ...headers },
    body: JSON.stringify(body),
  });
}

async function call(h: Harness, request: Request, env: AuthGatewayEnv = ENV) {
  const response = await handleAuthRequest(request, new URL(request.url), env, h.deps);
  return { response: response!, body: response ? await response.json() : null };
}

const SIGNIN = { email: 'Ana@Example.com ', password: 'correct horse', turnstileToken: 'token' };
const SIGNUP = {
  name: 'JOÃO SILVA',
  email: 'joao@example.com',
  password: 'uma-password-boa',
  continent: 'Europa',
  country: 'Portugal',
  turnstileToken: 'token',
};

describe('auth gateway — request checks before any network call', () => {
  it('ignores paths that are not auth routes', async () => {
    const h = harness();
    expect(await handleAuthRequest(post('/api/chat', {}), new URL(`${ORIGIN}/api/chat`), ENV, h.deps)).toBeNull();
  });

  it('refuses a foreign or missing Origin', async () => {
    const h = harness();
    expect((await call(h, post('/api/auth/signin', SIGNIN, { Origin: 'https://evil.example' }))).body.code).toBe('origin_not_allowed');
    expect(h.calls.siteverify + h.calls.gotrue.length).toBe(0);
  });

  it('refuses a filled honeypot', async () => {
    const h = harness();
    const { response, body } = await call(h, post('/api/auth/signin', { ...SIGNIN, website: 'http://spam.example' }));
    expect(response.status).toBe(400);
    expect(body.code).toBe('invalid_request');
    expect(h.calls.siteverify + h.calls.gotrue.length).toBe(0);
  });

  it('validates the fields and says which one is wrong', async () => {
    const h = harness();
    expect((await call(h, post('/api/auth/signin', { ...SIGNIN, email: 'not-an-email' }))).body).toMatchObject({ code: 'email_invalid', field: 'email' });
    expect((await call(h, post('/api/auth/signup', { ...SIGNUP, password: 'short' }))).body).toMatchObject({ code: 'password_too_short', field: 'password' });
    expect((await call(h, post('/api/auth/signup', { ...SIGNUP, name: 'João123' }))).body).toMatchObject({ code: 'name_invalid_characters', field: 'name' });
    expect((await call(h, post('/api/auth/signup', { ...SIGNUP, country: 'Atlântida' }))).body).toMatchObject({ code: 'location_invalid', field: 'country' });
    expect(h.calls.siteverify + h.calls.gotrue.length).toBe(0);
  });

  it('answers 405 to anything but POST, never cacheable', async () => {
    const h = harness();
    const request = new Request(`${ORIGIN}/api/auth/signin`, { method: 'GET' });
    const response = (await handleAuthRequest(request, new URL(request.url), ENV, h.deps))!;
    expect(response.status).toBe(405);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });
});

describe('auth gateway — Turnstile is verified server-side and fails closed', () => {
  it('requires a token', async () => {
    const h = harness();
    expect((await call(h, post('/api/auth/signin', { ...SIGNIN, turnstileToken: '' }))).body.code).toBe('captcha_required');
  });

  it('refuses a token minted on another hostname (e.g. a local page using our site key)', async () => {
    const h = harness({ siteverify: { success: true, hostname: 'localhost', action: 'signin' } });
    expect((await call(h, post('/api/auth/signin', SIGNIN))).body.code).toBe('captcha_failed');
    expect(h.calls.gotrue).toHaveLength(0);
  });

  it('refuses a token minted for another action', async () => {
    const h = harness({ siteverify: { success: true, hostname: 'immitrip.com', action: 'recover' } });
    expect((await call(h, post('/api/auth/signin', SIGNIN))).body.code).toBe('captcha_failed');
    expect(h.calls.gotrue).toHaveLength(0);
  });

  it('refuses when siteverify is unreachable or the secret is missing', async () => {
    const down = harness({ siteverify: 'down' });
    expect((await call(down, post('/api/auth/signin', SIGNIN))).response.status).toBe(503);
    expect(down.calls.gotrue).toHaveLength(0);
    const noSecret = harness();
    expect((await call(noSecret, post('/api/auth/signin', SIGNIN), { ...ENV, TURNSTILE_SECRET_KEY: undefined })).body.code).toBe('captcha_unavailable');
    expect(noSecret.calls.gotrue).toHaveLength(0);
  });
});

describe('auth gateway — sign in', () => {
  it('signs in through Supabase with the service role and returns the session, never cacheable', async () => {
    const h = harness();
    const { response, body } = await call(h, post('/api/auth/signin', SIGNIN));
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(body).toMatchObject({ ok: true, session: { access_token: 'at', refresh_token: 'rt' } });
    const [gotrue] = h.calls.gotrue;
    expect(gotrue.url).toBe('https://project.supabase.co/auth/v1/token?grant_type=password');
    expect((gotrue.init.headers as Record<string, string>).Authorization).toBe('Bearer service-role-key');
    expect(JSON.parse(String(gotrue.init.body))).toEqual({ email: 'ana@example.com', password: 'correct horse' });
  });

  it('wrong passwords buy a growing wait, and a locked account is not even tried', async () => {
    const h = harness({ gotrue: () => ({ status: 400, body: { error_code: 'invalid_credentials', msg: 'Invalid login credentials' } }) });
    const left: number[] = [];
    for (let i = 0; i < 4; i += 1) {
      const { response, body } = await call(h, post('/api/auth/signin', SIGNIN));
      expect(response.status).toBe(401);
      left.push(body.freeFailuresLeft);
    }
    expect(left).toEqual([3, 2, 1, 0]);
    const fifth = await call(h, post('/api/auth/signin', SIGNIN));
    expect(fifth.body).toMatchObject({ code: 'invalid_credentials', retryAfterSeconds: AUTH_LIMITS.pairLock.lockSeconds[0] });
    const triedBefore = h.calls.gotrue.length;
    const locked = await call(h, post('/api/auth/signin', SIGNIN));
    expect(locked.response.status).toBe(429);
    expect(locked.body.code).toBe('too_many_attempts');
    expect(locked.response.headers.get('Retry-After')).toBe(String(AUTH_LIMITS.pairLock.lockSeconds[0]));
    expect(h.calls.gotrue.length).toBe(triedBefore);
    // After the wait the member may try again.
    h.clock.now += AUTH_LIMITS.pairLock.lockSeconds[0] * 1000;
    expect((await call(h, post('/api/auth/signin', SIGNIN))).body.code).toBe('invalid_credentials');
  });

  it('maps Supabase refusals to clear codes', async () => {
    const unconfirmed = harness({ gotrue: () => ({ status: 400, body: { error_code: 'email_not_confirmed' } }) });
    expect((await call(unconfirmed, post('/api/auth/signin', SIGNIN))).body.code).toBe('email_not_confirmed');
    const banned = harness({ gotrue: () => ({ status: 400, body: { error_code: 'user_banned' } }) });
    expect((await call(banned, post('/api/auth/signin', SIGNIN))).body.code).toBe('account_suspended');
    const down = harness({ gotrue: () => ({ status: 502, body: null }) });
    expect((await call(down, post('/api/auth/signin', SIGNIN))).response.status).toBe(503);
  });

  it('caps sign-in requests per IP', async () => {
    const h = harness({ gotrue: () => ({ status: 400, body: { error_code: 'invalid_credentials' } }) });
    let last: Awaited<ReturnType<typeof call>> | undefined;
    for (let i = 0; i <= AUTH_LIMITS.signinPerIp.max; i += 1) {
      last = await call(h, post('/api/auth/signin', { ...SIGNIN, email: `user${i}@example.com` }));
    }
    expect(last!.body.code).toBe('too_many_attempts');
  });

  it('fails closed when the lock store is unreachable', async () => {
    const h = harness();
    h.deps.guard = async () => { throw new Error('durable object down'); };
    const { response, body } = await call(h, post('/api/auth/signin', SIGNIN));
    expect(response.status).toBe(503);
    expect(body.code).toBe('auth_unavailable');
    expect(h.calls.gotrue).toHaveLength(0);
  });
});

describe('auth gateway — sign up', () => {
  it('sends only server-checked values: normalized name, validated location, no avatar or phone from the browser', async () => {
    const h = harness({
      siteverify: { success: true, hostname: 'immitrip.com', action: 'signup' },
      gotrue: () => ({ status: 200, body: { id: 'u1', identities: [{ id: 'i1' }] } }),
    });
    const { response, body } = await call(h, post('/api/auth/signup', { ...SIGNUP, avatar_url: 'https://evil.example/x.png', phone: '+1' }));
    expect(response.status).toBe(200);
    expect(body).toMatchObject({ ok: true, status: 'confirmation_sent', name: 'João Silva' });
    const [gotrue] = h.calls.gotrue;
    expect(gotrue.url).toBe(`https://project.supabase.co/auth/v1/signup?redirect_to=${encodeURIComponent('https://immitrip.com/')}`);
    expect(JSON.parse(String(gotrue.init.body))).toEqual({
      email: 'joao@example.com',
      password: 'uma-password-boa',
      data: { full_name: 'João Silva', continent: 'Europa', country: 'Portugal' },
    });
  });

  it('says when the address is already registered and maps leaked passwords', async () => {
    const taken = harness({
      siteverify: { success: true, hostname: 'immitrip.com', action: 'signup' },
      gotrue: () => ({ status: 200, body: { id: 'fake', identities: [] } }),
    });
    expect((await call(taken, post('/api/auth/signup', SIGNUP))).body).toMatchObject({ code: 'email_taken', field: 'email' });
    const weak = harness({
      siteverify: { success: true, hostname: 'immitrip.com', action: 'signup' },
      gotrue: () => ({ status: 422, body: { error_code: 'weak_password', weak_password: { reasons: ['pwned'] } } }),
    });
    expect((await call(weak, post('/api/auth/signup', SIGNUP))).body).toMatchObject({ code: 'weak_password', reasons: ['pwned'] });
  });
});

describe('auth gateway — password recovery, once a day per address', () => {
  it('sends the first e-mail and refuses a second within 24 h, registered or not', async () => {
    const h = harness({ siteverify: { success: true, hostname: 'immitrip.com', action: 'recover' } });
    const first = await call(h, post('/api/auth/recover', { email: 'Ana@example.com', turnstileToken: 'token' }));
    expect(first.response.status).toBe(200);
    expect(h.calls.gotrue[0].url).toBe(`https://project.supabase.co/auth/v1/recover?redirect_to=${encodeURIComponent('https://immitrip.com/reset-password')}`);
    h.clock.now += 3_600_000;
    const second = await call(h, post('/api/auth/recover', { email: 'ana@example.com', turnstileToken: 'token' }));
    expect(second.response.status).toBe(429);
    expect(second.body).toMatchObject({ code: 'recovery_already_sent', retryAfterSeconds: 82_800 });
    expect(h.calls.gotrue).toHaveLength(1);
    h.clock.now += 82_800_000;
    expect((await call(h, post('/api/auth/recover', { email: 'ana@example.com', turnstileToken: 'token' }))).response.status).toBe(200);
  });

  it('does not use up the day when Supabase could not send', async () => {
    let status = 503;
    const h = harness({
      siteverify: { success: true, hostname: 'immitrip.com', action: 'recover' },
      gotrue: () => ({ status, body: status === 200 ? {} : null }),
    });
    expect((await call(h, post('/api/auth/recover', { email: 'ana@example.com', turnstileToken: 'token' }))).response.status).toBe(503);
    status = 200;
    expect((await call(h, post('/api/auth/recover', { email: 'ana@example.com', turnstileToken: 'token' }))).response.status).toBe(200);
  });
});

describe('auth gateway — the native app', () => {
  const APP = ['capacitor://app.immitrip.com', 'https://app.immitrip.com'];

  it('signs in from either of the app origins, with the Turnstile check solved in the app', async () => {
    for (const origin of APP) {
      const h = harness({ siteverify: { success: true, hostname: 'app.immitrip.com', action: 'signin' } });
      const { response, body } = await call(h, post('/api/auth/signin', SIGNIN, { Origin: origin }));
      expect(response.status).toBe(200);
      expect(body.session).toMatchObject({ access_token: 'at', refresh_token: 'rt' });
    }
  });

  it('asks for e-mail links to the site, never to the app origin', async () => {
    for (const origin of APP) {
      const signup = harness({
        siteverify: { success: true, hostname: 'app.immitrip.com', action: 'signup' },
        gotrue: () => ({ status: 200, body: { id: 'u1', identities: [{ id: 'i1' }] } }),
      });
      expect((await call(signup, post('/api/auth/signup', SIGNUP, { Origin: origin }))).response.status).toBe(200);
      expect(signup.calls.gotrue[0].url).toBe(`https://project.supabase.co/auth/v1/signup?redirect_to=${encodeURIComponent('https://immitrip.com/')}`);
      const recover = harness({ siteverify: { success: true, hostname: 'app.immitrip.com', action: 'recover' } });
      expect((await call(recover, post('/api/auth/recover', { email: 'ana@example.com', turnstileToken: 'token' }, { Origin: origin }))).response.status).toBe(200);
      expect(recover.calls.gotrue[0].url).toBe(`https://project.supabase.co/auth/v1/recover?redirect_to=${encodeURIComponent('https://immitrip.com/reset-password')}`);
    }
  });

  it('accepts those two origins exactly: no other WebView or local origin', async () => {
    const h = harness();
    for (const origin of ['capacitor://localhost', 'https://localhost', 'http://app.immitrip.com', 'capacitor://app.immitrip.com.evil.example']) {
      expect((await call(h, post('/api/auth/signin', SIGNIN, { Origin: origin }))).body.code).toBe('origin_not_allowed');
    }
    expect(h.calls.siteverify + h.calls.gotrue.length).toBe(0);
  });
});

describe('auth gateway — the staff console sign-in opens only with a console link', () => {
  const CONSOLE_HOST = 'k3x9-test.immitrip.com';
  const CONSOLE_ORIGIN = `https://${CONSOLE_HOST}`;
  const LINK_SECRET = 'console-link-secret-0123456789abcdef-0123456789';
  const CONSOLE_ENV: AuthGatewayEnv = { ...ENV, CONSOLE_LINK_SECRET: LINK_SECRET };
  const CREDENTIALS = { email: 'ana@example.com', password: 'correct horse' };

  async function link(overrides: { email?: string; host?: string; secret?: string; path?: string; at?: number } = {}) {
    return signConsoleLink(
      overrides.secret ?? LINK_SECRET,
      { host: overrides.host ?? CONSOLE_HOST, email: overrides.email ?? 'ana@example.com' },
      { method: 'POST', path: overrides.path ?? CONSOLE_SIGNIN_PATH },
      overrides.at ?? Math.floor(Date.now() / 1000),
    );
  }

  async function consolePost(body: Record<string, unknown>, headers: Record<string, string>) {
    return post(CONSOLE_SIGNIN_PATH, body, { Origin: CONSOLE_ORIGIN, ...headers });
  }

  it('signs the identified person in without Turnstile, with the same locks', async () => {
    const h = harness();
    const { response, body } = await call(h, await consolePost(CREDENTIALS, { [CONSOLE_LINK_HEADER]: await link() }), CONSOLE_ENV);
    expect(response.status).toBe(200);
    expect(body.session).toMatchObject({ access_token: 'at', refresh_token: 'rt' });
    expect(h.calls.siteverify).toBe(0);
    expect(JSON.parse(String(h.calls.gotrue[0].init.body))).toEqual(CREDENTIALS);
  });

  it('refuses without a link, with a forged or stale one, or one signed for another route', async () => {
    const h = harness();
    const cases = [
      {},
      { [CONSOLE_LINK_HEADER]: await link({ secret: 'another-secret-0123456789abcdef-0123456789' }) },
      { [CONSOLE_LINK_HEADER]: await link({ at: Math.floor(Date.now() / 1000) - 120 }) },
      { [CONSOLE_LINK_HEADER]: await link({ path: '/api/auth/signin' }) },
    ];
    for (const headers of cases) {
      const { response, body } = await call(h, await consolePost(CREDENTIALS, headers), CONSOLE_ENV);
      expect(response.status).toBe(403);
      expect(body.code).toBe('origin_not_allowed');
    }
    expect(h.calls.gotrue).toHaveLength(0);
  });

  it('refuses everything when the Worker has no link secret', async () => {
    const h = harness();
    const { response } = await call(h, await consolePost(CREDENTIALS, { [CONSOLE_LINK_HEADER]: await link() }), ENV);
    expect(response.status).toBe(403);
    expect(h.calls.gotrue).toHaveLength(0);
  });

  it('accepts only the origin named in the link — not even immitrip.com', async () => {
    const h = harness();
    for (const origin of [ORIGIN, 'https://evil.example', `https://other.immitrip.com`, 'capacitor://app.immitrip.com']) {
      const request = await consolePost(CREDENTIALS, { [CONSOLE_LINK_HEADER]: await link(), Origin: origin });
      expect((await call(h, request, CONSOLE_ENV)).body.code).toBe('origin_not_allowed');
    }
    expect(h.calls.gotrue).toHaveLength(0);
  });

  it('refuses an e-mail other than the one Access identified, before any attempt is counted', async () => {
    const h = harness();
    const request = await consolePost({ email: 'boss@example.com', password: 'x' }, { [CONSOLE_LINK_HEADER]: await link() });
    const { response, body } = await call(h, request, CONSOLE_ENV);
    expect(response.status).toBe(403);
    expect(body.code).toBe('invalid_request');
    expect(h.calls.gotrue).toHaveLength(0);
  });

  it('keeps the wrong-password locks', async () => {
    const h = harness({ gotrue: () => ({ status: 400, body: { error_code: 'invalid_credentials' } }) });
    let last: { response: Response; body: any } | undefined;
    for (let attempt = 0; attempt < AUTH_LIMITS.pairLock.freeFailures + 1; attempt += 1) {
      last = await call(h, await consolePost(CREDENTIALS, { [CONSOLE_LINK_HEADER]: await link() }), CONSOLE_ENV);
    }
    expect(last!.response.status).toBe(401);
    expect(last!.body.retryAfterSeconds).toBeGreaterThan(0);
    const locked = await call(h, await consolePost(CREDENTIALS, { [CONSOLE_LINK_HEADER]: await link() }), CONSOLE_ENV);
    expect(locked.response.status).toBe(429);
  });

  it('never lets a console link skip Turnstile on the public sign-in', async () => {
    const h = harness();
    const request = post('/api/auth/signin', { ...CREDENTIALS }, { [CONSOLE_LINK_HEADER]: await link({ path: '/api/auth/signin' }) });
    expect((await call(h, request, CONSOLE_ENV)).body.code).toBe('captcha_required');
    expect(h.calls.gotrue).toHaveLength(0);
  });
});
