// @vitest-environment jsdom
/**
 * The strips around the Home feed (the stories strip, the Shorts row) on a COLD open — the first
 * open of a page lifetime with nothing remembered about the Home aggregator (the first ever, or
 * the first after its one-hour memory expired) — and on a warm one.
 *
 * The real feed hook, the real strips and the real aggregator client run together; only the
 * network is fake. What is counted is every request a strip makes on its own: the stories rows
 * (get_paginated_turismo_posts at the strip's limit), their ranking (rec_recommend 'stories'),
 * the block check (rec_blocked_among), the Shorts row (/api/shorts/viral, or shorts_viral_feed)
 * and its poster tokens (/api/shorts/playback-token).
 *
 * And what the stories strip may draw: never a story whose author the block check has not
 * answered for, unless the ranker vouched for it — whatever is held from the last visit, however
 * slow the aggregator, however the check fails.
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { IsRestoringProvider, QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';

const VIEWER = 'aaaaaaaa-0000-4000-8000-000000000001';
const FUTURE = '2099-01-01T00:00:00Z';
const SESSION = { access_token: 'jwt-test', user: { id: VIEWER } } as unknown as Session;

type HomeAnswer = 'served' | 'off' | 'unavailable' | 'hang';

const net = vi.hoisted(() => ({
  home: 'served' as 'served' | 'off' | 'unavailable' | 'hang',
  /** How long /api/home/page takes to answer (a slow aggregator). */
  homeDelayMs: 0,
  rpc: [] as Array<{ name: string; args: Record<string, unknown> }>,
  fetches: [] as string[],
  /** Authors blocked with the viewer; rec_blocked_among answers only about the ids it was asked. */
  blocked: [] as string[],
  blockedDelayMs: 0,
  /** How rec_blocked_among answers: properly, with an error, or with something that is not ids. */
  blockedAnswer: 'ids' as 'ids' | 'error' | 'malformed',
  /** The stories ranker's answer (it excludes blocked authors server-side). */
  storyOrder: [] as string[],
  /** What get_paginated_turismo_posts answers (null: one story, s9 by u9). */
  rows: null as null | Array<Record<string, unknown>>,
  /** How long get_paginated_turismo_posts takes. */
  rowsDelayMs: 0,
  /** What /api/home/page serves (null: HOME_PAYLOAD), block-filtered as the Worker does. */
  payload: null as null | Record<string, unknown>,
}));

function chain(): unknown {
  // Any PostgREST builder chain (from().select().is().order().range() …) that resolves empty.
  const result = { data: [], error: null };
  const proxy: unknown = new Proxy(function builder() { /* chainable */ }, {
    get: (_target, prop) => (prop === 'then'
      ? (resolve: (value: unknown) => unknown) => Promise.resolve(result).then(resolve)
      : () => proxy),
    apply: () => proxy,
  });
  return proxy;
}

vi.mock('../lib/supabase', () => ({
  AUTH_STORAGE_KEY: 'test-auth',
  supabase: {
    rpc: (name: string, args: Record<string, unknown> = {}) => {
      net.rpc.push({ name, args });
      if (name === 'rec_get_config') return Promise.resolve({ data: {}, error: null });
      if (name === 'rec_recommend') {
        const items = args.p_surface === 'stories' ? net.storyOrder.map((id) => ({ id, score: 1, reason: 'popular' })) : [];
        return Promise.resolve({ data: { items, personalized: false }, error: null });
      }
      if (name === 'rec_blocked_among') {
        const asked = Array.isArray(args.p_ids) ? (args.p_ids as string[]) : [];
        const answer = net.blockedAnswer === 'error'
          ? { data: null, error: { message: 'busy' } }
          : net.blockedAnswer === 'malformed'
            ? { data: asked.filter((id) => net.blocked.includes(id)).map((id) => ({ id })), error: null }
            : { data: asked.filter((id) => net.blocked.includes(id)), error: null };
        return new Promise((resolve) => setTimeout(() => resolve(answer), net.blockedDelayMs));
      }
      if (name === 'feed_viewer_overlay') return Promise.resolve({ data: null, error: null });
      if (name === 'get_paginated_turismo_posts') {
        const answer = { data: net.rows ?? [{ id: 's9', user_id: 'u9', media_url: 'https://cdn.example/s9.webp', created_at: '2026-10-09T09:00:00Z', expires_at: '2099-01-01T00:00:00Z' }], error: null };
        return net.rowsDelayMs > 0
          ? new Promise((resolve) => setTimeout(() => resolve(answer), net.rowsDelayMs))
          : Promise.resolve(answer);
      }
      return Promise.resolve({ data: [], error: null });
    },
    from: () => chain(),
    auth: { getSession: async () => ({ data: { session: { access_token: 'jwt-test' } } }) },
  },
}));
vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ session: { access_token: 'jwt-test', user: { id: 'aaaaaaaa-0000-4000-8000-000000000001' } } }) }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key }) }));
vi.mock('../lib/networkStatus', () => ({ useReconnectEffect: () => undefined }));
// The strip's chrome: not what is under test, and heavy to load.
vi.mock('./HomeFeedShell', () => ({
  StoriesStripFrame: ({ children }: { children: React.ReactNode }) => React.createElement('div', null, children),
  StoriesStripSkeletonCards: () => React.createElement('i', { 'data-skeleton': 'stories' }),
}));
vi.mock('./ui/CoverflowGallery', () => ({
  CoverflowGallery: ({ slides }: { slides: Array<{ id: string }> }) =>
    React.createElement('ul', null, slides.map((slide) => React.createElement('li', { key: slide.id, 'data-story': slide.id }))),
}));
vi.mock('./StoryLightbox', () => ({ StoryLightbox: () => null }));
vi.mock('./StoryComposer', () => ({ StoryComposer: () => null }));

