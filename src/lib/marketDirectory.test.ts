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
    expect(calls).toContainEqual(['order', ['created_at', { ascending: false }]]);
    expect(calls).toContainEqual(['range', [24, 47]]);
  });
  it('the sort, condition and kind chosen are applied by the database, id last for a stable page edge', async () => {
    await fetchMarketPage({ from: 0, to: 23 }, { subcategory: 'all', sort: 'price_asc', condition: 'used', kind: 'physical' }, 'f.png');
    expect(calls).toContainEqual(['eq', ['condition', 'used']]);
    expect(calls).toContainEqual(['eq', ['is_digital', false]]);
    const orders = calls.filter(([method]) => method === 'order').map(([, args]) => args);
    expect(orders).toEqual([['price', { ascending: true }], ['id', { ascending: true }]]);
    expect(calls.some(([method]) => method === 'or')).toBe(false);
  });
  it('reads the listing details the sell form writes', () => {
    const row = {
      id: 'm1', name: 'Ténis', price: '125', category: 'apparel', description: 'Novos.\n\n[cat:tenis_sapatilhas][cur:EUR]', image: null, seller_id: 'u1',
      rating: null, sales_count: 0, is_digital: false, condition: 'like_new', brand: 'Nike', is_imported: true, imported_from: 'PT',
      location_country: 'AO', location_city: 'Luanda', pickup_available: true, local_contact: false,
      shipping_options: [{ to: 'PT', price: 125, days: 7 }, { to: 'bad' }],
      seller: null,
    };
    expect(toMarketItem(row, 'f.png')).toMatchObject({
      currency: 'EUR', condition: 'like_new', brand: 'Nike', isImported: true, importedFrom: 'PT', locationCountry: 'AO', locationCity: 'Luanda',
      pickupAvailable: true, localContact: false, shipping: [{ to: 'PT', price: 125, days: 7 }], seller: { name: 'Emigrante' },
    });
    // A row from before the migration (no detail columns) still reads.
    expect(toMarketItem({ ...row, condition: undefined, shipping_options: undefined, imported_from: 'Portugal' }, 'f.png'))
      .toMatchObject({ condition: 'new', shipping: [], importedFrom: null });
  });
  it('the same rule applies to what a search found', () => {
    expect(matchesSubcategory({ displayCategory: 'moda_feminina', category: 'services' }, 'moda_feminina')).toBe(true);
    expect(matchesSubcategory({ displayCategory: 'tenis_sapatilhas', category: 'apparel' }, 'moda_feminina')).toBe(false);
  });
});

describe('the market page', () => {
  const PAGE = readSource('src/pages/MarketPage.tsx');
  const FACTS = readSource('src/components/market/MarketListingFacts.tsx');
  const FORM = readSource('src/components/market/MarketSellForm.tsx');
  it('reads a page at a time and searches on the server', () => {
    expect(PAGE).toContain("searchType: 'market_item',");
    expect(PAGE).not.toMatch(/\bmarketItems\b/);
    expect(PAGE).toContain('<DirectoryFooter {...directory} />');
    expect(PAGE).toContain('<DirectoryFooter {...myShop} />');
  });
  it('a listing\'s page reads it by its id', () => {
    expect(PAGE).toContain('queryFn: () => fetchMarketItem(itemId!, fallbackImage),');
  });
  it('the rating only when there is one, drawn in one place; no raw blue (AGENTS.md)', () => {
    expect(PAGE).not.toContain('bg-blue-600');
    expect(PAGE).not.toMatch(/item\.rating/);
    expect((FACTS.match(/item\.rating !== null &&/g) ?? []).length).toBe(1);
  });
  it('stays light: the sell form is a lazy chunk, and the wallet is read only while a purchase is confirmed', () => {
    expect(PAGE).toMatch(/lazy\(\(\) => import\('\.\.\/components\/market\/MarketSellForm'\)/);
    expect(PAGE).toContain('enabled: Boolean(myId) && Boolean(checkoutItem),');
    expect(PAGE).not.toMatch(/useEffect\(/);
  });
  it('the cart in the bar opens the cart collection; saving goes through the one RPC', () => {
    expect(PAGE).toContain('to={CART_COLLECTION_ROUTE}');
    expect(PAGE).toContain("cartName: t('savedCartName')");
    expect(readSource('src/lib/savedCollections.ts')).toContain("supabase.rpc('save_market_item', { p_item_id: itemId, p_cart_name: cartName })");
  });
  it('the sell form writes every detail the migration added and nothing the database would refuse', () => {
    for (const column of ['condition', 'brand', 'is_imported', 'imported_from', 'location_country', 'location_city', 'pickup_available', 'local_contact', 'shipping_options']) {
      expect(FORM, column).toMatch(new RegExp(`^\\s+${column}[,:]`, 'm'));
    }
    expect(FORM).toContain('normalizeUserText(name, MARKET_TEXT_LIMITS.name)');
    expect(FORM).toContain("uploadToR2('market', cropped)");
    expect(FORM).not.toMatch(/supabase\.storage|\/api\/upload/);
  });
});
