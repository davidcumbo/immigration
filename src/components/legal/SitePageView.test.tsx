import type { ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { JSDOM } from 'jsdom';
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { PageHeader } from '../ui/PageHeader';
import { CONTACT_ADDRESS_LIST } from '../../content/legal/entity';
import { SITE_PAGES, SITE_PATHS } from '../../content/legal';
import { LANGS, SITE_SLUGS } from '../../content/legal/types';
import { Inline, SitePageView } from './SitePageView';

function render(node: ReactElement): Document {
  return new JSDOM(`<!doctype html><body>${renderToStaticMarkup(<MemoryRouter>{node}</MemoryRouter>)}</body>`).window.document;
}

function renderPage(slug: (typeof SITE_SLUGS)[number], lang: (typeof LANGS)[number], props: { interactive?: boolean; showSignUp?: boolean } = {}): Document {
  return render(<SitePageView page={SITE_PAGES[slug][lang]} year={2026} {...props} />);
}

describe('SitePageView: the document outline', () => {
  for (const slug of SITE_SLUGS) {
    for (const lang of LANGS) {
      it(`${slug}/${lang}: one H1, headings that never skip a level, every section reachable from the contents`, () => {
        const doc = renderPage(slug, lang);
        expect(doc.querySelectorAll('h1')).toHaveLength(1);
        expect(doc.querySelector('h1')?.textContent).toBe(SITE_PAGES[slug][lang].title);

        let previous = 0;
        for (const heading of doc.querySelectorAll('h1, h2, h3')) {
          const level = Number(heading.tagName[1]);
          expect(level, `${heading.tagName} "${heading.textContent}"`).toBeLessThanOrEqual(previous + 1);
          previous = level;
        }

        const ids = new Set([...doc.querySelectorAll('[id]')].map((node) => node.id));
        expect(ids.size).toBe(doc.querySelectorAll('[id]').length);
        for (const section of SITE_PAGES[slug][lang].sections) {
          expect(doc.getElementById(section.id)?.tagName).toBe('SECTION');
          expect(doc.getElementById(`${section.id}-heading`)?.tagName).toBe('H2');
        }
        for (const link of doc.querySelectorAll<HTMLAnchorElement>('a[href^="#"]')) {
          expect(ids.has(link.getAttribute('href')!.slice(1)), link.outerHTML).toBe(true);
        }
      });
    }
  }

  it('marks the language of the article and the date it was last changed', () => {
    // The accessibility page, not Privacy, Terms or Cookies: their dates move with their own text (PRIVACY_UPDATED moved
    // on 2026-11-05 with the account-deletion sentence and moves again with the HandyPay text); this test pins the
    // format and the language mark, so it uses a page whose date does not move with them.
    const doc = renderPage('accessibility', 'fr');
    expect(doc.querySelector('article')?.getAttribute('lang')).toBe('fr');
    expect(doc.querySelector('time')?.getAttribute('datetime')).toBe('2026-11-06');
    expect(doc.querySelector('time')?.textContent).toBe('6 novembre 2026');
    expect(doc.querySelector('.lp-meta')?.textContent).toMatch(/min de lecture/);
  });
});

describe('SitePageView: layouts', () => {
  it('gives a legal document a table of contents numbered like its sections, and no sign-up buttons', () => {
    const doc = renderPage('terms', 'pt', { showSignUp: true });
    expect(doc.querySelector('article')?.className).toContain('lp--legal');
    const entries = [...doc.querySelectorAll('.lp-toc li a')];
    expect(entries.map((entry) => entry.getAttribute('href'))).toEqual(SITE_PAGES.terms.pt.sections.map((section) => `#${section.id}`));
    expect(doc.querySelector('.lp-cta')).toBeNull();
    expect(doc.querySelector('.lp-summary h2')?.textContent).toBe('Em resumo');
  });

  it('in guide reading mode hides the sidebar TOC and numbers sections like formação', () => {
    const doc = render(
      <SitePageView page={SITE_PAGES.terms.pt} year={2026} interactive guideReading />,
    );
    expect(doc.querySelector('article')?.className).toContain('lp--guide');
    expect(doc.querySelector('.lp-toc')).toBeNull();
    expect(doc.querySelector('.guide-section__index')?.textContent).toMatch(/Secção\s+01/);
    expect(doc.querySelectorAll('.lp-actions button')).toHaveLength(2);
  });

  it('gives About no table of contents and, to visitors who are signed out, the sign-up buttons', () => {
    const signedOut = renderPage('about', 'en', { showSignUp: true });
    expect(signedOut.querySelector('.lp-toc')).toBeNull();
    expect([...signedOut.querySelectorAll('.lp-cta a')].map((a) => a.getAttribute('href'))).toEqual(['/auth', '/auth']);
    expect(renderPage('about', 'en', { showSignUp: false }).querySelector('.lp-cta')).toBeNull();
  });

  it('draws the print and copy-link buttons on legal documents only, and only in the browser — never in the static HTML', () => {
    expect(renderPage('terms', 'pt').querySelector('.lp-actions')).toBeNull();
    expect(renderPage('terms', 'pt', { interactive: true }).querySelectorAll('.lp-actions button')).toHaveLength(2);
    expect(renderPage('about', 'pt', { interactive: true }).querySelector('.lp-actions')).toBeNull();
  });

  it('tells the stylesheet how many cards a row of them holds', () => {
    expect(renderPage('about', 'pt').querySelector('.lp-cards[data-count="6"]')).not.toBeNull();
    expect(renderPage('about', 'pt').querySelector('.lp-cards[data-count="4"]')).not.toBeNull();
  });

  it('links to the other institutional pages in the footer, never to itself', () => {
    const doc = renderPage('cookies', 'es');
    expect([...doc.querySelectorAll('.lp-related a')].map((a) => a.getAttribute('href'))).toEqual(['/about', '/platform', '/investors', '/terms', '/privacy', '/accessibility']);
    expect(doc.querySelector('.lp-copy')?.textContent).toBe('© 2026 HIMMIH TRIP. Todos los derechos reservados.');
  });
});

describe('SitePageView: blocks', () => {
  it('draws a table with a caption, scoped headers and a row header, in a region a keyboard can scroll', () => {
    const doc = renderPage('privacy', 'en');
    const wrap = doc.querySelector('.lp-table-wrap');
    expect(wrap?.getAttribute('role')).toBe('region');
    expect(wrap?.getAttribute('tabindex')).toBe('0');
    expect(wrap?.getAttribute('aria-label')).toBe(doc.querySelector('.lp-table caption')?.textContent);
    expect([...doc.querySelectorAll('.lp-table thead th')].every((th) => th.getAttribute('scope') === 'col')).toBe(true);
    const firstRow = doc.querySelector('.lp-table tbody tr');
    expect(firstRow?.firstElementChild?.tagName).toBe('TH');
    expect(firstRow?.firstElementChild?.getAttribute('scope')).toBe('row');
  });

  it('labels every cell with its column, for the phone layout that stacks a row as a card', () => {
    const doc = renderPage('privacy', 'en');
    const heads = [...doc.querySelectorAll('.lp-table')[0].querySelectorAll('thead th')].map((th) => th.textContent);
    const firstRow = [...doc.querySelectorAll('.lp-table')[0].querySelectorAll('tbody tr')[0].children];
    expect(firstRow.slice(1).map((cell) => cell.getAttribute('data-label'))).toEqual(heads.slice(1));
    // The stacking turns table parts into blocks, so the roles keep them tables for assistive technology.
    expect(doc.querySelector('.lp-table')?.getAttribute('role')).toBe('table');
    expect(doc.querySelector('.lp-table tbody tr')?.getAttribute('role')).toBe('row');
  });

  it('draws a warning in red-bordered form with a role, and an info note without', () => {
    const terms = renderPage('terms', 'pt');
    expect(terms.querySelector('.lp-note--warning')?.getAttribute('role')).toBe('note');
    expect(terms.querySelector('.lp-note--info')).not.toBeNull();
  });

  it('draws the founder with a sized, described, lazy image', () => {
    const image = renderPage('about', 'pt').querySelector('.lp-person img');
    expect(image?.getAttribute('src')).toBe('/people/david-cumbo.jpg');
    expect(image?.getAttribute('alt')).toMatch(/David Cumbo/);
    expect(image?.getAttribute('width')).toBe('472');
    expect(image?.getAttribute('height')).toBe('591');
    expect(image?.getAttribute('loading')).toBe('lazy');
  });

  it('draws a contact card whose address is one of the site mailboxes', () => {
    for (const slug of SITE_SLUGS) {
      const doc = renderPage(slug, 'pt');
      const mails = [...doc.querySelectorAll<HTMLAnchorElement>('a[href^="mailto:"]')].map((a) => a.getAttribute('href')!.slice('mailto:'.length));
      expect(mails.length, slug).toBeGreaterThan(0);
      for (const mail of mails) expect(CONTACT_ADDRESS_LIST, slug).toContain(mail);
    }
  });
});

describe('SitePageView: links', () => {
  it('only links inside the site and to the site mailboxes', () => {
    const known = new Set<string>(['/', '/auth', '/settings', ...Object.values(SITE_PATHS)]);
    for (const slug of SITE_SLUGS) {
      for (const lang of LANGS) {
        for (const anchor of renderPage(slug, lang, { showSignUp: true, interactive: true }).querySelectorAll<HTMLAnchorElement>('a[href]')) {
          const href = anchor.getAttribute('href')!;
          if (href.startsWith('#')) continue;
          if (href.startsWith('mailto:')) {
            expect(CONTACT_ADDRESS_LIST).toContain(href.slice('mailto:'.length));
            continue;
          }
          // The one way out of the site: a figure's published source, https, in a new tab, passing nothing on.
          if (anchor.closest('.lp-sources')) {
            expect(href, `${slug}/${lang}`).toMatch(/^https:\/\//);
            expect(anchor.getAttribute('target'), href).toBe('_blank');
            expect(anchor.getAttribute('rel'), href).toBe('noopener noreferrer nofollow');
            continue;
          }
          expect(known.has(href.split('#')[0]), `${slug}/${lang}: ${href}`).toBe(true);
          expect(anchor.getAttribute('target'), href).toBeNull();
        }
      }
    }
  });

  it('keeps a string that tries to inject markup or a script link as inert text', () => {
    const doc = render(<Inline source={'<img src=x onerror=alert(1)> [go](javascript:alert(1)) **bold**'} />);
    expect(doc.querySelector('img')).toBeNull();
    expect(doc.querySelector('a')).toBeNull();
    expect(doc.body.textContent).toContain('<img src=x onerror=alert(1)>');
    expect(doc.querySelector('strong')?.textContent).toBe('bold');
  });
});

describe('legal.css', () => {
  const css = fs.readFileSync('src/components/legal/legal.css', 'utf8');

  it('stacks a table by the width of its column, not of the window', () => {
    expect(css).toMatch(/\.lp-body\s*\{\s*container:\s*lp-body\s*\/\s*inline-size;/);
    const stacked = css.slice(css.indexOf('@container lp-body (max-width: 40rem)'));
    expect(stacked).toContain('.lp-table td::before');
    // A window-width query here would leave a 4-column table clipped beside the app's rail.
    for (const query of css.matchAll(/@media[^{]*\{((?:[^{}]|\{[^{}]*\})*)\}/g)) {
      expect(query[1], query[0].slice(0, 60)).not.toContain('.lp-table');
    }
  });

  it('draws headings and buttons with the weight of #root, which index.css sizes with an id selector', () => {
    for (const selector of ['.lp-title', '.lp-h2', '.lp-card-title', '.lp-faq-q', '.lp-btn']) {
      expect(css, selector).toContain(`:is(#root, body) .lp ${selector} {`);
    }
  });
});

describe('SitePageView: the seller the admin saved', () => {
  it('shows the company as plain text and replaces only the governing-law sentence', () => {
    const document = render(<SitePageView
      page={SITE_PAGES.terms.pt}
      year={2026}
      seller={{ operator: 'O serviço é operado por Empresa Por Preencher.', law: 'Estes Termos regem-se pela lei de Por Preencher.' }}
    />);
    const text = document.body.textContent ?? '';
    expect(text).toContain('O serviço é operado por Empresa Por Preencher.');
    expect(text).toContain('Estes Termos regem-se pela lei de Por Preencher.');
    expect(text).not.toContain('regem-se pela lei aplicável ao contrato');
  });

  it('keeps the generic clause when no seller was saved', () => {
    const text = render(<SitePageView page={SITE_PAGES.terms.pt} year={2026} />).body.textContent ?? '';
    expect(text).toContain('regem-se pela lei aplicável ao contrato');
    expect(text).not.toContain('é operado por');
  });
});

describe('PageHeader titleAs', () => {
  it('draws the bar title as an H1 by default and as a paragraph when the page carries its own H1', () => {
    const asHeading = render(<PageHeader title="Terms" onBack={() => undefined} />);
    expect(asHeading.querySelector('.ui-bar h1')?.textContent).toBe('Terms');

    const asParagraph = render(<PageHeader title="Terms" titleAs="p" onBack={() => undefined} />);
    expect(asParagraph.querySelector('.ui-bar h1')).toBeNull();
    expect(asParagraph.querySelector('.ui-bar p.ui-bar-title')?.textContent).toBe('Terms');
  });
});