import { useHomeFeed, type HomeFeed } from '../hooks/useHomeFeed';
import { StoriesCoverflow } from './StoriesCoverflow';
import { ViralShortsRow } from './shorts/ViralShortsRow';
import { MemoryRouter } from 'react-router-dom';
import { beginHomeFirstPage, resetHomeAggregator, settleHomeFirstPage, type HomePagePayload } from '../lib/homeAggregatorClient';
import { HOME_STRIP_LIMIT } from '../lib/homeStrips';
import { queryKeys } from '../lib/queryKeys';
import { clearPlaybackTokenCache } from '../lib/shortsClient';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { FEED_QUERY_KEY } from '../lib/feedQuery';
import { __testing as feedInteractionsTesting } from '../lib/feedInteractionMutations';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const HOME_PAYLOAD: HomePagePayload = {
  cursor: null,
  page: { posts: [], turismo: [], journeys: [], events: [], help: [] },
  overlay: { stamped: [], reposted: [], saved: [], blocked: [], order: [], story_order: ['s1'] },
  stories: [{ id: 's1', user_id: 'u1', media_url: 'https://cdn.example/s1.webp', full_name: 'Ana', created_at: '2026-10-09T10:00:00Z', expires_at: FUTURE }],
  shorts: { rows: [{ id: 'sh1', poster_path: 'p/sh1.webp', video_path: 'v/sh1.mp4', page_name: 'Page', likes_count: 3 }], tokens: { sh1: { exp: 4_102_444_800, sig: 'sig' } }, ttl: 1800 },
  reasons: {},
  personalized: false,
  generatedAt: '2026-10-09T10:00:00Z',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/**
 * The aggregator's answer, as the Worker builds it (worker/feed/aggregator.ts): a blocked author's
 * stories are left out of the stories and of their order, and the overlay names who among the
 * authors it carried is blocked — as of the moment it was asked.
 */
function servedPayload(): HomePagePayload {
  const base = (net.payload ?? HOME_PAYLOAD) as HomePagePayload;
  const stories = base.stories.filter((story) => !net.blocked.includes(story.user_id));
  return {
    ...base,
    stories,
    overlay: {
      ...base.overlay,
      blocked: net.blocked.filter((id) => base.stories.some((story) => story.user_id === id)),
      story_order: base.overlay.story_order.filter((id) => stories.some((story) => story.id === id)),
    },
  };
}

const fakeFetch = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  net.fetches.push(url);
  if (url.startsWith('/api/home/page')) {
    if (net.home === 'hang') return new Promise<Response>(() => { /* never answers */ });
    if (net.home === 'off') return json({ code: 'AGGREGATOR_OFF' }, 404);
    if (net.home === 'unavailable') return json({ error: 'busy' }, 503);
    if (net.homeDelayMs > 0) {
      return new Promise<Response>((resolve) => setTimeout(() => resolve(json(servedPayload())), net.homeDelayMs));
    }
    return json(servedPayload());
  }
  if (url.startsWith('/api/feed/page')) return json({ error: 'nope' }, 503);
  if (url.startsWith('/api/shorts/viral')) return json([{ id: 'sh2', poster_path: 'p/sh2.webp', video_path: 'v/sh2.mp4' }]);
  if (url.startsWith('/api/shorts/playback-token')) return json({ tokens: { sh2: { exp: 4_102_444_800, sig: 'minted' } } });
  return json({}, 404);
});

