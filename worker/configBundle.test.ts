import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CONFIG_BUNDLE_ROUTE, CONFIG_PARTS, PATHS_KEYS, REC_OPTIONAL_KEYS, REC_REQUIRED_KEYS, SHARED_KEYS,
  SHORTS_KEYS, SHORTS_LIMIT_KEYS, configBundleOpen, configBundleServes, handleConfigBundle, isSharedConfig,
  parseConfigParts,
} from './configBundle';
import { cacheKeys } from './cache/keys';

const USER = 'a2f6b4d0-2222-4a11-9999-abcdefabcdef';
const OTHER = 'b3f6b4d0-3333-4a11-9999-abcdefabcdef';
const SUPPORT = '82123539-0d8b-4d3c-8e2d-18cd590bda44';
const PAGE = '00000000-0000-4000-8000-000000000301';
const SERVICE_KEY = 'service-role-test-key';
/** The test's tokens name their account, so the fake database can answer "as the caller". */
const tokenFor = (userId: string) => `jwt-${userId}`;

/** What each live function answers for one account (USER owns a page and has saved preferences). */
function answersFor(userId: string) {
  const owner = userId === USER;
  return {
    rec_get_config: {
      enabled: owner, learning: owner, personalizationAllowed: true,
      surfaces: { home_feed: true, home_feed_sessions: false }, onboarded: owner, homeFeedSessions: false,
    },
    paths_get_config: {
      paths_enabled: true, related_videos_enabled: true, path_suggestions_enabled: true,
      contextual_paths_enabled: true, max_events_per_batch: 20,
    },
    shorts_get_config: {
      enabled: true, publishing_enabled: true, processing_enabled: false, sponsored_enabled: false,
      limits: {
        max_duration_seconds: 180, max_source_bytes: 104857600, max_width: 1080, max_height: 1920,
        max_frame_rate: 60, caption_max_chars: 2000, upload_ttl_seconds: 600,
      },
      publishable_pages: owner ? [{ id: PAGE, name: 'Page', logo_url: null, category: 'law', suspended: false }] : [],
      can_moderate: false,
    },
    // The same for everyone: support_contact_id() reads neither auth.uid() nor a role.
    support_contact_id: SUPPORT,
  } as Record<string, unknown>;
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

type Handler = (sub: string) => unknown;

/**
 * PostgREST as the grants make it: each function answers about the account whose JWT is presented,
 * and only about it; anything that is not a member's JWT is refused like PostgREST refuses it.
 */
function fakeSupabase(overrides: Record<string, Handler> = {}) {
  const calls: Array<{ fn: string; auth: string; body: string }> = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    // Replica-safe reads may append `?p_…=…`; the function name is still the path segment.
    const match = /\/rest\/v1\/rpc\/([a-z_]+)(?:\?|$)/.exec(String(input));
    if (!match) return new Response('not found', { status: 404 });
    const fn = match[1];
    const auth = String((init?.headers as Record<string, string>)?.Authorization ?? '').replace(/^Bearer /, '');
    calls.push({ fn, auth, body: String(init?.body ?? '') });
    const sub = auth.startsWith('jwt-') ? auth.slice(4) : null;
    if (!sub) return Response.json({ code: '42501', message: 'permission denied' }, { status: 401 });
    const handler = overrides[fn] ?? ((s: string) => answersFor(s)[fn]);
    const result = handler(sub);
    if (result === undefined) return Response.json({ code: 'PGRST202', message: `no function ${fn}` }, { status: 404 });
    if (result instanceof Response) return result;
    return Response.json(result);
  });
  return { calls, fetchMock };
}

const limiter = (success = true) => ({ limit: vi.fn(async () => ({ success })) });

const makeEnv = (kv = fakeKv(), overrides: Record<string, unknown> = {}) => ({
  SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon',
  // Present on purpose: the route must never use it.
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  CACHE_KV: kv as unknown as KVNamespace,
  CONFIG_BUNDLE: 'on', CONFIG_BUNDLE_PERCENT: '100',
  CONFIG_RATE_LIMIT: limiter(),
  ...overrides,
}) as any;

/** getUserId as the Worker's: the verified account behind the token, or null. */
const deps = () => ({
  getBearerToken: (request: Request) => request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null,
  getUserId: async (token: string) => (token.startsWith('jwt-') ? token.slice(4) : null),
  json: (body: unknown, status = 200, extra: Record<string, string> = {}) =>
    Response.json(body as any, { status, headers: { 'Cache-Control': 'no-store', ...extra } }),
});

