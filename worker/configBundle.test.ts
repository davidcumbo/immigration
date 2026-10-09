import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  CONFIG_BUNDLE_ROUTE, SHARED_KEYS, SHARED_SHORTS_KEYS, SHORTS_LIMIT_KEYS,
  configBundleServes, handleConfigBundle, isSharedConfig,
} from './configBundle';
import { cacheKeys } from './cache/keys';

const USER = 'a2f6b4d0-2222-4a11-9999-abcdefabcdef';
const OTHER = 'b3f6b4d0-3333-4a11-9999-abcdefabcdef';
const SUPPORT = '82123539-0d8b-4d3c-8e2d-18cd590bda44';
const PAGE = '00000000-0000-4000-8000-000000000301';
const SERVICE_KEY = 'service-role-test-key';
/** The test's tokens name their account, so the fake database can answer "as the caller". */
const tokenFor = (userId: string) => `jwt-${userId}`;

const SHARED = {
  shorts: {
    enabled: true, publishing_enabled: true, processing_enabled: false, sponsored_enabled: false,
    limits: {
      max_duration_seconds: 180, max_source_bytes: 104857600, max_width: 1080, max_height: 1920,
      max_frame_rate: 60, caption_max_chars: 2000, upload_ttl_seconds: 600,
    },
  },
  support_contact_id: SUPPORT,
};

/** Per viewer, as config_viewer_bundle builds it: different for each account. */
function viewerAnswer(userId: string) {
  const owner = userId === USER;
  return {
    user_id: userId,
    rec: {
      enabled: owner, learning: owner, personalizationAllowed: true,
      surfaces: { home_feed: true, home_feed_sessions: false }, onboarded: owner, homeFeedSessions: false,
    },
    paths: {
      paths_enabled: true, related_videos_enabled: true, path_suggestions_enabled: true,
      contextual_paths_enabled: true, max_events_per_batch: 20,
    },
    shorts_viewer: {
      publishable_pages: owner ? [{ id: PAGE, name: 'Page', logo_url: null, category: 'law', suspended: false }] : [],
      can_moderate: false,
    },
  };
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

/**
 * PostgREST as the grants make it: config_shared_bundle answers the service role only, and
 * config_viewer_bundle answers about the account whose JWT is presented — nothing else.
 */
function fakeSupabase(overrides: Partial<Record<'config_shared_bundle' | 'config_viewer_bundle', (auth: string) => unknown>> = {}) {
  const calls: Array<{ fn: string; auth: string }> = [];
  const handlers: Record<string, (auth: string) => unknown> = {
    config_shared_bundle: (auth) => (auth === SERVICE_KEY
      ? SHARED
      : Response.json({ code: '42501', message: 'permission denied for function config_shared_bundle' }, { status: 401 })),
    config_viewer_bundle: (auth) => {
      const sub = auth.startsWith('jwt-') ? auth.slice(4) : null;
      if (!sub) return Response.json({ code: '42501', message: 'not authenticated' }, { status: 401 });
      return viewerAnswer(sub);
    },
    ...overrides,
  };
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const match = String(input).match(/\/rest\/v1\/rpc\/([a-z_]+)/);
    if (!match) return new Response('not found', { status: 404 });
    const fn = match[1];
    const auth = String((init?.headers as Record<string, string>)?.Authorization ?? '').replace(/^Bearer /, '');
    calls.push({ fn, auth });
    const handler = handlers[fn];
    if (!handler) return Response.json({ code: 'PGRST202', message: `no function ${fn}` }, { status: 404 });
    const result = handler(auth);
    if (result instanceof Response) return result;
    return Response.json(result);
  });
  return { calls, fetchMock };
}

const makeEnv = (kv = fakeKv(), overrides: Record<string, unknown> = {}) => ({
  SUPABASE_URL: 'https://db.test', SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_ROLE_KEY: SERVICE_KEY,
  CACHE_KV: kv as unknown as KVNamespace,
  CONFIG_BUNDLE: 'on', CONFIG_BUNDLE_PERCENT: '100',
  ...overrides,
}) as any;

/** getUserId as the Worker's: the verified account behind the token, or null. */
const deps = () => ({
  getBearerToken: (request: Request) => request.headers.get('Authorization')?.replace(/^Bearer /, '') ?? null,
  getUserId: async (token: string) => (token.startsWith('jwt-') ? token.slice(4) : null),
  json: (body: unknown, status = 200, extra: Record<string, string> = {}) =>
    Response.json(body as any, { status, headers: { 'Cache-Control': 'no-store', ...extra } }),
});

const get = (token: string | null = tokenFor(USER)) => new Request(
  `https://immitrip.com${CONFIG_BUNDLE_ROUTE}`,
  { headers: token ? { Authorization: `Bearer ${token}` } : {} },
);

