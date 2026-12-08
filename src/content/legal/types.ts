/**
 * The one content model behind /about, /terms, /privacy, /cookies and /accessibility.
 *
 * The same data draws the React pages (src/components/legal) and the static HTML that
 * scripts/prerender-static-pages.ts writes into dist/ for crawlers that do not run JavaScript
 * (src/content/legal/html.ts), so the two can never drift apart. It is plain data: nothing here
 * imports React, the DOM or the browser, so Node can load it at build time.
 *
 * A text field may carry two inline marks and nothing else (src/content/legal/inline.ts):
 * `**bold**` and `[label](target)`, where target is a page of this site or a contact address.
 */

/**
 * Institutional-page languages — the delivery catalogue (pt/en/fr/es/sw).
 * UI can offer more locales; African/Arabic tags map here via `toLang` /
 * `deliveryLanguage` so legal copy stays in the country's official language.
 */
export type Lang = 'pt' | 'en' | 'fr' | 'es' | 'sw';
export const LANGS: readonly Lang[] = ['pt', 'en', 'fr', 'es', 'sw'];

export type SiteSlug = 'about' | 'platform' | 'investors' | 'terms' | 'privacy' | 'cookies' | 'accessibility';
export const SITE_SLUGS: readonly SiteSlug[] = ['about', 'platform', 'investors', 'terms', 'privacy', 'cookies', 'accessibility'];

/** Which address a contact card shows. */
export type ContactTopic = 'legal' | 'privacy' | 'accessibility' | 'support';

export interface Card { title: string; text: string }
export interface Step { title: string; text: string }
export interface Faq { q: string; a: string }
export interface Milestone { year: string; title: string; text: string }
/** A published source a figure on the page comes from: shown with its publisher, date and address. */
export interface Source { label: string; publisher: string; date: string; url: string }

export interface PersonImage {
  /** Site-relative path, under /people/ (not /about/, which would sit beside the page at /about). */
  src: string;
  alt: string;
  width: number;
  height: number;
}

export type Block =
  | { type: 'p'; text: string }
  | { type: 'h3'; text: string }
  | { type: 'ul'; items: string[] }
  | { type: 'ol'; items: string[] }
  /** A callout. `warning` is the red-bordered one (scams, safety); `info` the neutral one. */
  | { type: 'note'; tone: 'info' | 'warning'; title?: string; text: string }
  | { type: 'table'; caption?: string; head: string[]; rows: string[][] }
  | { type: 'cards'; items: Card[] }
  | { type: 'steps'; items: Step[] }
  | { type: 'faq'; items: Faq[] }
  | { type: 'timeline'; items: Milestone[] }
  | { type: 'person'; name: string; role: string; text: string; quote?: string; image: PersonImage }
  | { type: 'contact'; topic: ContactTopic }
  /** Where the page's figures come from: outside links, https only (safeHttpsHref), never an inline mark. */
  | { type: 'sources'; items: Source[] };

export type BlockType = Block['type'];

export interface Section {
  /** URL fragment: lower-case letters, digits and hyphens. Also the table-of-contents anchor. */
  id: string;
  heading: string;
  blocks: Block[];
}

export interface Summary {
  title: string;
  points: string[];
}

export interface SitePage {
  slug: SiteSlug;
  /** `about` has the richer hero and a call to action; the others are legal documents. */
  layout: 'about' | 'legal';
  lang: Lang;
  /** The short name: the header bar, the breadcrumb, the related-documents cards. */
  nav: string;
  /** One line under `nav` in the related-documents cards. */
  navDescription: string;
  kicker: string;
  /** The page's one H1. */
  title: string;
  /** The lead paragraph under the H1. */
  intro: string;
  seo: { title: string; description: string };
  /** The date of the last edit, ISO `YYYY-MM-DD`. The same in every language. */
  updated: string;
  summary?: Summary;
  sections: Section[];
}
