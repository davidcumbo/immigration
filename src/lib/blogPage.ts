/**
 * The article at /blog/<slug>, as a search engine and a link preview read it.
 *
 * Before: an article lived at /blog?slug=<slug> — one URL, one index.html with the home page's head
 * and an empty <div id="root">; Google saw sixty copies of one page and indexed none. Now each
 * article has its own path, and functions/blog/[slug].ts answers it with the built index.html
 * turned into that article's page: its own title, description, canonical, Open Graph card,
 * schema.org Article and the whole text in the body (drawn above the empty #root until the app
 * has painted the same article, which then removes it — the mechanism of the institutional pages).
 *
 * Two callers, one source:
 *   - the Pages Function builds the static page per request;
 *   - BlogPage (the browser) applies the same head once the article is loaded, so moving between
 *     pages inside the app keeps it right.
 *
 * Pure strings and objects: no React, no DOM — the Function bundles this file. The text of an
 * article is member-written, so it is escaped everywhere it is written into HTML and never
 * interpreted as markup.
 */

import { BRAND, SITE_ORIGIN } from '../content/legal/entity';
import { LEGAL_UI } from '../content/legal/ui';
import type { Lang } from '../content/legal/types';
import { SEO_OVERLAY_CSS, escapeHtml, replaceOnce, setMeta } from './headTransform';
import { SOCIAL_IMAGE } from './pageHead';
import type { HeadSeo } from './pageHead';
import { serializeJsonLd } from './jobPostingSchema';

/** Slugs the platform generates: lower-case words joined by hyphens. Anything else is not an article. */
export const BLOG_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const BLOG_SLUG_MAX_LENGTH = 200;

export function isBlogSlug(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && value.length <= BLOG_SLUG_MAX_LENGTH && BLOG_SLUG_PATTERN.test(value);
}

/** The path of an article. */
export function blogArticlePath(slug: string): string {
  return `/blog/${encodeURIComponent(slug)}`;
}

/** What /api/public/blog returns, once checked. */
export interface BlogArticle {
  slug: string;
  title: string;
  content: string;
  summary: string | null;
  coverImage: string | null;
  category: string | null;
  authorName: string | null;
  readTime: string | null;
  publishedAt: string | null;
}

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);

/** The article behind a public API answer, or null when the answer is not one (never throws). */
export function parseBlogArticle(raw: unknown): BlogArticle | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const slug = row.slug;
  const title = text(row.title);
  const content = text(row.content);
  if (!isBlogSlug(slug) || !title || !content) return null;
  const published = text(row.created_at);
  return {
    slug,
    title: title.trim(),
    content,
    summary: text(row.summary),
    coverImage: text(row.cover_image),
    category: text(row.category),
    authorName: text(row.author_name),
    readTime: row.read_time == null ? null : text(String(row.read_time)),
    publishedAt: published && !Number.isNaN(Date.parse(published)) ? new Date(published).toISOString() : null,
  };
}

// ---------------------------------------------------------------------------------------------
// Language
// ---------------------------------------------------------------------------------------------

const STOP_WORDS: Record<Lang, readonly string[]> = {
  pt: ['de', 'que', 'para', 'com', 'uma', 'não', 'os', 'das', 'dos', 'em', 'um', 'por', 'como', 'mais', 'está', 'são', 'ao', 'seu', 'sua'],
  en: ['the', 'and', 'of', 'to', 'in', 'is', 'for', 'with', 'you', 'that', 'are', 'your', 'on', 'from', 'this', 'it', 'be', 'or'],
  fr: ['le', 'la', 'les', 'des', 'et', 'est', 'pour', 'une', 'du', 'dans', 'que', 'vous', 'en', 'au', 'sur', 'avec', 'sont', 'pas'],
  es: ['el', 'la', 'los', 'las', 'de', 'que', 'y', 'en', 'un', 'una', 'para', 'con', 'por', 'es', 'del', 'se', 'su', 'como'],
};

/** The language an article is written in, from its own words: the page's <html lang> and inLanguage. Portuguese when unclear. */
export function detectArticleLang(sample: string): Lang {
  const words: string[] = sample.slice(0, 2500).toLowerCase().match(/[\p{L}]+/gu) ?? [];
  if (words.length < 12) return 'pt';
  const scores = (Object.keys(STOP_WORDS) as Lang[]).map((lang) => {
    const set = new Set(STOP_WORDS[lang]);
    return { lang, hits: words.reduce((count, word) => count + (set.has(word) ? 1 : 0), 0) };
  });
  scores.sort((a, b) => b.hits - a.hits);
  return scores[0].hits >= 3 && scores[0].hits > scores[1].hits ? scores[0].lang : 'pt';
}

// ---------------------------------------------------------------------------------------------
// Head
// ---------------------------------------------------------------------------------------------