const get = (parts: string | null = 'rec,paths,shorts,support', token: string | null = tokenFor(USER)) => new Request(
  `https://immitrip.com${CONFIG_BUNDLE_ROUTE}${parts === null ? '' : `?parts=${parts}`}`,
  { headers: token ? { Authorization: `Bearer ${token}` } : {} },
);

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('authorization', () => {
  it('401 with no bearer token, and never touches the database', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get('rec', null), makeEnv(), deps());
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('401 when the token resolves to nobody', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get('rec', 'forged'), makeEnv(), deps());
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });
});

describe('the switch and the flood cap', () => {
  it('is off unless it says exactly "on"', () => {
    for (const value of [undefined, '', 'off', 'yes', 'true', 'onn']) {
      expect(configBundleServes(makeEnv(fakeKv(), { CONFIG_BUNDLE: value }), USER)).toBe(false);
    }
    for (const value of ['on', 'ON', ' on ']) {
      expect(configBundleServes(makeEnv(fakeKv(), { CONFIG_BUNDLE: value }), USER)).toBe(true);
    }
    expect(configBundleServes(makeEnv(fakeKv(), { CONFIG_BUNDLE_PERCENT: '0' }), USER)).toBe(false);
  });

  it('is open for nobody unless "on", a share above 0 and the flood cap are all there', () => {
    expect(configBundleOpen(makeEnv())).toBe(true);
    expect(configBundleOpen(makeEnv(fakeKv(), { CONFIG_BUNDLE: 'off' }))).toBe(false);
    expect(configBundleOpen(makeEnv(fakeKv(), { CONFIG_BUNDLE: undefined }))).toBe(false);
    expect(configBundleOpen(makeEnv(fakeKv(), { CONFIG_BUNDLE_PERCENT: '0' }))).toBe(false);
    expect(configBundleOpen(makeEnv(fakeKv(), { CONFIG_BUNDLE_PERCENT: 'x' }))).toBe(false);
    expect(configBundleOpen(makeEnv(fakeKv(), { CONFIG_RATE_LIMIT: undefined }))).toBe(false);
  });

  // The client asks a switched-off route about once every ten minutes per tab: that probe must cost
  // no Auth confirmation (five statements on the database) and no database call.
  for (const [label, overrides] of [
    ['while off', { CONFIG_BUNDLE: 'off' }],
    ['with a share of 0 %', { CONFIG_BUNDLE_PERCENT: '0' }],
    ['without the rate-limit binding (the route never serves unlimited)', { CONFIG_RATE_LIMIT: undefined }],
  ] as Array<[string, Record<string, unknown>]>) {
    it(`404 CONFIG_BUNDLE_OFF ${label}, BEFORE the token is confirmed: no Auth, no database`, async () => {
      const { calls, fetchMock } = fakeSupabase();
      vi.stubGlobal('fetch', fetchMock);
      const d = deps();
      const getUserId = vi.spyOn(d, 'getUserId');
      const res = await handleConfigBundle(get(), makeEnv(fakeKv(), overrides), d);
      expect(res.status).toBe(404);
      expect(await res.json()).toMatchObject({ code: 'CONFIG_BUNDLE_OFF' });
      expect(getUserId).not.toHaveBeenCalled();
      expect(calls).toEqual([]);
    });
  }

  it('a partial share is decided on the VERIFIED account, after its token is confirmed', async () => {
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const env = makeEnv(fakeKv(), { CONFIG_BUNDLE_PERCENT: '50' });
    const served = [USER, OTHER, SUPPORT, PAGE].map((id) => configBundleServes(env, id));
    expect(served).toContain(true);
    expect(served).toContain(false);
    for (const id of [USER, OTHER, SUPPORT, PAGE]) {
      const d = deps();
      const getUserId = vi.spyOn(d, 'getUserId');
      const res = await handleConfigBundle(get('rec', tokenFor(id)), env, d);
      expect(getUserId).toHaveBeenCalledTimes(1);
      expect(res.status).toBe(configBundleServes(env, id) ? 200 : 404);
    }
  });

  it('429 past the per-account flood cap, keyed by the verified account', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const cap = limiter(false);
    const res = await handleConfigBundle(get(), makeEnv(fakeKv(), { CONFIG_RATE_LIMIT: cap }), deps());
    expect(res.status).toBe(429);
    expect(cap.limit).toHaveBeenCalledWith({ key: `config:${USER}` });
    expect(calls).toEqual([]);
  });

  it('503 when the limiter throws: it fails CLOSED, with no database call', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const broken = { limit: vi.fn(async () => { throw new Error('limiter down'); }) };
    const res = await handleConfigBundle(get(), makeEnv(fakeKv(), { CONFIG_RATE_LIMIT: broken }), deps());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ code: 'CONFIG_UNAVAILABLE' });
    expect(calls).toEqual([]);
  });
});

