import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';

const { rpc, getSession } = vi.hoisted(() => ({ rpc: vi.fn(), getSession: vi.fn() }));
vi.mock('./supabase', () => ({
  AUTH_STORAGE_KEY: 'test-auth',
  supabase: { rpc, auth: { getSession } },
}));

import {
  CONFIG_BUNDLE_FAILURE_PAUSE_MS, CONFIG_BUNDLE_OFF_RECHECK_MS, CONFIG_BUNDLE_ROUTE,
  loadConfigPart, resetConfigBundle, type ConfigBundleTransport, type ConfigPart,
} from './configBundle';
import { fetchRecConfig } from './recommendations/client';
import { fetchPathsConfig, isPathsConfigFallback } from './paths/pathsClient';
import { fetchShortsConfig } from './shortsClient';
import { fetchSupportContactId } from './supportContact';
import { DEFAULT_REC_CONFIG } from './recommendations/types';

const USER = 'a2f6b4d0-2222-4a11-9999-abcdefabcdef';
const OTHER = 'b3f6b4d0-3333-4a11-9999-abcdefabcdef';
const SUPPORT = '82123539-0d8b-4d3c-8e2d-18cd590bda44';
const PAGE = '00000000-0000-4000-8000-000000000301';

/** What the route answers for each part (worker/configBundle.ts), keyed as in its answer. */
const PARTS = {
  rec: {
    enabled: true, learning: true, personalizationAllowed: true,
    surfaces: { home_feed: true }, onboarded: true, homeFeedSessions: false,
  },
  paths: {
    paths_enabled: true, related_videos_enabled: true, path_suggestions_enabled: false,
    contextual_paths_enabled: true, max_events_per_batch: 25,
  },
  shorts: {
    enabled: true, publishing_enabled: true, processing_enabled: false, sponsored_enabled: false,
    limits: {
      max_duration_seconds: 120, max_source_bytes: 1000, max_width: 1080, max_height: 1920,
      max_frame_rate: 30, caption_max_chars: 500, upload_ttl_seconds: 600,
    },
    publishable_pages: [{ id: PAGE, name: 'Page', logo_url: null, category: null, suspended: false }],
    can_moderate: true,
  },
  support_contact_id: SUPPORT,
};
const KEY: Record<ConfigPart, keyof typeof PARTS> = { rec: 'rec', paths: 'paths', shorts: 'shorts', support: 'support_contact_id' };

/** The route as the Worker answers it: exactly `v` and the parts the URL asked for. */
function route(input: RequestInfo | URL): Response {
  const asked = new URL(String(input), 'https://immitrip.com').searchParams.get('parts')!.split(',') as ConfigPart[];
  return Response.json(Object.fromEntries([['v', 1], ...asked.map((part) => [KEY[part], PARTS[KEY[part]]])]));
}

function transport(answer: (input: RequestInfo | URL) => Response | Error = route, opts: { signedIn?: boolean } = {}) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const next = answer(input);
    if (next instanceof Error) throw next;
    return next;
  });
  let clock = 1_000_000;
  let signedIn = opts.signedIn ?? true;
  const t: ConfigBundleTransport & { advance(ms: number): void; signOut(): void } = {
    fetch: fetchMock as unknown as typeof fetch,
    now: () => clock,
    session: async () => (signedIn ? { token: `jwt-${USER}` } : null),
    advance: (ms) => { clock += ms; },
    signOut: () => { signedIn = false; },
  };
  return { t, fetchMock };
}

const askedParts = (fetchMock: ReturnType<typeof vi.fn>, call = 0) =>
  new URL(String(fetchMock.mock.calls[call][0]), 'https://immitrip.com').searchParams.get('parts');

