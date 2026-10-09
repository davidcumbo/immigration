import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { QueryClient } from '@tanstack/react-query';

const { rpc, getSession } = vi.hoisted(() => ({ rpc: vi.fn(), getSession: vi.fn() }));
vi.mock('./supabase', () => ({
  AUTH_STORAGE_KEY: 'test-auth',
  supabase: { rpc, auth: { getSession } },
}));

import {
  CONFIG_BUNDLE_FRESH_MS, CONFIG_BUNDLE_OFF_RECHECK_MS, CONFIG_BUNDLE_ROUTE,
  invalidateConfigBundle, loadConfigBundle, resetConfigBundle, type ConfigBundleTransport,
} from './configBundle';
import { fetchRecConfig, saveRecPreferences } from './recommendations/client';
import { fetchPathsConfig } from './paths/pathsClient';
import { fetchShortsConfig } from './shortsClient';
import { fetchSupportContactId } from './supportContact';
import { DEFAULT_REC_CONFIG } from './recommendations/types';

const USER = 'a2f6b4d0-2222-4a11-9999-abcdefabcdef';
const OTHER = 'b3f6b4d0-3333-4a11-9999-abcdefabcdef';
const SUPPORT = '82123539-0d8b-4d3c-8e2d-18cd590bda44';
const PAGE = '00000000-0000-4000-8000-000000000301';

