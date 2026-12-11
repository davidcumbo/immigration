import fs from 'node:fs';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PAGE_UPDATED } from '../content/legal/dates';
import { SITE_PAGES, SITE_PATHS } from '../content/legal';
import { CONTACT_ADDRESS_LIST, SITE_ORIGIN } from '../content/legal/entity';
import { wordCount } from '../content/legal/text';
import { SITE_SLUGS } from '../content/legal/types';
import { isCountryPageCode } from './countryPage';
import { resolveInitialLanguage } from './i18n/language';
import { buildHeadSeo } from './pageSeo';
import { buildStaticPage, buildStaticPages, compactCss, escapeHtml } from './staticPages';

const indexHtml = fs.readFileSync('index.html', 'utf8');
const css = fs.readFileSync('src/components/legal/legal.css', 'utf8');
const input = { indexHtml, css, year: 2026 };

function parse(html: string): Document {
  return new JSDOM(html).window.document;
}

function attr(doc: Document, selector: string, name: string): string | null {
  return doc.head.querySelector(selector)?.getAttribute(name) ?? null;
}

describe('buildStaticPages', () => {
  const pages = buildStaticPages(input);

  it('writes one file per institutional page, named so that the site serves it without the extension', () => {
    expect(pages.map((page) => page.fileName)).toEqual(['about.html', 'platform.html', 'investors.html', 'terms.html', 'privacy.html', 'cookies.html', 'accessibility.html']);
    expect(pages.map((page) => page.slug)).toEqual([...SITE_SLUGS]);
  });

  for (const slug of SITE_SLUGS) {
    describe(slug, () => {
      const html = pages.find((page) => page.slug === slug)!.html;
      const doc = parse(html);
      const page = SITE_PAGES[slug].pt;
      const seo = buildHeadSeo(page);

      it('carries its own head, not the home page’s', () => {
        expect(doc.title).toBe(page.seo.title);
        expect(attr(doc, 'meta[name="description"]', 'content')).toBe(page.seo.description);
        expect(doc.head.querySelectorAll('link[rel="canonical"]')).toHaveLength(1);
        expect(attr(doc, 'link[rel="canonical"]', 'href')).toBe(`${SITE_ORIGIN}${SITE_PATHS[slug]}`);
        expect(attr(doc, 'meta[property="og:url"]', 'content')).toBe(`${SITE_ORIGIN}${SITE_PATHS[slug]}`);
        expect(attr(doc, 'meta[property="og:title"]', 'content')).toBe(seo.shareTitle);
        expect(attr(doc, 'meta[property="og:description"]', 'content')).toBe(page.seo.description);
        expect(attr(doc, 'meta[property="og:image"]', 'content')).toBe(`${SITE_ORIGIN}/og/himmih.png`);
        expect(attr(doc, 'meta[property="og:image:width"]', 'content')).toBe('1200');
        expect(attr(doc, 'meta[property="og:image:height"]', 'content')).toBe('630');
        expect(attr(doc, 'meta[property="og:locale"]', 'content')).toBe('pt_PT');
        expect(attr(doc, 'meta[name="twitter:title"]', 'content')).toBe(seo.shareTitle);
        expect(attr(doc, 'meta[name="twitter:image"]', 'content')).toBe(`${SITE_ORIGIN}/og/himmih.png`);
        expect(attr(doc, 'meta[name="robots"]', 'content')).toMatch(/^index, follow/);
        expect(doc.documentElement.getAttribute('lang')).toBe('pt');
        expect(doc.documentElement.hasAttribute('data-seo-page')).toBe(true);
        expect(html).not.toContain(`<link rel="canonical" href="${SITE_ORIGIN}/" />`);
      });

      it('has one block of structured data of its own, valid JSON, beside the two of the site', () => {
        const blocks = [...doc.head.querySelectorAll('script[type="application/ld+json"]')];
        expect(blocks).toHaveLength(3);
        const own = doc.head.querySelectorAll('script[data-jsonld="page"]');
        expect(own).toHaveLength(1);
        expect(JSON.parse(own[0].textContent ?? '')).toEqual(JSON.parse(JSON.stringify(seo.jsonLd)));
      });

      it('has the whole article in the body, before the empty #root, with one H1', () => {
        const layer = doc.getElementById('seo-static');
        const root = doc.getElementById('root');
        expect(layer).not.toBeNull();
        expect(root?.innerHTML).toBe('');
        expect(layer!.compareDocumentPosition(root!) & 4 /* DOCUMENT_POSITION_FOLLOWING */).toBeTruthy();
        expect(doc.querySelectorAll('h1')).toHaveLength(1);
        expect(doc.getElementById('marketing-lcp-shell')).toBeNull();
        expect(layer!.querySelector('h1')?.textContent).toBe(page.title);
        expect(layer!.querySelectorAll('section')).toHaveLength(page.sections.length);
        // The article is the layer's main landmark, under a bar with the brand and the sign-in link.
        expect(layer!.querySelectorAll('main')).toHaveLength(1);
        expect(layer!.querySelector('main article')).not.toBeNull();
        expect(layer!.querySelector('header.seo-topbar a[href="/"]')?.textContent).toBe('HIMMIH TRIP');
        expect(layer!.querySelector('header.seo-topbar a[href="/auth"]')).not.toBeNull();
        // What a crawler reads is the page's text, not a shell.
        const words = (layer!.querySelector('article')?.textContent ?? '').split(/\s+/).filter(Boolean).length;
        expect(words).toBeGreaterThanOrEqual(Math.round(wordCount(page) * 0.95));
      });

      it('adds no script the CSP would refuse: its own data block and /seo-static.js, nothing inline', () => {
        const keys = (document: Document): string[] => [...document.querySelectorAll('script')].map((node) => node.getAttribute('src') ?? `inline:${node.getAttribute('type') ?? ''}`);
        expect(keys(doc).sort()).toEqual([...keys(parse(indexHtml)), 'inline:application/ld+json', '/seo-static.js'].sort());
        expect([...doc.querySelectorAll('script')].filter((node) => !node.getAttribute('src') && node.getAttribute('type') !== 'application/ld+json')).toEqual([]);
        expect(html).not.toMatch(/\son\w+=/i);
        expect(html).not.toMatch(/javascript:/i);
      });

      it('has only links that work on a site served as static files', () => {
        const layer = doc.getElementById('seo-static')!;
        const ids = new Set([...doc.querySelectorAll('[id]')].map((node) => node.id));
        const known = new Set<string>(['/', '/auth', '/settings', ...Object.values(SITE_PATHS)]);
        for (const anchor of layer.querySelectorAll<HTMLAnchorElement>('a[href]')) {
          const href = anchor.getAttribute('href')!;
          if (href.startsWith('#')) expect(ids.has(href.slice(1)), href).toBe(true);
          else if (href.startsWith('mailto:')) expect(CONTACT_ADDRESS_LIST).toContain(href.slice(7));
          // A figure's published source: the one way out of the site, https, opened apart.
          else if (anchor.closest('.lp-sources')) expect(href.startsWith('https://') && anchor.rel === 'noopener noreferrer nofollow', href).toBe(true);
          else expect(known.has(href.split('#')[0]), href).toBe(true);
        }
      });

      it('inlines the stylesheet of the article and the rules of its layer', () => {
        const style = doc.getElementById('seo-static-css')?.textContent ?? '';
        expect(style).toContain('.lp-title');
        expect(style).toContain('#seo-static{position:fixed');
        expect(style).toContain('html[data-seo-hide] #seo-static{display:none}');
        expect(style).not.toContain('/*');
      });
    });
  }

  it('keeps everything else of index.html: the app entry, the preloads, the boot splash', () => {
    const built = parse(pages[0].html);
    const source = parse(indexHtml);
    expect(built.querySelector('script[type="module"]')?.getAttribute('src')).toBe(source.querySelector('script[type="module"]')?.getAttribute('src'));
    expect(built.getElementById('boot-splash')).not.toBeNull();
    expect(built.querySelector('link[rel="manifest"]')?.getAttribute('href')).toBe('/manifest.webmanifest');
  });
});

