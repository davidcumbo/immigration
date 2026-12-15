// @vitest-environment jsdom
/**
 * The strips around the Home feed — the stories strip and the Shorts row — with the real feed hook,
 * the real strips and the real aggregator client running together; only the network is fake.
 *
 * TIME. Every answer takes about as long as it does in production (`net.latency`), on a fake clock
 * the tests move in 25 ms steps, each inside act() (`advance`): a timer that fires, the answer it
 * brings and the render it causes land in the step they would land in a browser, so what is around
 * a deadline is decided by the latencies written here, never by how busy the machine is.
 *
 * What is counted is every request a strip makes on its own: the stories rows
 * (get_paginated_turismo_posts at the strip's limit), their ranking
 * (`GET /api/rec/suggest?surface=stories`), the block check (rec_blocked_among), the Shorts
 * row (/api/shorts/viral, or shorts_viral_feed) and its poster tokens (/api/shorts/playback-token).
 *
 * And what the stories strip may draw: never a story by an author blocked with the viewer, and never
 * one whose author no standing block answer covers unless a fresh ranking vouched for it — whatever
 * is held from the last visit, however slow the aggregator, however the check fails, whichever first
 * page lands last, and however recently the viewer blocked someone.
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

/** One request, as the fake network saw it: when it was asked, and when it was answered (Infinity: never). */
interface Asked { name: string; args: Record<string, unknown>; at: number; until: number }

const net = vi.hoisted(() => ({
  home: 'served' as 'served' | 'off' | 'unavailable' | 'hang',
  /** How long each served /api/home/page takes, in the order they are asked; then `homeDelayMs`. */
  homeDelays: [] as number[],
  homeDelayMs: 300,
  /**
   * The Worker's per-viewer page cache (worker/feed/api.ts: ten seconds in production): a page asked
   * within this long of the last one assembled IS that one. 0: off.
   */
  workerCacheMs: 0,
  lastAssembled: null as null | { payload: HomePagePayload; at: number },
  /** Roughly production's, from the device: what makes the deadline tests mean something. */
  latency: { rows: 150, ranking: 350, block: 100, shorts: 150, tokens: 100, home: 80, other: 50 },
  asked: [] as Array<{ name: string; args: Record<string, unknown>; at: number; until: number }>,
  /** Accounts blocked with the viewer, on the server; rec_blocked_among answers only about the ids it was asked. */
  blocked: [] as string[],
  /** How rec_blocked_among answers: properly, with an error, or with something that is not ids. */
  blockedAnswer: 'ids' as 'ids' | 'error' | 'malformed',
  /** The stories ranker's answer (it leaves blocked authors out on the server). */
  storyOrder: [] as string[],
  /** What get_paginated_turismo_posts answers (null: one story, s9 by u9). */
  rows: null as null | Array<Record<string, unknown>>,
  /** What /api/home/page serves (null: HOME_PAYLOAD), block-filtered as the Worker does. */
  payload: null as null | HomePagePayload,
}));

/** Answers `value()` after `ms` on the fake clock (Infinity: never), and fails when `signal` aborts, as fetch does. */
const answerAfter = vi.hoisted(() => <T,>(entry: { until: number }, value: () => T, ms: number, signal?: AbortSignal | null) =>
  new Promise<T>((resolve, reject) => {
    const timer = Number.isFinite(ms) ? setTimeout(() => { entry.until = Date.now(); resolve(value()); }, ms) : null;
    signal?.addEventListener('abort', () => {
      if (timer) clearTimeout(timer);
      reject(new DOMException('The operation was aborted.', 'AbortError'));
    });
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
      const entry = { name, args, at: Date.now(), until: Number.POSITIVE_INFINITY };
      net.asked.push(entry);
      const reply = (value: unknown, ms: number) => answerAfter(entry, () => value, ms);
      if (name === 'rec_recommend') {
        const items = args.p_surface === 'stories' ? net.storyOrder.map((id) => ({ id, score: 1, reason: 'popular' })) : [];
        return reply({ data: { items, personalized: false }, error: null }, net.latency.ranking);
      }
      if (name === 'rec_blocked_among') {
        const ids = Array.isArray(args.p_ids) ? (args.p_ids as string[]) : [];
        const blocked = ids.filter((id) => net.blocked.includes(id));
        const answer = net.blockedAnswer === 'error'
          ? { data: null, error: { message: 'busy' } }
          : { data: net.blockedAnswer === 'malformed' ? blocked.map((id) => ({ id })) : blocked, error: null };
        return reply(answer, net.latency.block);
      }
      if (name === 'block_user') {
        net.blocked = [...net.blocked, String(args.p_user_id)];
        return reply({ data: null, error: null }, net.latency.other);
      }
      if (name === 'get_paginated_turismo_posts') {
        const rows = net.rows ?? [{ id: 's9', user_id: 'u9', media_url: 'https://cdn.example/s9.webp', created_at: '2026-10-09T09:00:00Z', expires_at: '2099-01-01T00:00:00Z' }];
        return reply({ data: rows, error: null }, net.latency.rows);
      }
      return reply({ data: name === 'rec_get_config' ? {} : [], error: null }, net.latency.other);
    },
    from: () => chain(),
    // The session supabase-js holds, as lib/freshAccessToken.ts reads it for the Worker routes: the viewer's.
    auth: { getSession: async () => ({ data: { session: { access_token: 'jwt-test', user: { id: 'aaaaaaaa-0000-4000-8000-000000000001' } } } }) },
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
/** Every story the strip committed to the screen, frame by frame — the first frame too, before any effect has run. */
const committedStories = vi.hoisted(() => new Set<string>());
vi.mock('./ui/CoverflowGallery', () => ({
  CoverflowGallery: ({ slides, onSelect }: { slides: Array<{ id: string }>; onSelect: (slide: { id: string }, index: number, rect: null) => void }) => {
    React.useLayoutEffect(() => { slides.forEach((slide) => committedStories.add(slide.id)); });
    return React.createElement('ul', null, slides.map((slide, index) =>
      React.createElement('li', { key: slide.id, 'data-story': slide.id, onClick: () => onSelect(slide, index, null) })));
  },
}));
// The story viewer as the real one keeps it (components/StoryLightbox.tsx): the list it was handed is
// frozen while a story is open, what it may still show of it is the real rule (lib/storiesStrip.ts),
// and it closes when the story being read is withdrawn. Its chrome is not what is under test.
vi.mock('./StoryLightbox', async () => {
  const { lightboxStoriesAllowed } = await import('../lib/storiesStrip');
  const { useSessionBlocks } = await import('../hooks/useSessionBlocks');
  type Props = { stories: Array<{ id: string; user_id: string }>; activeId: string | null; allowance?: Parameters<typeof lightboxStoriesAllowed>[2]; onClose: () => void };
  function StoryLightbox({ stories, activeId, allowance, onClose }: Props) {
    const frozen = React.useRef(stories);
    if (activeId === null || !frozen.current.some((story) => story.id === activeId)) frozen.current = stories;
    const shown = lightboxStoriesAllowed(frozen.current, useSessionBlocks(), allowance);
    const withdrawn = activeId !== null && frozen.current.some((story) => story.id === activeId) && !shown.some((story) => story.id === activeId);
    React.useEffect(() => { if (withdrawn) onClose(); }, [withdrawn, onClose]);
    return activeId === null ? null
      : React.createElement('ol', null, shown.map((story) => React.createElement('li', { key: story.id, 'data-viewer': story.id })));
  }
  return { StoryLightbox };
});
vi.mock('./StoryComposer', () => ({ StoryComposer: () => null }));

import { useHomeFeed, type HomeFeed } from '../hooks/useHomeFeed';
import { StoriesCoverflow } from './StoriesCoverflow';
import { ViralShortsRow } from './shorts/ViralShortsRow';
import { MemoryRouter } from 'react-router-dom';
import {
  HOME_PAGE_TIMEOUT_MS,
  beginHomeFirstPage,
  resetHomeAggregator,
  settleHomeFirstPage,
  type HomePagePayload,
} from '../lib/homeAggregatorClient';
import { HOME_STRIP_LIMIT, HOME_STRIPS_WAIT_MS } from '../lib/homeStrips';
import { queryKeys } from '../lib/queryKeys';
import { clearPlaybackTokenCache } from '../lib/shortsClient';
import { resetHomeShortsRailFreeze } from '../lib/homeShortsRailFreeze';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { __testing as feedInteractionsTesting } from '../lib/feedInteractionMutations';
import { adoptSessionBlocksViewer, blockUser, clearSessionBlocks, knownBlocks, noteBlocked, unblockUser } from '../lib/recommendations/blocking';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const TOKEN = { exp: 4_102_444_800, sig: 'sig' };

/** Full Home Shorts rail (VIRAL_ROW_LIMIT = 10) so a warm seed does not trigger browse backfill. */
const SEED_SHORT_ROWS = Array.from({ length: 10 }, (_, i) => ({
  id: `sh${i + 1}`,
  author_user_id: i === 0 ? 'uS' : `uS${i}`,
  poster_path: `p/sh${i + 1}.webp`,
  video_path: `v/sh${i + 1}.mp4`,
  page_name: 'Page',
  likes_count: 3,
}));
const SEED_SHORT_TOKENS = Object.fromEntries(SEED_SHORT_ROWS.map((row) => [row.id, TOKEN]));

const HOME_PAYLOAD: HomePagePayload = {
  cursor: null,
  page: { posts: [], turismo: [], events: [], help: [] },
  overlay: { stamped: [], reposted: [], saved: [], blocked: [], order: [], story_order: ['s1'] },
  stories: [{ id: 's1', user_id: 'u1', media_url: 'https://cdn.example/s1.webp', full_name: 'Ana', created_at: '2026-10-09T10:00:00Z', expires_at: FUTURE }],
  shorts: { rows: SEED_SHORT_ROWS, tokens: SEED_SHORT_TOKENS, ttl: 1800 },
  reasons: {},
  personalized: false,
  generatedAt: '2026-10-09T10:00:00Z',
};

/** A story by an author who will block the viewer (or be blocked) — on the platform, and held from the last visit. */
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
const S1 = HOME_PAYLOAD.stories[0];

/** A page that carries uX's story and uX's Short, nobody blocked yet. */
const PAGE_WITH_X: HomePagePayload = {
  ...HOME_PAYLOAD,
  overlay: { ...HOME_PAYLOAD.overlay, story_order: ['s1', 'sX'] },
  stories: [S1, BLOCKED_STORY],
  shorts: {
    ...HOME_PAYLOAD.shorts,
    // Keep the rail at ten: nine seed posters + shX (tests assert shX is drawn / hidden with blocks).
    rows: [
      ...HOME_PAYLOAD.shorts.rows.slice(0, 9),
      { id: 'shX', author_user_id: 'uX', poster_path: 'p/shX.webp', video_path: 'v/shX.mp4', page_name: 'X', likes_count: 1 },
    ],
    tokens: { ...SEED_SHORT_TOKENS, shX: TOKEN },
  },
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

/**
 * The page as the Worker assembles it (worker/feed/aggregator.ts), at the moment it is asked for: a
 * blocked author's stories and Shorts are left out, the overlay names who among the authors it
 * carried is blocked. With the Worker's cache on, a page asked again within `workerCacheMs` is the
 * one assembled before — whatever happened since.
 */
function assemblePage(): HomePagePayload {
  const now = Date.now();
  if (net.workerCacheMs > 0 && net.lastAssembled && now - net.lastAssembled.at < net.workerCacheMs) return net.lastAssembled.payload;
  const base = net.payload ?? HOME_PAYLOAD;
  const stories = base.stories.filter((story) => !net.blocked.includes(story.user_id));
  const rows = base.shorts.rows.filter((row) => !net.blocked.includes(String(row.author_user_id)));
  const authors = [...base.stories.map((story) => story.user_id), ...base.shorts.rows.map((row) => String(row.author_user_id))];
  const payload: HomePagePayload = {
    ...base,
    stories,
    shorts: { ...base.shorts, rows },
    overlay: {
      ...base.overlay,
      blocked: net.blocked.filter((id) => authors.includes(id)),
      story_order: base.overlay.story_order.filter((id) => stories.some((story) => story.id === id)),
    },
  };
  net.lastAssembled = { payload, at: now };
  return payload;
}

const fakeFetch = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input);
  const entry: Asked = { name: `fetch:${url.split('?')[0]}`, args: {}, at: Date.now(), until: Number.POSITIVE_INFINITY };
  net.asked.push(entry);
  const reply = (body: unknown, status: number, ms: number) => answerAfter(entry, () => json(body, status), ms, init?.signal);
  if (url.startsWith('/api/home/page')) {
    if (net.home === 'hang') return reply({}, 200, Number.POSITIVE_INFINITY);
    if (net.home === 'off') return reply({ code: 'AGGREGATOR_OFF' }, 404, net.latency.home);
    if (net.home === 'unavailable') return reply({ error: 'busy' }, 503, net.latency.home);
    return reply(assemblePage(), 200, net.homeDelays.shift() ?? net.homeDelayMs);
  }
  if (url.startsWith('/api/feed/page')) return reply({ error: 'nope' }, 503, net.latency.other);
  if (url.startsWith('/api/shorts/viral')) {
    // Ten posters so loadViralShortsRow skips browse backfill (same ceiling as VIRAL_ROW_LIMIT).
    const rows = Array.from({ length: 10 }, (_, i) => ({
      id: `shV${i + 1}`,
      author_user_id: `uSV${i + 1}`,
      poster_path: `p/shV${i + 1}.webp`,
      video_path: `v/shV${i + 1}.mp4`,
    }));
    return reply(rows, 200, net.latency.shorts);
  }
  if (url.startsWith('/api/shorts/playback-token')) return reply({ tokens: { sh2: { exp: 4_102_444_800, sig: 'minted' } } }, 200, net.latency.tokens);
  if (url.startsWith('/api/rec/suggest')) {
    const surface = new URL(url, 'http://local.invalid').searchParams.get('surface');
    const items = surface === 'stories'
      ? net.storyOrder.map((id) => ({ id, score: 1, reason: 'popular' }))
      : [];
    return reply({ items, personalized: false, surface }, 200, net.latency.ranking);
  }
  return reply({}, 404, net.latency.other);
});

