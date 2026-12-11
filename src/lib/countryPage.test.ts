import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { COUNTRY_GUIDES } from '../data/countryGuides';
import { COUNTRY_PAGE_CODES, countryPagePath } from './countryPaths';
import { buildCountryHeadSeo, countryDescription, isCountryPageCode, relatedCountryCodes, renderCountryPage } from './countryPage';
import { countryFacts } from './countryGuide';
import { GEO_COUNTRIES } from './geo/countries.generated';
import { escapeHtml } from './headTransform';

// The real index.html shape, from the repository's own file, so the test breaks when it changes.
const INDEX_HTML = fs.readFileSync('index.html', 'utf8');

const pages = new Map(COUNTRY_PAGE_CODES.map((code) => [code, renderCountryPage(INDEX_HTML, code)]));

function layer(html: string): string {
  const start = html.indexOf('<div id="seo-static">');
  return html.slice(start, html.indexOf('<div id="root"></div>'));
}

describe('a page for every country', () => {
  it('lists the 244 countries of the ISO list, in lower case, and each one is a country with a page', () => {
    expect(COUNTRY_PAGE_CODES).toHaveLength(244);
    expect(new Set(COUNTRY_PAGE_CODES).size).toBe(244);
    for (const code of COUNTRY_PAGE_CODES) {
      expect(code).toBe(code.toLowerCase());
      expect(isCountryPageCode(code), code).toBe(true);
      expect(countryFacts(code.toUpperCase()), code).not.toBeNull();
    }
    expect(GEO_COUNTRIES).toHaveLength(244);
  });

  it('accepts only an ISO code: nothing else from the address reaches the page', () => {
    for (const bad of ['', 'x', 'prt', 'zz', 'xx', 'p1', '<script>', 'p"t', '../', 'pt ', ' pt', 'pt/', '%70t', null, undefined, 7]) {
      expect(isCountryPageCode(bad), String(bad)).toBe(false);
    }
    expect(isCountryPageCode('pt')).toBe(true);
    expect(isCountryPageCode('PT')).toBe(true);
    expect(() => renderCountryPage(INDEX_HTML, 'zz')).toThrow();
  });

  it('gives each page its own canonical, title and description, and exactly one h1', () => {
    const titles = new Set<string>();
    const descriptions = new Set<string>();
    for (const [code, html] of pages) {
      const canonical = `https://immitrip.com${countryPagePath(code)}`;
      expect(html.split(`<link rel="canonical" href="${canonical}" />`).length - 1, code).toBe(1);
      expect(html.split('<h1>').length - 1, code).toBe(1);
      expect(html).not.toContain('id="marketing-lcp-shell"');
      const title = /<title>([^<]*)<\/title>/.exec(html)?.[1] ?? '';
      const description = /<meta name="description" content="([^"]*)" \/>/.exec(html)?.[1] ?? '';
      expect(title.length, `${code} title`).toBeGreaterThan(10);
      expect(title.length, `${code} title`).toBeLessThanOrEqual(80);
      expect(description.length, `${code} description`).toBeGreaterThanOrEqual(60);
      expect(description.length, `${code} description`).toBeLessThanOrEqual(165);
      titles.add(title);
      descriptions.add(description);
      expect(html, code).toContain('<html lang="pt" data-seo-page>');
      expect(html, code).toContain('<script src="/seo-static.js"></script>');
      expect(html, code).not.toMatch(/noindex/i);
    }
    // Two countries never share a title or a description: that is what makes them 244 pages to a search engine.
    expect(titles.size).toBe(244);
    expect(descriptions.size).toBe(244);
  });

  it('writes valid schema.org data for each country: a Country, its WebPage and its breadcrumb', () => {
    for (const [code, html] of pages) {
      const raw = /<script type="application\/ld\+json" data-jsonld="page">(.*?)<\/script>/s.exec(html)?.[1];
      expect(raw, code).toBeDefined();
      expect(raw, code).not.toContain('<');
      const graph = JSON.parse(raw!)['@graph'] as Array<Record<string, unknown>>;
      expect(graph.map((node) => node['@type']), code).toEqual(['Country', 'WebPage', 'BreadcrumbList']);
      expect(graph[0].identifier, code).toBe(code.toUpperCase());
      expect(graph[0].url, code).toBe(`https://immitrip.com${countryPagePath(code)}`);
      expect(graph[1].inLanguage, code).toBe('pt');
    }
  });

  it('escapes every name it writes (an apostrophe or ampersand never becomes markup)', () => {
    for (const country of GEO_COUNTRIES) {
      expect(pages.get(country.code.toLowerCase())!, country.code).toContain(`<h1>${escapeHtml(country.names.pt)}</h1>`);
    }
    // The data does hold apostrophes (N'Djamena, Côte d'Ivoire…): they are written as entities, never raw.
    expect([...pages.values()].some((html) => layer(html).includes('&#39;'))).toBe(true);
    for (const [code, html] of pages) {
      const text = layer(html);
      const words = text.replace(/<[^>]*>/g, '');
      expect(words, code).not.toMatch(/['"<>]|&(?!amp;|lt;|gt;|quot;|#39;)/);
      // Only the tags the page itself writes: no tag from the data.
      const tags = new Set([...text.matchAll(/<\/?([a-z0-9]+)/g)].map((match) => match[1]));
      expect([...tags].filter((tag) => !['div', 'header', 'a', 'main', 'article', 'nav', 'h1', 'h2', 'h3', 'p', 'dl', 'dt', 'dd', 'ul', 'ol', 'li'].includes(tag)), code).toEqual([]);
    }
  });

  it('links only to country pages that exist, the home, the sign-in, and official https sources', () => {
    for (const [code, html] of pages) {
      const hrefs = [...layer(html).matchAll(/href="([^"]*)"/g)].map((match) => match[1]);
      for (const href of hrefs) {
        if (href === '/' || href === '/auth') continue;
        if (href.startsWith('/countries/')) {
          expect(isCountryPageCode(href.slice('/countries/'.length)), `${code} ${href}`).toBe(true);
          continue;
        }
        expect(href, `${code} ${href}`).toMatch(/^https:\/\/[^\s"<>]+$/);
      }
      for (const external of layer(html).matchAll(/<a href="(https:[^"]*)"([^>]*)>/g)) {
        expect(external[2], `${code} ${external[1]}`).toContain('rel="noopener noreferrer"');
      }
    }
  });

  it('draws the practical guide where there is one, and only there', () => {
    const withGuide = Object.keys(COUNTRY_GUIDES);
    expect(withGuide.length).toBeGreaterThanOrEqual(40);
    for (const [code, html] of pages) {
      const has = withGuide.includes(code.toUpperCase());
      expect(layer(html).includes('<h2>Guia prático</h2>'), code).toBe(has);
    }
    const portugal = layer(pages.get('pt')!);
    expect(portugal).toContain('<h1>Portugal</h1>');
    expect(portugal).toContain('Lisboa');
    expect(portugal).toContain(COUNTRY_GUIDES.PT.costOfLiving.monthlySingle);
    expect(portugal).toContain('href="/countries/es"');
  });

  it('links each country to others of its own region, and every country is linked from some other page', () => {
    const inbound = new Map<string, number>();
    for (const code of COUNTRY_PAGE_CODES) {
      const related = relatedCountryCodes(code);
      expect(related.length, code).toBeGreaterThan(0);
      expect(related.length, code).toBeLessThanOrEqual(30);
      expect(related, code).not.toContain(code.toUpperCase());
      for (const other of related) inbound.set(other, (inbound.get(other) ?? 0) + 1);
      for (const border of countryFacts(code.toUpperCase())!.borders) inbound.set(border, (inbound.get(border) ?? 0) + 1);
    }
    const orphans = GEO_COUNTRIES.filter((country) => !inbound.has(country.code)).map((country) => country.code);
    expect(orphans).toEqual([]);
  });

  it('builds the head in all four languages with ONE canonical per country', () => {
    for (const code of ['pt', 'ao', 'br', 'us', 'ci']) {
      const heads = (['pt', 'en', 'es', 'fr'] as const).map((language) => buildCountryHeadSeo(code, language));
      expect(new Set(heads.map((head) => head.canonical)).size).toBe(1);
      expect(heads[0].canonical).toBe(`https://immitrip.com/countries/${code}`);
      expect(new Set(heads.map((head) => head.title)).size).toBe(4);
      for (const head of heads) expect(head.description.length).toBeLessThanOrEqual(160);
    }
    expect(buildCountryHeadSeo('pt', 'en').title).toBe('Portugal: guide to immigrating | HIMMIH TRIP');
    expect(countryDescription('pt', 'pt')).toBe(
      'Portugal. Capital: Lisboa. Línguas: Português. Moeda: Euro (EUR, €). Vistos, custo de vida, trabalho, saúde e fontes oficiais para quem quer imigrar.',
    );
  });

  it('refuses a head for a country that does not exist', () => {
    expect(() => buildCountryHeadSeo('zz')).toThrow();
  });

  it('fails loudly when index.html changes shape, instead of writing a page with the wrong head', () => {
    expect(() => renderCountryPage(INDEX_HTML.replace('<div id="root"></div>', '<div id="app"></div>'), 'pt')).toThrow();
    expect(() => renderCountryPage(INDEX_HTML.replace(/<link rel="canonical"[^>]*>/, ''), 'pt')).toThrow();
  });
});
