import { normalizeRoute, reportPerformanceMetric } from './reportMetric';

/**
 * Development-only request accounting, per route.
 *
 * Produces the per-route picture the optimization work needs before Phase 2:
 *
 *   [perf] /
 *     networkRequests:   11
 *     apiRequests:       4
 *     supabaseRequests:  7
 *     otherRequests:     0
 *     reactQueryFetches: 3
 *     settleMs:          412     <- route stopped fetching after this long
 *     timeOnRouteMs:     8134    <- how long it was on screen; not a load cost
 *
 * Hard constraints, because instrumentation that changes what it measures is
 * worse than none:
 *   - PRODUCTION IS A NO-OP. Every entry point is gated on `import.meta.env.DEV`,
 *     written as a plain member access so Vite substitutes `false` at build time
 *     and Rollup drops the bodies entirely. Do not write it as
 *     `import.meta.env?.DEV`: the optional chain defeats that substitution, and
 *     the whole module ships to production as live (if inert) code.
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
  /**
   * When the most recent request for this route finished. `settleMs` is derived
   * from it — the useful "how long until this route stopped fetching" number.
   * Distinct from how long the route was on screen, which says nothing about
   * load cost and is reported separately as timeOnRouteMs.
   */
  lastRequestEndedAt: number | null;
}

// Direct assignment, not Boolean(...): Vite substitutes import.meta.env.DEV
// with the literal `false` for production, and Rollup can then fold this
// constant and drop every guarded branch. Wrapping it in Boolean() leaves a
// call Rollup will not evaluate, so the whole module ships as inert dead code.
const IS_DEV = import.meta.env.DEV;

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
    lastRequestEndedAt: null,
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

/**
 * Prints and reports the counters for the active route.
 *
 * `keepMeasuring` is what makes the numbers readable by hand: the counters used
 * to be printed only when navigating AWAY from a route, so the route you were
 * actually looking at never reported until you left it — and the last route of
 * a session never reported at all. Calling __immihRoute() flushes in place and
 * keeps the window open.
 */
function flush(keepMeasuring = false): void {
  if (!current) return;

  const now = performance.now();
  const timeOnRoute = Math.round(now - current.startedAt);
  // How long until this route stopped fetching. Null when it issued no
  // requests, which is itself the answer for a fully cached navigation.
  const settleMs = current.lastRequestEndedAt === null
    ? null
    : Math.round(current.lastRequestEndedAt - current.startedAt);

  console.debug(
    `[perf] ${current.route}\n` +
    `  networkRequests:   ${current.networkRequests}\n` +
    `  apiRequests:       ${current.apiRequests}\n` +
    `  supabaseRequests:  ${current.supabaseRequests}\n` +
    `  otherRequests:     ${current.otherRequests}\n` +
    `  reactQueryFetches: ${current.reactQueryFetches}\n` +
    `  settleMs:          ${settleMs === null ? 'n/a (no requests)' : settleMs}\n` +
    `  timeOnRouteMs:     ${timeOnRoute}`
  );

  reportPerformanceMetric({
    name: 'route-requests',
    value: current.networkRequests,
    route: current.route,
  });
  if (settleMs !== null) {
    reportPerformanceMetric({
      name: 'route-settle',
      value: settleMs,
      route: current.route,
    });
  }

  current = keepMeasuring ? current : null;
}

/**
 * Marks the boundary between two routes: flushes the previous route's counters
 * and starts a new window. Safe to call in production — it is a no-op there.
 *
 * Re-entering the SAME route is ignored rather than restarting the window. The
 * probe component calls this on mount, after installRequestMetrics() has
 * already opened a window for the landing route in main.tsx; without this
 * guard that first call would discard every request the app made before React
 * mounted — the auth bootstrap and profile lookup among them, which are
 * precisely the ones a first-load count needs to include.
 */
export function beginRouteMeasurement(pathname: string): void {
  if (!IS_DEV) return;
  const route = normalizeRoute(pathname);
  if (current && current.route === route) return;
  flush();
  current = freshCounters(route);
}

/** Prints the active route's counters without ending its measurement window. */
export function flushRouteMetrics(): void {
  if (!IS_DEV) return;
  flush(true);
}

/**
 * Wraps window.fetch to count requests. Idempotent, and only ever active in
 * development.
 */
export function installRequestMetrics(): void {
  if (!IS_DEV || installed || typeof window === 'undefined') return;
  installed = true;

  // Open a window for the landing route immediately, so requests the app makes
  // before React mounts — the auth bootstrap, the profile and worker lookups —
  // are counted against the first load rather than lost.
  if (!current) current = freshCounters(normalizeRoute(window.location.pathname));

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
    const pending = originalFetch(input as RequestInfo, init);

    // Completion is observed on a SEPARATE promise chain, and `pending` itself
    // is what gets returned. Chaining onto the returned promise would change
    // the value callers receive; this cannot. Both outcomes are handled so the
    // observer can never raise an unhandled rejection of its own.
    const markCompletion = () => {
      if (current) current.lastRequestEndedAt = performance.now();
    };
    pending.then(markCompletion, markCompletion);

    return pending;
  }) as typeof window.fetch;

  // Dev console handle: prints the current route's counters on demand.
  (window as unknown as Record<string, unknown>).__immihRoute = () => {
    flushRouteMetrics();
  };

  // Supabase Realtime runs over WebSocket, not fetch, so it is not counted as a
  // request here — that is correct: a subscription is one long-lived connection,
  // not per-message traffic, and counting it as a "request" would be misleading.
}
