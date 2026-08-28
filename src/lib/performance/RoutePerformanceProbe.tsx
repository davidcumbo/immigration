import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { beginRouteMeasurement, countReactQueryFetch, installRequestMetrics } from './requestMetrics';

/**
 * Renders nothing; exists to give the request counters a route boundary and a
 * React Query feed.
 *
 * In production every function it calls is a no-op guarded by import.meta.env.DEV,
 * so this mounts, subscribes to nothing, and costs one empty effect per
 * navigation. It is not lazy-loaded precisely because it must be present from
 * the first render to measure it.
 */
export function RoutePerformanceProbe() {
  const location = useLocation();
  const queryClient = useQueryClient();

  useEffect(() => {
    // Idempotent, and normally already done by main.tsx before render. Kept as
    // a safety net for any entry point that mounts the app without going
    // through main.tsx (tests, Storybook-style harnesses).
    installRequestMetrics();
  }, []);

  useEffect(() => {
    // A no-op when the route has not actually changed, so this does not discard
    // the window main.tsx opened for the landing route.
    beginRouteMeasurement(location.pathname);
  }, [location.pathname]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;

    // Counting 'fetch' observer events rather than wrapping queryFn: this
    // observes the cache from the outside and cannot change what a query does,
    // when it runs, or what it returns.
    const unsubscribe = queryClient.getQueryCache().subscribe((event) => {
      if (event.type === 'updated' && event.action.type === 'fetch') {
        countReactQueryFetch();
      }
    });
    return unsubscribe;
  }, [queryClient]);

  return null;
}