describe('the parts list is untrusted input', () => {
  const url = (query: string) => new URL(`https://immitrip.com${CONFIG_BUNDLE_ROUTE}${query}`);

  it('accepts any set of known parts and answers it in canonical order', () => {
    expect(parseConfigParts(url('?parts=rec'))).toEqual(['rec']);
    expect(parseConfigParts(url('?parts=support,rec'))).toEqual(['rec', 'support']);
    expect(parseConfigParts(url('?parts=support,shorts,paths,rec'))).toEqual([...CONFIG_PARTS]);
  });

  it.each([
    ['no parts parameter', ''],
    ['an empty list', '?parts='],
    ['an unknown part', '?parts=rec,admin'],
    ['a repeated part', '?parts=rec,rec'],
    ['an empty item', '?parts=rec,,paths'],
    ['a trailing comma', '?parts=rec,'],
    ['another case', '?parts=REC'],
    ['two parts parameters', '?parts=rec&parts=paths'],
    ['an over-long value', `?parts=${'rec,'.repeat(20)}rec`],
  ])('refuses %s', (_label, query) => {
    expect(parseConfigParts(url(query))).toBeNull();
  });

  it('400 INVALID_PARTS for a bad list, with no database call', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    for (const parts of [null, 'rec,admin', 'rec,rec']) {
      const res = await handleConfigBundle(get(parts), makeEnv(), deps());
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ code: 'INVALID_PARTS' });
    }
    expect(calls).toEqual([]);
  });
});

describe('only the parts asked for, each from the function the browser used to call', () => {
  it('Home asks for rec: ONE database call, rec_get_config with the caller\'s own token, nothing else', async () => {
    const kv = fakeKv();
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get('rec'), makeEnv(kv), deps());
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ v: 1, rec: answersFor(USER).rec_get_config });
    // rec_get_config is replica-safe: GET with no body (empty args → no query either).
    expect(calls).toEqual([{ fn: 'rec_get_config', auth: tokenFor(USER), body: '' }]);
    expect(kv.store.size).toBe(0);
  });

  it('all four parts: each function once, the per-viewer ones with the caller\'s token', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get('shorts,support,rec,paths'), makeEnv(), deps());
    expect(res.status).toBe(200);
    const body = await res.json() as Record<string, unknown>;
    expect(Object.keys(body).sort()).toEqual(['paths', 'rec', 'shorts', 'support_contact_id', 'v']);
    const mine = answersFor(USER);
    expect(body).toEqual({
      v: 1, rec: mine.rec_get_config, paths: mine.paths_get_config, shorts: mine.shorts_get_config, support_contact_id: SUPPORT,
    });
    expect(calls.map((c) => c.fn).sort()).toEqual(['paths_get_config', 'rec_get_config', 'shorts_get_config', 'support_contact_id']);
    expect(new Set(calls.map((c) => c.auth))).toEqual(new Set([tokenFor(USER)]));
  });

  it('never uses the service-role key, for any part', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    await handleConfigBundle(get(), makeEnv(), deps());
    for (const [, init] of fetchMock.mock.calls) {
      const headers = (init?.headers ?? {}) as Record<string, string>;
      expect(Object.values(headers).join(' ')).not.toContain(SERVICE_KEY);
    }
    expect(calls).toHaveLength(4);
  });
});

