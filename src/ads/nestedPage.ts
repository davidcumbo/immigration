import { matchPath } from 'react-router-dom';

/**
 * Ads shell chrome rules (same owner rule as Business): once you leave Overview,
 * the general shell header must not appear — only the open page's header.
 *
 * - Overview (`/`): full shell (sidebar + sticky header + phone tabs).
 * - Campaign object pages: immersive — no sidebar, no sticky header, no phone tabs.
 * - Every other Ads page: no sticky header / phone tabs; desktop sidebar stays for nav.
 */

const IMMERSIVE_PATTERNS = [
  '/campaigns/new',
  '/campaigns/:id/edit',
  '/campaigns/:id',
] as const;

function cleanPath(pathname: string): string {
  return pathname.split('?')[0] || pathname;
}

/** Overview hub — only place the sticky shell header stays. */
export function isAdsOverviewPath(pathname: string): boolean {
  const path = cleanPath(pathname);
  return path === '/' || path === '';
}

/** Campaign builder / detail — immersive. */
export function isAdsImmersivePage(pathname: string): boolean {
  const path = cleanPath(pathname);
  return IMMERSIVE_PATTERNS.some((pattern) => Boolean(matchPath({ path: pattern, end: true }, path)));
}

/** @deprecated Prefer isAdsImmersivePage. */
export function isAdsNestedPage(pathname: string): boolean {
  return isAdsImmersivePage(pathname);
}

/** Hide sticky header + phone tab bar on every page except Overview. */
export function hidesAdsShellTopbar(pathname: string): boolean {
  return !isAdsOverviewPath(pathname);
}

/** Hide desktop sidebar only on immersive campaign pages. */
export function hidesAdsShellSidebar(pathname: string): boolean {
  return isAdsImmersivePage(pathname);
}
