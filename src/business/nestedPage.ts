import { matchPath } from 'react-router-dom';

/**
 * Business shell chrome rules (owner: only the open page's header — never the
 * visão-geral topbar — once you leave Overview).
 *
 * - Overview (`/`): full shell (topbar + rail).
 * - Immersive object pages (case, job, listing…): no topbar, no rail — only PageHeader / back.
 * - Every other product page: no topbar (visão geral pills); rail stays for wide-screen nav.
 */

/** Deep object routes — hide topbar and the icon rail. */
const IMMERSIVE_PATTERNS = [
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

function cleanPath(pathname: string): string {
  return pathname.split('?')[0] || pathname;
}

function matches(pathname: string, pattern: string): boolean {
  return Boolean(matchPath({ path: pattern, end: true }, pathname));
}

/** Visão geral hub — the only place the shell topbar (visão geral chrome) stays. */
export function isBusinessOverviewPath(pathname: string): boolean {
  const path = cleanPath(pathname);
  return path === '/' || path === '';
}

/** Case / job / listing detail — immersive: no topbar, no rail. */
export function isBusinessImmersivePage(pathname: string): boolean {
  const path = cleanPath(pathname);
  if (IMMERSIVE_PATTERNS.some((pattern) => matches(path, pattern))) return true;
  const market = matchPath({ path: '/market/:id', end: true }, path);
  if (market?.params.id && market.params.id !== 'orders' && market.params.id !== 'new') return true;
  return false;
}

/** @deprecated Prefer isBusinessImmersivePage — kept for older call sites/tests. */
export function isBusinessNestedPage(pathname: string): boolean {
  return isBusinessImmersivePage(pathname);
}

/** Hide the visão-geral / Advocacia shell topbar — every page except Overview. */
export function hidesBusinessShellTopbar(pathname: string): boolean {
  return !isBusinessOverviewPath(pathname);
}

/** Hide the icon rail — only on immersive object pages. */
export function hidesBusinessShellRail(pathname: string): boolean {
  return isBusinessImmersivePage(pathname);
}