/** A strip's own request, by kind. */
function ownKind({ name, args }: Asked): string | null {
  if (name === 'get_paginated_turismo_posts') return args.p_limit === HOME_STRIP_LIMIT ? 'rpc:get_paginated_turismo_posts' : null;
  // Stories ranking goes through the Worker suggest route (not the direct RPC).
  if (name === 'fetch:/api/rec/suggest') return 'fetch:/api/rec/suggest';
  if (name === 'rec_blocked_among' || name === 'shorts_viral_feed') return `rpc:${name}`;
  if (name === 'fetch:/api/shorts/viral' || name === 'fetch:/api/shorts/playback-token') return name;
  return null;
}

/** Every request a strip made on its own. */
function stripRequests(): string[] {
  return net.asked.map(ownKind).filter((kind): kind is string => kind !== null).sort();
}

/** The strips' own requests still in flight when the (last) first page landed: the ones whose answers it dropped. */
function inFlightWhenPageLanded(): string[] {
  const pages = homePages();
  const page = pages[pages.length - 1];
  if (!page) return [];
  return net.asked
    .filter((entry) => entry.at < page.until && entry.until > page.until)
    .map(ownKind)
    .filter((kind): kind is string => kind !== null)
    .sort();
}

const homePages = () => net.asked.filter((entry) => entry.name === 'fetch:/api/home/page');

/** The feed hook as the Home holds it, for a pull to refresh. */
let feed: HomeFeed | null = null;

function Home({ videosTab = false }: { videosTab?: boolean }) {
  // As on the Home: the feed hook and both strips in one tree, mounted together (the Shorts row
  // here from the first frame — the worst case; on the Home it mounts with the feed's items). On
  // the Vídeos tab the feed is held without asking for anything (components/Feed.tsx).
  feed = useHomeFeed({ session: SESSION, t: (key) => key, enabled: !videosTab });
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

/** The Home: the feed hook and both strips. `prime` writes into the cache first (a copy held from before). */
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
 * `minutes` away from the Home, nothing of it mounted: the clock runs on, and the cache collects
 * every query nothing observes once its own gcTime has run out — TanStack's own timers.
 */
function timePasses(minutes: number) {
  act(() => { vi.advanceTimersByTime(minutes * 60_000); });
}

/** Makes the queries under `queryKey` older than their staleTime, as a while on the Home does. */
function ageQueries(queryClient: QueryClient, queryKey: readonly unknown[]) {
  for (const query of queryClient.getQueryCache().findAll({ queryKey })) {
    query.setState({ dataUpdatedAt: query.state.dataUpdatedAt - 2 * QUERY_TIMING.frequentlyChangingStaleTime });
  }
}

const STEP_MS = 25;
/**
 * Six minutes in 25 ms steps take ~5 s alone and over the default 15 s when the whole suite shares
 * the CPU. A test that times out is not stopped: it keeps running into the next tests and fails
 * them all (54 at once on 2026-11-06), so the long walk gets room instead.
 */
const LONG_WALK_TIMEOUT_MS = 60_000;

/** The clock moves `ms` forward in 25 ms steps, each inside act(). */
async function advance(ms: number) {
  for (let elapsed = 0; elapsed < ms; elapsed += STEP_MS) {
    await act(async () => { await vi.advanceTimersByTimeAsync(Math.min(STEP_MS, ms - elapsed)); });
  }
}

const drawn = (storyId: string) => Boolean(host!.querySelector(`[data-story="${storyId}"]`));
/** The stories the open story viewer may still show (null: it is closed). */
const inViewer = () => (host!.querySelector('ol')
  ? [...host!.querySelectorAll('[data-viewer]')].map((item) => item.getAttribute('data-viewer')).sort()
  : null);
/** The reader taps a card on the strip. */
const openStory = (storyId: string) => act(() => { (host!.querySelector(`[data-story="${storyId}"]`) as HTMLElement).click(); });
const skeleton = () => Boolean(host!.querySelector('[data-skeleton="stories"]'));
const shortDrawn = (shortId: string) => Boolean(host!.querySelector(`a[href="/shorts/${shortId}"]`));
const text = () => host!.textContent ?? '';

/**
 * Moves the clock `ms` forward, looking at the strip after every step: when `storyId` was first on
 * screen (-1: never, counted from the start), whether `never` ever was, and whether the skeleton
 * came back after the strip had been drawn.
 */
async function watchStrip(storyId: string, ms: number, never: string) {
  let firstDrawnAt = drawn(storyId) ? 0 : -1;
  let neverSeen = drawn(never);
  let skeletonAfterDrawn = false;
  for (let elapsed = STEP_MS; elapsed <= ms; elapsed += STEP_MS) {
    await advance(STEP_MS);
    if (drawn(never)) neverSeen = true;
    if (firstDrawnAt < 0 && drawn(storyId)) firstDrawnAt = elapsed;
    if (firstDrawnAt >= 0 && skeleton()) skeletonAfterDrawn = true;
  }
  return { firstDrawnAt, neverSeen, skeletonAfterDrawn };
}

/** Moves the clock `ms` forward and says whether `storyId` was on screen after any step. */
async function everDrawn(storyId: string, ms: number): Promise<boolean> {
  return (await watchStrip(storyId, ms, storyId)).neverSeen;
}

const rememberServing = () =>
  window.localStorage.setItem('himmih.home.aggregator', JSON.stringify({ state: 'serving', until: Date.now() + 3_600_000 }));
const holdInReelsCache = (...stories: Array<Record<string, unknown>>) =>
  window.localStorage.setItem('edx_reels_cache', JSON.stringify({ items: stories, timestamp: Date.now() }));

/**
 * What UserActionMenu does on "Bloquear" (components/UserActionMenu.tsx confirmBlock): block_user
 * through blockUser, then every recommendation invalidated (not awaited, as there).
 */
async function blockFromTheMenu(userId: string) {
  await act(async () => {
    const blocking = blockUser(userId, 'block');
    await vi.advanceTimersByTimeAsync(net.latency.other);
    await blocking;
    void client!.invalidateQueries({ queryKey: queryKeys.recommendations.all });
  });
}

/** The clock jumps to `at` (nothing on the Home asks for anything meanwhile), then a pull to refresh lands. */
async function refreshAt(at: number) {
  await act(async () => { await vi.advanceTimersByTimeAsync(at - Date.now()); });
  act(() => { void feed!.refresh(); });
  await advance(1000);
}

/**
 * The page is loaded again (a pull-down on a phone, a relaunched app, the Home in a second tab):
 * nothing this page lifetime held in memory is left — the query cache, the aggregator's first
 * pages, the blocks it remembered, the playback tokens — but the device's storage is, and the
 * account's session is adopted again, as lib/AuthContext.tsx does on boot.
 */
function reloadPage() {
  leaveHome();
  const stored = new Map<string, string>();
  for (let index = 0; index < window.localStorage.length; index += 1) {
    const key = window.localStorage.key(index);
    const value = key === null ? null : window.localStorage.getItem(key);
    if (key !== null && value !== null) stored.set(key, value);
  }
  resetHomeAggregator();
  clearSessionBlocks();
  clearPlaybackTokenCache();
  stored.forEach((value, key) => window.localStorage.setItem(key, value));
  adoptSessionBlocksViewer(VIEWER);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  resetHomeAggregator();
  clearSessionBlocks();
  clearPlaybackTokenCache();
  // Session Shorts-rail freeze must not leak posters (and token mints) across cases.
  resetHomeShortsRailFreeze();
  window.localStorage.clear();
  // Signed in, as lib/AuthContext.tsx adopts the session (mocked here).
  adoptSessionBlocksViewer(VIEWER);
  net.home = 'served';
  net.homeDelays = [];
  net.homeDelayMs = 300;
  net.workerCacheMs = 0;
  net.lastAssembled = null;
  net.latency = { rows: 150, ranking: 350, block: 100, shorts: 150, tokens: 100, home: 80, other: 50 };
  net.asked = [];
  net.blocked = [];
  net.blockedAnswer = 'ids';
  net.storyOrder = [];
  net.rows = null;
  net.payload = null;
  committedStories.clear();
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
  clearSessionBlocks();
  vi.useRealTimers();
});

