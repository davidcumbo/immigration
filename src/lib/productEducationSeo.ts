/**
 * SEO head + static HTML for /business-education and /ads-education.
 * Crawlers get title, description, canonical, JSON-LD and the full article without the SPA.
 */

import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BUSINESS_EDUCATION,
  BUSINESS_EDUCATION_UPDATED,
} from '../guide/education/business';
import {
  ADS_EDUCATION,
  ADS_EDUCATION_UPDATED,
} from '../guide/education/ads';
import { guidePlainText, parseGuideInline } from '../guide/reading/inline';
import type { ProductEducationGuide, ProductEducationLang } from '../guide/reading/types';
import { BRAND, SITE_ORIGIN } from '../content/legal/entity';
import { SOCIAL_IMAGE, type HeadSeo } from './pageHead';
import { serializeJsonLd } from './jobPostingSchema';
import {
  SEO_OVERLAY_CSS,
  escapeHtml,
  replaceOnce,
  setMeta,
} from './headTransform';
import { compactCss } from './staticPages';

export const BUSINESS_EDUCATION_PATH = '/business-education';
export const ADS_EDUCATION_PATH = '/ads-education';
export { BUSINESS_EDUCATION_UPDATED, ADS_EDUCATION_UPDATED };

const OG_LOCALES: Record<ProductEducationLang, string> = {
  pt: 'pt_PT',
  en: 'en_US',
  fr: 'fr_FR',
  es: 'es_ES',
  sw: 'sw_TZ',
};

function absolute(path: string): string {
  return `${SITE_ORIGIN}${path}`;
}

function inlineNodes(source: string): ReactNode[] {
  return parseGuideInline(source).map((token, index) => {
    if (token.kind === 'strong') {
      return createElement('strong', { key: index }, token.text);
    }
    return token.text;
  });
}

function articleElement(guide: ProductEducationGuide, className: string): ReactNode {
  return createElement(
    'article',
    { className: `${className} lp-wrap` },
    createElement('h1', null, ...inlineNodes(guide.heroTitle)),
    createElement('p', { className: `${className}__lede` }, ...inlineNodes(guide.intro)),
    ...guide.sections.map((section, index) =>
      createElement(
        'section',
        { key: section.id, id: section.id },
        createElement(
          'p',
          { className: `${className}__theme` },
          `${guide.themeLabel} ${String(index + 1).padStart(2, '0')}`,
        ),
        createElement('h2', null, ...inlineNodes(section.heading)),
        section.quote
          ? createElement('blockquote', null, ...inlineNodes(section.quote))
          : null,
        ...section.paragraphs.map((paragraph, paragraphIndex) =>
          createElement('p', { key: `p-${paragraphIndex}` }, ...inlineNodes(paragraph)),
        ),
        section.examples && section.examples.length > 0
          ? createElement(
            'div',
            { key: 'examples', className: `${className}__examples` },
            createElement('p', { className: `${className}__examples-label` }, guide.examplesLabel),
            ...section.examples.map((example, exampleIndex) =>
              createElement('p', { key: `e-${exampleIndex}` }, ...inlineNodes(example)),
            ),
          )
          : null,
        ...(section.alerts ?? []).map((alert, alertIndex) =>
          createElement(
            'p',
            { key: `a-${alertIndex}`, className: `${className}__alert`, role: 'alert' },
            ...inlineNodes(alert),
          ),
        ),
        section.items && section.items.length > 0
          ? createElement(
            'ul',
            null,
            ...section.items.map((item, itemIndex) =>
              createElement('li', { key: `i-${itemIndex}` }, ...inlineNodes(item)),
            ),
          )
          : null,
      ),
    ),
  );
}

function buildHeadSeo(
  path: string,
  guide: ProductEducationGuide,
  updated: string,
  lang: ProductEducationLang,
): HeadSeo {
  const url = absolute(path);
  const shareTitle = guidePlainText(guide.heroTitle).replace(/\.$/, '');
  const title = `${shareTitle} | ${BRAND.name}`;
  const description = guide.seoDescription;

  const jsonLd = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebPage',
        '@id': `${url}#webpage`,
        url,
        name: shareTitle,
        description,
        inLanguage: lang,
        dateModified: updated,
        isPartOf: { '@id': `${SITE_ORIGIN}/#website` },
        breadcrumb: { '@id': `${url}#breadcrumb` },
        primaryImageOfPage: {
          '@type': 'ImageObject',
          url: absolute(SOCIAL_IMAGE.path),
          width: SOCIAL_IMAGE.width,
          height: SOCIAL_IMAGE.height,
        },
        publisher: { '@id': `${SITE_ORIGIN}/#organization` },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${url}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: BRAND.name, item: absolute('/') },
          { '@type': 'ListItem', position: 2, name: shareTitle, item: url },
        ],
      },
      {
        '@type': 'LearningResource',
        '@id': `${url}#guide`,
        name: shareTitle,
        description,
        inLanguage: lang,
        learningResourceType: 'Guide',
        isAccessibleForFree: true,
        provider: { '@id': `${SITE_ORIGIN}/#organization` },
        url,
        dateModified: updated,
      },
    ],
  };

  return {
    lang,
    canonical: url,
    title,
    description,
    imageUrl: absolute(SOCIAL_IMAGE.path),
    imageAlt: BRAND.name,
    ogLocale: OG_LOCALES[lang],
    shareTitle,
    jsonLd,
  };
}

export function buildBusinessEducationHeadSeo(lang: ProductEducationLang = 'pt'): HeadSeo {
  return buildHeadSeo(BUSINESS_EDUCATION_PATH, BUSINESS_EDUCATION[lang], BUSINESS_EDUCATION_UPDATED, lang);
}

