// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));
// The shared search bar reads the session for its avatar; here only its field matters.
vi.mock('../components/ui/PageFilters', () => ({
  filterSelectClassName: '',
  PageFilterBar: ({ searchValue, onSearchChange, children }: { searchValue: string; onSearchChange: (value: string) => void; children: React.ReactNode }) => (
    <div><input aria-label="search" value={searchValue} onChange={(event) => onSearchChange(event.target.value)} />{children}</div>
  ),
}));

import { CountriesPage } from './CountriesPage';
import { CountryDetailPage } from './CountryDetailPage';
import { readSource } from '../test/readSource';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;
beforeEach(() => { host = document.createElement('div'); document.body.appendChild(host); root = createRoot(host); });
afterEach(() => { act(() => root.unmount()); host.remove(); });

function render(path: string) {
  act(() => root.render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/countries" element={<CountriesPage />} />
        <Route path="/countries/:id" element={<CountryDetailPage />} />
      </Routes>
    </MemoryRouter>,
  ));
}

describe('Destinos: the list', () => {
  it('lists the 244 ISO countries under their continents, with no invented figure', () => {
    render('/countries');
    const rows = Array.from(host.querySelectorAll('a.ui-list-row'));
    expect(rows).toHaveLength(244);
    expect(host.textContent).toContain('244 países · 5 continentes');
    const portugal = rows.find((row) => row.getAttribute('href') === '/countries/pt')!;
    expect(portugal.textContent).toContain('Portugal');
    expect(portugal.textContent).toContain('Lisboa · Europa do Sul');
    expect(portugal.querySelector('.ui-list-badge')?.textContent).toBe('Guia');
    expect(host.textContent).not.toMatch(/85%|successRate|hubStatistics/);
  });

  it('finds a country by its name in any language or by its capital', () => {
    render('/countries');
    const input = host.querySelector('input[aria-label="search"]') as HTMLInputElement;
    const type = (value: string) => act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    type('luanda');
    expect(Array.from(host.querySelectorAll('a.ui-list-row')).map((row) => row.getAttribute('href'))).toEqual(['/countries/ao']);
    type('Germany');
    expect(Array.from(host.querySelectorAll('a.ui-list-row')).map((row) => row.getAttribute('href'))).toEqual(['/countries/de']);
  });
});

describe('Destinos: a country\'s page', () => {
  it('shows the facts, the agreements, the guide, the recommendations and the official sources', () => {
    render('/countries/pt');
    const text = host.textContent ?? '';
    for (const expected of ['Dados essenciais', 'Lisboa', '+351', 'Espanha', 'Espaço Schengen', 'CPLP', 'Guia prático', 'Recomendações para quem emigra', 'Fontes oficiais', 'vistos.mne.gov.pt']) {
      expect(text, expected).toContain(expected);
    }
    expect(host.querySelectorAll('ol.ui-card > li').length).toBeGreaterThanOrEqual(8);
    const external = host.querySelector('a[href^="https://vistos.mne.gov.pt"]')!;
    expect(external.getAttribute('rel')).toBe('noopener noreferrer');
    expect(host.querySelector('a[href="/countries/es"]')?.textContent).toBe('Espanha');
    expect(host.querySelector('a[href="/jobs?location=Portugal"]')).not.toBeNull();
  });

  it('is a page of its own, organized: the country\'s header, an index of its sections, then the sections', () => {
    render('/countries/pt');
    expect(host.querySelector('.country-hero .country-hero-name')?.textContent).toBe('Portugal');
    expect(Array.from(host.querySelectorAll('.country-quick dt')).map((term) => term.textContent)).toEqual(['Capital', 'Línguas oficiais', 'Moeda', 'Indicativo telefónico']);
    const index = Array.from(host.querySelectorAll('nav.country-index a'));
    expect(index.map((link) => link.textContent)).toEqual(['Essenciais', 'Acordos', 'Guia prático', 'Recomendações', 'Fontes oficiais', 'Na HIMMIH']);
    for (const link of index) expect(host.querySelector(link.getAttribute('href')!), link.getAttribute('href')!).not.toBeNull();
    expect(host.querySelector('.country-main #country-recommendations')).not.toBeNull();
    expect(host.querySelector('.country-aside #country-essentials')).not.toBeNull();
  });

  it('each recommendation is expandable: its title shows, its advice opens on a tap', () => {
    render('/countries/pt');
    const items = Array.from(host.querySelectorAll('#country-recommendations ol > li > details')) as HTMLDetailsElement[];
    expect(items.length).toBeGreaterThanOrEqual(8);
    expect(items.every((item) => !item.open)).toBe(true);
    const first = items[0];
    expect(first.querySelector('summary')?.textContent).toContain('1');
    expect(first.querySelector('summary')?.textContent).toContain('Saiba se precisa de visto');
    expect(first.querySelector('summary')?.textContent).not.toContain('Se é cidadão da UE');
    expect(first.querySelector('.country-step-body')?.textContent).toContain('Se é cidadão da UE');
    act(() => { (first.querySelector('summary') as HTMLElement).click(); });
    expect(first.open).toBe(true);
  });

  it('the list and the country page are two routes, two pages', () => {
    const app = readSource('src/App.tsx');
    expect(app).toContain('<Route path="/countries" element={<CountriesPage />} />');
    expect(app).toContain('<Route path="/countries/:id" element={<CountryDetailPage />} />');
    expect(readSource('src/pages/CountriesPage.tsx')).not.toContain('countryGuides');
  });

  it('a country without a written guide still gets facts and recommendations', () => {
    render('/countries/AO');
    const text = host.textContent ?? '';
    expect(text).toContain('Luanda');
    expect(text).toContain('SADC');
    expect(text).not.toContain('Guia prático');
    expect(Array.from(host.querySelectorAll('nav.country-index a')).map((link) => link.textContent)).not.toContain('Guia prático');
    expect(host.querySelectorAll('ol.ui-card > li').length).toBeGreaterThanOrEqual(8);
  });

  it('a code outside the ISO list says so', () => {
    render('/countries/zz');
    expect(host.textContent).toContain('Este país não existe na lista ISO da plataforma.');
  });
});