const OWN_FETCHES = [
  'fetch:/api/rec/suggest',
  'fetch:/api/shorts/playback-token',
  'fetch:/api/shorts/viral',
  'rpc:get_paginated_turismo_posts',
  'rpc:rec_blocked_among',
];
/** What the strips ask at once when they fetch on their own, before any of it has answered. */
const FIRST_WAVE = ['fetch:/api/rec/suggest', 'fetch:/api/shorts/viral', 'rpc:get_paginated_turismo_posts'];

describe('the Home strips on a cold open (nothing remembered about the aggregator)', () => {
  it('with the aggregator serving, make zero requests of their own and draw what it answered', async () => {
    await openHome();
    await advance(2500); // well past the strips' deadline: nothing is fired late either
    expect(homePages()).toHaveLength(1);
    expect(stripRequests()).toEqual([]);
    expect(drawn('s1')).toBe(true);
    expect(shortDrawn('sh1')).toBe(true);
  });

  it.each<HomeAnswer>(['off', 'unavailable'])('with the aggregator %s, fetch exactly as before — at once, not at the deadline', async (answer) => {
    net.home = answer;
    await openHome();
    await advance(150); // the 404/503 came at 80 ms
    expect(stripRequests()).toEqual(FIRST_WAVE);
    await advance(300); // and what depends on it: the block check on those authors, the poster tokens
    expect(stripRequests()).toEqual(OWN_FETCHES);
    await advance(2000);
    expect(stripRequests()).toEqual(OWN_FETCHES); // once each — nothing doubled at the deadline
  });

  it('with the aggregator not answering, wait for it up to the deadline, fetch on their own, and the page gives up at its timeout', async () => {
    net.home = 'hang';
    await openHome();
    await advance(HOME_STRIPS_WAIT_MS - 25);
    expect(stripRequests()).toEqual([]);
    await advance(50);
    expect(stripRequests()).toEqual(FIRST_WAVE);
    await advance(400);
    expect(stripRequests()).toEqual(OWN_FETCHES);
    expect(drawn('s9')).toBe(true);
    await advance(HOME_PAGE_TIMEOUT_MS);
    // The feed stopped waiting and loaded the way it did before the aggregator; the strips ask nothing more.
    expect(net.asked.some((entry) => entry.name === 'fetch:/api/feed/page')).toBe(true);
    expect(stripRequests()).toEqual(OWN_FETCHES);
  });

  it('remembered as off, the feed does not ask it and the strips fetch at once', async () => {
    window.localStorage.setItem('himmih.home.aggregator', JSON.stringify({ state: 'off', until: Date.now() + 600_000 }));
    await openHome();
    await advance(500);
    expect(homePages()).toHaveLength(0);
    expect(stripRequests()).toEqual(OWN_FETCHES);
  });
});

describe('the strips\' deadline, at realistic latencies around it', () => {
  it('is 1.2 s — the latencies below are set around it', () => {
    expect(HOME_STRIPS_WAIT_MS).toBe(1200);
  });

  it('a page served 200 ms before it (at 1.0 s): zero requests of their own', async () => {
    net.homeDelayMs = 1000;
    await openHome();
    await advance(3000);
    expect(stripRequests()).toEqual([]);
    expect(drawn('s1')).toBe(true);
  });

  it('a page served 300 ms after it (at 1.5 s), cold: they asked at the deadline, and the page dropped the answer still on its way', async () => {
    net.homeDelayMs = 1500;
    await openHome();
    await advance(1175);
    expect(stripRequests()).toEqual([]);
    await advance(50); // 1.225 s
    expect(stripRequests()).toEqual(FIRST_WAVE);
    await advance(2275); // 3.5 s
    // The rows and the Shorts answered at 1.35 s, so their block check and tokens followed; the
    // ranking (350 ms) was still on its way when the page landed: its answer was dropped.
    expect(stripRequests()).toEqual(OWN_FETCHES);
    expect(inFlightWhenPageLanded()).toEqual(['fetch:/api/rec/suggest']);
    // The page's strip, not theirs.
    expect(drawn('s1')).toBe(true);
    expect(drawn('s9')).toBe(false);
    expect(shortDrawn('sh1')).toBe(true);
    // Own viral answer was cancelled by the page seed — its posters (shV*) never draw.
    expect(shortDrawn('shV1')).toBe(false);
  });

  it('a page served 300 ms after it (at 1.5 s), warm: zero requests — the strips hold for a page the aggregator is known to serve', async () => {
    rememberServing();
    net.homeDelayMs = 1500;
    await openHome();
    await advance(3500);
    expect(stripRequests()).toEqual([]);
    expect(drawn('s1')).toBe(true);
  });
});

describe('a warm open (the aggregator remembered as serving)', () => {
  it('served at 2 s, with stories held: zero requests, the skeleton until the page, never the held copy', async () => {
    rememberServing();
    holdInReelsCache(BLOCKED_STORY, OPEN_STORY);
    net.homeDelayMs = 2000;
    net.blocked = ['uX'];
    await openHome();
    const strip = await watchStrip('s1', 3000, 'sX');
    expect(strip.neverSeen).toBe(false);
    expect(strip.firstDrawnAt).toBeGreaterThanOrEqual(2000);
    expect(drawn('s9')).toBe(false); // held, never checked: not drawn either
    expect(stripRequests()).toEqual([]);
  });

  it('not answering: they hold for the page, asking nothing, until the request gives up — then they fetch on their own', async () => {
    rememberServing();
    net.home = 'hang';
    await openHome();
    await advance(HOME_PAGE_TIMEOUT_MS - 25);
    expect(stripRequests()).toEqual([]);
    expect(skeleton()).toBe(true);
    await advance(50);
    expect(stripRequests()).toEqual(FIRST_WAVE);
    await advance(500);
    expect(stripRequests()).toEqual(OWN_FETCHES);
    expect(drawn('s9')).toBe(true);
  });

  it('failing on this load (503), they fetch on their own at once', async () => {
    rememberServing();
    net.home = 'unavailable';
    await openHome();
    await advance(500);
    expect(stripRequests()).toEqual(OWN_FETCHES);
  });
});

describe('a pull to refresh', () => {
  it('served at 1.3 s: the strips ask for nothing — not even for what went stale — and stay drawn while it is on its way', async () => {
    rememberServing();
    await openHome();
    await advance(500);
    expect(drawn('s1')).toBe(true);
    // A while later: everything the strips hold has gone stale.
    ageQueries(client!, ['turismo-stories-strip']);
    ageQueries(client!, queryKeys.recommendations.all);
    ageQueries(client!, ['shorts-viral-row']);
    net.asked = [];
    net.homeDelayMs = 1300;
    act(() => { void feed!.refresh(); });
    const strip = await watchStrip('s1', 2500, 'nothing');
    expect(strip.firstDrawnAt).toBe(0);
    expect(strip.skeletonAfterDrawn).toBe(false);
    expect(homePages()).toHaveLength(1);
    expect(stripRequests()).toEqual([]);
  });

  it('an empty Shorts row stays away while it is on its way — no skeleton tiles, no "Ver mais", flashing in', async () => {
    rememberServing();
    net.payload = { ...HOME_PAYLOAD, shorts: { rows: [], tokens: {}, ttl: 1800 } };
    await openHome();
    await advance(500);
    const shortsRowShown = () => Boolean(host!.querySelector('a[href="/shorts"]'));
    expect(shortsRowShown()).toBe(false);
    net.homeDelayMs = 1300;
    act(() => { void feed!.refresh(); });
    let flashed = false;
    for (let elapsed = 0; elapsed < 2000; elapsed += STEP_MS) {
      await advance(STEP_MS);
      if (shortsRowShown()) flashed = true;
    }
    expect(flashed).toBe(false);
  });

  it('that hangs: at its timeout the strips ask on their own, and a new author set being checked never puts the skeleton back over the drawn strip', async () => {
    rememberServing();
    await openHome();
    await advance(500);
    expect(drawn('s1')).toBe(true);
    // A while later (what the strips hold has gone stale), a pull to refresh that never answers;
    // the strips' own rows, when they ask, bring an author no answer has cleared.
    ageQueries(client!, ['turismo-stories-strip']);
    ageQueries(client!, queryKeys.recommendations.all);
    ageQueries(client!, ['shorts-viral-row']);
    net.home = 'hang';
    net.rows = [NEW_STORY];
    act(() => { void feed!.refresh(); });
    const strip = await watchStrip('s1', HOME_PAGE_TIMEOUT_MS + 1000, 'nothing');
    expect(strip.firstDrawnAt).toBe(0);
    expect(strip.skeletonAfterDrawn).toBe(false);
    expect(drawn('sY')).toBe(true); // once its check answered
  });

  it.each<HomeAnswer>(['off', 'unavailable', 'hang'])('with the aggregator %s (a hang: given up at its timeout), refetches nothing of the strips: a pull to refresh is the feed\'s alone, as before the aggregator', async (answer) => {
    net.home = answer;
    // Until the page has an answer: a hung one gets "unavailable" when its request gives up.
    const answeredWithin = answer === 'hang' ? HOME_PAGE_TIMEOUT_MS + 600 : 600;
    await openHome();
    await advance(answeredWithin);
    expect(stripRequests()).toEqual(OWN_FETCHES);
    ageQueries(client!, ['turismo-stories-strip']);
    ageQueries(client!, queryKeys.recommendations.all);
    ageQueries(client!, ['shorts-viral-row']);
    act(() => { void feed!.refresh(); });
    await advance(answeredWithin + 900);
    expect(stripRequests()).toEqual(OWN_FETCHES);
  });
});

