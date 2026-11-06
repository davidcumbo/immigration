import fs from 'node:fs';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import { BRAND, SITE_ORIGIN } from '../content/legal/entity';
import { SITE_PAGES, SITE_PATHS } from '../content/legal';
import { LANGS, SITE_SLUGS } from '../content/legal/types';
import { HOME_HEAD, SOCIAL_IMAGE, applyHeadSeo, buildHeadSeo, buildPageGraph, headSeoForPath } from './pageSeo';
import { serializeJsonLd } from './jobPostingSchema';

const indexHtml = fs.readFileSync('index.html', 'utf8');
const indexDocument = (): Document => new JSDOM(indexHtml, { url: 'https://immitrip.com/' }).window.document;

function metaContent(doc: Document, selector: string): string | null {
  return doc.head.querySelector(selector)?.getAttribute('content') ?? null;
}

function graphNodes(page: ReturnType<typeof buildPageGraph>): Array<Record<string, unknown>> {
  return page['@graph'] as Array<Record<string, unknown>>;
}

describe('the home head (index.html) and HOME_HEAD', () => {
  it('say the same thing — usePageTitle restores HOME_HEAD when a visitor leaves an institutional page', () => {
    const doc = indexDocument();
    expect(doc.title).toBe(HOME_HEAD.title);
    expect(metaContent(doc, 'meta[name="description"]')).toBe(HOME_HEAD.description);
    expect(doc.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(HOME_HEAD.canonical);
    expect(metaContent(doc, 'meta[property="og:title"]')).toBe(HOME_HEAD.title);
    expect(metaContent(doc, 'meta[property="og:description"]')).toBe(HOME_HEAD.description);
    expect(metaContent(doc, 'meta[property="og:url"]')).toBe(HOME_HEAD.canonical);
    expect(metaContent(doc, 'meta[property="og:image"]')).toBe(HOME_HEAD.ogImage);
    expect(metaContent(doc, 'meta[property="og:locale"]')).toBe(HOME_HEAD.ogLocale);
    expect(metaContent(doc, 'meta[name="twitter:title"]')).toBe(HOME_HEAD.title);
    expect(metaContent(doc, 'meta[name="twitter:description"]')).toBe(HOME_HEAD.twitterDescription);
    expect(metaContent(doc, 'meta[name="twitter:image"]')).toBe(HOME_HEAD.ogImage);
  });

  it('gives the site-level structured data the ids the page graphs refer to', () => {
    const blocks = [...indexDocument().head.querySelectorAll('script[type="application/ld+json"]')].map((node) => JSON.parse(node.textContent ?? '{}'));
    const organization = blocks.find((block) => block['@type'] === 'Organization');
    const website = blocks.find((block) => block['@type'] === 'WebSite');
    expect(organization['@id']).toBe(`${SITE_ORIGIN}/#organization`);
    expect(organization.logo).toBe(`${SITE_ORIGIN}${BRAND.logoPath}`);
    expect(website['@id']).toBe(`${SITE_ORIGIN}/#website`);
    expect(website.publisher).toEqual({ '@id': `${SITE_ORIGIN}/#organization` });
  });

  it('ships the social card the pages point to', () => {
    expect(fs.existsSync(`public${SOCIAL_IMAGE.path}`)).toBe(true);
    expect(SOCIAL_IMAGE.width / SOCIAL_IMAGE.height).toBeCloseTo(1.91, 1);
  });
});

describe('buildHeadSeo', () => {
  it('gives every page its own canonical URL on the site, in every language', () => {
    for (const slug of SITE_SLUGS) {
      for (const lang of LANGS) {
        const seo = buildHeadSeo(SITE_PAGES[slug][lang]);
        expect(seo.canonical).toBe(`${SITE_ORIGIN}${SITE_PATHS[slug]}`);
        expect(seo.canonical).not.toBe(HOME_HEAD.canonical);
        expect(seo.title).toBe(SITE_PAGES[slug][lang].seo.title);
        expect(seo.description).toBe(SITE_PAGES[slug][lang].seo.description);
        expect(seo.imageUrl).toBe(`${SITE_ORIGIN}${SOCIAL_IMAGE.path}`);
        expect(seo.shareTitle).not.toMatch(/\|\s*HIMMIH TRIP$/);
      }
    }
  });

  it('is found by path, with or without a trailing slash, and only for the institutional pages', () => {
    expect(headSeoForPath('/about', 'pt')?.canonical).toBe(`${SITE_ORIGIN}/about`);
    expect(headSeoForPath('/terms/', 'en')?.lang).toBe('en');
    expect(headSeoForPath('/', 'pt')).toBeNull();
    expect(headSeoForPath('/jobs/123', 'pt')).toBeNull();
    expect(headSeoForPath('/about-us', 'pt')).toBeNull();
  });
});

describe('buildPageGraph', () => {
  it('describes About as an AboutPage whose subject is the organization and its founder', () => {
    for (const lang of LANGS) {
      const graph = buildPageGraph(SITE_PAGES.about[lang]);
      expect(graph['@context']).toBe('https://schema.org');
      const nodes = graphNodes(graph);
      const types = nodes.map((node) => node['@type']);
      expect(types).toEqual(['AboutPage', 'BreadcrumbList', 'Organization', 'Person']);

      const [page, breadcrumb, organization, person] = nodes;
      expect(page.url).toBe(`${SITE_ORIGIN}/about`);
      expect(page.inLanguage).toBe(lang);
      expect(page.mainEntity).toEqual({ '@id': `${SITE_ORIGIN}/#organization` });
      expect(page.dateModified).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(organization['@id']).toBe(`${SITE_ORIGIN}/#organization`);
      expect(organization.name).toBe('HIMMIH TRIP');
      expect(organization.alternateName).toEqual(expect.arrayContaining(['HIMMIH', 'Immitrip']));
      expect(organization.foundingDate).toBe(BRAND.foundingYear);
      expect(organization.founder).toEqual({ '@id': person['@id'] });
      expect(person.name).toBe('David Cumbo');
      expect(person.worksFor).toEqual({ '@id': organization['@id'] });
      expect(String(person.image)).toMatch(/^https:\/\/immitrip\.com\/people\/.+\.jpg$/);
      expect((breadcrumb.itemListElement as Array<Record<string, unknown>>).map((item) => item.item)).toEqual([`${SITE_ORIGIN}/`, `${SITE_ORIGIN}/about`]);
    }
  });

  it('describes a legal page as a WebPage published by the organization, with no entity of its own', () => {
    for (const slug of ['terms', 'privacy', 'cookies', 'accessibility'] as const) {
      const nodes = graphNodes(buildPageGraph(SITE_PAGES[slug].pt));
      expect(nodes.map((node) => node['@type'])).toEqual(['WebPage', 'BreadcrumbList']);
      expect(nodes[0].publisher).toEqual({ '@id': `${SITE_ORIGIN}/#organization` });
      expect(nodes[0].url).toBe(`${SITE_ORIGIN}${SITE_PATHS[slug]}`);
    }
  });

  it('only points at nodes that exist: in the graph or in the site-level data of index.html', () => {
    const siteLevel = new Set([`${SITE_ORIGIN}/#organization`, `${SITE_ORIGIN}/#website`]);
    for (const slug of SITE_SLUGS) {
      const nodes = graphNodes(buildPageGraph(SITE_PAGES[slug].pt));
      const defined = new Set(nodes.map((node) => node['@id'] as string));
      expect(defined.size).toBe(nodes.length);
      const references: string[] = [];
      const walk = (value: unknown): void => {
        if (Array.isArray(value)) value.forEach(walk);
        else if (value && typeof value === 'object') {
          const record = value as Record<string, unknown>;
          if (Object.keys(record).length === 1 && typeof record['@id'] === 'string') references.push(record['@id']);
          else Object.values(record).forEach(walk);
        }
      };
      nodes.forEach((node) => Object.values(node).forEach(walk));
      for (const reference of references) expect(defined.has(reference) || siteLevel.has(reference), `${slug}: ${reference}`).toBe(true);
    }
  });

  it('serializes without a raw "<", so no content can close its script block', () => {
    for (const slug of SITE_SLUGS) {
      expect(serializeJsonLd(buildPageGraph(SITE_PAGES[slug].pt))).not.toContain('<');
    }
  });
});

describe('applyHeadSeo', () => {
  it('writes the page head over the home head, replaces its own structured data, and puts the home head back', () => {
    const doc = indexDocument();
    const seo = buildHeadSeo(SITE_PAGES.about.pt);

    applyHeadSeo(seo, doc);
    expect(doc.title).toBe(seo.title);
    expect(metaContent(doc, 'meta[name="description"]')).toBe(seo.description);
    expect(doc.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${SITE_ORIGIN}/about`);
    expect(metaContent(doc, 'meta[property="og:url"]')).toBe(`${SITE_ORIGIN}/about`);
    expect(metaContent(doc, 'meta[property="og:title"]')).toBe(seo.shareTitle);
    expect(metaContent(doc, 'meta[property="og:image"]')).toBe(seo.imageUrl);
    expect(metaContent(doc, 'meta[name="twitter:image"]')).toBe(seo.imageUrl);
    expect(doc.documentElement.hasAttribute('data-seo-page')).toBe(true);
    expect(doc.head.querySelectorAll('script[data-jsonld="page"]')).toHaveLength(1);

    // Moving to another institutional page replaces the block; it never stacks a second one.
    applyHeadSeo(buildHeadSeo(SITE_PAGES.terms.en), doc);
    expect(doc.head.querySelectorAll('script[data-jsonld="page"]')).toHaveLength(1);
    expect(doc.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(`${SITE_ORIGIN}/terms`);
    expect(JSON.parse(doc.head.querySelector('script[data-jsonld="page"]')?.textContent ?? '{}')['@graph'][0].inLanguage).toBe('en');

    // Leaving: the home head is back, the page block is gone, the site-level blocks are untouched.
    applyHeadSeo(null, doc);
    expect(doc.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe(HOME_HEAD.canonical);
    expect(metaContent(doc, 'meta[property="og:url"]')).toBe(HOME_HEAD.canonical);
    expect(metaContent(doc, 'meta[property="og:image"]')).toBe(HOME_HEAD.ogImage);
    expect(metaContent(doc, 'meta[property="og:title"]')).toBe(HOME_HEAD.title);
    expect(metaContent(doc, 'meta[name="twitter:description"]')).toBe(HOME_HEAD.twitterDescription);
    expect(doc.documentElement.hasAttribute('data-seo-page')).toBe(false);
    expect(doc.head.querySelectorAll('script[data-jsonld="page"]')).toHaveLength(0);
    expect(doc.head.querySelectorAll('script[type="application/ld+json"]')).toHaveLength(2);
  });

  it('leaves every other route exactly as it is', () => {
    const doc = indexDocument();
    doc.title = 'Jobs · HIMMIH TRIP';
    doc.head.querySelector('link[rel="canonical"]')?.setAttribute('href', 'https://immitrip.com/jobs/1');
    applyHeadSeo(null, doc);
    expect(doc.title).toBe('Jobs · HIMMIH TRIP');
    expect(doc.head.querySelector('link[rel="canonical"]')?.getAttribute('href')).toBe('https://immitrip.com/jobs/1');
  });

  it('does nothing without a document (server render)', () => {
    expect(() => applyHeadSeo(buildHeadSeo(SITE_PAGES.about.pt), undefined)).not.toThrow();
  });
});

describe('the app shell', () => {
  it('does not import the pages’ text: the head is built on demand, on the five routes only', () => {
    // Statically importing src/lib/pageSeo.ts (or src/content/legal) from App.tsx puts about 240 KB of
    // text — four languages, five pages — into the chunk every visitor downloads.
    const app = fs.readFileSync('src/App.tsx', 'utf8');
    expect(app).toMatch(/import\('\.\/lib\/pageSeo'\)/);
    expect(app).not.toMatch(/from '\.\/lib\/pageSeo'/);
    expect(app).not.toMatch(/from '\.\/content\/legal'/);
    expect(app).not.toMatch(/from '\.\/content\/legal\/(?!paths')/);
  });

  it('keeps the modules it does import free of the text', () => {
    for (const file of ['src/lib/pageHead.ts', 'src/content/legal/paths.ts', 'src/content/legal/entity.ts', 'src/content/legal/types.ts', 'src/lib/bootSplash.ts']) {
      expect(fs.readFileSync(file, 'utf8'), file).not.toMatch(/from '(?:\.\/|\.\.\/content\/legal\/)(?:about|terms|privacy|cookies|accessibility|index|ui|operator)'|from '\.\.\/content\/legal'/);
    }
  });
});
