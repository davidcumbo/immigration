import { matchPath } from 'react-router-dom';

/**
 * Nested Business pages own their back link / PageHeader. On these routes the
 * shell topbar (visão geral + Advocacia pills) stays hidden so only the page chrome shows.
 */
const NESTED_PATTERNS = [
  '/conexoes/casos/:id',
  '/advocacia/casos/:id',
  '/jobs/new',
  '/jobs/applications/:id',
  '/jobs/:id/edit',
  '/jobs/:id',
  '/talents/:id',
  '/market/new',
  '/market/orders/:id',
  '/market/:id/edit',
  '/partners/offers/new',
  '/partners/offers/:id',
  '/admin/verifications/:id',
] as const;

function matches(pathname: string, pattern: string): boolean {
  return Boolean(matchPath({ path: pattern, end: true }, pathname));
}

export function isBusinessNestedPage(pathname: string): boolean {
  const path = pathname.split('?')[0] || pathname;
  if (NESTED_PATTERNS.some((pattern) => matches(path, pattern))) return true;
  // /market/:id but not the orders list (/market/orders).
  const market = matchPath({ path: '/market/:id', end: true }, path);
  if (market?.params.id && market.params.id !== 'orders' && market.params.id !== 'new') return true;
  return false;
}
