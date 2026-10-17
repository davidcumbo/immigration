// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Session } from '@supabase/supabase-js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { useHomeFeed } from './useHomeFeed';
import type { HomePageOutcome, HomePagePayload } from '../lib/homeAggregatorClient';

const mocks = vi.hoisted(() => ({
  page: vi.fn(), config: vi.fn(), overlay: vi.fn(), from: vi.fn(), rpc: vi.fn(),
  reconnect: undefined as (() => void) | undefined,
}));
vi.mock('../lib/supabase', () => ({ supabase: { from: mocks.from, rpc: mocks.rpc } }));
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
      turismo: [], journeys: [], events: [], help: [],
    },
    overlay: { stamped: ids.slice(0, 1), saved: [], reposted: [], blocked: [], order: ids, story_order: [] },
    stories: [], shorts: { rows: [], tokens: {}, ttl: 60 }, reasons: {},
    personalized: true, generatedAt: '2026-10-12T00:00:00Z',
  };
  return { kind: 'served', payload };
}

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
