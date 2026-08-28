import { QueryClient } from '@tanstack/react-query';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import { QUERY_TIMING } from './queryPolicy';
import { NO_MUTATION_RETRY, queryRetryDelay, smartQueryRetry } from './queryRetry';

/**
 * Global QueryClient defaults.
 *
 * PREVIOUS DEFAULTS (kept here as the record of what changed and why):
 *
 *   staleTime: 10 minutes         refetchOnWindowFocus: false
 *   gcTime:    30 minutes         refetchOnReconnect:   false
 *   retry:     1 (unconditional)  refetchOnMount:       false
 *
 * That combination, layered under the persisted cache, produced a documented
 * failure: a query satisfied once by a restored localStorage snapshot would
 * never run again on that device. staleTime never expired inside a session
 * long enough to notice, refetchOnMount:false declined to revalidate the
 * restored value regardless, and reconnecting after a mobile network drop
 * — precisely when a cache most needs to reconcile — was suppressed too. The
 * feed hit this for real (see FEED_FRESHNESS in feedQuery.ts, which existed
 * only to opt back out of these defaults) and the incident is why this file no
 * longer defines them this way for anything.
 *
 * NEW DEFAULTS:
 *
 *   staleTime: 60s   — most domains override this explicitly via the factories
 *                      in queryOptions.ts; 60s is the safe floor for anything
 *                      that does not.
 *   refetchOnMount: true — refetches only if the query is actually stale past
 *                      staleTime; a fresh query mounting again does not
 *                      refetch. This is React Query's own behavior for `true`,
 *                      not `'always'` — it was not previously relied on
 *                      because `false` was disabling it outright.
 *   refetchOnReconnect: true — the one trigger that must not be globally off:
 *                      reconnect is the moment a cache accumulated the most
 *                      drift, which is exactly what an offline-tolerant client
 *                      needs to correct for.
 *   refetchOnWindowFocus: false — unchanged. Focus events are noisy,
 *                      especially on mobile, and fan out database reads with
 *                      no proportional freshness benefit.
 *   retry: smartQueryRetry — classifies the failure (queryRetry.ts) instead of
 *                      retrying every error identically. A 401/403/404 will
 *                      never succeed on retry and previously cost an extra
 *                      round trip anyway; retrying those during a real auth
 *                      outage would have doubled load at the worst moment.
 *
 * These are CLIENT-tier defaults only. They govern nothing about Cloudflare
 * Edge Cache, Cache Reserve, R2 or the Worker's Redis layer — those are
 * separate tiers with separate TTL policy and are untouched by this file. See
 * the header comment in queryOptions.ts for the full stack.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: QUERY_TIMING.frequentlyChangingStaleTime,
      gcTime: QUERY_TIMING.defaultGcTime,
      refetchOnWindowFocus: false,
      refetchOnReconnect: true,
      refetchOnMount: true,
      retry: smartQueryRetry,
      retryDelay: queryRetryDelay,
    },
    mutations: {
      // Mutations do not retry by default — see NO_MUTATION_RETRY's docstring.
      // A per-mutation `retry` opt-in is the only sanctioned way to change
      // this, and only for a genuinely idempotent operation.
      retry: NO_MUTATION_RETRY,
    },
  },
});

// 2. Persistent Cache Setup (Optional but requested)
// This will save the cache to localStorage
export const localStoragePersister = createSyncStoragePersister({
  storage: window.localStorage,
  key: 'EDX_PLATFORM_CACHE',
});

// 3. Helper for invalidating entire modules (e.g., all user-related queries)
export const invalidateQueries = (key: any[]) => {
  queryClient.invalidateQueries({ queryKey: key });
};
