import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: Array<[string, unknown[]]> = [];
let rows: unknown[] = [];
const builder: Record<string, unknown> = {};
for (const method of ['select', 'eq', 'in', 'or', 'order', 'range']) {
  builder[method] = (...args: unknown[]) => { calls.push([method, args]); return builder; };
}
builder.then = (resolve: (value: unknown) => unknown) => resolve({ data: rows, error: null });
vi.mock('./supabase', () => ({ supabase: { from: (table: string) => { calls.push(['from', [table]]); return builder; } } }));

import { fetchMarketPage, matchesSubcategory, parseListingMeta, subcategoryFilter, toMarketItem } from './marketDirectory';
import { readSource } from '../test/readSource';

beforeEach(() => { calls.length = 0; rows = []; });

describe('what a listing\'s description carries', () => {
  it('the sub-category and the currency, and the text without them', () => {
    expect(parseListingMeta('Ténis novos.\n\n[cat:tenis_sapatilhas][cur:USD]', 'apparel'))
      .toEqual({ description: 'Ténis novos.', displayCategory: 'tenis_sapatilhas', currency: 'USD' });
  });
  it('a currency on its own is read (it used to be lost: the code read capture group 2 of 1)', () => {
    expect(parseListingMeta('Livro.\n\n[cur:AOA]', 'guides')).toMatchObject({ description: 'Livro.', currency: 'AOA', displayCategory: 'moda_masculina' });
  });
  it('without a suffix, the sub-category comes from the database category', () => {
    expect(parseListingMeta('Relógio.', 'gastronomy')).toEqual({ description: 'Relógio.', displayCategory: 'relogios_acessorios', currency: 'E' });
    expect(parseListingMeta(null, 'other').displayCategory).toBe('other');
  });
});

describe('a listing shows nothing that does not exist', () => {
  const row = { id: 'm1', name: 'Guia', price: '12.5', category: 'guides', description: 'x', image: null, seller_id: 'u1', rating: null, sales_count: null, is_digital: true, seller: { id: 'u1', full_name: 'Maria', username: null, avatar_url: null } };
  it('no rating when nobody rated it (it used to print 5.0)', () => {
    expect(toMarketItem(row, 'fallback.png')).toMatchObject({ rating: null, salesCount: 0, price: 12.5, seller: { name: 'Maria' } });
    expect(toMarketItem({ ...row, rating: '4.2' }, 'fallback.png').rating).toBe(4.2);
  });
});

describe('the sub-category filter, in the database', () => {
  it('a sub-category a database category maps to also finds the listings without a suffix', () => {
    expect(subcategoryFilter('tenis_sapatilhas')).toBe('description.like.*[cat_tenis_sapatilhas]*,and(category.eq.apparel,description.not.like.*[cat_*)');
  });
  it('any other sub-category: its suffix only', () => {
    expect(subcategoryFilter('perfumes_cosmeticos')).toBe('description.like.*[cat_perfumes_cosmeticos]*');
  });
  it('only a lowercase key reaches the filter, and never a character the grammar reserves', () => {
    expect(subcategoryFilter('x),or(id.neq.0')).toBeNull();
    expect(subcategoryFilter('Tenis')).toBeNull();
    expect(subcategoryFilter('tenis_sapatilhas')).not.toMatch(/:/);
  });
  it('an unknown value reads nothing at all', async () => {
    expect(await fetchMarketPage({ from: 0, to: 23 }, 'x;drop', 'f.png')).toEqual([]);
    expect(calls).toEqual([['from', ['market_items']], ['select', [expect.any(String)]], ['eq', ['status', 'active']]]);
  });
  it('browsing: active listings, the filter, newest first, by range', async () => {
    await fetchMarketPage({ from: 24, to: 47 }, 'moda_feminina', 'f.png');
    expect(calls).toContainEqual(['eq', ['status', 'active']]);
    expect(calls).toContainEqual(['or', ['description.like.*[cat_moda_feminina]*,and(category.eq.services,description.not.like.*[cat_*)']]);
    expect(calls).toContainEqual(['range', [24, 47]]);
  });
  it('the same rule applies to what a search found', () => {
    expect(matchesSubcategory({ displayCategory: 'moda_feminina', category: 'services' }, 'moda_feminina')).toBe(true);
    expect(matchesSubcategory({ displayCategory: 'tenis_sapatilhas', category: 'apparel' }, 'moda_feminina')).toBe(false);
  });
});

describe('the market page', () => {
  const PAGE = readSource('src/pages/MarketPage.tsx');
  it('reads a page at a time and searches on the server', () => {
    expect(PAGE).toContain("searchType: 'market_item',");
    expect(PAGE).not.toMatch(/\bmarketItems\b/);
    expect(PAGE).toContain('<DirectoryFooter {...directory} />');
    expect(PAGE).toContain('<DirectoryFooter {...myShop} />');
  });
  it('a listing\'s page reads it by its id', () => {
    expect(PAGE).toContain('queryFn: () => fetchMarketItem(itemId!, fallbackImage),');
  });
  it('the rating only when there is one; no white text on blue (AGENTS.md)', () => {
    expect(PAGE).not.toContain('bg-blue-600');
    expect((PAGE.match(/item\.rating !== null &&/g) ?? []).length).toBe(3);
  });
});
