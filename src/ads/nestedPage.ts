import { matchPath } from 'react-router-dom';

/**
 * Nested Ads pages own their PageHeader / back affordance. Hide the sticky
 * shell header (and phone tab bar) so only that page chrome remains.
 */
const NESTED_PATTERNS = [
  '/campaigns/new',
  '/campaigns/:id/edit',
  '/campaigns/:id',
] as const;

export function isAdsNestedPage(pathname: string): boolean {
  const path = pathname.split('?')[0] || pathname;
  return NESTED_PATTERNS.some((pattern) => Boolean(matchPath({ path: pattern, end: true }, path)));
}