describe('buildStaticPage: it never writes a page with the wrong head', () => {
  it('fails when index.html no longer has a tag it replaces', () => {
    expect(() => buildStaticPage('about', { ...input, indexHtml: indexHtml.replace(/<link rel="canonical"[^>]*>/, '') })).toThrow(/exactly one <link rel="canonical">/);
    expect(() => buildStaticPage('about', { ...input, indexHtml: indexHtml.replace('<div id="root"></div>', '') })).toThrow(/exactly one <div id="root">/);
    expect(() => buildStaticPage('about', { ...input, indexHtml: indexHtml.replace('property="og:title"', 'property="og:titles"') })).toThrow(/og:title/);
  });

  it('fails on a page it has already been run on, rather than stack a second head', () => {
    const once = buildStaticPage('terms', input);
    expect(() => buildStaticPage('terms', { ...input, indexHtml: once })).toThrow(/expected exactly one/);
  });

  it('escapes what it writes into attributes', () => {
    expect(escapeHtml(`a "b" <c> & 'd'`)).toBe('a &quot;b&quot; &lt;c&gt; &amp; &#39;d&#39;');
  });

  it('compacts the stylesheet without changing what it says', () => {
    expect(compactCss('/* c */ .a {\n  color: red;\n}\n\n.b > .c { margin: 0 }')).toBe('.a { color: red; } .b > .c { margin: 0 }');
  });
});

