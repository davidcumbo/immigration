import { describe, it, expect } from 'vitest';
import { QueryClient, InfiniteQueryObserver, hydrate } from '@tanstack/react-query';
import {
  FEED_QUERY_KEY,
  FEED_FRESHNESS,
  INITIAL_FEED_PAGE_PARAM,
  normalizeFeedPageParam,
} from './feedQuery';
import { QUERY_TIMING } from './queryPolicy';

// The CURRENT global defaults from queryClient.ts, which cannot be imported
// here because that module reaches for window.localStorage at load time. Kept
// in sync manually — a change to queryClient.ts's defaultOptions.queries
// should update this to match, or the tests below stop meaning what they say.
const CURRENT_GLOBAL_DEFAULTS = {
  staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
  gcTime: QUERY_TIMING.defaultGcTime,
  refetchOnWindowFocus: false,
  refetchOnReconnect: true,
  refetchOnMount: true,
} as const;

/**
 * The PRE-Phase-2 global defaults — staleTime 10min, every refetch trigger
 * disabled. Kept only for the regression test below that documents the
 * incident these caused: layered under the persisted cache, a query satisfied
 * once by a restored snapshot never ran again on that device. FEED_FRESHNESS
 * exists because of this bug. It is retired as the live default (see
 * queryClient.ts) but the failure mode it produced is worth being able to
 * demonstrate on demand, since the new global default is a policy choice that
 * could in principle be reverted by a future edit without anyone connecting it
 * back to this history.
 */
const PRE_PHASE_2_UNSAFE_DEFAULTS = {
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
function clientWithStaleSnapshot(defaults: Record<string, unknown> = CURRENT_GLOBAL_DEFAULTS) {
  const client = new QueryClient({ defaultOptions: { queries: { ...defaults } } });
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
  });

  it('now coincides with the global default, not just overrides it', () => {
    // FEED_FRESHNESS used to exist SOLELY to opt the feed out of an unsafe
    // global default. Phase 2 fixed that default globally, so these values are
    // now redundant with queryClient.ts rather than an exception to it — this
    // equality is what proves the fix landed at the right layer. FEED_FRESHNESS
    // stays in place regardless: removing it would leave the feed's freshness
    // silently dependent on the global default never changing again.
    expect(FEED_FRESHNESS.staleTime).toBe(CURRENT_GLOBAL_DEFAULTS.staleTime);
    expect(FEED_FRESHNESS.refetchOnMount).toBe(CURRENT_GLOBAL_DEFAULTS.refetchOnMount);
    expect(FEED_FRESHNESS.refetchOnReconnect).toBe(CURRENT_GLOBAL_DEFAULTS.refetchOnReconnect);
    expect(FEED_FRESHNESS.refetchOnWindowFocus).toBe(CURRENT_GLOBAL_DEFAULTS.refetchOnWindowFocus);
  });

  it('revalidates a restored snapshot so posts published elsewhere show up', async () => {
    const { fetches, visible } = await mountFeed(clientWithStaleSnapshot(), FEED_FRESHNESS);

    expect(fetches).toBe(1);
    expect(visible).toContain('new-post');
  });

  it('also revalidates under the bare CURRENT global defaults (no local override needed)', async () => {
    // With the Phase 2 fix, a screen that forgets to spread FEED_FRESHNESS no
    // longer reproduces the incident — the global default alone now revalidates.
    const { fetches, visible } = await mountFeed(clientWithStaleSnapshot(), {});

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

  it('documents the incident: the PRE-Phase-2 unsafe defaults never revalidated', async () => {
    // Historical regression guard, not a test of current behaviour — see
    // PRE_PHASE_2_UNSAFE_DEFAULTS's docstring. This is why FEED_FRESHNESS was
    // introduced, and why staleTime/refetchOnMount/refetchOnReconnect must
    // never again be set this way at the global level.
    const { fetches, visible } = await mountFeed(
      clientWithStaleSnapshot(PRE_PHASE_2_UNSAFE_DEFAULTS),
      {},
    );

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