/** Every request a strip made on its own. */
function stripRequests(): string[] {
  const fromRpc = net.rpc
    .filter(({ name, args }) =>
      (name === 'get_paginated_turismo_posts' && args.p_limit === 12)
      || (name === 'rec_recommend' && args.p_surface === 'stories')
      || name === 'rec_blocked_among'
      || name === 'shorts_viral_feed')
    .map(({ name }) => `rpc:${name}`);
  const fromFetch = net.fetches
    .filter((url) => url.startsWith('/api/shorts/viral') || url.startsWith('/api/shorts/playback-token'))
    .map((url) => `fetch:${url.split('?')[0]}`);
  return [...fromRpc, ...fromFetch].sort();
}

/** The feed hook as the Home holds it, for a pull to refresh. */
let feed: HomeFeed | null = null;

function Home() {
  // As on the Home: the feed hook and both strips in one tree, mounted together (the Shorts row
  // here from the first frame — the worst case; on the Home it mounts with the feed's items).
  feed = useHomeFeed({ session: SESSION, t: (key) => key });
  return (
    <MemoryRouter>
      <StoriesCoverflow />
      <ViralShortsRow enabled onSelect={() => undefined} />
    </MemoryRouter>
  );
}

let root: Root | null = null;
let host: HTMLDivElement | null = null;
let client: QueryClient | null = null;

/**
 * A client with the app's own cache times (lib/queryClient.ts): 30 minutes unless a query sets its
 * own — the strip's ranking and block check set 5 (sensitiveQueryOptions).
 */
function appClient(): QueryClient {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: QUERY_TIMING.defaultGcTime, staleTime: QUERY_TIMING.frequentlyChangingStaleTime } },
  });
}

async function render(tree: React.ReactNode) {
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<QueryClientProvider client={client!}>{tree}</QueryClientProvider>);
  });
}

async function mount(tree: React.ReactNode, prime?: (queryClient: QueryClient) => void, queryClient?: QueryClient) {
  client = queryClient ?? new QueryClient({ defaultOptions: { queries: { retry: false } } });
  prime?.(client);
  await render(tree);
}

/** The Home: the feed hook and both strips. `prime` writes into the cache first (a restored copy). */
async function openHome(prime?: (queryClient: QueryClient) => void, queryClient?: QueryClient) {
  await mount(<Home />, prime, queryClient);
}

/** The reader leaves the Home (opens a post): it unmounts, the cache stays. */
function leaveHome() {
  act(() => root?.unmount());
  host?.remove();
  root = null;
  host = null;
  feed = null;
}

/** … and comes back to it, on the same cache. */
async function returnHome() {
  await render(<Home />);
}

/**
 * `minutes` away from the Home, as the cache sees them: every query nothing observes is collected
 * once its own gcTime has run out (TanStack's garbage collection, applied at once), and what is
 * left is that much older.
 */
function timePasses(queryClient: QueryClient, minutes: number) {
  const ms = minutes * 60_000;
  const cache = queryClient.getQueryCache();
  for (const query of cache.getAll()) {
    if (query.getObserversCount() > 0) continue;
    if (query.gcTime <= ms) cache.remove(query);
    else query.setState({ dataUpdatedAt: query.state.dataUpdatedAt - ms });
  }
}

/** Makes the queries under `queryKey` older than their staleTime, as a minute on the Home does. */
function ageQueries(queryClient: QueryClient, queryKey: readonly unknown[]) {
  for (const query of queryClient.getQueryCache().findAll({ queryKey })) {
    query.setState({ dataUpdatedAt: query.state.dataUpdatedAt - 2 * QUERY_TIMING.frequentlyChangingStaleTime });
  }
}

async function wait(ms: number) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
}

const drawn = (storyId: string) => Boolean(host!.querySelector(`[data-story="${storyId}"]`));
const skeleton = () => Boolean(host!.querySelector('[data-skeleton="stories"]'));

/** Watches the strip for `ms`, every 50 ms, and says whether a story was ever on screen. */
async function everDrawn(storyId: string, ms: number): Promise<boolean> {
  let seen = false;
  for (let elapsed = 0; elapsed < ms; elapsed += 50) {
    if (drawn(storyId)) seen = true;
    await wait(50);
  }
  return seen || drawn(storyId);
}

/**
 * Watches the strip for `ms`, every 50 ms: when `storyId` was first on screen (-1: never), whether
 * `never` ever was, and whether the skeleton came back after the strip had been drawn.
 */