const OG_LOCALES: Record<Lang, string> = { pt: 'pt_PT', en: 'en_US', fr: 'fr_FR', es: 'es_ES' };

/** Markup out, whitespace collapsed: what a description or a headline may say. */
function plain(value: string): string {
  return value.replace(/<[^>]*>/g, ' ').replace(/^[#>\-\s]+/gm, '').replace(/\s+/g, ' ').trim();
}

function clip(value: string, max: number): string {
  if (value.length <= max) return value;
  const cut = value.slice(0, max - 1);
  const space = cut.lastIndexOf(' ');
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,.;:–-]+$/, '')}…`;
}

/** An absolute https URL for the share card, or null (a cover that is not one is not shared). */
export function absoluteImageUrl(value: string | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value, SITE_ORIGIN);
    return url.protocol === 'https:' ? url.toString() : null;
  } catch {
    return null;
  }
}

export function articleDescription(article: BlogArticle): string {
  const source = article.summary ?? article.content.split('\n\n').map(plain).find((paragraph) => paragraph.length > 40) ?? article.title;
  return clip(plain(source), 160);
}

export function buildBlogHeadSeo(article: BlogArticle): HeadSeo {
  const lang = detectArticleLang(`${article.title} ${article.content}`);
  const canonical = `${SITE_ORIGIN}${blogArticlePath(article.slug)}`;
  const description = articleDescription(article);
  const image = absoluteImageUrl(article.coverImage) ?? `${SITE_ORIGIN}${SOCIAL_IMAGE.path}`;
  const headline = clip(plain(article.title), 110);
  const jsonLd: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Article',
        '@id': `${canonical}#article`,
        headline,
        description,
        inLanguage: lang,
        image: [image],
        ...(article.publishedAt ? { datePublished: article.publishedAt, dateModified: article.publishedAt } : {}),
        ...(article.category ? { articleSection: article.category } : {}),
        author: article.authorName
          ? { '@type': 'Person', name: article.authorName }
          : { '@type': 'Organization', name: BRAND.name },
        publisher: {
          '@type': 'Organization',
          name: BRAND.name,
          logo: { '@type': 'ImageObject', url: `${SITE_ORIGIN}${BRAND.logoPath}`, width: 512, height: 512 },
        },
        mainEntityOfPage: { '@type': 'WebPage', '@id': canonical },
      },
      {
        '@type': 'BreadcrumbList',
        '@id': `${canonical}#breadcrumb`,
        itemListElement: [
          { '@type': 'ListItem', position: 1, name: LEGAL_UI[lang].home, item: `${SITE_ORIGIN}/` },
          { '@type': 'ListItem', position: 2, name: headline, item: canonical },
        ],
      },
    ],
  };
  return {
    lang,
    canonical,
    title: `${clip(plain(article.title), 70)} | HIMMIH`,
    description,
    imageUrl: image,
    imageAlt: headline,
    ogLocale: OG_LOCALES[lang],
    shareTitle: headline,
    jsonLd,
  };
}

// ---------------------------------------------------------------------------------------------
// Body
// ---------------------------------------------------------------------------------------------

/** The article's text as HTML — the same shapes BlogPage draws (headings, quote, lists, paragraphs), every word escaped. */
export function articleBodyHtml(content: string): string {
  return content.split('\n\n').map((paragraph) => {
    const trimmed = paragraph.trim();
    if (!trimmed) return '';
    // The page has one <h1>, the title; a "# " inside the text is a section heading.
    if (trimmed.startsWith('# ') || trimmed.startsWith('## ')) return `<h2>${escapeHtml(trimmed.replace(/^#{1,2} /, ''))}</h2>`;
    if (trimmed.startsWith('### ')) return `<h3>${escapeHtml(trimmed.slice(4))}</h3>`;
    if (trimmed.startsWith('> ')) return `<blockquote>${escapeHtml(trimmed.slice(2))}</blockquote>`;
    if (trimmed.startsWith('- ')) {
      return `<ul>${trimmed.split('\n').map((item) => `<li>${escapeHtml(item.replace(/^- /, ''))}</li>`).join('')}</ul>`;
    }
    if (/^\d+\.\s/.test(trimmed)) {
      return `<ol>${trimmed.split('\n').map((item) => `<li>${escapeHtml(item.replace(/^\d+\.\s/, ''))}</li>`).join('')}</ol>`;
    }
    return `<p>${escapeHtml(trimmed)}</p>`;
  }).join('');
}