beforeEach(() => { vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('authorization', () => {
  it('401 with no bearer token, and never touches the database', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get(null), makeEnv(), deps());
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });

  it('401 when the token resolves to nobody', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get('forged'), makeEnv(), deps());
    expect(res.status).toBe(401);
    expect(calls).toEqual([]);
  });
});

describe('the switch', () => {
  it('is off unless it says exactly "on"', () => {
    for (const value of [undefined, '', 'off', 'yes', 'true', 'onn']) {
      expect(configBundleServes(makeEnv(fakeKv(), { CONFIG_BUNDLE: value }), USER)).toBe(false);
    }
    for (const value of ['on', 'ON', ' on ']) {
      expect(configBundleServes(makeEnv(fakeKv(), { CONFIG_BUNDLE: value }), USER)).toBe(true);
    }
    expect(configBundleServes(makeEnv(fakeKv(), { CONFIG_BUNDLE_PERCENT: '0' }), USER)).toBe(false);
  });

  it('404 CONFIG_BUNDLE_OFF while off, with no database call, so the client falls back', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get(), makeEnv(fakeKv(), { CONFIG_BUNDLE: 'off' }), deps());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'CONFIG_BUNDLE_OFF' });
    expect(calls).toEqual([]);
  });

  it('404 CONFIG_BUNDLE_OFF without the service-role key: the shared half cannot be read', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get(), makeEnv(fakeKv(), { SUPABASE_SERVICE_ROLE_KEY: undefined }), deps());
    expect(res.status).toBe(404);
    expect(calls).toEqual([]);
  });

  it('404 CONFIG_BUNDLE_OFF while the migration is not applied (PostgREST does not know the function)', async () => {
    const { fetchMock } = fakeSupabase({
      config_shared_bundle: () => Response.json({ code: 'PGRST202' }, { status: 404 }),
      config_viewer_bundle: () => Response.json({ code: 'PGRST202' }, { status: 404 }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get(), makeEnv(), deps());
    expect(res.status).toBe(404);
    expect(await res.json()).toMatchObject({ code: 'CONFIG_BUNDLE_OFF' });
  });

  it('429 past the per-account flood cap, keyed by the verified account', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const limit = vi.fn(async () => ({ success: false }));
    const res = await handleConfigBundle(get(), makeEnv(fakeKv(), { CONFIG_RATE_LIMIT: { limit } }), deps());
    expect(res.status).toBe(429);
    expect(limit).toHaveBeenCalledWith({ key: `config:${USER}` });
    expect(calls).toEqual([]);
  });
});

describe('the bundle', () => {
  it('answers the four configurations in one response, per viewer where it must be', async () => {
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get(), makeEnv(), deps());
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = await res.json() as Record<string, any>;
    expect(Object.keys(body).sort()).toEqual(['paths', 'rec', 'shorts', 'support_contact_id', 'v']);
    expect(body.rec).toEqual(viewerAnswer(USER).rec);
    expect(body.paths).toEqual(viewerAnswer(USER).paths);
    expect(body.support_contact_id).toBe(SUPPORT);
    // shorts_get_config's shape, rebuilt from the two halves.
    expect(body.shorts).toEqual({ ...SHARED.shorts, ...viewerAnswer(USER).shorts_viewer });
    // The shared half went with the service key; the per-viewer half with the caller's own JWT.
    expect(calls).toEqual(expect.arrayContaining([
      { fn: 'config_shared_bundle', auth: SERVICE_KEY },
      { fn: 'config_viewer_bundle', auth: tokenFor(USER) },
    ]));
    expect(calls).toHaveLength(2);
  });

  it('the shared cache entry holds EXACTLY the allow-listed, viewer-independent keys', async () => {
    const kv = fakeKv();
    const { fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    await handleConfigBundle(get(), makeEnv(kv), deps());
    expect([...kv.store.keys()]).toEqual([cacheKeys.configShared()]);
    const entry = JSON.parse(kv.store.get(cacheKeys.configShared())!).value;
    expect(Object.keys(entry).sort()).toEqual([...SHARED_KEYS].sort());
    expect(Object.keys(entry.shorts).sort()).toEqual([...SHARED_SHORTS_KEYS].sort());
    expect(Object.keys(entry.shorts.limits).sort()).toEqual([...SHORTS_LIMIT_KEYS].sort());
    // Nothing of the viewer's reached the shared key.
    const raw = kv.store.get(cacheKeys.configShared())!;
    for (const perViewer of ['publishable_pages', 'can_moderate', 'rec', 'paths', 'user_id', USER, PAGE]) {
      expect(raw).not.toContain(perViewer);
    }
  });

  it('the allow-list itself names no per-viewer field', () => {
    const perViewer = ['publishable_pages', 'can_moderate', 'rec', 'paths', 'user_id', 'enabled_for_viewer'];
    for (const key of [...SHARED_KEYS, ...SHARED_SHORTS_KEYS, ...SHORTS_LIMIT_KEYS]) {
      expect(perViewer).not.toContain(key);
    }
  });

  it('cache miss reads the shared half once; the next viewer is a hit and gets their OWN per-viewer half', async () => {
    const kv = fakeKv();
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const env = makeEnv(kv);
    const first = await (await handleConfigBundle(get(tokenFor(USER)), env, deps())).json() as Record<string, any>;
    const second = await (await handleConfigBundle(get(tokenFor(OTHER)), env, deps())).json() as Record<string, any>;

    expect(calls.filter((c) => c.fn === 'config_shared_bundle')).toHaveLength(1);
    expect(calls.filter((c) => c.fn === 'config_viewer_bundle').map((c) => c.auth)).toEqual([tokenFor(USER), tokenFor(OTHER)]);
    expect(first.shorts.publishable_pages).toHaveLength(1);
    expect(second.shorts.publishable_pages).toEqual([]);
    expect(second.rec.enabled).toBe(false);
    expect(second.support_contact_id).toBe(SUPPORT);
  });
});