async function watchStrip(storyId: string, ms: number, never: string) {
  let firstDrawnAt = -1;
  let neverSeen = false;
  let skeletonAfterDrawn = false;
  for (let elapsed = 0; elapsed <= ms; elapsed += 50) {
    if (drawn(never)) neverSeen = true;
    if (firstDrawnAt < 0 && drawn(storyId)) firstDrawnAt = elapsed;
    if (firstDrawnAt >= 0 && skeleton()) skeletonAfterDrawn = true;
    await wait(50);
  }
  return { firstDrawnAt, neverSeen, skeletonAfterDrawn };
}

const rememberServing = () =>
  window.localStorage.setItem('himmih.home.aggregator', JSON.stringify({ state: 'serving', until: Date.now() + 3_600_000 }));
const holdInReelsCache = (...stories: Array<Record<string, unknown>>) =>
  window.localStorage.setItem('edx_reels_cache', JSON.stringify({ items: stories, timestamp: Date.now() }));

beforeEach(() => {
  resetHomeAggregator();
  clearPlaybackTokenCache();
  window.localStorage.clear();
  net.rpc = [];
  net.fetches = [];
  net.home = 'served';
  net.homeDelayMs = 0;
  net.blocked = [];
  net.blockedDelayMs = 0;
  net.blockedAnswer = 'ids';
  net.storyOrder = [];
  net.rows = null;
  net.rowsDelayMs = 0;
  net.payload = null;
  vi.stubGlobal('fetch', fakeFetch);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  client?.clear();
  root = null;
  host = null;
  client = null;
  feed = null;
  vi.unstubAllGlobals();
  resetHomeAggregator();
});

const OWN_FETCHES = [
  'fetch:/api/shorts/playback-token',
  'fetch:/api/shorts/viral',
  'rpc:get_paginated_turismo_posts',
  'rpc:rec_blocked_among',
  'rpc:rec_recommend',
];

describe('the Home strips on a cold open', () => {
  it('with the aggregator serving, make zero requests of their own and draw what it answered', async () => {
    await openHome();
    await wait(1600); // well past the strips' deadline: nothing is fired late either
    expect(net.fetches.filter((url) => url.startsWith('/api/home/page'))).toHaveLength(1);
    expect(stripRequests()).toEqual([]);
    expect(host!.querySelector('[data-story="s1"]')).not.toBeNull();
    expect(host!.querySelector('a[href="/shorts/sh1"]')).not.toBeNull();
  });

  it.each<HomeAnswer>(['off', 'unavailable'])('with the aggregator %s, fetch exactly as before — at once, not at the deadline', async (answer) => {
    net.home = answer;
    await openHome();
    await wait(300); // far inside the 1.2 s deadline
    expect(stripRequests()).toEqual(OWN_FETCHES);
    await wait(1300);
    expect(stripRequests()).toEqual(OWN_FETCHES); // once each — nothing doubled at the deadline
  });

  it('with the aggregator not answering, wait for it up to the deadline and then fetch on their own', async () => {
    net.home = 'hang';
    await openHome();
    await wait(800);
    expect(stripRequests()).toEqual([]);
    await wait(500); // past 1.2 s: the first wave (rows, ranking, Shorts) has gone out
    expect(stripRequests()).toEqual(expect.arrayContaining(['fetch:/api/shorts/viral', 'rpc:get_paginated_turismo_posts', 'rpc:rec_recommend']));
    await wait(400); // and what depends on it (the block check on those authors, the poster tokens)
    expect(stripRequests()).toEqual(OWN_FETCHES);
  });

  it('remembered as serving, but failing on this load, still fetch on their own', async () => {
    rememberServing();
    net.home = 'unavailable';
    await openHome();
    await wait(300);
    expect(stripRequests()).toEqual(OWN_FETCHES);
  });

  it('remembered as off, the feed does not ask it and the strips fetch at once', async () => {
    window.localStorage.setItem('himmih.home.aggregator', JSON.stringify({ state: 'off', until: Date.now() + 600_000 }));
    await openHome();
    await wait(300);
    expect(net.fetches.filter((url) => url.startsWith('/api/home/page'))).toHaveLength(0);
    expect(stripRequests()).toEqual(OWN_FETCHES);
  });
});

