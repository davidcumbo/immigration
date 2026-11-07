/**
 * What a search engine and a link preview read from the <head> of each institutional page —
 * title, description, canonical URL, Open Graph, the `twitter:*` card tags and schema.org JSON-LD — built from
 * the same content the page shows (src/content/legal).
 *
 * Two callers, one source:
 *   - scripts/prerender-static-pages.ts writes it into dist/<page>.html at build time, so a crawler
 *     that does not run JavaScript still gets the right canonical URL and a full article;
 *   - usePageTitle (App.tsx) loads this module on the five pages and applies it in the browser
 *     (src/lib/pageHead.ts), so moving between pages inside the app keeps the head right.
 *
 * Before this, every route served the home page's canonical ("https://immitrip.com/"), which
 * tells Google that /about is a duplicate of /.
 *
 * This module imports the pages' text, so the app shell does not import it statically.
 */

import { BRAND, CONTACT_ADDRESSES, SITE_ORIGIN } from '../content/legal/entity';
import { getSitePage } from '../content/legal';
import { SITE_PATHS, slugForPath } from '../content/legal/paths';
import { LEGAL_UI } from '../content/legal/ui';
import type { Lang, SitePage } from '../content/legal/types';
import { SOCIAL_IMAGE } from './pageHead';
import type { HeadSeo } from './pageHead';

export { HOME_HEAD, SOCIAL_IMAGE, applyHeadSeo } from './pageHead';
export type { HeadSeo } from './pageHead';

const OG_LOCALES: Record<Lang, string> = { pt: 'pt_PT', en: 'en_US', fr: 'fr_FR', es: 'es_ES', sw: 'sw_TZ' };
const LANGUAGE_NAMES = ['Portuguese', 'English', 'French', 'Spanish'];

function absolute(path: string): string {
  return `${SITE_ORIGIN}${path}`;
}

function withoutBrandSuffix(title: string): string {
  return title.replace(/\s*\|\s*HIMMIH TRIP$/, '');
}

/** The schema.org graph of one page: the page, its breadcrumb and, on About, the organization and its founder. */
export function buildPageGraph(page: SitePage): Record<string, unknown> {
  const url = absolute(SITE_PATHS[page.slug]);
  const ui = LEGAL_UI[page.lang];
  const organizationId = `${SITE_ORIGIN}/#organization`;
  const websiteId = `${SITE_ORIGIN}/#website`;
  const isAbout = page.slug === 'about';

  const webPage: Record<string, unknown> = {
    '@type': isAbout ? 'AboutPage' : 'WebPage',
    '@id': `${url}#webpage`,
    url,
    name: withoutBrandSuffix(page.seo.title),
    description: page.seo.description,
    inLanguage: page.lang,
    isPartOf: { '@id': websiteId },
    breadcrumb: { '@id': `${url}#breadcrumb` },
    dateModified: page.updated,
    primaryImageOfPage: { '@type': 'ImageObject', url: absolute(SOCIAL_IMAGE.path), width: SOCIAL_IMAGE.width, height: SOCIAL_IMAGE.height },
  };
  if (isAbout) {
    webPage.about = { '@id': organizationId };
    webPage.mainEntity = { '@id': organizationId };
  } else {
    webPage.publisher = { '@id': organizationId };
  }

  const breadcrumb = {
    '@type': 'BreadcrumbList',
    '@id': `${url}#breadcrumb`,
    itemListElement: [
      { '@type': 'ListItem', position: 1, name: ui.home, item: absolute('/') },
      { '@type': 'ListItem', position: 2, name: page.nav, item: url },
    ],
  };

  const graph: Record<string, unknown>[] = [webPage, breadcrumb];

  if (isAbout) {
    const person = page.sections.flatMap((section) => section.blocks).find((block) => block.type === 'person');
    const founderId = `${url}#founder`;
    graph.push({
      '@type': 'Organization',
      '@id': organizationId,
      name: BRAND.name,
      alternateName: [...BRAND.alternateNames],
      url: absolute('/'),
      logo: { '@type': 'ImageObject', url: absolute(BRAND.logoPath), width: 512, height: 512 },
      description: page.seo.description,
      foundingDate: BRAND.foundingYear,
      founder: { '@id': founderId },
      contactPoint: [{
        '@type': 'ContactPoint',
        contactType: 'customer support',
        email: CONTACT_ADDRESSES.support,
        availableLanguage: LANGUAGE_NAMES,
      }],
    });
    if (person && person.type === 'person') {
      graph.push({
        '@type': 'Person',
        '@id': founderId,
        name: person.name,
        alternateName: BRAND.founderAlias,
        jobTitle: person.role,
        image: absolute(person.image.src),
        worksFor: { '@id': organizationId },
      });
    }
  }

  return { '@context': 'https://schema.org', '@graph': graph };
}

export function buildHeadSeo(page: SitePage): HeadSeo {
  return {
    lang: page.lang,
    canonical: absolute(SITE_PATHS[page.slug]),
    title: page.seo.title,
    description: page.seo.description,
    imageUrl: absolute(SOCIAL_IMAGE.path),
    imageAlt: LEGAL_UI[page.lang].socialImageAlt,
    ogLocale: OG_LOCALES[page.lang],
    shareTitle: withoutBrandSuffix(page.seo.title),
    jsonLd: buildPageGraph(page),
  };
}

/** The head for a path, or null when the path is not one of the institutional pages. */
export function headSeoForPath(pathname: string, lang: unknown): HeadSeo | null {
  const slug = slugForPath(pathname);
  return slug ? buildHeadSeo(getSitePage(slug, lang)) : null;
}