describe('two first pages in flight at once (a pull to refresh, "back to the top", a head check)', () => {
  /** A warm Home drawn from PAGE_WITH_X, nobody blocked yet. */
  async function homeWithX() {
    rememberServing();
    net.payload = PAGE_WITH_X;
    await openHome();
    await advance(500);
    expect(drawn('sX')).toBe(true);
    expect(shortDrawn('shX')).toBe(true);
  }

  it('the older one, landing last, does not seed the strips: assembled before a block, it would bring the blocked story back', async () => {
    await homeWithX();
    // A refresh the Worker assembles now — before the block — and answers slowly.
    net.homeDelays = [2000];
    act(() => { void feed!.refresh(); });
    await advance(200);
    // uX blocks the viewer, on their own device: nothing happens on this one.
    net.blocked = ['uX'];
    // A second one ("back to the top"), assembled after the block, answered fast.
    net.homeDelays = [300];
    act(() => { void feed!.refresh(); });
    await advance(400);
    expect(drawn('sX')).toBe(false);
    expect(drawn('s1')).toBe(true);
    // The first lands at 2.2 s, with sX, its order and "nobody is blocked".
    expect(await everDrawn('sX', 2500)).toBe(false);
    expect(shortDrawn('shX')).toBe(false);
    expect(homePages()).toHaveLength(3);
    expect(stripRequests()).toEqual([]);
  });

  it('nor over the answer the strip asked for itself when the newer one failed', async () => {
    await homeWithX();
    // A while later: what the strips hold has gone stale, so a failed page makes them ask again.
    ageQueries(client!, ['turismo-stories-strip']);
    ageQueries(client!, queryKeys.recommendations.all);
    ageQueries(client!, ['shorts-viral-row']);
    net.homeDelays = [2000];
    act(() => { void feed!.refresh(); }); // older, slow, assembled before the block
    await advance(200);
    net.blocked = ['uX'];
    net.home = 'unavailable';
    net.rows = [S1, BLOCKED_STORY]; // the same authors as the older page's: the same block-answer key
    act(() => { void feed!.refresh(); }); // newer, fails: the strips fetch their own
    await advance(800);
    expect(stripRequests()).toContain('rpc:rec_blocked_among');
    expect(drawn('sX')).toBe(false);
    // The older page lands at 2.2 s: its "nobody is blocked" must not replace the strip's {uX}.
    expect(await everDrawn('sX', 2000)).toBe(false);
  });

  it('nor does the page the Worker\'s cache serves, assembled before the answer the strip asked for itself, take that block back', async () => {
    // The flow found in review: page E1 is assembled (and cached ten seconds) before uX blocks the
    // viewer; E2 fails before it reaches the cache (a 429, or the client's own timeout), so the
    // strips ask on their own and learn of the block; E3, asked within those ten seconds, is E1.
    net.workerCacheMs = 10_000;
    await homeWithX();
    ageQueries(client!, ['turismo-stories-strip']);
    ageQueries(client!, queryKeys.recommendations.all);
    ageQueries(client!, ['shorts-viral-row']);
    net.blocked = ['uX'];
    net.home = 'unavailable';
    net.rows = [S1, BLOCKED_STORY]; // the same authors as E1's stories: the same block-answer key
    act(() => { void feed!.refresh(); });
    await advance(800);
    expect(stripRequests()).toContain('rpc:rec_blocked_among');
    expect(drawn('sX')).toBe(false);
    net.home = 'served';
    act(() => { void feed!.refresh(); });
    expect(await everDrawn('sX', 1500)).toBe(false);
    expect(net.lastAssembled?.payload.stories.map((story) => story.id)).toEqual(['s1', 'sX']); // what E3 brought
    expect(homePages()).toHaveLength(3);
  });

  it('a page that lands after the strip checked on its own does not replace that newer answer either', async () => {
    // Cold: the page is assembled at once, before the block, and answered after the strips' deadline.
    net.payload = PAGE_WITH_X;
    net.homeDelayMs = 2000;
    net.rows = [S1, BLOCKED_STORY];
    await openHome();
    await advance(500);
    net.blocked = ['uX'];
    // At 1.2 s the strips ask on their own; their check (at 1.35 s) knows of the block.
    await advance(1000);
    expect(drawn('sX')).toBe(false);
    // The page lands at 2 s — the latest first page, so it seeds — but not over that answer.
    expect(await everDrawn('sX', 1500)).toBe(false);
    expect(drawn('s1')).toBe(true);
  });

  // The two above, with the strip's own rows as production's usually are: the newest stories,
  // unfiltered — not the page's set of authors, so its check is under ANOTHER block-answer key.

  it('the Worker-cached page does not take back a block the strip learnt of about other authors (its rows were refetched: the viewer published a story)', async () => {
    net.workerCacheMs = 10_000;
    await homeWithX(); // E1, assembled at once and cached: authors {u1, uX}
    net.blocked = ['uX'];
    net.rows = [S1, BLOCKED_STORY, OPEN_STORY];
    // PublishSlot / StoryLightbox invalidate the strip's rows; a refresh fails (a 429, a 503), so
    // the strips fetch on their own: rows {u1, u9, uX}, and their check says uX is blocked.
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    net.home = 'unavailable';
    act(() => { void feed!.refresh(); });
    await advance(800);
    expect(stripRequests()).toContain('rpc:rec_blocked_among');
    expect(drawn('sX')).toBe(false);
    // A refresh 1.3 s after E1 was assembled: the Worker answers with E1.
    net.home = 'served';
    act(() => { void feed!.refresh(); });
    expect(await everDrawn('sX', 1500)).toBe(false);
    // Nor its Short: the seed leaves uX's out too.
    expect(shortDrawn('shX')).toBe(false);
    expect(shortDrawn('sh1')).toBe(true);
    expect(net.lastAssembled?.payload.stories.map((story) => story.id)).toEqual(['s1', 'sX']); // what that refresh brought
    expect(homePages()).toHaveLength(3);
  });

  it('a late page does not take back a block the strip learnt of about other authors: neither the story nor the Short is ever drawn', async () => {
    // Cold: the page is assembled at once, before the block, and answered after the strips' deadline.
    net.payload = PAGE_WITH_X;
    net.homeDelayMs = 2000;
    net.rows = [S1, BLOCKED_STORY, OPEN_STORY];
    await openHome();
    await advance(500);
    net.blocked = ['uX'];
    let shortSeen = false;
    let storySeen = false;
    // At 1.2 s the strips ask on their own: rows {u1, u9, uX}, checked at 1.35 s. The page lands at 2 s.
    for (let elapsed = 0; elapsed < 3000; elapsed += STEP_MS) {
      await advance(STEP_MS);
      if (shortDrawn('shX')) shortSeen = true;
      if (drawn('sX')) storySeen = true;
    }
    expect(storySeen).toBe(false);
    expect(shortSeen).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(shortDrawn('sh1')).toBe(true);
    expect(homePages()).toHaveLength(1);
  });

  // A block answer is kept per author set, and the strip's rows can move to another set after it:
  // the answer for the set held then is older, or not in yet, or fails. None of them may draw sX.

  /**
   * The seed of PAGE_WITH_X (rows {u1, uX}, "nobody is blocked", order [s1, sX]); then uX blocks the
   * viewer, a refresh fails, and the strip's own rows {u1, u9, uX} get a check that names uX.
   */
  async function blockLearntAboutOtherAuthors() {
    await homeWithX();
    net.blocked = ['uX'];
    net.rows = [S1, OPEN_STORY, BLOCKED_STORY];
    net.home = 'unavailable';
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    act(() => { void feed!.refresh(); });
    await advance(800);
    expect(stripRequests()).toContain('rpc:rec_blocked_among');
    expect(drawn('s1')).toBe(true);
    expect(drawn('sX')).toBe(false);
  }

  it('PA: the rows go back to the seeded author set, whose older answer said "nobody is blocked": sX is never drawn, and nothing more is asked', async () => {
    await blockLearntAboutOtherAuthors();
    const before = stripRequests();
    // s9 is gone (deleted, expired off the server): the rows are {u1, uX} again — the seed's key.
    net.rows = [S1, BLOCKED_STORY];
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    const strip = await watchStrip('s1', 1500, 'sX');
    expect(strip.neverSeen).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(stripRequests()).toEqual([...before, 'rpc:get_paginated_turismo_posts'].sort());
  });

  it('PB: the rows become a new author set whose check is on its way: the seeded order from before the block does not vouch for sX', async () => {
    await blockLearntAboutOtherAuthors();
    const before = stripRequests();
    net.rows = [S1, BLOCKED_STORY, NEW_STORY];
    net.latency.block = 3000;
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    const strip = await watchStrip('s1', 1500, 'sX');
    expect(strip.neverSeen).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(stripRequests()).toEqual([...before, 'rpc:get_paginated_turismo_posts', 'rpc:rec_blocked_among'].sort());
  });

  it('PC: … and that check FAILS: sX stays hidden, and nothing more is asked', async () => {
    await blockLearntAboutOtherAuthors();
    const before = stripRequests();
    net.rows = [S1, BLOCKED_STORY, NEW_STORY];
    net.blockedAnswer = 'error';
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    const strip = await watchStrip('s1', 1500, 'sX');
    expect(strip.neverSeen).toBe(false);
    expect(stripRequests()).toEqual([...before, 'rpc:get_paginated_turismo_posts', 'rpc:rec_blocked_among'].sort());
  });

  /** When the strip's own check (the first rec_blocked_among asked) answered; Infinity: not yet. */
  const stripCheckAnsweredAt = () => net.asked.find((entry) => entry.name === 'rec_blocked_among')?.until ?? Number.POSITIVE_INFINITY;

  it('the Shorts row hides whoever that check named too: shX leaves the row in the step its answer lands, and stays away past five minutes', async () => {
    // The seed of PAGE_WITH_X; uX blocks the viewer; a refresh fails (503); the strip's own rows get
    // a check that names uX. The row's own answer (the seed) is fresh for a minute and is not asked
    // again: only that check can take shX out of it.
    await homeWithX();
    net.blocked = ['uX'];
    net.rows = [S1, OPEN_STORY, BLOCKED_STORY];
    net.home = 'unavailable';
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    act(() => { void feed!.refresh(); });
    let shortAfterAnswer = false;
    let storyAfterAnswer = false;
    for (let elapsed = 0; elapsed < 6 * 60_000; elapsed += STEP_MS) {
      await advance(STEP_MS);
      if (Date.now() < stripCheckAnsweredAt()) continue;
      if (shortDrawn('shX')) shortAfterAnswer = true;
      if (drawn('sX')) storyAfterAnswer = true;
    }
    expect(stripCheckAnsweredAt()).toBeLessThan(Number.POSITIVE_INFINITY);
    expect(shortAfterAnswer).toBe(false);
    expect(storyAfterAnswer).toBe(false);
    expect(shortDrawn('sh1')).toBe(true);
    expect(drawn('s1')).toBe(true);
    expect(stripRequests().filter((kind) => kind.includes('shorts'))).toEqual([]);
  }, LONG_WALK_TIMEOUT_MS);

  it('… and once uX unblocks the viewer (the pages say nobody is blocked), refreshes four minutes apart bring sX and shX back when that answer is five minutes old', async () => {
    await blockLearntAboutOtherAuthors();
    const learntAt = stripCheckAnsweredAt();
    net.blocked = [];
    net.home = 'served';
    await refreshAt(learntAt + 4 * 60_000);
    // Still within five minutes of the answer that named uX: hidden.
    expect(drawn('sX')).toBe(false);
    expect(shortDrawn('shX')).toBe(false);
    await refreshAt(learntAt + 8 * 60_000);
    expect(drawn('sX')).toBe(true);
    expect(shortDrawn('shX')).toBe(true);
  });
});