/** A story by an author the viewer has blocked — on the platform, and held from the last visit. */
const BLOCKED_STORY = {
  id: 'sX', user_id: 'uX', media_url: 'https://cdn.example/sX.webp', full_name: 'Blocked',
  created_at: '2026-10-09T08:00:00Z', expires_at: FUTURE,
};
const OPEN_STORY = {
  id: 's9', user_id: 'u9', media_url: 'https://cdn.example/s9.webp', full_name: 'Bea',
  created_at: '2026-10-09T09:00:00Z', expires_at: FUTURE,
};
const NEW_STORY = {
  id: 'sY', user_id: 'uY', media_url: 'https://cdn.example/sY.webp', full_name: 'Yara',
  created_at: '2026-10-09T09:30:00Z', expires_at: FUTURE,
};

describe('a warm open (the aggregator remembered as serving) with stories held from the last visit', () => {
  it('asks nothing of its own while the aggregator answers, and never draws the held copy', async () => {
    rememberServing();
    holdInReelsCache(BLOCKED_STORY);
    net.blocked = ['uX'];
    await openHome();
    expect(await everDrawn('sX', 1600)).toBe(false);
    expect(stripRequests()).toEqual([]);
    expect(drawn('s1')).toBe(true);
  });

  it('with the aggregator slow, waits for it, then checks before drawing anything held', async () => {
    rememberServing();
    holdInReelsCache(BLOCKED_STORY);
    net.homeDelayMs = 2000;
    net.rows = [BLOCKED_STORY, OPEN_STORY];
    net.blocked = ['uX'];
    net.blockedDelayMs = 500;
    await openHome();
    expect(await everDrawn('sX', 3000)).toBe(false);
    expect(drawn('s1')).toBe(true); // the aggregator's answer, once it came
  });
});

describe('the stories strip never draws a story before the block check has answered for its author', () => {
  it('held in the reels cache, with the aggregator hung: never drawn, not even at the strip deadline', async () => {
    holdInReelsCache(BLOCKED_STORY);
    net.home = 'hang';
    net.rows = [BLOCKED_STORY, OPEN_STORY];
    net.blocked = ['uX'];
    net.blockedDelayMs = 500;
    await openHome();
    expect(await everDrawn('sX', 3000)).toBe(false);
    // The strip did fetch on its own after the deadline, and drew what passed the check.
    expect(drawn('s9')).toBe(true);
  });

  it('held in the persisted query, with the aggregator slow (served after 2 s): never drawn', async () => {
    net.homeDelayMs = 2000;
    net.rows = [BLOCKED_STORY, OPEN_STORY];
    net.blocked = ['uX'];
    net.blockedDelayMs = 500;
    await openHome((queryClient) => {
      queryClient.setQueryData(['turismo-stories-strip'], [BLOCKED_STORY], { updatedAt: Date.now() - 10 * 60_000 });
    });
    expect(await everDrawn('sX', 3000)).toBe(false);
    expect(drawn('s1')).toBe(true);
  });

  it('a failed block check draws only what the ranker vouched for (it excludes blocked authors itself)', async () => {
    net.home = 'off';
    net.rows = [BLOCKED_STORY, OPEN_STORY];
    net.blocked = ['uX'];
    net.blockedAnswer = 'error';
    net.storyOrder = ['s9'];
    await openHome();
    expect(await everDrawn('sX', 1800)).toBe(false);
    expect(drawn('s9')).toBe(true);
  });

  it('a malformed block answer is a failed check, never "nobody is blocked"', async () => {
    // No ranking either: nothing vouches for any story, so only the block check could clear one.
    net.home = 'off';
    net.rows = [BLOCKED_STORY, OPEN_STORY];
    net.blocked = ['uX'];
    net.blockedAnswer = 'malformed';
    await openHome();
    expect(await everDrawn('sX', 1800)).toBe(false);
    expect(host!.querySelector('[data-story]')).toBeNull();
    expect(host!.textContent ?? '').not.toContain('noStoriesYet');
  });

  it('a failed block check with nothing vouched for draws no story at all, and no "no stories yet" prompt', async () => {
    net.home = 'off';
    net.rows = [BLOCKED_STORY, OPEN_STORY];
    net.blocked = ['uX'];
    net.blockedAnswer = 'error';
    await openHome();
    expect(await everDrawn('sX', 1800)).toBe(false);
    expect(host!.querySelector('[data-story]')).toBeNull();
    expect(host!.textContent ?? '').not.toContain('noStoriesYet');
  });

  it('once drawn, a later first page (a refresh) does not put the skeleton back', async () => {
    await openHome();
    await wait(300);
    expect(drawn('s1')).toBe(true);
    act(() => { beginHomeFirstPage(); });
    await wait(200);
    expect(drawn('s1')).toBe(true);
    expect(skeleton()).toBe(false);
  });
});