describe('public/seo-static.js', () => {
  const script = fs.readFileSync('public/seo-static.js', 'utf8');

  /** Runs the script as the browser would, for a visitor with these settings; true when it hides the article. */
  function hides({ stored, languages, language, storageThrows = false, pageLang = 'pt' }: { stored?: string | null; languages?: string[]; language?: string; storageThrows?: boolean; pageLang?: string }): boolean {
    const attributes = new Map<string, string>([['lang', pageLang]]);
    const root = {
      getAttribute: (name: string) => attributes.get(name) ?? null,
      setAttribute: (name: string, value: string) => { attributes.set(name, value); },
    };
    const localStorage = { getItem: () => { if (storageThrows) throw new Error('blocked'); return stored ?? null; } };
    const navigator = { languages, language };
    vm.runInNewContext(script, { document: { documentElement: root }, localStorage, navigator });
    return attributes.has('data-seo-hide');
  }

  /** The app's own choice for the same visitor, from src/lib/i18n/language.ts. */
  function appLanguage({ stored, languages, language, storageThrows = false }: { stored?: string | null; languages?: string[]; language?: string; storageThrows?: boolean }): string {
    vi.stubGlobal('localStorage', { getItem: () => { if (storageThrows) throw new Error('blocked'); return stored ?? null; } });
    vi.stubGlobal('navigator', { languages, language });
    return resolveInitialLanguage();
  }

  afterEach(() => vi.unstubAllGlobals());

  const visitors = [
    { stored: 'pt' },
    { stored: 'en' },
    { stored: 'fr', languages: ['pt-PT'] },
    { stored: 'xx', languages: ['pt-BR', 'en'] },
    { stored: null, languages: ['pt-BR', 'en'] },
    { stored: null, languages: ['en-US', 'pt'] },
    { stored: null, languages: ['de-DE', 'fr-CA', 'pt'] },
    { stored: null, languages: ['de'] },
    { stored: null, languages: ['es-MX'] },
    { stored: null, languages: [], language: 'pt-AO' },
    { stored: null, languages: undefined, language: 'fr' },
    { stored: null, languages: ['', 'es'] },
    { stored: undefined, languages: ['PT'] },
    { storageThrows: true, languages: ['es'] },
    { storageThrows: true, languages: ['pt'] },
  ];

  it('hides the Portuguese article from exactly the visitors the app will not show Portuguese to', () => {
    for (const visitor of visitors) {
      expect(hides(visitor), JSON.stringify(visitor)).toBe(appLanguage(visitor) !== 'pt');
    }
  });

  it('stays silent on a page whose own language is the visitor’s', () => {
    expect(hides({ stored: 'en', pageLang: 'en' })).toBe(false);
    expect(hides({ stored: 'pt', pageLang: 'en' })).toBe(true);
  });
});

describe('sitemap.xml', () => {
  it('dates each institutional page by the day its text last changed, and the home page by nothing', async () => {
    // functions/ is typed against the Cloudflare runtime, not this project's config, so it is loaded
    // by a path the compiler does not follow.
    const modulePath = '../../functions/sitemap.xml.ts';
    const { onRequest } = (await import(/* @vite-ignore */ modulePath)) as { onRequest: (context: { request: Request; env: unknown }) => Promise<Response> };
    const env = { API: { fetch: async () => new Response('{}', { status: 200 }) } };
    const response = await onRequest({ request: new Request('https://immitrip.com/sitemap.xml'), env });
    const xml = await response.text();
    const entry = (path: string): string => xml.split('<url>').find((chunk) => chunk.includes(`<loc>${SITE_ORIGIN}${path}</loc>`)) ?? '';

    expect(entry('/')).not.toContain('<lastmod>');
    for (const slug of SITE_SLUGS) {
      expect(entry(SITE_PATHS[slug]), slug).toContain(`<lastmod>${PAGE_UPDATED[slug]}</lastmod>`);
    }
  });

  // The owner, 2026-10-30: "indexe todos países". The country pages are built from static data, so the
  // sitemap lists them whether or not the Worker answers — unlike the database listings beside them.
  it('lists the 244 country pages, once each, even when the Worker is down', async () => {
    const modulePath = '../../functions/sitemap.xml.ts';
    const { onRequest } = (await import(/* @vite-ignore */ modulePath)) as { onRequest: (context: { request: Request; env: unknown }) => Promise<Response> };
    const down = { API: { fetch: async () => { throw new Error('worker down'); } } };
    const xml = await (await onRequest({ request: new Request('https://immitrip.com/sitemap.xml'), env: down })).text();
    const countries = [...xml.matchAll(/<loc>https:\/\/immitrip\.com\/countries\/([a-z]{2})<\/loc>/g)].map((match) => match[1]);
    expect(countries).toHaveLength(244);
    expect(new Set(countries).size).toBe(244);
    // Every listed address is one the page answers 200 for, and nothing else is under /countries/.
    for (const code of countries) expect(isCountryPageCode(code), code).toBe(true);
    expect(xml.match(/<loc>https:\/\/immitrip\.com\/countries[^<]*<\/loc>/g)).toHaveLength(244);
    expect(xml).not.toMatch(/\/countries\/?<\/loc>/);
  });
});
