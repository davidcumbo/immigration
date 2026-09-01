import { useLayoutEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { getRouteScroll, setRouteScroll } from '../lib/routeState';

const LIST_ROUTES = new Set([
  '/', '/notifications', '/search', '/blog', '/market', '/eventos',
  '/specialists', '/jobs', '/accommodations', '/education', '/services',
  '/turismo', '/community', '/community-groups', '/my-groups',
  '/relationships', '/countries', '/reservations',
]);

/** Routes whose product behavior benefits from returning to the prior position. */
export function isScrollManagedRoute(pathname: string): boolean {
  return LIST_ROUTES.has(pathname)
    || /^\/profile(?:\/[^/]+)?$/.test(pathname)
    || /^\/blog\/[^/]+$/.test(pathname);
}

/**
 * Restores list/profile scroll from a bounded memory cache. Cached content is
 * available synchronously, but the short retry window also covers a lazy chunk
 * committing one frame after the route shell.
 */
export function RouteScrollRestoration() {
  const location = useLocation();
  const { user } = useAuth();
  const owner = user?.id;
  const routeKey = location.pathname + location.search;

  useLayoutEffect(() => {
    if (!isScrollManagedRoute(location.pathname)) return;

    const previousMode = window.history.scrollRestoration;
    window.history.scrollRestoration = 'manual';
    const saved = getRouteScroll(owner, routeKey);
    const target = saved || { x: 0, y: 0 };
    let frame = 0;
    let requestId = 0;

    const restore = () => {
      window.scrollTo(target.x, target.y);
      frame += 1;
      const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
      if (frame < 12 && target.y > maxY) requestId = requestAnimationFrame(restore);
    };
    requestId = requestAnimationFrame(restore);

    return () => {
      cancelAnimationFrame(requestId);
      setRouteScroll(owner, routeKey, window.scrollX, window.scrollY);
      window.history.scrollRestoration = previousMode;
    };
  }, [location.pathname, owner, routeKey]);

  return null;
}