describe('the shared cache: only the support contact, keyed globally, exactly the allow-list', () => {
  it('holds EXACTLY the allow-listed, viewer-independent key — nothing of any viewer', async () => {
    const kv = fakeKv();
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    await handleConfigBundle(get(), makeEnv(kv), deps());
    expect([...kv.store.keys()]).toEqual([cacheKeys.configShared()]);
    const raw = kv.store.get(cacheKeys.configShared())!;
    expect(Object.keys(JSON.parse(raw).value).sort()).toEqual([...SHARED_KEYS].sort());
    for (const perViewer of ['publishable_pages', 'can_moderate', 'rec', 'paths', 'shorts', 'enabled', 'onboarded', USER, PAGE]) {
      expect(raw).not.toContain(perViewer);
    }
  });

  it('the allow-list names no per-viewer field', () => {
    const perViewer = new Set<string>([...REC_REQUIRED_KEYS, ...REC_OPTIONAL_KEYS, ...PATHS_KEYS, ...SHORTS_KEYS, ...SHORTS_LIMIT_KEYS, 'user_id']);
    for (const key of SHARED_KEYS) expect(perViewer.has(key)).toBe(false);
  });

  it('miss reads support_contact_id once; the next viewer is a hit, and still gets their OWN per-viewer parts', async () => {
    const kv = fakeKv();
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const env = makeEnv(kv);
    const first = await (await handleConfigBundle(get('shorts,support', tokenFor(USER)), env, deps())).json() as Record<string, any>;
    const second = await (await handleConfigBundle(get('shorts,support', tokenFor(OTHER)), env, deps())).json() as Record<string, any>;

    expect(calls.filter((c) => c.fn === 'support_contact_id')).toHaveLength(1);
    expect(calls.filter((c) => c.fn === 'shorts_get_config').map((c) => c.auth)).toEqual([tokenFor(USER), tokenFor(OTHER)]);
    expect(first.shorts.publishable_pages).toHaveLength(1);
    expect(second.shorts.publishable_pages).toEqual([]);
    expect(second.support_contact_id).toBe(SUPPORT);
  });

  it('a support-only request on a warm cache costs the database nothing', async () => {
    const kv = fakeKv();
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const env = makeEnv(kv);
    await handleConfigBundle(get('support', tokenFor(USER)), env, deps());
    calls.length = 0;
    const res = await handleConfigBundle(get('support', tokenFor(OTHER)), env, deps());
    expect(await res.json()).toEqual({ v: 1, support_contact_id: SUPPORT });
    expect(calls).toEqual([]);
  });

  it('the support contact is read with the caller\'s token, so a tightened grant fails instead of leaking', async () => {
    const kv = fakeKv();
    const { calls, fetchMock } = fakeSupabase({
      support_contact_id: () => Response.json({ code: '42501', message: 'permission denied' }, { status: 403 }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get('support'), makeEnv(kv), deps());
    expect(res.status).toBe(503);
    expect(calls).toEqual([{ fn: 'support_contact_id', auth: tokenFor(USER), body: '{}' }]);
    expect(kv.store.size).toBe(0);
  });

  it('a null support contact (no admin yet) is a valid answer', async () => {
    const { fetchMock } = fakeSupabase({ support_contact_id: () => null });
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get('support'), makeEnv(), deps());
    expect(await res.json()).toEqual({ v: 1, support_contact_id: null });
  });

  it('a poisoned shared entry is not served: it is dropped and re-read', async () => {
    const kv = fakeKv();
    kv.store.set(cacheKeys.configShared(), JSON.stringify({
      value: { support_contact_id: SUPPORT, publishable_pages: [{ id: PAGE }] }, expiresAt: Date.now() + 60_000,
    }));
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get('support', tokenFor(OTHER)), makeEnv(kv), deps());
    expect(await res.json()).toEqual({ v: 1, support_contact_id: SUPPORT });
    expect(calls.filter((c) => c.fn === 'support_contact_id')).toHaveLength(1);
  });

  it('an entry past its expiresAt is not served even when KV still returns it (the staleness bound)', async () => {
    const kv = fakeKv();
    const OLD = '11111111-1111-4111-8111-111111111111';
    // What KV's edge cache (cacheTtl 30) can hand back after the entry's own lifetime has ended.
    kv.store.set(cacheKeys.configShared(), JSON.stringify({ value: { support_contact_id: OLD }, expiresAt: Date.now() - 1 }));
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get('support'), makeEnv(kv), deps());
    expect(await res.json()).toEqual({ v: 1, support_contact_id: SUPPORT });
    expect(calls.filter((c) => c.fn === 'support_contact_id')).toHaveLength(1);
  });
});

