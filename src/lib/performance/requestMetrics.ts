import { normalizeRoute, reportPerformanceMetric } from './reportMetric';

/**
 * Development-only request accounting, per route.
 *
 * Produces the per-route picture the optimization work needs before Phase 2:
 *
 *   [perf] /  networkRequests: 11  apiRequests: 4  supabaseRequests: 7
 *             reactQueryFetches: 3  navigationMs: 420
 *
 * Hard constraints, because instrumentation that changes what it measures is
 * worse than none:
 *   - PRODUCTION IS A NO-OP. install() returns immediately unless import.meta.env.DEV,
 *     so no fetch wrapper exists in a production bundle and request behaviour is
 *     byte-identical to today.
 *   - The fetch wrapper only reads the request URL. It never touches headers,
 *     bodies, or responses — it does not clone, buffer, or await the response
 *     stream, so it cannot change timing, consume a body, or leak content.
 *   - It issues no requests of its own.
 *
 * Counting classifies by destination, which is exactly the split the migration
 * cares about: `/api/*` is the Worker (the API-first path, and the only tier
 * that reaches the Redis/edge caching layers), a Supabase host is a direct
 * browser-to-database read that bypasses the Worker entirely.
 */

interface RouteCounters {
  route: string;
  networkRequests: number;
  apiRequests: number;
  supabaseRequests: number;
  otherRequests: number;
  reactQueryFetches: number;
  startedAt: number;
}

const IS_DEV = Boolean(import.meta.env?.DEV);

let current: RouteCounters | null = null;
let installed = false;

function freshCounters(route: string): RouteCounters {
  return {
    route,
    networkRequests: 0,
    apiRequests: 0,
    supabaseRequests: 0,
    otherRequests: 0,
    reactQueryFetches: 0,
    startedAt: performance.now(),
  };
}

function classify(url: string): 'api' | 'supabase' | 'other' {
  if (url.startsWith('/api/') || url.includes('/api/')) return 'api';
  if (url.includes('.supabase.co') || url.includes('supabase')) return 'supabase';
  return 'other';
}

/** Counts one observed request against the active route. */
function countRequest(url: string): void {
  if (!current) return;
  current.networkRequests++;
  const kind = classify(url);
  if (kind === 'api') current.apiRequests++;
  else if (kind === 'supabase') current.supabaseRequests++;
  else current.otherRequests++;
}

/** Called by the React Query observer wiring below. */
export function countReactQueryFetch(): void {
  if (!current) return;
  current.reactQueryFetches++;
}

/** Prints and reports the counters for the route that is ending. */
function flush(): void {
  if (!current) return;
  const elapsed = Math.round(performance.now() - current.startedAt);

  console.debug(
    `[perf] ${current.route}\n` +
    `  networkRequests:   ${current.networkRequests}\n` +
    `  apiRequests:       ${current.apiRequests}\n` +
    `  supabaseRequests:  ${current.supabaseRequests}\n` +
    `  otherRequests:     ${current.otherRequests}\n` +
    `  reactQueryFetches: ${current.reactQueryFetches}\n` +
    `  navigationMs:      ${elapsed}`
  );

  reportPerformanceMetric({
    name: 'route-requests',
    value: current.networkRequests,
    route: current.route,
  });
  reportPerformanceMetric({
    name: 'route-navigation',
    value: elapsed,
    route: current.route,
  });

  current = null;
}

/**
 * Marks the boundary between two routes: flushes the previous route's counters
 * and starts a new window. Safe to call in production — it is a no-op there.
 */
export function beginRouteMeasurement(pathname: string): void {
  if (!IS_DEV) return;
  flush();
  current = freshCounters(normalizeRoute(pathname));
}

/**
 * Wraps window.fetch to count requests. Idempotent, and only ever active in
 * development.
 */
export function installRequestMetrics(): void {
  if (!IS_DEV || installed || typeof window === 'undefined') return;
  installed = true;

  const originalFetch = window.fetch.bind(window);
  window.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    try {
      const url =
        typeof input === 'string' ? input
        : input instanceof URL ? input.toString()
        : (input as Request).url;
      countRequest(url);
    } catch {
      /* counting must never break a request */
    }
    // The original arguments are forwarded untouched: no header injection, no
    // body inspection, no response cloning.
    return originalFetch(input as RequestInfo, init);
  }) as typeof window.fetch;

  // Supabase Realtime runs over WebSocket, not fetch, so it is not counted as a
  // request here — that is correct: a subscription is one long-lived connection,
  // not per-message traffic, and counting it as a "request" would be misleading.
}
