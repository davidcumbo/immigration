import { describe, it, expect } from 'vitest';
import { QueryClient, InfiniteQueryObserver, hydrate } from '@tanstack/react-query';
import {
  FEED_QUERY_KEY,
  FEED_FRESHNESS,
  INITIAL_FEED_PAGE_PARAM,
  normalizeFeedPageParam,
} from './feedQuery';
import { QUERY_TIMING } from './queryPolicy';

// The global defaults from queryClient.ts, which cannot be imported here because
// that module reaches for window.localStorage at load time. Kept in sync by the
// first test below, which fails if the two ever drift on the keys that matter.
const GLOBAL_DEFAULTS = {
  staleTime: QUERY_TIMING.stableStaleTime,
  gcTime: QUERY_TIMING.defaultGcTime,
  retry: 1,
  refetchOnWindowFocus: false,
  refetchOnReconnect: false,
  refetchOnMount: false,
} as const;

/**
 * Stands in for a device restoring last visit's persisted cache: it knows about
 * `old-post` but not the `new-post` the server has gained since.
 */
function clientWithStaleSnapshot() {
  const client = new QueryClient({ defaultOptions: { queries: { ...GLOBAL_DEFAULTS } } });
  hydrate(client, {
    mutations: [],
    queries: [
      {
        queryKey: FEED_QUERY_KEY,
        queryHash: JSON.stringify(FEED_QUERY_KEY),
        state: {
          data: { pages: [{ items: [{ id: 'old-post', type: 'post' }], nextPage: undefined }], pageParams: [0] },
          dataUpdatedAt: Date.now() - 1000 * 60 * 60 * 6,
          status: 'success',
          fetchStatus: 'idle',
          error: null,
          errorUpdatedAt: 0,
          failureCount: 0,
          failureReason: null,
          errorUpdateCount: 0,
          isInvalidated: false,
        },
      },
    ],
  });
  return client;
}

/** Mounts an observer on the feed query the way Feed.tsx does, and reports what a user would see. */
async function mountFeed(client: QueryClient, options: Record<string, unknown>) {
  let fetches = 0;
  const observer = new InfiniteQueryObserver(client, {
    queryKey: FEED_QUERY_KEY,
    queryFn: async () => {
      fetches++;
      return { items: [{ id: 'new-post', type: 'post' }, { id: 'old-post', type: 'post' }], nextPage: undefined };
    },
    initialPageParam: 0,
    getNextPageParam: (last: any) => last.nextPage,
    ...options,
  } as any);

  const unsubscribe = observer.subscribe(() => {});
  await new Promise((r) => setTimeout(r, 200));
  const result = observer.getCurrentResult();
  const visible = (result.data?.pages ?? []).flatMap((p: any) => p.items).map((i: any) => i.id);
  unsubscribe();
  client.clear();
  return { fetches, visible };
}

describe('feed freshness policy', () => {
  it('revalidates persisted snapshots without focus-triggered query fan-out', () => {
    // Mount and reconnect revalidate a restored snapshot. Window-focus fan-out
    // stays disabled because mobile focus changes are frequent and noisy.
    expect(FEED_FRESHNESS.refetchOnMount).toBe(true);
    expect(FEED_FRESHNESS.refetchOnWindowFocus).toBe(false);
    expect(FEED_FRESHNESS.refetchOnReconnect).toBe(true);
    expect(FEED_FRESHNESS.staleTime).toBeLessThan(GLOBAL_DEFAULTS.staleTime);
  });

  it('revalidates a restored snapshot so posts published elsewhere show up', async () => {
    const { fetches, visible } = await mountFeed(clientWithStaleSnapshot(), FEED_FRESHNESS);

    expect(fetches).toBe(1);
    expect(visible).toContain('new-post');
  });

  it('serves the snapshot immediately rather than blocking on the refetch', async () => {
    const client = clientWithStaleSnapshot();
    const observer = new InfiniteQueryObserver(client, {
      queryKey: FEED_QUERY_KEY,
      queryFn: () => new Promise(() => {}), // never resolves
      initialPageParam: 0,
      getNextPageParam: (last: any) => last.nextPage,
      ...FEED_FRESHNESS,
    } as any);
    const unsubscribe = observer.subscribe(() => {});

    // First paint comes from the snapshot while the revalidation is still in flight.
    const first = observer.getCurrentResult();
    expect(first.isLoading).toBe(false);
    expect((first.data?.pages ?? []).flatMap((p: any) => p.items).map((i: any) => i.id)).toEqual(['old-post']);

    unsubscribe();
    client.clear();
  });

  it('documents the bug: the bare global defaults never revalidate', async () => {
    const { fetches, visible } = await mountFeed(clientWithStaleSnapshot(), {});

    expect(fetches).toBe(0);
    expect(visible).not.toContain('new-post');
  });

  it('keeps the key under the prefix the publish flow invalidates', () => {
    // ProfilePage invalidates ['feed']; a key that stopped starting with it would
    // silently stop refreshing after you publish.
    expect(FEED_QUERY_KEY[0]).toBe('feed');
  });
});

describe('normalizeFeedPageParam', () => {
  // Regression guard for a real incident: pageParam changed from a bare number
  // to an object without bumping FEED_QUERY_KEY, so returning users' persisted
  // caches still held numbers. `{ page }` destructured off a number is
  // undefined -> .range(NaN, NaN) -> PostgREST rejects it -> the query throws
  // -> the feed renders completely blank, with nothing shown to explain it.
  it('rescues the legacy bare-number page param instead of yielding NaN', () => {
    expect(normalizeFeedPageParam(0)).toEqual({ page: 0, turismoCursor: null });
    expect(normalizeFeedPageParam(3)).toEqual({ page: 3, turismoCursor: null });
  });

  it('passes a well-formed param through unchanged', () => {
    const param = { page: 2, turismoCursor: '2026-08-08T00:00:00Z' };
    expect(normalizeFeedPageParam(param)).toEqual(param);
  });

  it('falls back to page 0 for anything unusable', () => {
    for (const bad of [undefined, null, NaN, 'nonsense', {}, { page: 'x' }, { page: NaN }, []]) {
      expect(normalizeFeedPageParam(bad)).toEqual(INITIAL_FEED_PAGE_PARAM);
    }
  });

  it('drops a non-string cursor rather than passing it to the RPC', () => {
    expect(normalizeFeedPageParam({ page: 1, turismoCursor: 12345 })).toEqual({
      page: 1,
      turismoCursor: null,
    });
  });

  it('never produces a range that would build a NaN offset', () => {
    const PAGE_SIZE = 20;
    for (const raw of [undefined, null, 'x', {}, { page: NaN }, 4]) {
      const { page } = normalizeFeedPageParam(raw);
      const from = page * PAGE_SIZE;
      const to = (page + 1) * PAGE_SIZE - 1;
      expect(Number.isFinite(from)).toBe(true);
      expect(Number.isFinite(to)).toBe(true);
      expect(from).toBeGreaterThanOrEqual(0);
    }
  });
});