describe('fails closed: anything not positively valid is a 503, and nothing is cached', () => {
  const mine = answersFor(USER);
  const cases: Array<[string, string, Record<string, Handler>]> = [
    ['rec: a 500 (callUserRpc resolves on it)', 'rec', { rec_get_config: () => Response.json({ message: 'boom' }, { status: 500 }) }],
    ['rec: a 200 that is not JSON (callUserRpc turns it into {})', 'rec', { rec_get_config: () => new Response('not json', { status: 200 }) }],
    ['rec: a non-boolean flag', 'rec', { rec_get_config: () => ({ ...(mine.rec_get_config as object), enabled: 'yes' }) }],
    ['rec: an unexpected field', 'rec', { rec_get_config: () => ({ ...(mine.rec_get_config as object), is_admin: true }) }],
    ['rec: a missing required field', 'rec', { rec_get_config: () => ({ enabled: true, learning: true, surfaces: {} }) }],
    ['paths: a missing field', 'paths', { paths_get_config: () => ({ paths_enabled: true }) }],
    ['paths: an extra field', 'paths', { paths_get_config: () => ({ ...(mine.paths_get_config as object), staff: true }) }],
    ['shorts: a new per-user field', 'shorts', { shorts_get_config: () => ({ ...(mine.shorts_get_config as object), uploads_left: 3 }) }],
    ['shorts: a missing limit', 'shorts', { shorts_get_config: () => ({ ...(mine.shorts_get_config as object), limits: { max_width: 1 } }) }],
    ['shorts: a page that is not a uuid', 'shorts', {
      shorts_get_config: () => ({ ...(mine.shorts_get_config as object), publishable_pages: [{ id: 'x', name: null, logo_url: null, category: null, suspended: false }] }),
    }],
    ['shorts: the settings row missing (nulls)', 'shorts', {
      shorts_get_config: () => ({ ...(mine.shorts_get_config as object), enabled: null, limits: null }),
    }],
    ['support: not a uuid', 'support', { support_contact_id: () => 'admin@example.com' }],
    ['support: a 200 that is not JSON (callUserRpc turns it into {})', 'support', { support_contact_id: () => new Response('<!doctype html>', { status: 200 }) }],
    ['support: a 500', 'support', { support_contact_id: () => new Response('boom', { status: 500 }) }],
    // The status is checked, not only the shape: a failing upstream answering `null` would otherwise
    // pass as "no support contact" and be cached for everyone.
    ['support: a 503 whose body is null', 'support', { support_contact_id: () => Response.json(null, { status: 503 }) }],
    ['rec: a 500 whose body looks valid', 'rec', { rec_get_config: () => Response.json(mine.rec_get_config, { status: 500 }) }],
    ['one bad part fails the whole answer', 'rec,paths', { paths_get_config: () => ({}) }],
  ];

  for (const [label, parts, override] of cases) {
    it(label, async () => {
      const kv = fakeKv();
      const { fetchMock } = fakeSupabase(override);
      vi.stubGlobal('fetch', fetchMock);
      const res = await handleConfigBundle(get(parts), makeEnv(kv), deps());
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ code: 'CONFIG_UNAVAILABLE' });
      expect(kv.store.size).toBe(0);
    });
  }

  it('a network failure is a 503', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    const res = await handleConfigBundle(get(), makeEnv(), deps());
    expect(res.status).toBe(503);
  });

  it('rec without its settings row (the four keys rec_get_config still answers) is valid', async () => {
    const { fetchMock } = fakeSupabase({
      rec_get_config: () => ({ enabled: false, learning: false, surfaces: {}, homeFeedSessions: false }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get('rec'), makeEnv(), deps());
    expect(res.status).toBe(200);
  });
});

describe('isSharedConfig', () => {
  it('accepts a uuid or null and nothing else', () => {
    expect(isSharedConfig({ support_contact_id: SUPPORT })).toBe(true);
    expect(isSharedConfig({ support_contact_id: null })).toBe(true);
    expect(isSharedConfig({ support_contact_id: 'admin@example.com' })).toBe(false);
    expect(isSharedConfig({})).toBe(false);
    expect(isSharedConfig({ support_contact_id: SUPPORT, can_moderate: true })).toBe(false);
  });
});
