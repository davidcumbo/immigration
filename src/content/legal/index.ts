/**
 * The five institutional pages as one registry: which paths they live at, which language
 * they speak and in what order they are listed.
 */

import { ABOUT } from './about';
import { ACCESSIBILITY } from './accessibility';
import { COOKIES } from './cookies';
import { INVESTORS } from './investors';
import { PLATFORM } from './platform';
import { SITE_PATHS, slugForPath } from './paths';
import { PRIVACY } from './privacy';
import { TERMS } from './terms';
import { LANGS, SITE_SLUGS } from './types';
import type { Lang, SitePage, SiteSlug } from './types';

/** The language of the static HTML written at build time, and of any language the app does not offer. */
export const DEFAULT_LANG: Lang = 'pt';

export const SITE_PAGES: Readonly<Record<SiteSlug, Readonly<Record<Lang, SitePage>>>> = Object.freeze({
  about: ABOUT,
  platform: PLATFORM,
  investors: INVESTORS,
  terms: TERMS,
  privacy: PRIVACY,
  cookies: COOKIES,
  accessibility: ACCESSIBILITY,
});

export function toLang(value: unknown): Lang {
  return typeof value === 'string' && (LANGS as readonly string[]).includes(value) ? (value as Lang) : DEFAULT_LANG;
}

export function getSitePage(slug: SiteSlug, lang: unknown): SitePage {
  return SITE_PAGES[slug][toLang(lang)];
}

/** The other institutional pages, in the order the footer lists them. */
export function relatedSlugs(slug: SiteSlug): SiteSlug[] {
  return SITE_SLUGS.filter((other) => other !== slug);
}

export { LANGS, SITE_PATHS, SITE_SLUGS, slugForPath };
export type { Lang, SitePage, SiteSlug };