export function buildAdsEducationHeadSeo(lang: ProductEducationLang = 'pt'): HeadSeo {
  return buildHeadSeo(ADS_EDUCATION_PATH, ADS_EDUCATION[lang], ADS_EDUCATION_UPDATED, lang);
}

const SEO_ARTICLE_CSS = [
  '.product-edu-seo{max-width:40rem;margin:0 auto;padding:1.25rem 1rem 4rem}',
  '.product-edu-seo h1{margin:0 0 .75rem;font-size:1.5rem;font-weight:900;line-height:1.2}',
  '.product-edu-seo__lede{margin:0 0 1.25rem;font-size:.9375rem;font-weight:600;line-height:1.45;color:var(--theme-muted-foreground,#818384)}',
  '.product-edu-seo section{margin:0;padding:0.75rem 0 1rem;border-top:1px solid var(--theme-border,#34353a)}',
  '.product-edu-seo__theme{margin:0 0 .25rem;font-size:.6875rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--theme-accent,#1d9bf0)}',
  '.product-edu-seo h2{margin:0;font-size:1.0625rem;font-weight:800;line-height:1.25}',
  '.product-edu-seo blockquote{margin:.5rem 0 0;padding:.375rem 0 .375rem .625rem;border-left:3px solid var(--theme-accent,#1d9bf0);font-size:.8125rem;font-weight:700;font-style:italic}',
  '.product-edu-seo p{margin:.5rem 0 0;font-size:.875rem;font-weight:600;line-height:1.45}',
  '.product-edu-seo ul{margin:.5rem 0 0;padding:0 0 0 1.1rem}',
  '.product-edu-seo li{margin:.25rem 0;font-size:.8125rem;font-weight:600;line-height:1.4;color:var(--theme-muted-foreground,#818384)}',
  '.product-edu-seo__examples{margin:.75rem 0 0;padding:.625rem .75rem;border:1px solid var(--theme-border,#34353a);border-radius:12px;background:var(--theme-surface-2,#131315)}',
  '.product-edu-seo__examples-label{margin:0;font-size:.6875rem;font-weight:800;letter-spacing:.04em;text-transform:uppercase;color:var(--theme-accent,#1d9bf0)}',
  '.product-edu-seo__alert{margin:.625rem 0 0;padding:.5rem .625rem;border:1px solid var(--color-error,#ff5a5f);border-radius:12px;font-size:.8125rem;font-weight:800;color:var(--color-error,#ff5a5f)}',
  '.product-edu-seo strong{font-weight:900}',
].join('');

function layerHtml(guide: ProductEducationGuide): string {
  const article = renderToStaticMarkup(articleElement(guide, 'product-edu-seo'));
  return [
    '<div id="seo-static">',
    '<header class="seo-topbar">',
    `<a class="seo-brand" href="/">${escapeHtml(BRAND.name)}</a>`,
    '<a class="seo-signin" href="/auth">Entrar</a>',
    '</header>',
    '<main>',
    article,
    '</main>',
    '</div>',
  ].join('');
}

function buildStaticPage(
  indexHtml: string,
  path: string,
  guide: ProductEducationGuide,
  updated: string,
): string {
  const seo = buildHeadSeo(path, guide, updated, 'pt');
  let html = indexHtml;

  html = replaceOnce(html, '<html lang="pt">', '<html lang="pt" data-seo-page>', '<html lang="pt">');
  html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(seo.title)}</title>`, '<title>');
  html = setMeta(html, 'name', 'description', seo.description);
  html = replaceOnce(
    html,
    /<link rel="canonical" href="[^"]*" \/>/,
    `<link rel="canonical" href="${escapeHtml(seo.canonical)}" />`,
    '<link rel="canonical">',
  );

  html = setMeta(html, 'property', 'og:title', seo.shareTitle);
  html = setMeta(html, 'property', 'og:description', seo.description);
  html = setMeta(html, 'property', 'og:image', seo.imageUrl);
  html = setMeta(html, 'property', 'og:url', seo.canonical);
  html = setMeta(html, 'property', 'og:locale', seo.ogLocale);
  html = setMeta(html, 'name', 'twitter:title', seo.shareTitle);
  html = setMeta(html, 'name', 'twitter:description', seo.description);
  html = setMeta(html, 'name', 'twitter:image', seo.imageUrl);

  const headExtras = [
    `<meta property="og:image:width" content="${SOCIAL_IMAGE.width}" />`,
    `<meta property="og:image:height" content="${SOCIAL_IMAGE.height}" />`,
    `<meta property="og:image:alt" content="${escapeHtml(seo.imageAlt)}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtml(seo.imageAlt)}" />`,
    `<script type="application/ld+json" data-jsonld="page">${serializeJsonLd(seo.jsonLd)}</script>`,
    `<style id="seo-static-css">${compactCss(SEO_ARTICLE_CSS)}${SEO_OVERLAY_CSS}</style>`,
    '<script src="/seo-static.js"></script>',
  ].join('\n    ');
  html = replaceOnce(html, '</head>', `    ${headExtras}\n  </head>`, '</head>');
  html = replaceOnce(
    html,
    '<div id="root"></div>',
    `${layerHtml(guide)}\n    <div id="root"></div>`,
    '<div id="root"></div>',
  );

  return html;
}

export function buildBusinessEducationStaticPage(indexHtml: string): string {
  return buildStaticPage(
    indexHtml,
    BUSINESS_EDUCATION_PATH,
    BUSINESS_EDUCATION.pt,
    BUSINESS_EDUCATION_UPDATED,
  );
}

export function buildAdsEducationStaticPage(indexHtml: string): string {
  return buildStaticPage(
    indexHtml,
    ADS_EDUCATION_PATH,
    ADS_EDUCATION.pt,
    ADS_EDUCATION_UPDATED,
  );
}