const ARTICLE_CSS = [
  '#seo-static .seo-article{max-width:46rem;margin:0 auto;padding:1.5rem 1rem 4rem;line-height:1.7}',
  '#seo-static .seo-article h1{font-size:1.75rem;line-height:1.25;font-weight:700;margin:0 0 .75rem}',
  '#seo-static .seo-article h2{font-size:1.25rem;font-weight:700;margin:1.75rem 0 .5rem}',
  '#seo-static .seo-article h3{font-size:1.0625rem;font-weight:700;margin:1.25rem 0 .5rem}',
  '#seo-static .seo-article p,#seo-static .seo-article li{font-size:1rem}',
  '#seo-static .seo-article p{margin:0 0 1rem}',
  '#seo-static .seo-article ul,#seo-static .seo-article ol{margin:0 0 1rem;padding-left:1.25rem}',
  '#seo-static .seo-article blockquote{margin:1rem 0;padding:.75rem 1rem;border-left:4px solid #1d9bf0}',
  '#seo-static .seo-article img{display:block;max-width:100%;height:auto;border-radius:12px;margin:0 0 1.25rem}',
  '#seo-static .seo-meta{margin:0 0 1.25rem;font-size:.875rem;opacity:.7}',
].join('');

function layerHtml(article: BlogArticle, seo: HeadSeo): string {
  const ui = LEGAL_UI[seo.lang];
  const cover = absoluteImageUrl(article.coverImage);
  const meta = [article.category, article.authorName, article.readTime].filter(Boolean).map((part) => escapeHtml(String(part))).join(' · ');
  const published = article.publishedAt
    ? `<time datetime="${escapeHtml(article.publishedAt)}">${escapeHtml(article.publishedAt.slice(0, 10))}</time>`
    : '';
  return [
    '<div id="seo-static">',
    '<header class="seo-topbar">',
    `<a class="seo-brand" href="/">${escapeHtml(ui.home)}</a>`,
    `<a class="seo-signin" href="/auth">${escapeHtml(ui.signIn)}</a>`,
    '</header>',
    '<main>',
    '<article class="seo-article">',
    `<h1>${escapeHtml(plain(article.title))}</h1>`,
    meta || published ? `<p class="seo-meta">${[meta, published].filter(Boolean).join(' · ')}</p>` : '',
    cover ? `<img src="${escapeHtml(cover)}" alt="${escapeHtml(seo.imageAlt)}" width="1200" height="630" fetchpriority="high" />` : '',
    articleBodyHtml(article.content),
    '</article>',
    '</main>',
    '</div>',
  ].join('');
}

// ---------------------------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------------------------

/**
 * The built index.html turned into the static page of one article. Every replacement must match
 * exactly once: if index.html is edited so that one stops matching, this throws and the caller
 * serves the plain app instead of a page with the wrong head.
 */
export function renderBlogArticlePage(indexHtml: string, article: BlogArticle): string {
  const seo = buildBlogHeadSeo(article);
  let html = indexHtml;
  html = replaceOnce(html, '<html lang="pt">', `<html lang="${seo.lang}" data-seo-page>`, '<html lang="pt">');
  html = replaceOnce(html, /<title>[^<]*<\/title>/, `<title>${escapeHtml(seo.title)}</title>`, '<title>');
  html = setMeta(html, 'name', 'description', seo.description);
  html = replaceOnce(html, /<link rel="canonical" href="[^"]*" \/>/, `<link rel="canonical" href="${escapeHtml(seo.canonical)}" />`, '<link rel="canonical">');
  html = setMeta(html, 'property', 'og:title', seo.shareTitle);
  html = setMeta(html, 'property', 'og:description', seo.description);
  html = setMeta(html, 'property', 'og:image', seo.imageUrl);
  html = setMeta(html, 'property', 'og:url', seo.canonical);
  html = setMeta(html, 'property', 'og:locale', seo.ogLocale);
  html = setMeta(html, 'property', 'og:type', 'article');
  html = setMeta(html, 'name', 'twitter:title', seo.shareTitle);
  html = setMeta(html, 'name', 'twitter:description', seo.description);
  html = setMeta(html, 'name', 'twitter:image', seo.imageUrl);

  const headExtras = [
    `<meta property="og:image:alt" content="${escapeHtml(seo.imageAlt)}" />`,
    `<meta name="twitter:image:alt" content="${escapeHtml(seo.imageAlt)}" />`,
    `<script type="application/ld+json" data-jsonld="page">${serializeJsonLd(seo.jsonLd)}</script>`,
    `<style id="seo-static-css">${ARTICLE_CSS}${SEO_OVERLAY_CSS}</style>`,
    '<script src="/seo-static.js"></script>',
  ].join('\n    ');
  html = replaceOnce(html, '</head>', `    ${headExtras}\n  </head>`, '</head>');
  html = replaceOnce(html, '<div id="root"></div>', `${layerHtml(article, seo)}\n    <div id="root"></div>`, '<div id="root"></div>');
  return html;
}
