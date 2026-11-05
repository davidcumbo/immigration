/**
 * Central sink for every frontend performance metric.
 *
 * Privacy contract — this file is the only place performance data leaves the
 * app, and it enforces three rules so instrumentation can never become
 * user tracking:
 *
 *   1. Routes are NORMALISED before they are recorded. `/profile/8f2c-…` is
 *      reported as `/profile/:id`, so a metric can never carry a user id, a
 *      conversation id, a business id or a slug. Query strings and hashes are
 *      dropped entirely — they are where tokens and search terms live.
 *   2. The payload shape is closed. Only the fields in PerformanceMetric are
 *      ever serialised, so no caller can widen it by passing extra keys.
 *   3. There is no user identifier, session id, cookie or device fingerprint,
 *      and nothing derived from message content, names, emails or financial
 *      state.
 *
 * Transport — nothing is sent anywhere unless VITE_PERF_ENDPOINT is configured
 * at build time. No such endpoint exists in the Worker today, and this phase
 * deliberately does not add one: an unauthenticated ingest route is a spam
 * surface that would need its own rate limiting and capacity plan. Until one is
 * introduced, metrics surface in the dev console and are available in-page via
 * getCollectedMetrics() for baseline capture. This layer touches no cache tier
 * — no Cloudflare edge, Cache Reserve, R2 or Redis path is involved.
 */

import { platformUrl } from '../platform';

export type MetricRating = 'good' | 'needs-improvement' | 'poor';

export interface PerformanceMetric {
  /** e.g. 'LCP', 'INP', 'CLS', 'route-navigation', 'home-load' */
  name: string;
  /** Milliseconds, except CLS which is unitless. */
  value: number;
  rating?: MetricRating;
  /** Normalised route pattern — never a raw URL. */
  route: string;
  navigationType?: string;
  timestamp: number;
}

/**
 * Path segments that identify a specific record rather than a section of the
 * app. Anything matching these is replaced by a placeholder before reporting.
 */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const NUMERIC_RE = /^\d+$/;
/** Long opaque strings: slugs, public ids, base64-ish tokens. */
const OPAQUE_RE = /^[A-Za-z0-9_-]{16,}$/;

/**
 * Reduces a concrete pathname to a route pattern.
 *
 * `/messages?id=abc` -> `/messages`
 * `/profile/8f2c1d3e-...` -> `/profile/:id`
 * `/blog/como-obter-visto-portugal` -> `/blog/:slug`
 */
export function normalizeRoute(pathname: string): string {
  const withoutQuery = pathname.split('?')[0].split('#')[0];
  const segments = withoutQuery.split('/').filter(Boolean);

  if (segments.length === 0) return '/';

  const normalized = segments.map((segment, index) => {
    if (UUID_RE.test(segment) || NUMERIC_RE.test(segment)) return ':id';
    // Only treat a long token as an identifier when it is not the first
    // segment: the first segment is the section name ('accommodations',
    // 'community-management') and must stay readable.
    if (index > 0 && OPAQUE_RE.test(segment)) return ':slug';
    return segment;
  });

  return '/' + normalized.join('/');
}

/** Current route, already normalised. Safe to attach to any metric. */
export function currentRoute(): string {
  if (typeof window === 'undefined') return 'unknown';
  return normalizeRoute(window.location.pathname);
}

const PERF_ENDPOINT: string | undefined = import.meta.env.VITE_PERF_ENDPOINT;
// Direct assignment, not Boolean(...): Vite substitutes import.meta.env.DEV
// with the literal `false` for production, and Rollup can then fold this
// constant and drop every guarded branch. Wrapping it in Boolean() leaves a
// call Rollup will not evaluate, so the whole module ships as inert dead code.
const IS_DEV = import.meta.env.DEV;

/**
 * Metrics observed this page load. Kept so a baseline run can read them out of
 * the console (`__immihPerf()`) without needing a backend. Bounded so a long
 * session cannot grow it without limit.
 */
const collected: PerformanceMetric[] = [];
const MAX_COLLECTED = 200;

export function getCollectedMetrics(): readonly PerformanceMetric[] {
  return collected;
}

/**
 * Records one metric. Never throws and never blocks: instrumentation must not
 * be able to break, slow, or alter the behaviour of the thing it measures.
 */
export function reportPerformanceMetric(metric: Omit<PerformanceMetric, 'timestamp'> & { timestamp?: number }): void {
  try {
    const payload: PerformanceMetric = {
      name: metric.name,
      value: Math.round(metric.value * 1000) / 1000,
      rating: metric.rating,
      route: normalizeRoute(metric.route),
      navigationType: metric.navigationType,
      timestamp: metric.timestamp ?? Date.now(),
    };

    if (collected.length < MAX_COLLECTED) collected.push(payload);

    if (IS_DEV) {
      const unit = payload.name === 'CLS' ? '' : 'ms';
      console.debug(
        `[perf] ${payload.name} ${payload.value}${unit}` +
        `${payload.rating ? ` (${payload.rating})` : ''} — ${payload.route}`
      );
    }

    if (!PERF_ENDPOINT) return;

    // sendBeacon survives the page unload that LCP/CLS are reported on; fetch
    // with keepalive is the fallback. Both are fire-and-forget by design.
    const body = JSON.stringify(payload);
    if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
      navigator.sendBeacon(PERF_ENDPOINT, new Blob([body], { type: 'application/json' }));
      return;
    }
    void fetch(platformUrl(PERF_ENDPOINT), {
      method: 'POST',
      body,
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
    }).catch(() => { /* telemetry must never surface an error to the user */ });
  } catch {
    /* instrumentation is best-effort, always */
  }
}

if (IS_DEV && typeof window !== 'undefined') {
  // Baseline helper: `__immihPerf()` in the console prints everything collected.
  (window as unknown as Record<string, unknown>).__immihPerf = () => {
    console.table(collected);
    return collected;
  };
}
