/**
 * The static HTML of the institutional pages, written into dist/ at build time by
 * scripts/prerender-static-pages.ts.
 *
 * Why: HIMMIH is a single-page app. Every URL used to answer with the same index.html — the home
 * page's title, description and canonical, and an empty <div id="root"> — and only after the
 * JavaScript ran did /about become "About". A crawler that does not run JavaScript, a link
 * preview, and Google's first pass all saw "/about is a copy of the home page". Here each of the
 * five pages gets its own file: the built index.html with that page's head (title, description,
 * canonical, Open Graph, the `twitter:*` card tags, JSON-LD) and its full article in the body.
 *
 * The article is drawn by the same component the app uses (SitePageView), shown as a full-screen
 * layer (#seo-static) above the empty #root until the app has painted the real page, which then
 * removes it (removeSeoStatic in bootSplash.ts). Nothing about the app changes for the visitor.
 *
 * Every replacement below must match exactly once: if index.html is edited so that one stops
 * matching, the build fails loudly instead of shipping a page with the wrong head.
 */

import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { SitePageView } from '../components/legal/SitePageView';
import { DEFAULT_LANG, SITE_PATHS, getSitePage } from '../content/legal';
import { LEGAL_UI } from '../content/legal/ui';
import { SITE_SLUGS } from '../content/legal/types';
import type { SitePage, SiteSlug } from '../content/legal/types';
import { SOCIAL_IMAGE, buildHeadSeo } from './pageSeo';
import type { HeadSeo } from './pageSeo';
import { serializeJsonLd } from './jobPostingSchema';
import { SEO_OVERLAY_CSS, escapeHtml, replaceOnce, setMeta, stripMarketingLcpShell } from './headTransform';

export { escapeHtml };

/** Comments and runs of whitespace out; everything else of the stylesheet untouched. */
export function compactCss(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').trim();
}

function articleHtml(page: SitePage, year: number): string {
  return renderToStaticMarkup(
    createElement(MemoryRouter, null, createElement(SitePageView, { page, year, showSignUp: true })),
  );
}

function layerHtml(page: SitePage, year: number): string {
  const ui = LEGAL_UI[page.lang];
  return [
    '<div id="seo-static">',
    '<header class="seo-topbar">',
    `<a class="seo-brand" href="/">${escapeHtml(ui.home)}</a>`,
    `<a class="seo-signin" href="/auth">${escapeHtml(ui.signIn)}</a>`,
    '</header>',
    '<main>',
    articleHtml(page, year),
    '</main>',
    '</div>',
  ].join('');
}

export interface StaticPageInput {
  /** The built dist/index.html. */
  indexHtml: string;
  /** src/components/legal/legal.css, as written. */
  css: string;
  year: number;
}

function headTags(seo: HeadSeo): string {
  return [
    `<meta property="og:image:width" content="${SOCIAL_IMAGE.width}" />`,
    `<meta property="og:image:height" content="${SOCIAL_IMAGE.height}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(seo.imageAlt)}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtml(seo.imageAlt)}" />`,
  ].join('\n    ');
}

/** The index.html of the app, turned into the static page of one institutional page. */
export function buildStaticPage(slug: SiteSlug, { indexHtml, css, year }: StaticPageInput): string {
  const page = getSitePage(slug, DEFAULT_LANG);
  const seo = buildHeadSeo(page);
  let html = stripMarketingLcpShell(indexHtml);

  html = replaceOnce(html, '<html lang="pt">', `<html lang="${page.lang}" data-seo-page>`, '<html lang="pt">');
  html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(seo.title)}</title>`, '<title>');
  html = setMeta(html, 'name', 'description', seo.description);
  html = replaceOnce(html, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${escapeHtml(seo.canonical)}" />`, '<link rel="canonical">');

  html = setMeta(html, 'property', 'og:title', seo.shareTitle);
  html = setMeta(html, 'property', 'og:description', seo.description);
  html = setMeta(html, 'property', 'og:image', seo.imageUrl);
  html = setMeta(html, 'property', 'og:url', seo.canonical);
  html = setMeta(html, 'property', 'og:locale', seo.ogLocale);
  html = setMeta(html, 'name', 'twitter:title', seo.shareTitle);
  html = setMeta(html, 'name', 'twitter:description', seo.description);
  html = setMeta(html, 'name', 'twitter:image', seo.imageUrl);

  // The page's own structured data and styles, and the script that hides the Portuguese article
  // from visitors whose language is another one. Before </head>: after index.html's own blocks.
  const headExtras = [
    headTags(seo),
    `<script type="application/ld+json" data-jsonld="page">${serializeJsonLd(seo.jsonLd)}</script>`,
    `<style id="seo-static-css">${compactCss(css)}${SEO_OVERLAY_CSS}</style>`,
    '<script src="/seo-static.js"></script>',
  ].join('\n    ');
  html = replaceOnce(html, '</head>', `    ${headExtras}\n  </head>`, '</head>');

  // The article, as a full-screen layer above the still-empty #root.
  html = replaceOnce(html, '<div id="root"></div>', `${layerHtml(page, year)}\n    <div id="root"></div>`, '<div id="root"></div>');

  return html;
}

/** All five pages: slug -> file name (served without the extension) and HTML. */
export function buildStaticPages(input: StaticPageInput): Array<{ slug: SiteSlug; fileName: string; html: string }> {
  return SITE_SLUGS.map((slug) => ({
    slug,
    fileName: `${SITE_PATHS[slug].slice(1)}.html`,
    html: buildStaticPage(slug, input),
  }));
}