describe('an account unblocked from the menu comes back within a bounded time', () => {
  it('refreshes four minutes apart: the seed after the unblock says only what its page says, and the next one draws sX and shX', async () => {
    rememberServing();
    net.payload = PAGE_WITH_X;
    await openHome();
    await advance(500);
    await blockFromTheMenu('uX');
    act(() => { void feed!.refresh(); });
    await advance(1000);
    expect(drawn('sX')).toBe(false);
    expect(shortDrawn('shX')).toBe(false);
    await act(async () => {
      const unblocking = unblockUser('uX');
      await vi.advanceTimersByTimeAsync(net.latency.other);
      await unblocking;
    });
    net.blocked = [];
    const unblockedAt = Date.now();
    await refreshAt(unblockedAt + 4 * 60_000);
    await refreshAt(unblockedAt + 8 * 60_000);
    expect(drawn('sX')).toBe(true);
    expect(shortDrawn('shX')).toBe(true);
    expect(stripRequests()).toEqual([]);
  });
});

describe('a block or a mute the viewer makes is honoured at once, asking nothing', () => {
  it('while the strips are seeded: the blocked account\'s story and Shorts leave at once', async () => {
    rememberServing();
    net.payload = PAGE_WITH_X;
    await openHome();
    await advance(500);
    expect(drawn('sX')).toBe(true);
    expect(shortDrawn('shX')).toBe(true);
    net.asked = [];
    await blockFromTheMenu('uX');
    expect(drawn('sX')).toBe(false);
    expect(shortDrawn('shX')).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(shortDrawn('sh1')).toBe(true);
    await advance(2000);
    expect(drawn('sX')).toBe(false);
    expect(stripRequests()).toEqual([]);
  });

  it('a refresh within ten seconds brings the page from before the block back (the Worker\'s cache): it stays hidden', async () => {
    rememberServing();
    net.payload = PAGE_WITH_X;
    net.workerCacheMs = 10_000;
    await openHome();
    await advance(500);
    await blockFromTheMenu('uX');
    act(() => { void feed!.refresh(); });
    expect(await everDrawn('sX', 1500)).toBe(false);
    expect(shortDrawn('shX')).toBe(false);
    expect(homePages()).toHaveLength(2);
    expect(net.lastAssembled?.payload.stories.map((story) => story.id)).toEqual(['s1', 'sX']); // what that refresh brought
  });

  it('a reload within the caches\' lifetime gets the page from before the block (the Worker\'s cache) in a new page lifetime: the story and the Short stay hidden', async () => {
    // A pull-down on a phone, a relaunched app, the Home in a second tab: nothing of this page
    // lifetime's memory is left, and the Worker answers with the page it assembled before the block.
    rememberServing();
    net.payload = PAGE_WITH_X;
    net.workerCacheMs = 10_000;
    await openHome();
    await advance(500);
    await blockFromTheMenu('uX');
    reloadPage();
    await openHome();
    let shortSeen = false;
    let storySeen = false;
    for (let elapsed = 0; elapsed < 2000; elapsed += STEP_MS) {
      await advance(STEP_MS);
      if (shortDrawn('shX')) shortSeen = true;
      if (drawn('sX')) storySeen = true;
    }
    expect(storySeen).toBe(false);
    expect(shortSeen).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(shortDrawn('sh1')).toBe(true);
    expect(homePages()).toHaveLength(2);
    expect(net.lastAssembled?.payload.stories.map((story) => story.id)).toEqual(['s1', 'sX']); // what the reload brought
  });

  it('back on the Home two minutes after blocking someone elsewhere (nothing collected yet): never drawn, asking nothing', async () => {
    rememberServing();
    net.payload = PAGE_WITH_X;
    await openHome(undefined, appClient());
    await advance(500);
    expect(drawn('sX')).toBe(true);
    leaveHome();
    await blockFromTheMenu('uX');
    timePasses(2);
    feedInteractionsTesting.adjustFeedCounter(client!, 'p1', 'likes', 1);
    net.asked = [];
    await returnHome();
    expect(await everDrawn('sX', 2500)).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(stripRequests()).toEqual([]);
  });
});

describe('a block check that fails is no answer — whatever it answered before', () => {
  it('a re-check of the same authors that fails: the story of an author who blocked the viewer since is not drawn from the old answer', async () => {
    net.home = 'off';
    net.rows = [OPEN_STORY, BLOCKED_STORY];
    await openHome();
    await advance(1500);
    expect(drawn('sX')).toBe(true); // nobody blocked yet
    // uX blocks the viewer, on their own device. Later the strip's answers are asked again (the
    // viewer joined a community from the Home: every recommendation is invalidated), and the check
    // fails. The ranker answers nothing, so nothing vouches.
    net.blocked = ['uX'];
    net.blockedAnswer = 'error';
    act(() => { void client!.invalidateQueries({ queryKey: queryKeys.recommendations.all }); });
    await advance(1000);
    expect(drawn('sX')).toBe(false);
    expect(host!.querySelector('[data-story]')).toBeNull();
    expect(text()).not.toContain('noStoriesYet');
  });

  it('asked again after a failure: while that check is on its way, nothing the old answer cleared comes back', async () => {
    net.home = 'off';
    net.rows = [OPEN_STORY, BLOCKED_STORY];
    await openHome();
    await advance(1500);
    expect(drawn('sX')).toBe(true); // nobody blocked yet
    // uX blocks the viewer, on their own device; the strip's answers are asked again, and the check fails.
    net.blocked = ['uX'];
    net.blockedAnswer = 'error';
    act(() => { void client!.invalidateQueries({ queryKey: queryKeys.recommendations.all }); });
    await advance(1000);
    expect(host!.querySelector('[data-story]')).toBeNull();
    // Asked once more (a reconnect, another invalidation), slowly, and this time it answers.
    net.blockedAnswer = 'ids';
    net.latency.block = 600;
    act(() => { void client!.invalidateQueries({ queryKey: queryKeys.recommendations.all }); });
    const whileChecking = await watchStrip('s9', 500, 'sX');
    expect(whileChecking.neverSeen).toBe(false);
    expect(whileChecking.firstDrawnAt).toBe(-1);
    await advance(300); // answered at 600 ms
    expect(drawn('s9')).toBe(true);
    expect(drawn('sX')).toBe(false);
  });

  it('a check for a new author set that fails: the authors the last answer cleared wait too', async () => {
    net.home = 'off';
    net.rows = [OPEN_STORY, BLOCKED_STORY];
    await openHome();
    await advance(1500);
    expect(drawn('sX')).toBe(true);
    // uX blocks the viewer; a new story arrives (a new author set), and its check fails.
    net.blocked = ['uX'];
    net.rows = [OPEN_STORY, BLOCKED_STORY, NEW_STORY];
    net.blockedAnswer = 'error';
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    await advance(1000);
    expect(drawn('sY')).toBe(false);
    expect(drawn('sX')).toBe(false);
    expect(drawn('s9')).toBe(false);
  });

  it('a malformed block answer is a failed check, never "nobody is blocked"', async () => {
    // No ranking either: nothing vouches for any story, so only the block check could clear one.
    net.home = 'off';
    net.rows = [BLOCKED_STORY, OPEN_STORY];
    net.blocked = ['uX'];
    net.blockedAnswer = 'malformed';
    await openHome();
    expect(await everDrawn('sX', 2000)).toBe(false);
    expect(host!.querySelector('[data-story]')).toBeNull();
    expect(text()).not.toContain('noStoriesYet');
  });

  it('a failed block check draws only what the ranker vouched for (it excludes blocked authors itself)', async () => {
    net.home = 'off';
    net.rows = [BLOCKED_STORY, OPEN_STORY];
    net.blocked = ['uX'];
    net.blockedAnswer = 'error';
    net.storyOrder = ['s9'];
    await openHome();
    expect(await everDrawn('sX', 2000)).toBe(false);
    expect(drawn('s9')).toBe(true);
  });
});

