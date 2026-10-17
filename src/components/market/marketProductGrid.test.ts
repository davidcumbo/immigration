// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MarketItem } from '../../lib/marketDirectory';
import type { MarketSaving } from './marketControls';

vi.mock('../../lib/LanguageContext', () => ({ useLanguage: () => ({ t: (key: string) => key, language: 'pt' }) }));

import { MarketProductGrid, MarketProductGridSkeleton } from './MarketProductCard';

const item = (id: string, overrides: Partial<MarketItem> = {}): MarketItem => ({
  id, name: `Produto ${id}`, price: 72.63, category: 'Produtos', displayCategory: 'telemoveis_tecnologia', currency: 'USD',
  description: '', image: `/media/market-listings/${id}.webp`, organization: null, isMine: false, rating: null, salesCount: 0,
  isDigital: false, condition: 'new', brand: null, isImported: false, importedFrom: null, locationCountry: null, locationCity: null,
  pickupAvailable: false, localContact: false, shipping: [], stock: null, status: 'active', available: true, ...overrides,
});

const saving = (overrides: Partial<MarketSaving> = {}): MarketSaving => ({
  canSave: true, savedIds: new Set<string>(), savedCount: 0, pendingId: null, toggleSaved: vi.fn(async () => {}), ...overrides,
});

let host: HTMLDivElement;
let root: Root;
beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});
const render = (element: React.ReactElement) => act(() => root.render(React.createElement(MemoryRouter, null, element)));

// The owner, 2026-10-17: an organization's products "exatamente assim … como a página de produtos dentro
// duma categoria". Both pages list them through this grid; this is what it draws.
describe('the HIMMIH BUY product grid', () => {
  it('draws each product as the category card: the picture, the cart on its corner, the title and the price', () => {
    const state = saving({ savedIds: new Set(['b']) });
    render(React.createElement(MarketProductGrid, { items: [item('a'), item('b'), item('c', { isMine: true })], saving: state }));
    const grid = host.querySelector('.market-grid') as HTMLElement;
    expect(grid.className).not.toContain('opacity-60');
    expect(grid.getAttribute('aria-busy')).toBe('false');
    const cells = [...grid.querySelectorAll(':scope > article.market-cell')];
    expect(cells).toHaveLength(3);
    for (const [index, cell] of cells.entries()) {
      const id = ['a', 'b', 'c'][index];
      expect(cell.querySelector('a.market-cell-media')?.getAttribute('href')).toBe(`/market/${id}`);
      expect(cell.querySelector('a.market-cell-media img')?.getAttribute('src')).toBe(`/media/market-listings/${id}.webp`);
      expect(cell.querySelector('.market-cell-title')?.textContent).toBe(`Produto ${id}`);
      expect(cell.querySelector('.market-price-amount')).not.toBeNull();
    }
    // The cart control on every product the viewer can buy, filled when it is in the cart; none on their own.
    expect(cells[0].querySelector('.market-cell-save')?.getAttribute('aria-pressed')).toBe('false');
    expect(cells[1].querySelector('.market-cell-save')?.getAttribute('aria-pressed')).toBe('true');
    expect(cells[2].querySelector('.market-cell-save')).toBeNull();
  });

  it('puts a product in the cart from its picture, and shows the one being saved as busy', () => {
    const state = saving({ pendingId: 'b' });
    render(React.createElement(MarketProductGrid, { items: [item('a'), item('b')], saving: state }));
    const [first, second] = [...host.querySelectorAll('.market-cell-save')] as HTMLButtonElement[];
    expect(second.disabled).toBe(true);
    act(() => first.click());
    expect(state.toggleSaved).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }), host.querySelector('a.market-cell-media'));
  });

  it('draws no cart for a reader who is not signed in, and dims the products while the next answer loads', () => {
    render(React.createElement(MarketProductGrid, { items: [item('a')], saving: saving({ canSave: false }), updating: true }));
    expect(host.querySelector('.market-cell-save')).toBeNull();
    const grid = host.querySelector('.market-grid') as HTMLElement;
    expect(grid.className).toContain('opacity-60');
    expect(grid.getAttribute('aria-busy')).toBe('true');
  });

  it('loads as the same grid of empty cards, announced once', () => {
    render(React.createElement(MarketProductGridSkeleton, { label: 'A carregar' }));
    const grid = host.querySelector('.market-grid') as HTMLElement;
    expect(grid.getAttribute('aria-busy')).toBe('true');
    expect(grid.getAttribute('aria-label')).toBe('A carregar');
    const cells = [...grid.querySelectorAll(':scope > .market-cell')];
    expect(cells).toHaveLength(8);
    expect(cells.every((cell) => cell.getAttribute('aria-hidden') === 'true' && cell.querySelector('.market-cell-body'))).toBe(true);
  });
});