const BUNDLE = {
  v: 1,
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

function transport(responses: Array<Response | Error>, opts: { userId?: string | null; now?: () => number } = {}) {
  const fetchMock = vi.fn(async () => {
    const next = responses.length > 1 ? responses.shift()! : responses[0];
    if (next instanceof Error) throw next;
    return next.clone();
  });
  let userId: string | null = opts.userId === undefined ? USER : opts.userId;
  let clock = 1_000_000;
  const t: ConfigBundleTransport & { advance(ms: number): void; signInAs(id: string | null): void } = {
    fetch: fetchMock as unknown as typeof fetch,
    now: opts.now ?? (() => clock),
    session: async () => (userId ? { userId, token: `jwt-${userId}` } : null),
    advance: (ms) => { clock += ms; },
    signInAs: (id) => { userId = id; },
  };
  return { t, fetchMock };
}

const ok = (body: unknown = BUNDLE) => Response.json(body);

beforeEach(() => {
  resetConfigBundle();
  rpc.mockReset();
  getSession.mockReset();
});
afterEach(() => { vi.unstubAllGlobals(); });

describe('loadConfigBundle', () => {
  it('asks the route once with the caller\'s token and shares the answer inside the window', async () => {
    const { t, fetchMock } = transport([ok()]);
    const [a, b] = await Promise.all([loadConfigBundle(t), loadConfigBundle(t)]);
    t.advance(CONFIG_BUNDLE_FRESH_MS - 1);
    const c = await loadConfigBundle(t);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(CONFIG_BUNDLE_ROUTE, expect.objectContaining({
      headers: expect.objectContaining({ Authorization: `Bearer jwt-${USER}` }),
    }));
    expect(a?.supportContactId).toBe(SUPPORT);
    expect(b).toEqual(a);
    expect(c).toEqual(a);
  });

  it('asks again once the window has passed', async () => {
    const { t, fetchMock } = transport([ok()]);
    await loadConfigBundle(t);
    t.advance(CONFIG_BUNDLE_FRESH_MS);
    await loadConfigBundle(t);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('never reuses one account\'s answer for another', async () => {
    const { t, fetchMock } = transport([ok()]);
    await loadConfigBundle(t);
    t.signInAs(OTHER);
    await loadConfigBundle(t);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[1]).toEqual([CONFIG_BUNDLE_ROUTE, expect.objectContaining({
      headers: expect.objectContaining({ Authorization: `Bearer jwt-${OTHER}` }),
    })]);
  });

  it('a visitor with no session gets null without a request', async () => {
    const { t, fetchMock } = transport([ok()], { userId: null });
    expect(await loadConfigBundle(t)).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('invalidateConfigBundle forgets the held answer', async () => {
    const { t, fetchMock } = transport([ok()]);
    await loadConfigBundle(t);
    invalidateConfigBundle();
    await loadConfigBundle(t);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('404 (switch off) is null, and the route is not asked again for ten minutes', async () => {
    const { t, fetchMock } = transport([Response.json({ code: 'CONFIG_BUNDLE_OFF' }, { status: 404 })]);
    expect(await loadConfigBundle(t)).toBeNull();
    t.advance(CONFIG_BUNDLE_FRESH_MS + 1);
    expect(await loadConfigBundle(t)).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    t.advance(CONFIG_BUNDLE_OFF_RECHECK_MS);
    await loadConfigBundle(t);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  const failures: Array<[string, Response | Error]> = [
    ['503', Response.json({ code: 'CONFIG_UNAVAILABLE' }, { status: 503 })],
    ['429', Response.json({ code: 'RATE_LIMITED' }, { status: 429 })],
    ['a network error', new TypeError('offline')],
    ['a 200 that is the SPA shell', new Response('<!doctype html>', { status: 200 })],
    ['a body with the wrong version', Response.json({ ...BUNDLE, v: 2 })],
    ['a body with a non-boolean flag', Response.json({ ...BUNDLE, rec: { ...BUNDLE.rec, enabled: 'yes' } })],
    ['a body missing the Shorts limits', Response.json({ ...BUNDLE, shorts: { ...BUNDLE.shorts, limits: {} } })],
    ['a body with a malformed support id', Response.json({ ...BUNDLE, support_contact_id: 'x' })],
  ];
  for (const [label, response] of failures) {
    it(`${label} is null (the fetchers go direct)`, async () => {
      const { t } = transport([response]);
      expect(await loadConfigBundle(t)).toBeNull();
    });
  }
});

/**
 * The four fetchers, through the default transport: a session from supabase.auth, the route through
 * global fetch, and the direct RPC as the fallback. `rpc` answers only for the function asked.
 */
describe('each fetcher prefers the bundle and falls back to its own direct RPC', () => {
  const DIRECT: Record<string, unknown> = {
    rec_get_config: { enabled: false, learning: false, personalizationAllowed: false, surfaces: {}, onboarded: false, homeFeedSessions: false },
    paths_get_config: { paths_enabled: false, related_videos_enabled: false, path_suggestions_enabled: false, contextual_paths_enabled: false, max_events_per_batch: 20 },
    shorts_get_config: { ...BUNDLE.shorts, publishable_pages: [], can_moderate: false },
    support_contact_id: OTHER,
  };

  beforeEach(() => {
    getSession.mockResolvedValue({ data: { session: { access_token: `jwt-${USER}`, user: { id: USER } } } });
    rpc.mockImplementation(async (fn: string) => (fn in DIRECT ? { data: DIRECT[fn], error: null } : { data: null, error: { message: 'unknown' } }));
  });

  const fetchers: Array<[string, string, () => Promise<unknown>, unknown, unknown]> = [
    ['fetchRecConfig', 'rec_get_config', () => fetchRecConfig(), { ...DEFAULT_REC_CONFIG, ...BUNDLE.rec }, DIRECT.rec_get_config],
    ['fetchPathsConfig', 'paths_get_config', () => fetchPathsConfig(), BUNDLE.paths, DIRECT.paths_get_config],
    ['fetchShortsConfig', 'shorts_get_config', () => fetchShortsConfig(), BUNDLE.shorts, DIRECT.shorts_get_config],
    ['fetchSupportContactId', 'support_contact_id', () => fetchSupportContactId(new QueryClient()), SUPPORT, OTHER],
  ];

  for (const [name, fn, call, fromBundle, fromDirect] of fetchers) {
    it(`${name}: served by the bundle, no direct RPC`, async () => {
      vi.stubGlobal('fetch', vi.fn(async () => ok()));
      expect(await call()).toEqual(fromBundle);
      expect(rpc).not.toHaveBeenCalled();
    });

    for (const [label, response] of [
      ['404', () => Response.json({}, { status: 404 })],
      ['503', () => Response.json({}, { status: 503 })],
      ['an invalid shape', () => Response.json({ v: 1 })],
      ['a network error', () => { throw new TypeError('offline'); }],
    ] as Array<[string, () => Response]>) {
      it(`${name}: ${label} falls back to ${fn}`, async () => {
        vi.stubGlobal('fetch', vi.fn(async () => response()));
        expect(await call()).toEqual(fromDirect);
        expect(rpc).toHaveBeenCalledWith(fn);
      });
    }
  }

  it('the four fetchers of one app load cost ONE request together', async () => {
    const fetchMock = vi.fn(async () => ok());
    vi.stubGlobal('fetch', fetchMock);
    await Promise.all([fetchRecConfig(), fetchPathsConfig(), fetchShortsConfig(), fetchSupportContactId(new QueryClient())]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(rpc).not.toHaveBeenCalled();
  });

  it('saving preferences forgets the held configuration, so the next read reflects the change', async () => {
    const fetchMock = vi.fn(async () => ok());
    vi.stubGlobal('fetch', fetchMock);
    await fetchRecConfig();
    rpc.mockResolvedValueOnce({ data: { personalizedRecommendations: false }, error: null });
    await saveRecPreferences({ personalizedRecommendations: false });
    await fetchRecConfig();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
