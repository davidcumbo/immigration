/**
 * The head of an institutional page in the browser: what usePageTitle (App.tsx) writes into the
 * document — title, description, canonical URL, Open Graph, the `twitter:*` card tags, JSON-LD — and how it puts the
 * home page's head back.
 *
 * Kept apart from src/lib/pageSeo.ts, which builds the head FROM the pages' text: this module is part
 * of the app shell and must stay small, while pageSeo (and the text) load on demand, only on the
 * five pages. A test keeps the shell from importing the text.
 */

import { SITE_ORIGIN } from '../content/legal/entity';
import type { Lang } from '../content/legal/types';
import { serializeJsonLd } from './jobPostingSchema';

/** The 1200 × 630 card link previews show (public/og/himmih.png). */
export const SOCIAL_IMAGE = Object.freeze({ path: '/og/himmih.png', width: 1200, height: 630 });

/** The head index.html ships for the home page. A test keeps the two in step. */
export const HOME_HEAD = Object.freeze({
  title: 'HIMMIH TRIP — Plataforma Global de Imigração, Vistos e Mobilidade Internacional',
  description: 'Planeie a sua emigração com especialistas verificados, alojamento, empregos e uma comunidade global de migrantes. Do planeamento à chegada, o HIMMIH TRIP acompanha todo o processo.',
  /** index.html's `twitter:description` is the shorter one. */
  cardDescription: 'Planeie a sua emigração com especialistas verificados, alojamento, empregos e uma comunidade global de migrantes.',
  canonical: `${SITE_ORIGIN}/`,
  ogImage: `${SITE_ORIGIN}${SOCIAL_IMAGE.path}`,
  ogLocale: 'pt_PT',
});

export interface HeadSeo {
  lang: Lang;
  /** Absolute URL of the page. */
  canonical: string;
  title: string;
  description: string;
  imageUrl: string;
  imageAlt: string;
  ogLocale: string;
  /** Social-card title: the page title without the " | HIMMIH" suffix the tab needs. */
  shareTitle: string;
  jsonLd: Record<string, unknown>;
}

// ---------------------------------------------------------------------------------------------
// Browser side
// ---------------------------------------------------------------------------------------------

const PAGE_MARK = 'data-seo-page';

function setContent(doc: Document, selector: string, value: string): void {
  doc.head.querySelector(selector)?.setAttribute('content', value);
}

function setPageGraph(doc: Document, graph: Record<string, unknown> | null): void {
  const existing = doc.head.querySelector<HTMLScriptElement>('script[data-jsonld="page"]');
  if (!graph) {
    existing?.remove();
    return;
  }
  const script = existing ?? doc.createElement('script');
  script.type = 'application/ld+json';
  script.setAttribute('data-jsonld', 'page');
  script.textContent = serializeJsonLd(graph);
  if (!existing) doc.head.appendChild(script);
}

/**
 * Writes the head of an institutional page into the document; with null, puts the home page's head
 * back — but only if a page of this module had changed it, so every other route is left exactly as
 * it was. Title and description are always set by the caller's own route logic first.
 */
export function applyHeadSeo(seo: HeadSeo | null, doc: Document | undefined = typeof document === 'undefined' ? undefined : document): void {
  if (!doc) return;
  const root = doc.documentElement;

  if (!seo) {
    if (!root.hasAttribute(PAGE_MARK)) return;
    root.removeAttribute(PAGE_MARK);
    doc.head.querySelector('link[rel="canonical"]')?.setAttribute('href', HOME_HEAD.canonical);
    setContent(doc, 'meta[property="og:title"]', HOME_HEAD.title);
    setContent(doc, 'meta[property="og:description"]', HOME_HEAD.description);
    setContent(doc, 'meta[property="og:url"]', HOME_HEAD.canonical);
    setContent(doc, 'meta[property="og:image"]', HOME_HEAD.ogImage);
    setContent(doc, 'meta[property="og:locale"]', HOME_HEAD.ogLocale);
    setContent(doc, 'meta[name="twitter:title"]', HOME_HEAD.title);
    setContent(doc, 'meta[name="twitter:description"]', HOME_HEAD.cardDescription);
    setContent(doc, 'meta[name="twitter:image"]', HOME_HEAD.ogImage);
    setPageGraph(doc, null);
    return;
  }

  root.setAttribute(PAGE_MARK, '');
  doc.title = seo.title;
  setContent(doc, 'meta[name="description"]', seo.description);
  doc.head.querySelector('link[rel="canonical"]')?.setAttribute('href', seo.canonical);
  setContent(doc, 'meta[property="og:title"]', seo.shareTitle);
  setContent(doc, 'meta[property="og:description"]', seo.description);
  setContent(doc, 'meta[property="og:url"]', seo.canonical);
  setContent(doc, 'meta[property="og:image"]', seo.imageUrl);
  setContent(doc, 'meta[property="og:locale"]', seo.ogLocale);
  setContent(doc, 'meta[name="twitter:title"]', seo.shareTitle);
  setContent(doc, 'meta[name="twitter:description"]', seo.description);
  setContent(doc, 'meta[name="twitter:image"]', seo.imageUrl);
  setPageGraph(doc, seo.jsonLd);
}
