/**
 * Where the five institutional pages live, and which page a path is — apart from the content so
 * the app shell can ask "is this one of them?" without importing the pages' text (about 240 KB of it,
 * in four languages): the text loads with the route, and with src/lib/pageSeo.ts, on demand.
 */

import { SITE_SLUGS } from './types';
import type { SiteSlug } from './types';

export const SITE_PATHS: Readonly<Record<SiteSlug, string>> = Object.freeze({
  about: '/about',
  platform: '/platform',
  investors: '/investors',
  terms: '/terms',
  privacy: '/privacy',
  cookies: '/cookies',
  accessibility: '/accessibility',
});

/** The page that lives at a path (`/about`, `/about/`), or null for any other path. */
export function slugForPath(pathname: string): SiteSlug | null {
  const clean = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  return SITE_SLUGS.find((slug) => SITE_PATHS[slug] === clean) ?? null;
}