describe('the stories strip never draws a story before a block check has answered for its author', () => {
  it('held in the reels cache, with the aggregator hung and a slow check (3 s): not at the strip deadline, not ever', async () => {
    holdInReelsCache(BLOCKED_STORY);
    net.home = 'hang';
    net.rows = [BLOCKED_STORY, OPEN_STORY];
    net.blocked = ['uX'];
    net.latency.block = 3000;
    await openHome();
    const strip = await watchStrip('s9', 5500, 'sX');
    expect(strip.neverSeen).toBe(false);
    // The strip did fetch on its own after the deadline, and drew what passed the check.
    expect(strip.firstDrawnAt).toBeGreaterThan(HOME_STRIPS_WAIT_MS + 3000);
  });

  it('held in memory from an earlier visit, with the aggregator slow (served after 2 s) and a slow check (3 s): never drawn', async () => {
    net.homeDelayMs = 2000;
    net.rows = [BLOCKED_STORY, OPEN_STORY];
    net.blocked = ['uX'];
    net.latency.block = 3000;
    await openHome((queryClient) => {
      queryClient.setQueryData(['turismo-stories-strip'], [BLOCKED_STORY], { updatedAt: Date.now() - 10 * 60_000 });
    });
    expect(await everDrawn('sX', 4000)).toBe(false);
    expect(drawn('s1')).toBe(true);
  });

  it('once drawn, a later first page (a refresh) does not put the skeleton back', async () => {
    await openHome();
    await advance(500);
    expect(drawn('s1')).toBe(true);
    act(() => { beginHomeFirstPage(); });
    await advance(200);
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
    await advance(600);
    expect(drawn('s9')).toBe(true);

    // The next copy of the rows brings two authors nobody has checked: one blocked, one not.
    net.rows = [OPEN_STORY, BLOCKED_STORY, NEW_STORY];
    net.latency.block = 600;
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    await advance(200); // the rows (150 ms) are in; their check is on its way
    expect(drawn('s9')).toBe(true);
    expect(skeleton()).toBe(false);
    expect(drawn('sY')).toBe(false);
    expect(await everDrawn('sX', 1000)).toBe(false);
    // Checked: the open one appears, the blocked one never did.
    expect(drawn('sY')).toBe(true);
    expect(drawn('s9')).toBe(true);
    expect(stripRequests().filter((request) => request === 'rpc:rec_blocked_among')).toHaveLength(2);
  });

  it('…but not on a clearance older than five minutes: those authors wait for the new check like the rest', async () => {
    net.home = 'off';
    net.rows = [OPEN_STORY];
    await openHome();
    await advance(600);
    expect(drawn('s9')).toBe(true);
    // Six minutes on the Home, nothing happening.
    vi.setSystemTime(Date.now() + 6 * 60_000);
    net.rows = [OPEN_STORY, NEW_STORY];
    net.latency.block = 600;
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    await advance(200);
    expect(drawn('s9')).toBe(false);
    await advance(600);
    expect(drawn('s9')).toBe(true);
    expect(drawn('sY')).toBe(true);
  });
});

