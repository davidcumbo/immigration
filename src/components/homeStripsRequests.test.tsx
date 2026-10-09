// @vitest-environment jsdom
/**
 * The strips around the Home feed (the stories strip, the Shorts row) on a COLD open — the first
 * open of a page lifetime with nothing remembered about the Home aggregator (the first ever, or
 * the first after its one-hour memory expired).
 *
 * The real feed hook, the real strips and the real aggregator client run together; only the
 * network is fake. What is counted is every request a strip makes on its own: the stories rows
 * (get_paginated_turismo_posts at the strip's limit), their ranking (rec_recommend 'stories'),
 * the block check (rec_blocked_among), the Shorts row (/api/shorts/viral, or shorts_viral_feed)
 * and its poster tokens (/api/shorts/playback-token).
 */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Session } from '@supabase/supabase-js';

const VIEWER = 'aaaaaaaa-0000-4000-8000-000000000001';
const FUTURE = '2099-01-01T00:00:00Z';
const SESSION = { access_token: 'jwt-test', user: { id: VIEWER } } as unknown as Session;

type HomeAnswer = 'served' | 'off' | 'unavailable' | 'hang';

const net = vi.hoisted(() => ({
  home: 'served' as 'served' | 'off' | 'unavailable' | 'hang',
  rpc: [] as Array<{ name: string; args: Record<string, unknown> }>,
  fetches: [] as string[],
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
      if (name === 'rec_recommend') return Promise.resolve({ data: { items: [], personalized: false }, error: null });
      if (name === 'feed_viewer_overlay') return Promise.resolve({ data: null, error: null });
      if (name === 'get_paginated_turismo_posts') {
        return Promise.resolve({ data: [{ id: 's9', user_id: 'u9', media_url: 'https://cdn.example/s9.webp', created_at: '2026-10-09T09:00:00Z', expires_at: '2099-01-01T00:00:00Z' }], error: null });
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

import { useHomeFeed } from '../hooks/useHomeFeed';
import { StoriesCoverflow } from './StoriesCoverflow';
import { ViralShortsRow } from './shorts/ViralShortsRow';
import { MemoryRouter } from 'react-router-dom';
import { resetHomeAggregator } from '../lib/homeAggregatorClient';
import { clearPlaybackTokenCache } from '../lib/shortsClient';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const HOME_PAYLOAD = {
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

const fakeFetch = vi.fn(async (input: RequestInfo | URL) => {
  const url = String(input);
  net.fetches.push(url);
  if (url.startsWith('/api/home/page')) {
    if (net.home === 'hang') return new Promise<Response>(() => { /* never answers */ });
    if (net.home === 'off') return json({ code: 'AGGREGATOR_OFF' }, 404);
    if (net.home === 'unavailable') return json({ error: 'busy' }, 503);
    return json(HOME_PAYLOAD);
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

function Home() {
  // As on the Home: the feed hook and both strips in one tree, mounted together (the Shorts row
  // here from the first frame — the worst case; on the Home it mounts with the feed's items).
  useHomeFeed({ session: SESSION, t: (key) => key });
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

async function openHome() {
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<QueryClientProvider client={client!}><Home /></QueryClientProvider>);
  });
}

async function wait(ms: number) {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
}

beforeEach(() => {
  resetHomeAggregator();
  clearPlaybackTokenCache();
  window.localStorage.clear();
  net.rpc = [];
  net.fetches = [];
  net.home = 'served';
  vi.stubGlobal('fetch', fakeFetch);
});

afterEach(() => {
  act(() => root?.unmount());
  host?.remove();
  client?.clear();
  root = null;
  host = null;
  client = null;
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
    window.localStorage.setItem('himmih.home.aggregator', JSON.stringify({ state: 'serving', until: Date.now() + 3_600_000 }));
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
