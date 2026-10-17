import React, { Suspense, lazy, useRef } from 'react';
import { defaultShouldDehydrateQuery, hashKey, type Query } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { indexedDbPersister, PERSISTENCE_BUSTER, queryClient } from '../lib/queryClient';
import { isPersistablePublicQueryKey } from '../lib/queryPolicy';
import { FEED_QUERY_KEY, holdsOnlySharedFeedPages } from '../lib/feedQuery';
import { currentRoute, reportPerformanceMetric } from '../lib/performance/reportMetric';

// Development tooling must never increase the production download. Keeping the
// import behind DEV also prevents Vite from wiring this chunk into production.
const ReactQueryDevtools = import.meta.env.DEV
  ? lazy(() => import('@tanstack/react-query-devtools').then(module => ({
      default: module.ReactQueryDevtools,
    })))
  : null;

const FEED_QUERY_HASH = hashKey(FEED_QUERY_KEY);

// IndexedDB, like localStorage, is readable by any script running on the
// origin (and trivially inspectable in devtools) — moving storage backend in
// Phase 6 changed nothing about this. The central policy still permits only
// explicitly reviewed public data to survive a browser restart — and for the
// Home feed, whose key cannot say whose selection it holds, only data that is
// the same for every viewer (lib/feedQuery.ts holdsOnlySharedFeedPages).
export function shouldDehydrateQuery(query: Query): boolean {
  return (
    isPersistablePublicQueryKey(query.queryKey)
    && (query.queryHash !== FEED_QUERY_HASH || holdsOnlySharedFeedPages(query.state.data))
    && defaultShouldDehydrateQuery(query)
  );
}

/**
 * Above this, a slow restore is worth knowing about rather than only being
 * visible in a metrics dashboard nobody is looking at yet. Chosen as "clearly
 * more than a fast IndexedDB read should ever take", not derived from a
 * measured baseline — there isn't one yet (see the Phase 6 report's
 * Measurements section for what IS and is not measured so far).
 */
const SLOW_HYDRATION_WARNING_MS = 200;

export function QueryProvider({ children }: { children: React.ReactNode }) {
  const restoreStartedAt = useRef(performance.now());

  const reportHydration = (outcome: 'success' | 'error') => {
    const durationMs = performance.now() - restoreStartedAt.current;
    reportPerformanceMetric({
      name: 'query-cache-hydration',
      value: durationMs,
      route: currentRoute(),
      navigationType: outcome,
    });
    if (durationMs > SLOW_HYDRATION_WARNING_MS) {
      console.warn(`[QueryProvider] IndexedDB cache hydration took ${Math.round(durationMs)}ms (${outcome})`);
    }
  };

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: indexedDbPersister,
        buster: PERSISTENCE_BUSTER,
        dehydrateOptions: { shouldDehydrateQuery },
      }}
      onSuccess={() => reportHydration('success')}
      onError={() => {
        // Reached when restoreClient() rejected (corrupted data, a broken
        // transaction, IndexedDB unavailable) — persist.js already logged the
        // underlying error in dev and discarded the bad snapshot via
        // removeClient(); this is the "did it happen, and how long did it take
        // to give up" signal for production, where that console.error is
        // compiled out. The app itself is unaffected either way — see
        // indexedDbStorage.ts's fail-open contract.
        reportHydration('error');
      }}
    >
      {children}
      {ReactQueryDevtools && (
        <Suspense fallback={null}>
          <ReactQueryDevtools initialIsOpen={false} />
        </Suspense>
      )}
    </PersistQueryClientProvider>
  );
}
