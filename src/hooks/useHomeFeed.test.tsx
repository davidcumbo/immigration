// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHomeFeed } from './useHomeFeed';
import type { HomePageOutcome, HomePagePayload } from '../lib/homeAggregatorClient';
import { POST_MODERATION_SELECT } from '../lib/postModeration';
import { FEED_QUERY_KEY } from '../lib/feedQuery';
import { shouldDehydrateQuery } from '../components/QueryProvider';

const mocks = vi.hoisted(() => ({
  page: vi.fn(), config: vi.fn(), overlay: vi.fn(), from: vi.fn(), rpc: vi.fn(), getSession: vi.fn(),
  reconnect: undefined as (() => void) | undefined,
}));
vi.mock('../lib/supabase', () => ({
  supabase: { from: mocks.from, rpc: mocks.rpc, auth: { getSession: mocks.getSession } },
}));
vi.mock('../lib/workerReadRoutes', () => ({ WORKER_READ_ROUTES_ENABLED: true }));
vi.mock('../lib/recommendations/client', () => ({
  fetchRecConfig: mocks.config, openFeedSession: vi.fn(), fetchFeedSessionPage: vi.fn(),
}));
vi.mock('../lib/feedOverlayClient', () => ({ fetchFeedOverlay: mocks.overlay }));
vi.mock('../lib/shortsClient', () => ({ primePlaybackTokens: vi.fn() }));
vi.mock('../lib/networkStatus', () => ({ useReconnectEffect: (callback: () => void) => { mocks.reconnect = callback; } }));
vi.mock('../lib/homeAggregatorClient', async (importOriginal) => ({
  ...await importOriginal<typeof import('../lib/homeAggregatorClient')>(),
  fetchHomePage: mocks.page,
  homeAggregatorState: () => 'serving',
}));

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
const session = { user: { id: 'viewer' }, access_token: 'test-token' } as Session;
const t = (key: string) => key;
let client: QueryClient;
let root: ReturnType<typeof createRoot>;
let host: HTMLDivElement;
let current: ReturnType<typeof useHomeFeed>;

function response(ids: string[], cursor: string | null): HomePageOutcome {
  const payload: HomePagePayload = {
    cursor,
    page: {
      posts: ids.map((id) => ({
        id, author_id: `author-${id}`, author: { name: id }, content: id,
        created_at: '2026-10-12T00:00:00Z',
      })),
      turismo: [], events: [], help: [],
    },
    overlay: { stamped: ids.slice(0, 1), saved: [], reposted: [], blocked: [], order: ids, story_order: [] },
    stories: [], shorts: { rows: [], tokens: {}, ttl: 60 }, reasons: {},
    personalized: true, generatedAt: '2026-10-12T00:00:00Z',
  };
  return { kind: 'served', payload };
}

/**
 * A direct PostgREST read: any chain of filters, answering `posts` for the posts table and no
 * rows elsewhere. The columns each posts read selects are pushed onto `selects`.
 */
function directRead(posts: Record<string, unknown>[], selects: string[] = []) {
  return (table: string) => {
    const rows = table === 'posts' ? posts : [];
    const chain = {
      select: (columns: string) => { if (table === 'posts') selects.push(columns); return chain; },
      is: () => chain, or: () => chain, order: () => chain, range: () => chain,
      then: (resolve: (value: { data: unknown[]; error: null }) => unknown) => Promise.resolve({ data: rows, error: null }).then(resolve),
    };
    return chain;
  };
}
const directPost = (id: string) => ({ id, author_id: `author-${id}`, author: { name: id }, content: id, created_at: '2026-10-12T00:00:00Z' });

function Probe({ enabled }: { enabled: boolean }) {
  current = useHomeFeed({ session, t, enabled });
  return null;
}

async function render(enabled: boolean) {
  await act(async () => root.render(
    <QueryClientProvider client={client}><Probe enabled={enabled} /></QueryClientProvider>,
  ));
}

async function until(predicate: () => boolean) {
  for (let i = 0; i < 100; i += 1) {
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    if (predicate()) return;
  }
  throw new Error('Feed did not settle');
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.config.mockResolvedValue({ homeFeedSessions: false });
  mocks.page.mockResolvedValue(response(['first'], 'next-cursor'));
  mocks.getSession.mockResolvedValue({ data: { session } });
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); client.clear(); host.remove(); });

