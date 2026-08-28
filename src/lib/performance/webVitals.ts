import { currentRoute, reportPerformanceMetric } from './reportMetric';

/**
 * Core Web Vitals collection.
 *
 * `web-vitals` is imported dynamically, not statically. It is small (~2 KB
 * gzip) but it exists to measure the critical path, so putting it *on* the
 * critical path would make every reading slightly worse than the thing it is
 * measuring. The import is kicked off after the first paint instead.
 *
 * The library is used rather than hand-rolled PerformanceObserver code because
 * INP and CLS are not simple readings: INP is a high percentile over the
 * session's interaction latencies, and CLS has to exclude shifts within 500ms
 * of an input and window them into sessions. A hand-rolled approximation would
 * produce numbers that look authoritative and are quietly wrong — which is
 * worse than no baseline at all.
 */

let started = false;

export function startWebVitals(): void {
  if (started) return;
  if (typeof window === 'undefined') return;
  started = true;

  const begin = () => {
    import('web-vitals')
      .then(({ onCLS, onFCP, onINP, onLCP, onTTFB }) => {
        // Each metric reports on its own schedule (LCP at first interaction or
        // unload, INP as interactions accumulate, CLS at unload). The route is
        // resolved at report time, not at registration time, so a metric that
        // settles after a navigation is attributed to where it settled.
        const send = (metric: {
          name: string;
          value: number;
          rating: string;
          navigationType?: string;
        }) => {
          reportPerformanceMetric({
            name: metric.name,
            value: metric.value,
            rating: metric.rating as 'good' | 'needs-improvement' | 'poor',
            route: currentRoute(),
            navigationType: metric.navigationType,
          });
        };

        onLCP(send);
        onCLS(send);
        onINP(send);
        onFCP(send);
        onTTFB(send);
      })
      .catch(() => {
        // A missing chunk must never break the app it is measuring.
      });
  };

  // requestIdleCallback keeps the import off the busiest part of startup;
  // the timeout guarantees it still runs on browsers that stay busy.
  const ric = (window as unknown as {
    requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => void;
  }).requestIdleCallback;

  if (typeof ric === 'function') {
    ric(begin, { timeout: 5000 });
  } else {
    window.setTimeout(begin, 1500);
  }
}