beforeEach(() => {
  resetConfigBundle();
  rpc.mockReset();
  getSession.mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('loadConfigPart', () => {
  it('asks the route for exactly its own part, with the caller\'s token', async () => {
    const { t, fetchMock } = transport();
    expect(await loadConfigPart('rec', t)).toEqual({ value: PARTS.rec });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(`${CONFIG_BUNDLE_ROUTE}?parts=rec`, expect.objectContaining({
      method: 'GET',
      headers: expect.objectContaining({ Authorization: `Bearer jwt-${USER}` }),
    }));
  });

  it('parts asked for in the same task share ONE request, and each gets its own value', async () => {
    const { t, fetchMock } = transport();
    const [support, rec] = await Promise.all([loadConfigPart('support', t), loadConfigPart('rec', t)]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(askedParts(fetchMock)).toBe('rec,support');
    expect(rec).toEqual({ value: PARTS.rec });
    expect(support).toEqual({ value: SUPPORT });
  });

  it('parts asked for in different tasks are separate requests', async () => {
    const { t, fetchMock } = transport();
    await loadConfigPart('rec', t);
    await loadConfigPart('paths', t);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect([askedParts(fetchMock, 0), askedParts(fetchMock, 1)]).toEqual(['rec', 'paths']);
  });

  it('holds NO answer once its request settles: the next read asks again (React Query alone decides freshness)', async () => {
    const { t, fetchMock } = transport();
    await loadConfigPart('rec', t);
    await loadConfigPart('rec', t);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('a visitor with no session gets null, without a request', async () => {
    const { t, fetchMock } = transport(route, { signedIn: false });
    expect(await loadConfigPart('shorts', t)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('a null support contact is a value, not a fallback', async () => {
    const { t } = transport(() => Response.json({ v: 1, support_contact_id: null }));
    expect(await loadConfigPart('support', t)).toEqual({ value: null });
  });

  for (const status of [404, 405]) {
    it(`${status} (switch off) is null, and the route is not asked again for ten minutes`, async () => {
      const { t, fetchMock } = transport(() => Response.json({ code: 'CONFIG_BUNDLE_OFF' }, { status }));
      expect(await loadConfigPart('rec', t)).toBeNull();
      t.advance(CONFIG_BUNDLE_OFF_RECHECK_MS - 1);
      expect(await loadConfigPart('paths', t)).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      t.advance(1);
      await loadConfigPart('rec', t);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  }

  const failures: Array<[string, () => Response | Error]> = [
    ['503', () => Response.json({ code: 'CONFIG_UNAVAILABLE' }, { status: 503 })],
    // The status decides, not only the shape: an error answer carrying a valid-looking body is a failure.
    ['a 500 whose body is a valid answer', () => Response.json({ v: 1, rec: PARTS.rec }, { status: 500 })],
    ['a 503 whose body is a valid answer', () => Response.json({ v: 1, rec: PARTS.rec }, { status: 503 })],
    ['a 206 whose body is a valid answer', () => Response.json({ v: 1, rec: PARTS.rec }, { status: 206 })],
    ['429', () => Response.json({ code: 'RATE_LIMITED' }, { status: 429 })],
    ['400', () => Response.json({ code: 'INVALID_PARTS' }, { status: 400 })],
    ['401', () => Response.json({ code: 'UNAUTHORIZED' }, { status: 401 })],
    ['a network error', () => new TypeError('offline')],
    ['a 200 that is the SPA shell', () => new Response('<!doctype html>', { status: 200 })],
    ['a body with the wrong version', () => Response.json({ v: 2, rec: PARTS.rec })],
    ['a body without the asked part', () => Response.json({ v: 1 })],
    ['a body with a part that was not asked for', () => Response.json({ v: 1, rec: PARTS.rec, paths: PARTS.paths })],
    ['a body with a non-boolean flag', () => Response.json({ v: 1, rec: { ...PARTS.rec, enabled: 'yes' } })],
  ];
  for (const [label, answer] of failures) {
    it(`${label} is null, and the route rests a minute`, async () => {
      const { t, fetchMock } = transport(answer);
      expect(await loadConfigPart('rec', t)).toBeNull();
      t.advance(CONFIG_BUNDLE_FAILURE_PAUSE_MS - 1);
      expect(await loadConfigPart('rec', t)).toBeNull();
      expect(fetchMock).toHaveBeenCalledTimes(1);
      t.advance(1);
      await loadConfigPart('rec', t);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  }

  it.each([
    ['shorts without limits', 'shorts', { v: 1, shorts: { ...PARTS.shorts, limits: {} } }],
    ['shorts with a page that is not a uuid', 'shorts', { v: 1, shorts: { ...PARTS.shorts, publishable_pages: [{ id: 'x', name: null, logo_url: null, category: null, suspended: false }] } }],
    ['paths with a missing flag', 'paths', { v: 1, paths: { paths_enabled: true } }],
    ['a malformed support id', 'support', { v: 1, support_contact_id: 'x' }],
  ] as Array<[string, ConfigPart, unknown]>)('%s is null', async (_label, part, body) => {
    const { t } = transport(() => Response.json(body));
    expect(await loadConfigPart(part, t)).toBeNull();
  });
});

/**
 * The four fetchers, through the default transport: the session from supabase.auth, the route through
 * global fetch, and their own direct RPC as the fallback. `rpc` answers only for the function asked.
 */
describe('each fetcher asks for its own part and falls back to its own direct RPC', () => {
  const DIRECT: Record<string, unknown> = {
    rec_get_config: { enabled: false, learning: false, personalizationAllowed: false, surfaces: {}, onboarded: false, homeFeedSessions: false },
    paths_get_config: { paths_enabled: false, related_videos_enabled: false, path_suggestions_enabled: false, contextual_paths_enabled: false, max_events_per_batch: 20 },
    shorts_get_config: { ...PARTS.shorts, publishable_pages: [], can_moderate: false },
    support_contact_id: OTHER,
  };

  beforeEach(() => {
    getSession.mockResolvedValue({ data: { session: { access_token: `jwt-${USER}`, user: { id: USER } } } });
    rpc.mockImplementation(async (fn: string) => (fn in DIRECT ? { data: DIRECT[fn], error: null } : { data: null, error: { message: 'unknown' } }));
  });

  const fetchers: Array<[string, ConfigPart, string, () => Promise<unknown>, unknown, unknown]> = [
    ['fetchRecConfig', 'rec', 'rec_get_config', () => fetchRecConfig(), { ...DEFAULT_REC_CONFIG, ...PARTS.rec }, DIRECT.rec_get_config],
    ['fetchPathsConfig', 'paths', 'paths_get_config', () => fetchPathsConfig(), PARTS.paths, DIRECT.paths_get_config],
    ['fetchShortsConfig', 'shorts', 'shorts_get_config', () => fetchShortsConfig(), PARTS.shorts, DIRECT.shorts_get_config],
    ['fetchSupportContactId', 'support', 'support_contact_id', () => fetchSupportContactId(new QueryClient()), SUPPORT, OTHER],
  ];

  for (const [name, part, fn, call, fromRoute, fromDirect] of fetchers) {
    it(`${name}: served by the route for part '${part}' only, no direct RPC`, async () => {
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => route(input));
      vi.stubGlobal('fetch', fetchMock);
      expect(await call()).toEqual(fromRoute);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(askedParts(fetchMock)).toBe(part);
      expect(rpc).not.toHaveBeenCalled();
    });

    for (const [label, response] of [
      ['404', () => Response.json({}, { status: 404 })],
      ['503', () => Response.json({}, { status: 503 })],
      ['an invalid shape', () => Response.json({ v: 1 })],
      ['a network error', () => { throw new TypeError('offline'); }],
    ] as Array<[string, () => Response]>) {
      it(`${name}: ${label} falls back to ${fn} and nothing else`, async () => {
        vi.stubGlobal('fetch', vi.fn(async () => response()));
        expect(await call()).toEqual(fromDirect);
        expect(rpc).toHaveBeenCalledTimes(1);
        expect(rpc).toHaveBeenCalledWith(fn);
      });
    }

    it(`${name}: a visitor goes direct without asking the route`, async () => {
      getSession.mockResolvedValue({ data: { session: null } });
      const fetchMock = vi.fn(async (input: RequestInfo | URL) => route(input));
      vi.stubGlobal('fetch', fetchMock);
      await call();
      expect(fetchMock).not.toHaveBeenCalled();
      expect(rpc).toHaveBeenCalledWith(fn);
    });
  }

  it('fetchPathsConfig: a failed read is the shared fallback object, a real answer never is', async () => {
    // The Shorts rail must not take a failed read for "this viewer has no Paths".
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => route(input)));
    expect(isPathsConfigFallback(await fetchPathsConfig())).toBe(false);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 503 })));
    expect(isPathsConfigFallback(await fetchPathsConfig())).toBe(false);
    rpc.mockImplementation(async () => ({ data: null, error: { message: 'down' } }));
    expect(isPathsConfigFallback(await fetchPathsConfig())).toBe(true);
  });

  it('the four fetchers started together cost ONE request', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => route(input));
    vi.stubGlobal('fetch', fetchMock);
    const [rec, paths, shorts, support] = await Promise.all([
      fetchRecConfig(), fetchPathsConfig(), fetchShortsConfig(), fetchSupportContactId(new QueryClient()),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(askedParts(fetchMock)).toBe('rec,paths,shorts,support');
    expect([rec, paths, shorts, support]).toEqual([{ ...DEFAULT_REC_CONFIG, ...PARTS.rec }, PARTS.paths, PARTS.shorts, SUPPORT]);
    expect(rpc).not.toHaveBeenCalled();
  });
});
