import { useLayoutEffect, useRef } from 'react';
import { NavigationType, useLocation, useNavigationType } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { getRouteScroll, setRouteScroll } from '../lib/routeState';
import { releaseOrphanScrollLocks } from '../lib/scrollLock';

const LIST_ROUTES = new Set([
  '/', '/notifications', '/search', '/blog', '/market', '/eventos',
  '/specialists', '/jobs', '/accommodations', '/education', '/services',
  '/turismo', '/community', '/my-groups',
  '/relationships', '/countries', '/reservations',
]);

/** Routes whose product behavior benefits from returning to the prior position. */
export function isScrollManagedRoute(pathname: string): boolean {
  return LIST_ROUTES.has(pathname)
    || /^\/profile(?:\/[^/]+)?$/.test(pathname)
    || /^\/blog\/[^/]+$/.test(pathname)
    || /^\/market\/category\/[a-z_]+$/.test(pathname)
    || /^\/organization\/[0-9a-f-]{36}$/i.test(pathname);
}

type ScrollPoint = { x: number; y: number };
const TOP: ScrollPoint = { x: 0, y: 0 };

/** The query parameters that address a screen of a page (Settings' ?section=, the journey's ?screen=&doc=). */
const SCREEN_PARAMS = ['section', 'screen', 'doc'] as const;

/**
 * What the visitor sees as one page, for the scroll: the path, and the screen the query opens. A screen
 * is a page of its own (the owner, 2026-11-06: "a página deve sempre abrir no topo, não no meio") — a
 * Settings row near the bottom of the list used to open its screen halfway down. Any other query (a
 * conversation, a story, a filter) is view state of the same page.
 */
export function scrollViewKey(pathname: string, search: string): string {
  const params = new URLSearchParams(search);
  return [pathname, ...SCREEN_PARAMS.map((name) => params.get(name) ?? '')].join('|');
}

/**
 * Where a navigation leaves the window — or null, to leave it where it is.
 *
 * A page that is opened starts at its top, whatever page came before it (the owner, 2026-10-06:
 * pages must always open at the top). Only going back or forward to a list or a profile returns the
 * visitor to where they were in it. A new query on the same page is view state — the conversation
 * picked in Messages, a Hub section, a story in Turismo — so the page keeps its place, except a list,
 * whose new results start at the top.
 *
 * It used to act on list and profile routes only, and restore their saved position on every visit:
 * every other page opened at the scroll offset of the page before it, and a profile opened again
 * from a link came back halfway down.
 */
export function routeScrollTarget({ managed, pageChanged, navigationType, saved }: {
  managed: boolean;
  pageChanged: boolean;
  navigationType: NavigationType;
  saved: ScrollPoint | null;
}): ScrollPoint | null {
  if (navigationType === NavigationType.Pop) {
    if (managed) return saved ?? TOP;
    return pageChanged ? TOP : null;
  }
  return pageChanged || managed ? TOP : null;
}

/**
 * Applies routeScrollTarget on every navigation, before the page paints, and remembers where a list
 * or a profile was left (a bounded memory cache). A saved position deeper than the page can scroll
 * yet is retried for a few frames: cached content and a lazy chunk commit just after the route shell.
 */
export function RouteScrollRestoration() {
  const location = useLocation();
  const navigationType = useNavigationType();
  const { user } = useAuth();
  const owner = user?.id;
  const routeKey = location.pathname + location.search;
  const shownPath = useRef<string | null>(null);

  useLayoutEffect(() => {
    // A navigation is the one moment every surface of the previous page is gone: anything still
    // freezing the document with no holder (lib/scrollLock.ts) is a leak, cleared before the
    // new page paints. The page that opens must always scroll.
    const orphans = releaseOrphanScrollLocks();
    if (orphans.length > 0) console.warn('scroll_lock_orphan_cleared', orphans.join(','));

    const managed = isScrollManagedRoute(location.pathname);
    const view = scrollViewKey(location.pathname, location.search);
    const pageChanged = shownPath.current !== view;
    shownPath.current = view;

    const previousMode = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    const target = routeScrollTarget({
      managed,
      pageChanged,
      navigationType,
      saved: managed ? getRouteScroll(owner, routeKey) : null,
    });
    let frame = 0;
    let requestId = 0;
    let lastHeight = 0;
    let stableFrames = 0;

    // Seat once the document can hold the target, or when height plateaus — not a
    // fixed 12-frame chase that yanks the window while Home/Profile keep growing
    // (skeleton → posts → rails) and reads as open thrash.
    const restore = () => {
      if (!target) return;
      // Ask for the saved offset first (the browser clamps); only chase while
      // the document is still shorter than that offset and still growing.
      window.scrollTo(target.x, target.y);
      const height = document.documentElement.scrollHeight;
      const maxY = Math.max(0, height - window.innerHeight);
      if (target.y <= maxY) return;
      frame += 1;
      if (height === lastHeight) stableFrames += 1;
      else {
        stableFrames = 0;
        lastHeight = height;
      }
      // Tight ceiling — a long chase while Home/Profile grow still reads as thrash.
      if (frame < 12 && stableFrames < 2) requestId = requestAnimationFrame(restore);
    };
    restore();

    return () => {
      cancelAnimationFrame(requestId);
      if (managed) setRouteScroll(owner, routeKey, window.scrollX, window.scrollY);
      window.history.scrollRestoration = previousMode;
    };
  }, [location.key, location.pathname, navigationType, owner, routeKey]);

  return null;
}
