// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SearchResult } from '../lib/searchClient';

const search = vi.hoisted(() => ({ runSearch: vi.fn() }));
const words = vi.hoisted(() => ({
  all: 'Todos', jobs: 'Vagas', accommodations: 'Alojamento', events: 'Eventos',
  filters: 'Filtros', category: 'Categoria', sortBy: 'Ordenar Por', relevance: 'Relevância', new: 'Novo',
} as Record<string, string>));

vi.mock('../lib/AuthContext', () => ({ useAuth: () => ({ session: { user: { id: 'u1' } } }) }));
vi.mock('../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => words[key] ?? key, language: 'pt' }) }));
vi.mock('../lib/searchClient', () => ({
  SEARCH_MIN_QUERY_LENGTH: 2,
  runSearch: search.runSearch,
  useSearchSuggestions: () => ({ suggestions: [], loading: false }),
}));
vi.mock('../lib/searchAds', () => ({ useSearchAd: () => null }));
vi.mock('../lib/recommendations/signals', () => ({ recordRecEvent: vi.fn(), recordSearch: vi.fn() }));
vi.mock('../lib/shortsClient', () => ({ fetchPlaybackTokens: vi.fn(async () => ({})), isPlaybackTokenUsable: () => false, shortMediaUrl: () => null }));
vi.mock('../hooks/useAccompanyRelationship', () => ({ useAccompanyStatusBatch: () => false }));
vi.mock('../components/shorts/ShortsBrowseGrid', () => ({ ShortsBrowseGrid: () => <div data-testid="explore-grid" /> }));
vi.mock('../components/ads/CompactAdCard', () => ({ CompactAdCard: () => null }));
vi.mock('../components/Avatar', () => ({ Avatar: () => <span /> }));
vi.mock('../components/AccompanyButton', () => ({ AccompanyButton: () => <span /> }));
// Filter tests do not exercise discovery / related rails (they need QueryClient).
vi.mock('../components/SearchDiscoveryRails', () => ({ SearchDiscoveryRails: () => null }));
vi.mock('../components/SearchRelatedThemes', () => ({ SearchRelatedThemes: () => null }));

import { SearchPage } from './SearchPage';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

let host: HTMLDivElement;
let root: ReturnType<typeof createRoot>;

const result = (id: string, type: SearchResult['type'], title: string, createdAt?: string): SearchResult => (
  { id, type, title, link: `/${type}/${id}`, relevanceScore: 0.5, createdAt }
);
const OLD_JOB = result('j1', 'job', 'Cozinheiro no Porto', '2026-01-01T00:00:00Z');
const NEW_JOB = result('j2', 'job', 'Motorista no Porto', '2026-10-01T00:00:00Z');
const STAY = result('a1', 'accommodation', 'Quarto no Porto');
const EVENT = result('e1', 'event', 'Encontro no Porto');

beforeEach(() => {
  search.runSearch.mockReset();
  search.runSearch.mockImplementation(async ({ types }: { types?: string[] }) => ({
    results: types?.includes('job') ? [OLD_JOB, NEW_JOB] : [OLD_JOB, NEW_JOB, STAY, EVENT],
    groups: [], intent: 'general', primaryTypes: [], nextCursor: null, degraded: false,
  }));
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => { act(() => root.unmount()); host.remove(); });

async function flush() {
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
}

async function renderAt(path: string) {
  act(() => root.render(<MemoryRouter initialEntries={[path]}><SearchPage /></MemoryRouter>));
  await flush();
}

const funnel = () => host.querySelector<HTMLButtonElement>('header.search-bar #page-header-filter-actions button[aria-label="Filtros"]');
const sheet = () => document.querySelector<HTMLElement>('[role="dialog"]');
const chip = (label: string) => Array.from(sheet()!.querySelectorAll<HTMLButtonElement>('[role="group"] button')).find((button) => button.textContent === label)!;
// A result is a list row (listRows.css): its title is the row's `ui-list-title`, not a heading.
const titles = () => Array.from(host.querySelectorAll('.ui-list-title')).map((title) => title.textContent);

/**
 * The owner, 2026-10-30: "os filtros na página pesquisa devem estar no canto superior dentro do botão de
 * filtro e abrir em modal como os outros". The types and the order are the funnel's, in the bar's corner,
 * in the sheet every page's filters open in (FilterDialog) — not a row of chips under the bar.
 */
describe('the search page filters', () => {
  it('are one funnel in the bar\'s corner, and no row under the bar', async () => {
    await renderAt('/search?q=porto');
    expect(funnel()).not.toBeNull();
    expect(host.querySelector('select')).toBeNull();
    expect(Array.from(host.querySelectorAll('button')).map((button) => button.textContent)).not.toContain('Vagas');
  });

  it('open in the shared sheet, with the types the search found and the order', async () => {
    await renderAt('/search?q=porto');
    act(() => funnel()!.click());
    expect(sheet()!.classList.contains('ui-liquid-dialog--sheet')).toBe(true);
    expect(sheet()!.querySelector('h2')!.textContent).toBe('Filtros');
    expect(Array.from(sheet()!.querySelectorAll('[role="group"] button')).map((button) => button.textContent))
      .toEqual(['Todos', 'Vagas', 'Alojamento', 'Eventos']);
    expect(sheet()!.querySelector('[aria-pressed="true"]')!.textContent).toBe('Todos');
    expect(Array.from(sheet()!.querySelectorAll('select option')).map((option) => (option as HTMLOptionElement).value))
      .toEqual(['relevance', 'new']);
  });

  it('narrow the search to the type picked in the sheet', async () => {
    await renderAt('/search?q=porto');
    act(() => funnel()!.click());
    act(() => chip('Vagas').click());
    await flush();
    expect(search.runSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({ q: 'porto', types: ['job', 'organization'] }),
    );
    expect(chip('Vagas').getAttribute('aria-pressed')).toBe('true');
    expect(chip('Todos').getAttribute('aria-pressed')).toBe('false');
  });

  it('reorder what came when "Novo" is picked, without asking the server again', async () => {
    await renderAt('/search?q=porto');
    act(() => funnel()!.click());
    act(() => chip('Vagas').click());
    await flush();
    expect(titles()).toEqual(['Cozinheiro no Porto', 'Motorista no Porto']);
    const asked = search.runSearch.mock.calls.length;

    const order = sheet()!.querySelector('select')!;
    const setValue = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!;
    act(() => { setValue.call(order, 'new'); order.dispatchEvent(new Event('change', { bubbles: true })); });
    expect(titles()).toEqual(['Motorista no Porto', 'Cozinheiro no Porto']);
    expect(search.runSearch).toHaveBeenCalledTimes(asked);
  });

  it('close with the sheet\'s own control', async () => {
    await renderAt('/search?q=porto');
    act(() => funnel()!.click());
    expect(sheet()).not.toBeNull();
    act(() => sheet()!.querySelector<HTMLButtonElement>('button[aria-label="Fechar"]')!.click());
    for (let attempt = 0; attempt < 50 && sheet(); attempt++) await flush();
    expect(sheet()).toBeNull();
  });

  it('are not offered before a search: the Explore grid has nothing to narrow', async () => {
    await renderAt('/search');
    expect(host.querySelector('#page-header-filter-actions')).toBeNull();
    expect(funnel()).toBeNull();
    expect(host.querySelector('[data-testid="explore-grid"]')).not.toBeNull();
  });
});