describe('progressive home feed requests', () => {
  it('starts no text feed work while its mode is inactive, including explicit refresh and reconnect', async () => {
    await render(false);
    await act(async () => {
      current.loadMore();
      current.retry();
      await current.refresh();
      mocks.reconnect?.();
    });
    expect(mocks.page).not.toHaveBeenCalled();
    expect(mocks.config).not.toHaveBeenCalled();
    expect(mocks.overlay).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();

    await render(true);
    await until(() => current.status === 'ready');
    expect(mocks.page).toHaveBeenCalledTimes(1);
    expect(current.items.map((item) => item.id)).toEqual(['first']);
    expect(current.items[0].isStamped).toBe(true);
  });

  it('retains the current feed when changing modes without background paging or refresh', async () => {
    await render(true);
    await until(() => current.status === 'ready');
    const generation = current.generation;
    await render(false);
    await act(async () => {
      current.loadMore();
      current.retry();
      await current.refresh();
      mocks.reconnect?.();
    });
    expect(mocks.page).toHaveBeenCalledTimes(1);
    await render(true);
    expect(current.generation).toBe(generation);
    expect(current.items.map((item) => item.id)).toEqual(['first']);
    expect(mocks.page).toHaveBeenCalledTimes(1);
  });

  it('requests only the next cursor once when the scroll observer fires repeatedly before render', async () => {
    await render(true);
    await until(() => current.status === 'ready');
    let finishPage!: (value: HomePageOutcome) => void;
    mocks.page.mockImplementationOnce(() => new Promise<HomePageOutcome>((resolve) => { finishPage = resolve; }));
    act(() => {
      current.loadMore();
      current.loadMore();
      current.loadMore();
    });
    await until(() => mocks.page.mock.calls.length >= 2);
    expect(mocks.page).toHaveBeenCalledTimes(2);
    expect(mocks.page.mock.calls[1][1]).toBe('next-cursor');
    await act(async () => finishPage(response(['second'], null)));
    await until(() => current.items.length === 2);
    expect(current.items.map((item) => item.id)).toEqual(['first', 'second']);
    expect(current.hasMore).toBe(false);
    expect(mocks.page).toHaveBeenCalledTimes(2);
  });
});

describe('the Shorts row the first page seeds', () => {
  it('leaves out a Short whose author cannot be named: no block answer can cover it', async () => {
    const served = response(['first'], null);
    if (served.kind !== 'served') throw new Error('unreachable');
    served.payload.shorts = {
      rows: [{ id: 'named', author_user_id: 'u1' }, { id: 'nameless', author_user_id: null }, { id: 'absent' }, { id: 'empty', author_user_id: '' }],
      tokens: {},
      ttl: 60,
    };
    mocks.page.mockResolvedValue(served);
    await render(true);
    await until(() => current.status === 'ready');
    expect((client.getQueryData<Array<{ id: string }>>(['shorts-viral-row']) ?? []).map((row) => row.id)).toEqual(['named']);
  });
});

/**
 * After an iOS resume, React state still holds the expired access token; supabase-js refreshes
 * it before it answers getSession(). Measured 2026-10-11..15: /api/home/page and /api/feed/page
 * answered 401 to the stale copy and the Home fell back to ~7 direct reads per page.
 */
describe('the Worker routes get the token supabase-js holds now', () => {
  const FRESH = 'fresh-token';
  const fresh = { user: { id: 'viewer' }, access_token: FRESH } as Session;
  const feedPageBearers: string[] = [];

  beforeEach(() => {
    feedPageBearers.length = 0;
    mocks.getSession.mockResolvedValue({ data: { session: fresh } });
    // The Worker as it answers: the aggregator serves the fresh token and is unavailable to any other.
    mocks.page.mockImplementation(async (token: string): Promise<HomePageOutcome> => (
      token === FRESH ? response(['first'], null) : { kind: 'unavailable' }
    ));
    mocks.from.mockImplementation(directRead([directPost('direct')]));
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    mocks.overlay.mockResolvedValue({ stamped: [], reposted: [], saved: [], blocked: [], order: null, storyOrder: null });
    vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
      if (String(url).includes('/api/feed/page')) {
        feedPageBearers.push(String((init?.headers as Record<string, string> | undefined)?.Authorization));
      }
      return new Response('{}', { status: 401 });
    }));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('sends the refreshed token, not the expired one in React state, and makes no direct read', async () => {
    await render(true);
    await until(() => current.status === 'ready');
    expect(mocks.page).toHaveBeenCalledTimes(1);
    expect(mocks.page.mock.calls[0][0]).toBe(FRESH);
    expect(feedPageBearers).toEqual([]);
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.rpc).not.toHaveBeenCalled();
    expect(current.items.map((item) => item.id)).toEqual(['first']);
  });

  it('keeps the direct reads when both routes really answer 401 to the fresh token', async () => {
    mocks.page.mockResolvedValue({ kind: 'unavailable' });
    await render(true);
    await until(() => current.status === 'ready');
    expect(mocks.page.mock.calls[0][0]).toBe(FRESH);
    expect(feedPageBearers).toEqual([`Bearer ${FRESH}`]);
    expect(mocks.from).toHaveBeenCalledWith('posts');
    expect(mocks.rpc).toHaveBeenCalledWith('get_paginated_turismo_posts', expect.anything());
    expect(current.items.map((item) => item.id)).toEqual(['direct']);
  });

  it('never sends a token that supabase-js holds for another account', async () => {
    mocks.getSession.mockResolvedValue({ data: { session: { user: { id: 'someone-else' }, access_token: 'other-token' } } });
    await render(true);
    await until(() => current.status === 'ready');
    expect(mocks.page).not.toHaveBeenCalled();
    expect(feedPageBearers).toEqual([]);
    expect(mocks.from).toHaveBeenCalledWith('posts');
  });
});