describe('the stories strip after it is drawn', () => {
  it('a refetch that brings new authors keeps the checked stories, and holds the new ones until their check answers', async () => {
    net.home = 'off';
    net.rows = [OPEN_STORY];
    net.blocked = ['uX'];
    await openHome();
    await wait(400);
    expect(drawn('s9')).toBe(true);

    // The next copy of the rows brings two authors nobody has checked: one blocked, one not.
    net.rows = [OPEN_STORY, BLOCKED_STORY, NEW_STORY];
    net.blockedDelayMs = 600;
    await act(async () => { await client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    await wait(150);
    // While their check is on its way: the checked story stays, no skeleton, nothing unchecked.
    expect(drawn('s9')).toBe(true);
    expect(skeleton()).toBe(false);
    expect(drawn('sY')).toBe(false);
    expect(await everDrawn('sX', 1200)).toBe(false);
    // Checked: the open one appears, the blocked one never did.
    expect(drawn('sY')).toBe(true);
    expect(drawn('s9')).toBe(true);
    expect(stripRequests().filter((request) => request === 'rpc:rec_blocked_among')).toHaveLength(2);
  });
});

describe('the stories strip, seeded by the aggregator (no feed mounted: the strip alone)', () => {
  const S1 = HOME_PAYLOAD.stories[0];
  const S2 = { id: 's2', user_id: 'u2', media_url: 'https://cdn.example/s2.webp', full_name: 'Rui', created_at: '2026-10-09T09:45:00Z', expires_at: FUTURE };

  /** What seedHomeStrips leaves behind, with the block answer under another author set than the strip's. */
  function seeded(stories: Array<Record<string, unknown>>) {
    return (queryClient: QueryClient) => {
      settleHomeFirstPage(beginHomeFirstPage(), 'served');
      queryClient.setQueryData(['turismo-stories-strip'], stories);
      queryClient.setQueryData(queryKeys.recommendations.surface(VIEWER, 'stories', HOME_STRIP_LIMIT), {
        surface: 'stories', personalized: false,
        items: [S1.id, S2.id].map((id) => ({ id, score: 0, reason: 'popular' })),
      });
      // Seeded for [u1, u2, u3]: a story by u3 was active when the page was answered and has
      // expired since, so the strip's own author set ([u1, u2]) has no answer of its own.
      queryClient.setQueryData(queryKeys.recommendations.blockedAmong(VIEWER, 'stories', ['u1', 'u2', 'u3']), new Set<string>());
    };
  }

  it('draws the stories the seeded order vouched for, and asks for nothing', async () => {
    await mount(<MemoryRouter><StoriesCoverflow /></MemoryRouter>, seeded([S1, S2]));
    await wait(1500);
    expect(drawn('s1')).toBe(true);
    expect(drawn('s2')).toBe(true);
    expect(stripRequests()).toEqual([]);
  });

  it('never draws a held story nothing vouched for and no answer covers — and does not ask about it', async () => {
    await mount(<MemoryRouter><StoriesCoverflow /></MemoryRouter>, seeded([S1, S2, BLOCKED_STORY]));
    expect(await everDrawn('sX', 1600)).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(drawn('s2')).toBe(true);
    expect(stripRequests()).toEqual([]);
  });

  it('holding no copy of the stories at all, asks for them itself, then their block check — never the order', async () => {
    // "served" for this page lifetime, but nothing of the seed is in the cache any more and no
    // copy is held anywhere (no reels cache): nothing will come unless the strip asks.
    net.rows = [OPEN_STORY, BLOCKED_STORY];
    net.blocked = ['uX'];
    await mount(<MemoryRouter><StoriesCoverflow /></MemoryRouter>, () => { settleHomeFirstPage(beginHomeFirstPage(), 'served'); });
    const strip = await watchStrip('s9', 2500, 'sX');
    expect(strip.neverSeen).toBe(false);
    expect(strip.firstDrawnAt).toBeGreaterThanOrEqual(0);
    expect(stripRequests()).toEqual(['rpc:get_paginated_turismo_posts', 'rpc:rec_blocked_among']);
    expect(net.rpc.find(({ name }) => name === 'rec_blocked_among')?.args.p_ids).toEqual(['u9', 'uX']);
  });

  it('a seed with no stories says "no stories yet" after its deadline, asking nothing', async () => {
    await mount(<MemoryRouter><StoriesCoverflow /></MemoryRouter>, (queryClient) => {
      settleHomeFirstPage(beginHomeFirstPage(), 'served');
      queryClient.setQueryData(['turismo-stories-strip'], []);
    });
    await wait(1500);
    expect(skeleton()).toBe(false);
    expect(host!.textContent ?? '').toContain('noStoriesYet');
    expect(stripRequests()).toEqual([]);
  });
});

describe('back on the Home after a while away (the seed\'s per-viewer half collected, its stories still held)', () => {
  // The flow found in review (round 2): open a post from the Home, stay 5–30 minutes, like
  // something in the last minute, go back. The strip's ranking and block answer (5-minute gcTime,
  // sensitiveQueryOptions) are collected; its stories and the feed (30 minutes) are not, and the
  // like made the feed look fresh, so no new first page begins — nothing will seed the strip again.
  const S1 = HOME_PAYLOAD.stories[0];
  const PAGE_WITH_X: HomePagePayload = {
    ...HOME_PAYLOAD,
    overlay: { ...HOME_PAYLOAD.overlay, story_order: ['s1', 'sX'] },
    stories: [S1, BLOCKED_STORY],
  };

  /**
   * A served open, holding last visit's copy with the page's authors (the usual case on a quiet
   * platform: the strip's own block-check query is then the very one the page seeds, so it keeps
   * the strip's 5-minute gcTime). Then `minutes` on a post, where the reader (with `block`) blocks
   * uX — UserActionMenu invalidates the recommendations — and (with `like`) likes the post in the
   * last minute.
   */
  async function awayFromHome(minutes: number, { like, block }: { like: boolean; block: boolean }) {
    net.payload = PAGE_WITH_X;
    holdInReelsCache(S1, BLOCKED_STORY);
    await openHome(undefined, appClient());
    await wait(300);
    expect(drawn('s1')).toBe(true);
    expect(drawn('sX')).toBe(true); // nobody is blocked yet
    expect(stripRequests()).toEqual([]);

    leaveHome();
    if (block) {
      net.blocked = ['uX'];
      await act(async () => { await client!.invalidateQueries({ queryKey: queryKeys.recommendations.all }); });
    }
    timePasses(client!, minutes);
    if (like) feedInteractionsTesting.adjustFeedCounter(client!, 'p1', 'likes', 1);
    net.rpc = [];
    net.fetches = [];
  }

  const homePages = () => net.fetches.filter((url) => url.startsWith('/api/home/page'));

  it('is the state found in review: the ranking and the block answer are gone, the stories and the feed are not', async () => {
    await awayFromHome(6, { like: true, block: true });
    expect(client!.getQueryData(queryKeys.recommendations.surface(VIEWER, 'stories', HOME_STRIP_LIMIT))).toBeUndefined();
    expect(client!.getQueryData(queryKeys.recommendations.blockedAmong(VIEWER, 'stories', ['u1', 'uX']))).toBeUndefined();
    expect(client!.getQueryData(['turismo-stories-strip'])).toHaveLength(2);
    expect(client!.getQueryData(FEED_QUERY_KEY)).toBeDefined();
  });

  it('with a like in the last minute: draws again within the deadline, asking only its block check, never the author blocked meanwhile', async () => {
    await awayFromHome(6, { like: true, block: true });
    await returnHome();
    const strip = await watchStrip('s1', 2500, 'sX');
    expect(homePages()).toHaveLength(0); // the flow: no first page began
    expect(strip.neverSeen).toBe(false);
    expect(strip.firstDrawnAt).toBeGreaterThanOrEqual(0);
    expect(strip.firstDrawnAt).toBeLessThanOrEqual(2500);
    expect(drawn('s1')).toBe(true);
    // One request of its own, about exactly the authors it holds.
    expect(stripRequests()).toEqual(['rpc:rec_blocked_among']);
    expect(net.rpc.find(({ name }) => name === 'rec_blocked_among')?.args.p_ids).toEqual(['u1', 'uX']);
  });

  it('if that block check fails: no endless skeleton, no "no stories yet", nothing unchecked drawn, and no retry loop', async () => {
    await awayFromHome(6, { like: true, block: true });
    net.blockedAnswer = 'error';
    await returnHome();
    const strip = await watchStrip('s1', 2500, 'sX');
    expect(strip.neverSeen).toBe(false);
    expect(strip.firstDrawnAt).toBe(-1);
    expect(skeleton()).toBe(false);
    expect(host!.textContent ?? '').not.toContain('noStoriesYet');
    expect(stripRequests()).toEqual(['rpc:rec_blocked_among']);
  });

  it('without the like: the feed checks its head, the page seeds the strip again, and the strip asks nothing itself', async () => {
    await awayFromHome(6, { like: false, block: true });
    await returnHome();
    const strip = await watchStrip('s1', 2500, 'sX');
    expect(homePages()).toHaveLength(1);
    expect(strip.neverSeen).toBe(false);
    expect(strip.firstDrawnAt).toBeGreaterThanOrEqual(0);
    expect(stripRequests()).toEqual([]);
  });

  it.each([2, 6])('when the page had no stories (%i minutes away, a like in the last one): "no stories yet", not an endless skeleton, asking nothing', async (minutes) => {
    // A quiet platform: every story has expired (two days), so the page seeded an empty strip.
    net.payload = { ...HOME_PAYLOAD, overlay: { ...HOME_PAYLOAD.overlay, story_order: [] }, stories: [] };
    await openHome(undefined, appClient());
    await wait(300);
    expect(host!.textContent ?? '').toContain('noStoriesYet');
    leaveHome();
    timePasses(client!, minutes);
    feedInteractionsTesting.adjustFeedCounter(client!, 'p1', 'likes', 1);
    net.rpc = [];
    net.fetches = [];

    await returnHome();
    await wait(1500); // past the strip's deadline
    expect(skeleton()).toBe(false);
    expect(host!.textContent ?? '').toContain('noStoriesYet');
    expect(homePages()).toHaveLength(0);
    expect(stripRequests()).toEqual([]);
  });

  it('back within five minutes (nothing collected yet): draws at once and asks nothing', async () => {
    await awayFromHome(2, { like: true, block: false });
    await returnHome();
    expect(drawn('s1')).toBe(true);
    await wait(1600); // past every deadline of the strip
    expect(drawn('s1')).toBe(true);
    expect(homePages()).toHaveLength(0);
    expect(stripRequests()).toEqual([]);
  });

  it('runs no clock of its own while the cache is being restored: a slow restore does not make it ask in parallel with the page', async () => {
    // A page load with "serving" remembered and last visit's copy held, while the persisted cache
    // takes longer than every deadline to restore (no query may run until it has).
    rememberServing();
    holdInReelsCache(S1, BLOCKED_STORY);
    net.payload = PAGE_WITH_X;
    net.blocked = ['uX'];
    client = appClient();
    let finishRestore: () => void = () => undefined;
    function Restoring({ children }: { children: React.ReactNode }) {
      const [restoring, setRestoring] = React.useState(true);
      finishRestore = () => setRestoring(false);
      return <IsRestoringProvider value={restoring}>{children}</IsRestoringProvider>;
    }
    await render(<Restoring><Home /></Restoring>);
    expect(await everDrawn('sX', 2000)).toBe(false);
    expect(net.fetches).toEqual([]);
    expect(net.rpc).toEqual([]);
    act(() => finishRestore());
    expect(await everDrawn('sX', 1600)).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(homePages()).toHaveLength(1);
    expect(stripRequests()).toEqual([]);
  });
});

describe('a page that lands after the strip asked on its own', () => {
  it('wins: the strip\'s late answers do not replace it, and the strip never goes back to its skeleton', async () => {
    net.homeDelayMs = 1500; // past the strips' 1.2 s wait: they ask on their own
    net.rows = [NEW_STORY]; // what they get: a story the page does not carry …
    net.rowsDelayMs = 500; // … landing at about 1.7 s, after the page
    await openHome();
    const strip = await watchStrip('s1', 3500, 'sY');
    expect(strip.firstDrawnAt).toBeGreaterThanOrEqual(0);
    expect(strip.skeletonAfterDrawn).toBe(false);
    expect(strip.neverSeen).toBe(false);
    expect(drawn('s1')).toBe(true);
  });
});

describe('with the aggregator off or failing, a later first page', () => {
  it.each<HomeAnswer>(['off', 'unavailable'])('(%s) refetches nothing of the strips: a pull to refresh is the feed\'s alone, as before the aggregator', async (answer) => {
    net.home = answer;
    await openHome();
    await wait(400);
    expect(stripRequests()).toEqual(OWN_FETCHES);
    // Later (everything the strips hold has gone stale), the reader pulls to refresh.
    ageQueries(client!, ['turismo-stories-strip']);
    ageQueries(client!, queryKeys.recommendations.all);
    ageQueries(client!, ['shorts-viral-row']);
    await act(async () => { await feed!.refresh(); });
    await wait(1500);
    expect(stripRequests()).toEqual(OWN_FETCHES);
  });
});
