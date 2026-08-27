/**
 * Intent-based prefetching for the handful of routes a Home visitor is most likely to open
 * next (Shorts, Specialists, Blog, Events). Deliberately NOT a blanket "warm every lazy chunk"
 * mechanism — that would just defeat code splitting by downloading everything anyway, just
 * slightly later. Two triggers, both cheap and low-confidence-safe:
 *
 *   - hover/focus intent on the nav link itself (the strongest signal short of an actual click)
 *   - once, after the browser goes idle, as a background warm-up
 *
 * The importer functions here are the SAME functions passed to `lazy()` in App.tsx, so there is
 * exactly one `import('./pages/X')` call site per route — calling an importer twice (once
 * warmed here, once when React actually renders the lazy component) is safe and cheap: the
 * dynamic import is a module-cache lookup the second time, not a second network request.
 */

const importShortsPage = () => import('../pages/ShortsPage').then((m) => ({ default: m.ShortsPage }));
const importSpecialistsPage = () => import('../pages/SpecialistsPage').then((m) => ({ default: m.SpecialistsPage }));
const importBlogPage = () => import('../pages/BlogPage').then((m) => ({ default: m.BlogPage }));
const importEventsPage = () => import('../pages/EventsPage').then((m) => ({ default: m.EventsPage }));

export const routeImporters = {
  '/shorts': importShortsPage,
  '/specialists': importSpecialistsPage,
  '/blog': importBlogPage,
  '/eventos': importEventsPage,
} as const;

const alreadyPrefetched = new Set<string>();

/** Warms one route's chunk. No-op for a path with no importer, or one already prefetched. */
export function prefetchRoute(path: string | undefined): void {
  if (!path || alreadyPrefetched.has(path)) return;
  const importer = routeImporters[path as keyof typeof routeImporters];
  if (!importer) return;
  alreadyPrefetched.add(path);
  // Best-effort: a prefetch failing (offline, blocked request) must never surface anywhere —
  // the same import() runs again, and can fail loudly through the normal Suspense/error-boundary
  // path, when the route is actually navigated to.
  importer().catch(() => {});
}

let idlePrefetchScheduled = false;

/**
 * Warms all four high-probability routes once the browser is idle. Safe to call from more than
 * one component — the internal guard means only the first call after a page load does anything.
 */
export function prefetchOnIdle(): void {
  if (idlePrefetchScheduled) return;
  idlePrefetchScheduled = true;

  const run = () => {
    for (const path of Object.keys(routeImporters)) prefetchRoute(path);
  };

  if (typeof window === 'undefined') return;
  const ric = (window as any).requestIdleCallback as ((cb: () => void, opts?: { timeout: number }) => void) | undefined;
  if (typeof ric === 'function') {
    ric(run, { timeout: 4000 });
  } else {
    window.setTimeout(run, 2000);
  }
}
