/**
 * Intent-based prefetching for the handful of routes a Home visitor is most likely to open
 * next (Shorts, Specialists, Blog, Events, Profile), plus Home's own Feed chunk for a signed-in visitor.
 * Deliberately NOT a blanket "warm every lazy chunk" mechanism — that would just defeat code
 * splitting by downloading everything anyway, just slightly later. Two triggers, both cheap and
 * low-confidence-safe:
 *
 *   - hover/focus intent on the nav link itself (the strongest signal short of an actual click)
 *   - once, after the browser goes idle, as a background warm-up
 *
 * The importer functions here are the SAME functions passed to `lazy()` in App.tsx, so there is
 * exactly one `import('./pages/X')` call site per route — calling an importer twice (once
 * warmed here, once when React actually renders the lazy component) is safe and cheap: the
 * dynamic import is a module-cache lookup the second time, not a second network request.
 */

import { dataSaverOn } from './dataUsage';

/**
 * Home's Feed component moved off a static import onto lazy() (Phase 8) so an anonymous
 * visitor landing on any other route (a shared blog link, a business page) no longer downloads
 * it as part of the entry chunk. Exported (not just used internally) so App.tsx's `lazy()` call
 * shares this SAME function — see the module docstring on why that matters.
 */
export const importFeed = () => import('../components/Feed').then((m) => ({ default: m.Feed }));
const importShortsPage = () => import('../pages/ShortsPage').then((m) => ({ default: m.ShortsPage }));
const importSpecialistsPage = () => import('../pages/SpecialistsPage').then((m) => ({ default: m.SpecialistsPage }));
const importBlogPage = () => import('../pages/BlogPage').then((m) => ({ default: m.BlogPage }));
const importEventsPage = () => import('../pages/EventsPage').then((m) => ({ default: m.EventsPage }));
const importProfilePage = () => import('../pages/ProfilePage').then((m) => ({ default: m.ProfilePage }));

export const routeImporters = {
  '/shorts': importShortsPage,
  '/specialists': importSpecialistsPage,
  '/blog': importBlogPage,
  '/eventos': importEventsPage,
  '/profile': importProfilePage,
} as const;

/**
 * The Painel de Viagem — the chat Panfilo.ai's box on the Home opens. Kept OUT of `routeImporters`
 * on purpose: that list is what the idle warm-up downloads for everybody, and this page is heavy.
 * It is warmed only on a real signal that the member is about to go there (the box opening), by
 * `prefetchJourneyChat`; App.tsx's `lazy()` shares this same importer.
 */
export const importMyJourneyPage = () => import('../pages/MyJourneyPage').then((m) => ({ default: m.MyJourneyPage }));

let journeyChatPrefetched = false;

/** Warms the Painel de Viagem's chunk, once, so the tap that opens the chat finds it already here. Best-effort, never surfaces. */
export function prefetchJourneyChat(importer: () => Promise<unknown> = importMyJourneyPage): void {
  if (journeyChatPrefetched) return;
  journeyChatPrefetched = true;
  importer().catch(() => { journeyChatPrefetched = false; });
}

const alreadyPrefetched = new Set<string>();

/** Warms one route's chunk. No-op for a path with no importer, or one already prefetched. */
export function prefetchRoute(path: string | undefined): void {
  if (dataSaverOn()) return;
  if (!path || alreadyPrefetched.has(path)) return;
  const importer = routeImporters[path as keyof typeof routeImporters];
  if (!importer) return;
  alreadyPrefetched.add(path);
  // Best-effort: a prefetch failing (offline, blocked request) must never surface anywhere —
  // the same import() runs again, and can fail loudly through the normal Suspense/error-boundary
  // path, when the route is actually navigated to.
  importer().catch(() => {});
}

/** Shared "run this once the browser is idle" scheduling, used by both prefetch entry points below. */
function onIdle(run: () => void): void {
  if (typeof window === 'undefined') return;
  const ric = (window as any).requestIdleCallback as ((cb: () => void, opts?: { timeout: number }) => void) | undefined;
  if (typeof ric === 'function') {
    ric(run, { timeout: 4000 });
  } else {
    window.setTimeout(run, 2000);
  }
}

let idlePrefetchScheduled = false;

/**
 * Warms all high-probability routes once the browser is idle. Safe to call from more than
 * one component — the internal guard means only the first call after a page load does anything.
 */
export function prefetchOnIdle(): void {
  if (idlePrefetchScheduled) return;
  idlePrefetchScheduled = true;
  onIdle(() => {
    if (dataSaverOn()) return;
    for (const path of Object.keys(routeImporters)) prefetchRoute(path);
  });
}

let feedPrefetched = false;

/**
 * Warms Home's Feed chunk once the browser is idle — but ONLY for a signed-in visitor. An
 * anonymous visitor has no strong reason to open Feed next (most land on a shared deep link and
 * never visit Home at all), so warming it for them would be exactly the "preload the whole feed
 * for unauthenticated visitors" this is scoped to avoid. A signed-in visitor overwhelmingly does
 * end up on Home at some point in the session, so the download happens in idle time rather than
 * blocking the moment they actually click it.
 */
export function prefetchHomeOnIdle(
  isAuthenticated: boolean,
  // Test-only seam: an internal call to the top-level importFeed binding
  // can't be intercepted by spying on this module's export (an ESM live
  // binding, not a mutable property) — see routePrefetch.test.ts.
  importer: () => Promise<unknown> = importFeed,
): void {
  if (!isAuthenticated || feedPrefetched) return;
  feedPrefetched = true;
  onIdle(() => {
    if (dataSaverOn()) return;
    importer().catch(() => {});
  });
}