describe('the stories strip, seeded by the aggregator (no feed mounted: the strip alone)', () => {
  const S2 = { id: 's2', user_id: 'u2', media_url: 'https://cdn.example/s2.webp', full_name: 'Rui', created_at: '2026-10-09T09:45:00Z', expires_at: FUTURE };

  /** What seedHomeStrips leaves behind — with a block answer about other authors than the strip's, which stands for nothing here. */
  function seeded(stories: Array<Record<string, unknown>>) {
    return (queryClient: QueryClient) => {
      settleHomeFirstPage(beginHomeFirstPage(), 'served');
      queryClient.setQueryData(['turismo-stories-strip'], stories);
      queryClient.setQueryData(queryKeys.recommendations.surface(VIEWER, 'stories', HOME_STRIP_LIMIT), {
        surface: 'stories', personalized: false,
        items: [S1.id, S2.id].map((id) => ({ id, score: 0, reason: 'popular' })),
      });
      queryClient.setQueryData(queryKeys.recommendations.blockedAmong(VIEWER, 'stories', ['u1', 'u2', 'u3']), new Set<string>());
    };
  }

  it('draws the stories the seeded order vouched for, and asks for nothing', async () => {
    await mount(<MemoryRouter><StoriesCoverflow /></MemoryRouter>, seeded([S1, S2]));
    await advance(1500);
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

  /** The seeded order, `ageMs` old, naming S1 and the blocked author's story. */
  const rankingOf = (queryClient: QueryClient, ageMs: number) =>
    queryClient.setQueryData(queryKeys.recommendations.surface(VIEWER, 'stories', HOME_STRIP_LIMIT), {
      surface: 'stories', personalized: false,
      items: [S1.id, BLOCKED_STORY.id].map((id) => ({ id, score: 0, reason: 'popular' })),
    }, { updatedAt: Date.now() - ageMs });

  it('a ranking older than its staleTime vouches for nothing, though a query that may not fetch is never "stale" — and the strip does not ask', async () => {
    // Four minutes old, from before uX blocked the viewer; no answer covers the authors held.
    net.blocked = ['uX'];
    await mount(<MemoryRouter><StoriesCoverflow /></MemoryRouter>, (queryClient) => {
      seeded([S1, BLOCKED_STORY])(queryClient);
      rankingOf(queryClient, 4 * 60_000);
    });
    expect(await everDrawn('sX', 3000)).toBe(false);
    expect(drawn('s1')).toBe(false);
    expect(stripRequests()).toEqual([]);
  });

  it('a ranking that vouched for stories stops vouching the moment it is a minute old, with nothing else rendering the strip', async () => {
    // Fifty seconds old: it vouches (no answer covers the authors held) for ten seconds more.
    await mount(<MemoryRouter><StoriesCoverflow /></MemoryRouter>, (queryClient) => {
      seeded([S1, BLOCKED_STORY])(queryClient);
      rankingOf(queryClient, 50_000);
    });
    await advance(1500); // its deadline: what is safe without an answer is drawn
    expect(drawn('s1')).toBe(true);
    expect(drawn('sX')).toBe(true);
    await advance(8500); // 60 s old
    expect(drawn('s1')).toBe(false);
    expect(drawn('sX')).toBe(false);
    expect(stripRequests()).toEqual([]);
  });

  it('holding no copy of the stories at all, asks for nothing: it keeps its skeleton until a first page seeds it', async () => {
    // "served" for this page lifetime, and nothing held at all. Before the aggregator, the strip
    // asked nothing here either.
    net.rows = [OPEN_STORY, BLOCKED_STORY];
    await mount(<MemoryRouter><StoriesCoverflow /></MemoryRouter>, () => { settleHomeFirstPage(beginHomeFirstPage(), 'served'); });
    await advance(3000);
    expect(skeleton()).toBe(true);
    expect(stripRequests()).toEqual([]);
    // The next first page (the reader back on the feed's tab, a refresh) seeds it.
    act(() => {
      const epoch = beginHomeFirstPage();
      client!.setQueryData(['turismo-stories-strip'], [S1]);
      client!.setQueryData(queryKeys.recommendations.blockedAmong(VIEWER, 'stories', ['u1']), new Set<string>());
      settleHomeFirstPage(epoch, 'served');
    });
    await advance(1500);
    expect(drawn('s1')).toBe(true);
    expect(stripRequests()).toEqual([]);
  });

  it('a seed with no stories says "no stories yet" after its deadline, asking nothing', async () => {
    await mount(<MemoryRouter><StoriesCoverflow /></MemoryRouter>, (queryClient) => {
      settleHomeFirstPage(beginHomeFirstPage(), 'served');
      queryClient.setQueryData(['turismo-stories-strip'], []);
    });
    await advance(1500);
    expect(skeleton()).toBe(false);
    expect(text()).toContain('noStoriesYet');
    expect(stripRequests()).toEqual([]);
  });
});

describe('back on the Home after a while away (the seed is kept as long as the stories it covers)', () => {
  // The flow found in review: open a post from the Home, stay 5–30 minutes, like something in the
  // last minute, go back. The like makes the feed look fresh, so no new first page begins — nothing
  // will seed the strip again. The strip's ranking and block answer used to be collected after five
  // minutes (sensitiveQueryOptions), its stories and the feed only after thirty: the strip then had
  // to ask for a block answer itself, a request it never made before the aggregator. The seeded
  // answers now live as long as their stories, so it asks nothing, and draws what the seed answered —
  // exactly as if the reader had stayed on the Home, where a seeded answer stands until the next
  // first page.
  //
  // The first visit is a warm open ("serving" remembered), so that before this package too it asks
  // nothing of its own: what these tests compare is the way back, not the first visit.

  /**
   * A served open, holding last visit's copy with the page's authors. Then `minutes` on a post,
   * where uX blocks the viewer (`block`: on their own device — nothing happens on this one) and
   * the reader likes the post in the last minute (`like`).
   */
  async function awayFromHome(minutes: number, { like, block }: { like: boolean; block: boolean }) {
    rememberServing();
    net.payload = PAGE_WITH_X;
    holdInReelsCache(S1, BLOCKED_STORY);
    await openHome(undefined, appClient());
    await advance(500);
    expect(drawn('s1')).toBe(true);
    expect(drawn('sX')).toBe(true); // nobody is blocked yet
    expect(stripRequests()).toEqual([]);

    leaveHome();
    if (block) net.blocked = ['uX'];
    timePasses(minutes);
    if (like) feedInteractionsTesting.adjustFeedCounter(client!, 'p1', 'likes', 1);
    net.asked = [];
  }

  const seedKeys = [
    queryKeys.recommendations.surface(VIEWER, 'stories', HOME_STRIP_LIMIT),
    queryKeys.recommendations.blockedAmong(VIEWER, 'stories', ['u1', 'uX']),
    ['turismo-stories-strip'],
  ];

  it('keeps the seed\'s per-viewer half as long as the stories it covers: all held after ten minutes, all gone after thirty', async () => {
    await awayFromHome(10, { like: true, block: false });
    expect(seedKeys.map((queryKey) => client!.getQueryData(queryKey) !== undefined)).toEqual([true, true, true]);
    timePasses(21);
    expect(seedKeys.map((queryKey) => client!.getQueryData(queryKey) !== undefined)).toEqual([false, false, false]);
  });

  it.each([6, 10])('with a like in the last minute (%i minutes away, no first page comes): draws what the seed answered at once, asking nothing', async (minutes) => {
    await awayFromHome(minutes, { like: true, block: false });
    await returnHome();
    expect(drawn('s1')).toBe(true);
    expect(drawn('sX')).toBe(true);
    await advance(2500); // past every deadline of the strip
    expect(drawn('s1')).toBe(true);
    expect(homePages()).toHaveLength(0); // the flow: no first page began
    expect(stripRequests()).toEqual([]);
  });

  it('ten minutes away, a like in the last one: an account the viewer blocked is still never drawn, and nothing is asked', async () => {
    rememberServing();
    net.payload = PAGE_WITH_X;
    holdInReelsCache(S1, BLOCKED_STORY); // last visit's copy, with the page's authors: the strip observes their answer before the page seeds it
    await openHome(undefined, appClient());
    await advance(500);
    expect(drawn('sX')).toBe(true);
    await blockFromTheMenu('uX');
    expect(drawn('sX')).toBe(false);
    leaveHome();
    timePasses(10);
    feedInteractionsTesting.adjustFeedCounter(client!, 'p1', 'likes', 1);
    net.asked = [];
    await returnHome();
    expect(await everDrawn('sX', 2500)).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(homePages()).toHaveLength(0);
    expect(stripRequests()).toEqual([]);
  });

  it('thirty minutes away (everything collected), last visit\'s copy held: never drawn unchecked, and the first page seeds the strip, which asks nothing', async () => {
    await awayFromHome(31, { like: false, block: true });
    await returnHome();
    const strip = await watchStrip('s1', 2500, 'sX');
    expect(homePages()).toHaveLength(1);
    expect(strip.neverSeen).toBe(false);
    expect(strip.firstDrawnAt).toBeGreaterThanOrEqual(0);
    expect(stripRequests()).toEqual([]);
  });

  it.each([[6, 300], [10, 1500], [20, 3000]])('without the like (%i minutes away, the head check\'s page at %i ms): the seed, older than five minutes, does not stand while that page is on its way — the blocked author\'s story is never drawn, not on the first frame either, and the strip asks nothing', async (minutes, pageMs) => {
    // uX blocked the viewer meanwhile. The seed, from before, does not know; the head check's page does.
    await awayFromHome(minutes, { like: false, block: true });
    net.homeDelayMs = pageMs;
    committedStories.clear();
    await returnHome();
    const strip = await watchStrip('s1', pageMs + 1000, 'sX');
    expect(strip.neverSeen).toBe(false);
    expect(committedStories.has('sX')).toBe(false);
    expect(strip.firstDrawnAt).toBeGreaterThanOrEqual(pageMs);
    expect(homePages()).toHaveLength(1);
    expect(stripRequests()).toEqual([]);
  });

  it.each([2, 6])('when the page had no stories (%i minutes away, a like in the last one): "no stories yet", not an endless skeleton, asking nothing', async (minutes) => {
    // A quiet Stories strip: every story has expired (two days), so the page seeds an empty strip.
    // Keep at least one feed post so page-0 is not treated as empty-degraded/unavailable
    // (isEmptyDegradedHomePage): that path never seeds the strip.
    rememberServing();
    net.payload = {
      ...HOME_PAYLOAD,
      overlay: { ...HOME_PAYLOAD.overlay, story_order: [] },
      stories: [],
      page: {
        ...HOME_PAYLOAD.page,
        posts: [{ id: 'p1', author_id: 'u1', content: 'held', created_at: '2026-10-09T10:00:00Z' }],
      },
    };
    await openHome(undefined, appClient());
    // Past STRIP_READY_DEADLINE_MS (1200): empty seed only says "no stories yet" once ready.
    await advance(2000);
    expect(text()).toContain('noStoriesYet');
    leaveHome();
    timePasses(minutes);
    feedInteractionsTesting.adjustFeedCounter(client!, 'p1', 'likes', 1);
    net.asked = [];

    await returnHome();
    await advance(2000); // past the strip's deadline
    expect(skeleton()).toBe(false);
    expect(text()).toContain('noStoriesYet');
    expect(homePages()).toHaveLength(0);
    expect(stripRequests()).toEqual([]);
  });

  it('back within five minutes (nothing collected yet): draws at once and asks nothing', async () => {
    await awayFromHome(2, { like: true, block: false });
    await returnHome();
    expect(drawn('s1')).toBe(true);
    await advance(1600); // past every deadline of the strip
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
    expect(net.asked).toEqual([]);
    act(() => finishRestore());
    expect(await everDrawn('sX', 1600)).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(homePages()).toHaveLength(1);
    expect(stripRequests()).toEqual([]);
  });
});

describe('the story viewer, open over the strip: the same rule as the strip, for every story it froze', () => {
  /** A warm Home drawn from a page carrying uX's story first, nobody blocked yet. */
  async function homeWithXFirst() {
    rememberServing();
    net.payload = { ...PAGE_WITH_X, overlay: { ...PAGE_WITH_X.overlay, story_order: ['sX', 's1'] } };
    await openHome();
    await advance(500);
    expect(drawn('sX')).toBe(true);
  }

  it('a fresh first page that leaves a story out takes it out of the open viewer too: its author blocked the viewer since', async () => {
    await homeWithXFirst();
    openStory('s1');
    expect(inViewer()).toEqual(['s1', 'sX']);
    // uX blocks the viewer, on their own device; then a new first page (a refresh — or the head
    // check after ten minutes away, a reconnect). The Worker leaves sX out, and covers only u1.
    net.blocked = ['uX'];
    act(() => { void feed!.refresh(); });
    await advance(600);
    expect(drawn('sX')).toBe(false);
    expect(inViewer()).toEqual(['s1']);
    expect(stripRequests()).toEqual([]);
  });

  it('… and closes when that story is the one being read', async () => {
    await homeWithXFirst();
    openStory('sX');
    expect(inViewer()).toEqual(['s1', 'sX']);
    net.blocked = ['uX'];
    act(() => { void feed!.refresh(); });
    await advance(600);
    expect(inViewer()).toBeNull();
  });

  /**
   * The aggregator off: the strip fetched its rows [s1, sX] and ranking [s1, sX]; 30 s later its rows
   * are refetched with a new author set (their block answer newer than the ranking) and the reader
   * opens `open`. Then uX blocks the viewer, and only the ranking is asked again (a reconnect at 70 s:
   * the ranking is stale, the block answer, 40 s old, is not) — it leaves sX out.
   */
  async function rankingLeavesXOut(open: string) {
    net.home = 'off';
    net.rows = [S1, BLOCKED_STORY];
    net.storyOrder = ['s1', 'sX'];
    await openHome();
    await advance(600);
    expect(drawn('sX')).toBe(true);
    await act(async () => { await vi.advanceTimersByTimeAsync(30_000); });
    net.rows = [S1, BLOCKED_STORY, NEW_STORY];
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    await advance(600);
    expect(drawn('s1')).toBe(true);
    expect(drawn('sX')).toBe(true);
    openStory(open);
    expect(inViewer()).toEqual(['s1', 'sX']);
    await act(async () => { await vi.advanceTimersByTimeAsync(40_000); });
    net.blocked = ['uX'];
    net.storyOrder = ['s1'];
    net.asked = [];
    act(() => { void client!.invalidateQueries({ queryKey: queryKeys.recommendations.surface(VIEWER, 'stories', HOME_STRIP_LIMIT) }); });
    await advance(600);
    expect(stripRequests()).toEqual(['fetch:/api/rec/suggest']);
    expect(drawn('sX')).toBe(false);
  }

  it('a fresh ranking that leaves a story out takes it out of the open viewer too, though the standing block answer cleared its author', async () => {
    await rankingLeavesXOut('s1');
    expect(inViewer()).toEqual(['s1']);
  });

  it('… and closes when that story is the one being read', async () => {
    await rankingLeavesXOut('sX');
    expect(inViewer()).toBeNull();
  });

  it('a story the strip still holds and has cleared stays: the viewer is frozen against everything but a block', async () => {
    await homeWithXFirst();
    openStory('s1');
    // A refresh whose page brings a new story first: the strip changes, the open viewer does not.
    net.payload = { ...PAGE_WITH_X, overlay: { ...PAGE_WITH_X.overlay, story_order: ['sY', 'sX', 's1'] }, stories: [NEW_STORY, BLOCKED_STORY, S1] };
    act(() => { void feed!.refresh(); });
    await advance(600);
    expect(drawn('sY')).toBe(true);
    expect(inViewer()).toEqual(['s1', 'sX']);
  });
});

describe('the Vídeos tab: the feed is held and asks for no first page', () => {
  it('a fresh load with "serving" remembered and nothing held: the strips ask nothing, the stories strip keeps its skeleton', async () => {
    rememberServing();
    await mount(<Home videosTab />);
    await advance(3000);
    expect(homePages()).toHaveLength(0);
    expect(skeleton()).toBe(true);
    expect(stripRequests()).toEqual([]);
  });

  it('with last visit\'s copy held: never drawn unchecked, nothing asked — back on the feed\'s tab, its first page seeds the strip', async () => {
    rememberServing();
    holdInReelsCache(S1, BLOCKED_STORY);
    net.payload = PAGE_WITH_X;
    net.blocked = ['uX'];
    await mount(<Home videosTab />);
    expect(await everDrawn('sX', 3000)).toBe(false);
    expect(drawn('s1')).toBe(false);
    expect(stripRequests()).toEqual([]);
    act(() => { root!.render(<QueryClientProvider client={client!}><Home /></QueryClientProvider>); });
    expect(await everDrawn('sX', 1500)).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(homePages()).toHaveLength(1);
    expect(stripRequests()).toEqual([]);
  });
});

describe('a page that lands after the strip asked on its own', () => {
  it('wins: the strip\'s late answers do not replace it, and the strip never goes back to its skeleton', async () => {
    net.homeDelayMs = 1500; // past the strips' 1.2 s wait: they ask on their own
    net.rows = [NEW_STORY]; // what they get: a story the page does not carry …
    net.latency.rows = 500; // … landing at about 1.7 s, after the page
    await openHome();
    const strip = await watchStrip('s1', 3500, 'sY');
    expect(strip.firstDrawnAt).toBeGreaterThanOrEqual(0);
    expect(strip.skeletonAfterDrawn).toBe(false);
    expect(strip.neverSeen).toBe(false);
    expect(drawn('s1')).toBe(true);
  });
});

describe('the request table: what the strips ask for on their own, scenario by scenario', () => {
  const warm = rememberServing;
  const cold = () => undefined;

  it.each<[string, () => void, number, string[], ('videos' | undefined)?]>([
    ['cold, served at 0.9 s', () => { net.homeDelayMs = 900; }, 4000, []],
    ['cold, served at 1.3 s (all three answers still on their way: dropped)', () => { net.homeDelayMs = 1300; }, 4000, FIRST_WAVE],
    ['cold, served at 2 s', () => { net.homeDelayMs = 2000; }, 4000, OWN_FETCHES],
    ['warm, served at 1.1 s', () => { warm(); net.homeDelayMs = 1100; }, 4000, []],
    ['warm, served at 1.5 s', () => { warm(); net.homeDelayMs = 1500; }, 4000, []],
    ['warm, served at 2 s', () => { warm(); net.homeDelayMs = 2000; }, 4000, []],
    ['warm, a copy held, served at 2 s', () => { warm(); holdInReelsCache(BLOCKED_STORY, OPEN_STORY); net.homeDelayMs = 2000; }, 4000, []],
    ['cold, off (404)', () => { cold(); net.home = 'off'; }, 4000, OWN_FETCHES],
    ['warm, off (404)', () => { warm(); net.home = 'off'; }, 4000, OWN_FETCHES],
    ['cold, unavailable (503)', () => { net.home = 'unavailable'; }, 4000, OWN_FETCHES],
    ['warm, unavailable (503)', () => { warm(); net.home = 'unavailable'; }, 4000, OWN_FETCHES],
    ['cold, hang', () => { net.home = 'hang'; }, 8000, OWN_FETCHES],
    ['warm, hang', () => { warm(); net.home = 'hang'; }, 8000, OWN_FETCHES],
    ['warm, Vídeos tab, fresh load, nothing held', () => { warm(); }, 4000, [], 'videos'],
    ['warm, Vídeos tab, fresh load, a copy held', () => { warm(); holdInReelsCache(BLOCKED_STORY, OPEN_STORY); }, 4000, [], 'videos'],
  ])('%s', async (_name, arrange, windowMs, expected, tab) => {
    arrange();
    await mount(<Home videosTab={tab === 'videos'} />);
    await advance(windowMs);
    expect(stripRequests()).toEqual(expected);
  });
});

describe('round 7: what the strip knew of a block is never lost, and a ranking decides by story', () => {
  it('blocker 1: a clearance recorded while a fresh ranking applied brings back only what it drew — sX never on the strip nor in the viewer while the new author set is checked, and nothing extra is asked', async () => {
    // The aggregator off: the strip's rows [s1, sX], cleared by its own check; the viewer is open on s1.
    net.home = 'off';
    net.rows = [S1, BLOCKED_STORY];
    net.storyOrder = ['s1', 'sX'];
    await openHome();
    await advance(600);
    expect(drawn('sX')).toBe(true);
    openStory('s1');
    expect(inViewer()).toEqual(['s1', 'sX']);
    // uX blocks the viewer; a fresh ranking leaves sX out (the standing answer, about {u1, uX}, still says nobody).
    net.blocked = ['uX'];
    net.storyOrder = ['s1'];
    act(() => { void client!.invalidateQueries({ queryKey: queryKeys.recommendations.surface(VIEWER, 'stories', HOME_STRIP_LIMIT) }); });
    await advance(600);
    expect(drawn('sX')).toBe(false);
    expect(inViewer()).toEqual(['s1']);
    // The rows are refetched with a new author set, and its check takes 600 ms.
    net.asked = [];
    net.rows = [S1, BLOCKED_STORY, NEW_STORY];
    net.latency.block = 600;
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    let onStrip = false;
    let inTheViewer = false;
    for (let elapsed = 0; elapsed < 1500; elapsed += STEP_MS) {
      await advance(STEP_MS);
      if (drawn('sX')) onStrip = true;
      if (inViewer()?.includes('sX')) inTheViewer = true;
    }
    expect(onStrip).toBe(false);
    expect(inTheViewer).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(drawn('sY')).toBe(false); // checked, but the fresh ranking does not rank it: left out
    // Turismo refetch + its block check. Playback tokens may remint for the Shorts rail
    // (ten viral posters) while that runs — not a stories-strip request.
    expect(stripRequests().filter((kind) => kind !== 'fetch:/api/shorts/playback-token'))
      .toEqual(['rpc:get_paginated_turismo_posts', 'rpc:rec_blocked_among']);
  });

  it('blocker 2: the answer that named uX is collected from the cache, the rows go back to the older answer\'s authors — 400 s on the Home and sX is never drawn, nor shX, asking nothing', async () => {
    // K1: the seed of PAGE_WITH_X (rows {u1, uX}, nobody blocked).
    rememberServing();
    net.payload = PAGE_WITH_X;
    await openHome();
    await advance(500);
    expect(drawn('sX')).toBe(true);
    // uX blocks the viewer; a refresh fails, and the strip's own rows {u1, u9, uX} get K2, which names uX.
    net.blocked = ['uX'];
    net.rows = [S1, OPEN_STORY, BLOCKED_STORY];
    net.home = 'unavailable';
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    act(() => { void feed!.refresh(); });
    await advance(800);
    expect(stripRequests()).toContain('rpc:rec_blocked_among');
    expect(drawn('sX')).toBe(false);
    // The rows go back to {u1, uX}: K1's key. Nothing observes K2 any more.
    net.rows = [S1, BLOCKED_STORY];
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    await advance(500);
    net.asked = [];
    let storySeen = drawn('sX');
    let shortSeen = shortDrawn('shX');
    for (let elapsed = 0; elapsed < 400_000; elapsed += 5_000) {
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      if (drawn('sX')) storySeen = true;
      if (shortDrawn('shX')) shortSeen = true;
    }
    expect(storySeen).toBe(false);
    expect(shortSeen).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(stripRequests()).toEqual([]);
  });

  it('a fresh ranking that matches none of the held stories draws none of them, and the viewer closes — not the author fallback', async () => {
    net.home = 'off';
    net.rows = [BLOCKED_STORY];
    net.storyOrder = ['sX'];
    await openHome();
    await advance(600);
    expect(drawn('sX')).toBe(true);
    openStory('sX');
    expect(inViewer()).toEqual(['sX']);
    // uX blocks the viewer; only the ranking is asked again, and it ranks a story the strip does not hold.
    net.blocked = ['uX'];
    net.storyOrder = ['s9'];
    net.asked = [];
    act(() => { void client!.invalidateQueries({ queryKey: queryKeys.recommendations.surface(VIEWER, 'stories', HOME_STRIP_LIMIT) }); });
    await advance(400); // the ranking answers at 350 ms
    expect(drawn('sX')).toBe(false);
    expect(inViewer()).toBeNull();
    expect(await everDrawn('sX', 60_000)).toBe(false);
    expect(stripRequests()).toEqual(['fetch:/api/rec/suggest']);
  });
});

describe('round 7, the residual edge: a clearance by author does not outweigh a ranking that arrives while the re-check is in flight', () => {
  it('the standing answer had no ranking (clearance by author); a fresh ranking that leaves sX out lands mid-check: sX leaves the strip and the viewer at once, nothing extra is asked', async () => {
    // The aggregator off, the ranker answering nothing: the strip's rows [s1, sX], cleared by author.
    net.home = 'off';
    net.rows = [S1, BLOCKED_STORY];
    await openHome();
    await advance(600);
    expect(drawn('sX')).toBe(true);
    openStory('s1');
    expect(inViewer()).toEqual(['s1', 'sX']);
    // uX blocks the viewer. The rows come back with a new author set whose check is slow (3 s), and
    // the ranking is asked again: it answers at 350 ms, leaving sX out.
    net.blocked = ['uX'];
    net.storyOrder = ['s1'];
    net.rows = [S1, BLOCKED_STORY, NEW_STORY];
    net.latency.block = 3000;
    net.asked = [];
    act(() => {
      void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] });
      void client!.invalidateQueries({ queryKey: queryKeys.recommendations.surface(VIEWER, 'stories', HOME_STRIP_LIMIT) });
    });
    await advance(400);
    let onStrip = drawn('sX');
    let inTheViewer = Boolean(inViewer()?.includes('sX'));
    for (let elapsed = 0; elapsed < 2500; elapsed += STEP_MS) {
      await advance(STEP_MS);
      if (drawn('sX')) onStrip = true;
      if (inViewer()?.includes('sX')) inTheViewer = true;
    }
    expect(onStrip).toBe(false);
    expect(inTheViewer).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(inViewer()).toEqual(['s1']);
    expect(stripRequests()).toEqual(['fetch:/api/rec/suggest', 'rpc:get_paginated_turismo_posts', 'rpc:rec_blocked_among']);
  });
});
describe('round 8: an answer is as old as its question, and belongs to the account that asked it', () => {
  /** Moves the clock `ms` on in 5 s steps; whether `seen()` was ever true after one. */
  async function everAfter(ms: number, seen: () => boolean): Promise<boolean> {
    let ever = seen();
    for (let elapsed = 0; elapsed < ms; elapsed += 5_000) {
      await act(async () => { await vi.advanceTimersByTimeAsync(5_000); });
      if (seen()) ever = true;
    }
    return ever;
  }

  it('a slow check decided before uX blocked the viewer, landing after a check that named uX: sX is never drawn again, 320 s on, asking nothing', async () => {
    // The aggregator off. Rows [s1, sX] (key Ka); Ka's check is slow (3 s) and decided now: nobody.
    net.home = 'off';
    net.rows = [S1, BLOCKED_STORY];
    net.latency.block = 3000;
    await openHome();
    await advance(300);
    expect(net.asked.filter((entry) => entry.name === 'rec_blocked_among')).toHaveLength(1);
    // uX blocks the viewer. The rows are refetched as {u1, u9, uX}: a fast check names uX (at T).
    net.blocked = ['uX'];
    net.latency.block = 100;
    net.rows = [S1, OPEN_STORY, BLOCKED_STORY];
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    await advance(400);
    expect(drawn('sX')).toBe(false);
    expect(drawn('s1')).toBe(true);
    // The rows go back to Ka while Ka's check is still on its way; its "nobody" lands after T.
    net.rows = [S1, BLOCKED_STORY];
    act(() => { void client!.invalidateQueries({ queryKey: ['turismo-stories-strip'] }); });
    await advance(400);
    net.asked = [];
    expect(await everAfter(320_000, () => drawn('sX'))).toBe(false);
    expect(drawn('s1')).toBe(true);
    expect(stripRequests()).toEqual([]);
  });

  it('a Shorts answer asked before the strip\'s check named its author, landing after it: the Short is never drawn, 320 s on', async () => {
    // The aggregator off. The row asks for its Shorts (sh2, by uS2) at once; the answer is slow (3 s).
    net.home = 'off';
    net.latency.shorts = 3000;
    net.rows = [{ id: 'sZ', user_id: 'uS2', media_url: 'https://cdn.example/sZ.webp', full_name: 'Zé', created_at: '2026-10-09T09:10:00Z', expires_at: FUTURE }];
    await openHome();
    await advance(150);
    expect(net.asked.some((entry) => entry.name === 'fetch:/api/shorts/viral')).toBe(true);
    // uS2 blocks the viewer: the strip's check, asked after, names uS2; then the Shorts land.
    net.blocked = ['uS2'];
    await advance(3500);
    expect(net.asked.some((entry) => entry.name === 'rec_blocked_among' && entry.until < Date.now())).toBe(true);
    expect(await everAfter(320_000, () => shortDrawn('sh2'))).toBe(false);
  });

  it('the account switches while the strip\'s check is on its way: its late answer never wipes the next account\'s record', async () => {
    const NEXT = 'bbbbbbbb-0000-4000-8000-000000000002';
    net.home = 'off';
    net.rows = [S1];
    net.latency.block = 3000;
    await openHome();
    await advance(300); // the check is asked, for this account
    // Sign-out and the next account's sign-in; its first seed names uX.
    clearSessionBlocks();
    adoptSessionBlocksViewer(NEXT);
    noteBlocked(NEXT, ['uX'], Date.now());
    await advance(3500); // the first account's check lands
    expect(knownBlocks(NEXT).has('uX')).toBe(true);
    expect(knownBlocks(VIEWER).size).toBe(0);
  });
});