describe('fails closed: anything not positively valid is a 503, and nothing is cached', () => {
  const cases: Array<[string, Parameters<typeof fakeSupabase>[0]]> = [
    ['a shared answer carrying a per-viewer field', {
      config_shared_bundle: () => ({ ...SHARED, shorts: { ...SHARED.shorts, publishable_pages: [] } }),
    }],
    ['a shared answer with an extra top-level key', {
      config_shared_bundle: () => ({ ...SHARED, can_moderate: true }),
    }],
    ['a shared answer missing a limit', {
      config_shared_bundle: () => ({ ...SHARED, shorts: { ...SHARED.shorts, limits: { max_width: 1 } } }),
    }],
    ['a shared settings row that is missing (nulls)', {
      config_shared_bundle: () => ({ shorts: null, support_contact_id: SUPPORT }),
    }],
    ['a shared 500', {
      config_shared_bundle: () => new Response('boom', { status: 500 }),
    }],
    ['a shared 200 that is not JSON', {
      config_shared_bundle: () => new Response('<!doctype html>', { status: 200 }),
    }],
    ['a per-viewer 500 (callUserRpc resolves on it)', {
      config_viewer_bundle: () => Response.json({ message: 'boom' }, { status: 500 }),
    }],
    ['a per-viewer 200 that is not JSON (callUserRpc turns it into {})', {
      config_viewer_bundle: () => new Response('not json', { status: 200 }),
    }],
    ['a per-viewer answer about another account', {
      config_viewer_bundle: () => viewerAnswer(OTHER),
    }],
    ['a per-viewer answer with a non-boolean flag', {
      config_viewer_bundle: () => ({ ...viewerAnswer(USER), rec: { ...viewerAnswer(USER).rec, enabled: 'yes' } }),
    }],
    ['a per-viewer answer with an unexpected field', {
      config_viewer_bundle: () => ({ ...viewerAnswer(USER), is_admin: true }),
    }],
  ];

  for (const [label, override] of cases) {
    it(label, async () => {
      const kv = fakeKv();
      const { fetchMock } = fakeSupabase(override);
      vi.stubGlobal('fetch', fetchMock);
      const res = await handleConfigBundle(get(), makeEnv(kv), deps());
      expect(res.status).toBe(503);
      expect(await res.json()).toMatchObject({ code: 'CONFIG_UNAVAILABLE' });
      if (label.startsWith('a shared')) expect(kv.store.size).toBe(0);
    });
  }

  it('a network failure on either side is a 503', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('network'); }));
    const res = await handleConfigBundle(get(), makeEnv(), deps());
    expect(res.status).toBe(503);
  });

  it('a poisoned shared cache entry is not served: it is dropped and re-read', async () => {
    const kv = fakeKv();
    kv.store.set(cacheKeys.configShared(), JSON.stringify({
      value: { ...SHARED, publishable_pages: [{ id: PAGE }] }, expiresAt: Date.now() + 60_000,
    }));
    const { calls, fetchMock } = fakeSupabase();
    vi.stubGlobal('fetch', fetchMock);
    const res = await handleConfigBundle(get(tokenFor(OTHER)), makeEnv(kv), deps());
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).shorts.publishable_pages).toEqual([]);
    expect(calls.filter((c) => c.fn === 'config_shared_bundle')).toHaveLength(1);
  });
});

describe('isSharedConfig', () => {
  it('accepts a null support contact (no admin yet) and rejects a non-uuid one', () => {
    expect(isSharedConfig({ ...SHARED, support_contact_id: null })).toBe(true);
    expect(isSharedConfig({ ...SHARED, support_contact_id: 'admin@example.com' })).toBe(false);
  });
});