/**
 * The feed query is persisted to IndexedDB under a key with no viewer in it. The aggregator's page
 * is this viewer's ranked selection without the authors they blocked or muted, and the direct
 * reads hand a viewer their own posts under review: neither may reach the device.
 */
describe('which feeds may be written to the device', () => {
  const approved = (id: string) => ({ ...directPost(id), status: 'approved' });
  const persistable = () => shouldDehydrateQuery(client.getQueryCache().find({ queryKey: FEED_QUERY_KEY, exact: true })!);

  beforeEach(() => {
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    mocks.overlay.mockResolvedValue({ stamped: [], reposted: [], saved: [], blocked: [], order: null, storyOrder: null });
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it('never the page the aggregator chose for this viewer', async () => {
    await render(true);
    await until(() => current.status === 'ready');
    expect(current.items.map((item) => item.id)).toEqual(['first']);
    expect(persistable()).toBe(false);
  });

  it('the shared page from the Worker\'s edge cache, the same for every viewer', async () => {
    mocks.page.mockResolvedValue({ kind: 'unavailable' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
      posts: [approved('edge-post')], turismo: [], events: [], help: [],
    }), { status: 200 })));
    await render(true);
    await until(() => current.status === 'ready');
    expect(current.items.map((item) => item.id)).toEqual(['edge-post']);
    expect(persistable()).toBe(true);
  });

  it('the direct reads only while every post on them is approved — never with the viewer\'s own post under review', async () => {
    mocks.page.mockResolvedValue({ kind: 'unavailable' });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
    mocks.from.mockImplementation(directRead([approved('public-post')]));
    await render(true);
    await until(() => current.status === 'ready');
    expect(persistable()).toBe(true);

    act(() => root.unmount());
    client.clear();
    root = createRoot(host);
    mocks.from.mockImplementation(directRead([approved('public-post'), { ...directPost('my-pending-post'), status: 'pending' }]));
    await render(true);
    await until(() => current.status === 'ready');
    expect(current.items.map((item) => item.id)).toContain('my-pending-post');
    expect(persistable()).toBe(false);
  });
});

/**
 * The moderation note travels only on the direct reads — the Worker's shared answers never carry
 * it (worker/cache/sharedPostRow.ts) — as the embedded moderation record, which RLS answers for
 * the post's author and the admins only (20261015190000).
 */
describe('the moderation note, on the direct reads', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('embeds the record, and gives a card its note only while its post is pending or rejected', async () => {
    const selects: string[] = [];
    mocks.page.mockResolvedValue({ kind: 'unavailable' });
    mocks.from.mockImplementation(directRead([
      { ...directPost('pending-post'), status: 'pending', moderation: { note: 'nota-p' } },
      { ...directPost('rejected-post'), status: 'rejected', moderation: [{ note: 'nota-r' }] },
      { ...directPost('approved-post'), status: 'approved', moderation: { note: 'nota-a' } },
    ], selects));
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    mocks.overlay.mockResolvedValue({ stamped: [], reposted: [], saved: [], blocked: [], order: null, storyOrder: null });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));

    await render(true);
    await until(() => current.status === 'ready');

    expect(selects.length).toBeGreaterThan(0);
    expect(selects.every((columns) => columns.includes(POST_MODERATION_SELECT))).toBe(true);
    const noteOf = (id: string) => current.items.find((item) => item.id === id)?.moderation_note;
    expect(noteOf('pending-post')).toBe('nota-p');
    expect(noteOf('rejected-post')).toBe('nota-r');
    expect(noteOf('approved-post')).toBeNull();
  });
});

/**
 * Every post is the person's: a specialist's page is their profile (one profile per person,
 * 2026-10-23), so the direct reads join profiles alone and a card is signed by, and opens, the
 * account that wrote the post.
 */
describe('the author, on the direct reads', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('is the person who wrote the post, read from profiles and never from a page', async () => {
    const selects: string[] = [];
    mocks.page.mockResolvedValue({ kind: 'unavailable' });
    mocks.from.mockImplementation(directRead([
      { ...directPost('p1'), status: 'approved', author: { name: 'Ana Costa', avatar: 'https://immitrip.com/media/ana.webp', role: 'user' } },
    ], selects));
    mocks.rpc.mockResolvedValue({ data: [], error: null });
    mocks.overlay.mockResolvedValue({ stamped: [], reposted: [], saved: [], blocked: [], order: null, storyOrder: null });
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));

    await render(true);
    await until(() => current.status === 'ready');

    expect(selects.length).toBeGreaterThan(0);
    expect(selects.every((columns) => columns.includes('author:profiles!posts_author_id_fkey(') && !columns.includes('business'))).toBe(true);
    const item = current.items.find((entry) => entry.id === 'p1');
    expect(item?.authorUserId).toBe('author-p1');
    expect(item?.author).toMatchObject({
      id: 'author-p1', name: 'Ana Costa', handle: '@anacosta', avatar: 'https://immitrip.com/media/ana.webp', isVerified: false,
    });
  });
});
