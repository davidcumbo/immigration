import { QueryClient } from '@tanstack/react-query';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import { CACHE_SCHEMA_VERSION, QUERY_TIMING } from './queryPolicy';
import { NO_MUTATION_RETRY, queryRetryDelay, smartQueryRetry } from './queryRetry';
import { idbGetItem, idbRemoveItem, idbSetItem } from './indexedDbStorage';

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

/**
 * Persistent cache backend: IndexedDB, not localStorage (Phase 6).
 *
 * WHY THE MOVE
 * ------------
 * localStorage's API is synchronous, which means every restore/persist cycle
 * ran on the main thread and every value had to fit through `JSON.stringify`
 * into a single ~5MB origin-wide quota shared with everything else on
 * immitrip.com. IndexedDB is async (no main-thread blocking to read or write
 * the snapshot) and gives the persisted query cache room to grow without
 * competing with every other localStorage consumer on the origin for the
 * same small quota.
 *
 * The Supabase auth session is NOT part of this move — it stays in
 * localStorage under Supabase's own key, untouched. It is small,
 * boot-critical, and already works; moving it would add risk for no benefit
 * this phase is asking for.
 *
 * FAIL-OPEN CONTRACT
 * -------------------
 * `idbGetItem`/`idbSetItem`/`idbRemoveItem` (indexedDbStorage.ts) never
 * reject — every IndexedDB failure (unavailable, blocked, quota, a broken
 * transaction, a request that never fires an event) resolves instead, so the
 * worst case here is "nothing was persisted," never "the persister threw."
 * `PersistQueryClientProvider` (QueryProvider.tsx) separately guarantees that
 * even if this DID throw, `isRestoring` still flips to false and the app
 * renders with a plain in-memory QueryClient — see the library source
 * (`@tanstack/react-query-persist-client`) for exactly where that catch
 * lives. Two independent safety nets, not one relying on the other.
 *
 * BUSTER
 * ------
 * `CACHE_SCHEMA_VERSION` (queryPolicy.ts) and `APP_BUILD_VERSION` compose
 * into one string. `persistQueryClientRestore` compares this AS A WHOLE
 * against what was persisted and discards the entire snapshot on any
 * mismatch (no partial migration) — see query-persist-client-core's
 * persist.js. `APP_BUILD_VERSION` already changes on every production build
 * (vite.config.ts stamps it from `Date.now()` at build time), which means
 * every deploy already invalidates every visitor's persisted cache
 * regardless of whether that deploy touched any persisted query's shape.
 * That is deliberately conservative rather than a bug: it is the existing,
 * pre-Phase-6 behavior, carried forward unchanged. `CACHE_SCHEMA_VERSION`
 * exists as its OWN named, independently-bumpable value for the day this
 * project decides to stop coupling cache-busting to every build — bumping it
 * alone (without a new build) would still safely discard old snapshots.
 */
export const APP_BUILD_VERSION = __BUILD_ID__;
export const PERSISTENCE_BUSTER = `${CACHE_SCHEMA_VERSION}:${APP_BUILD_VERSION}`;

const INDEXED_DB_PERSISTER_KEY = 'immih-query-cache-v1';

export const indexedDbPersister = createAsyncStoragePersister({
  storage: {
    getItem: idbGetItem,
    setItem: idbSetItem,
    removeItem: idbRemoveItem,
  },
  key: INDEXED_DB_PERSISTER_KEY,
});

// 3. Helper for invalidating entire modules (e.g., all user-related queries)
export const invalidateQueries = (key: any[]) => {
  queryClient.invalidateQueries({ queryKey: key });
};
