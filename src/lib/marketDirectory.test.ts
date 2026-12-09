import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: Array<[string, unknown]> = [];
let answer: unknown = null;
vi.mock('./supabase', () => ({
  supabase: {
    rpc: (name: string, args?: unknown) => { calls.push([name, args]); return Promise.resolve({ data: answer, error: null }); },
    from: (table: string) => { throw new Error(`the market reads no table directly (asked for ${table})`); },
  },
}));

import { fetchMarketItem, fetchMarketItemsByIds, fetchMarketPage, fetchMyPurchases, parseListingMeta, toMarketItem } from './marketDirectory';
import { readSource } from '../test/readSource';

beforeEach(() => { calls.length = 0; answer = null; });

const ORG = { id: 'o1', name: 'A Tech', verified: true, country_code: 'PT' };
const row = {
  id: 'm1', name: 'Guia', price: '12.5', currency: 'EUR', category: 'guides', subcategory: 'livros_ebooks', description: 'Um guia.',
  image: null, rating: null, sales_count: null, is_digital: true, status: 'active', stock: null, organization: ORG, is_mine: false,
};

describe('what a listing\'s description used to carry', () => {
  it('the sub-category and the currency, and the text without them', () => {
    expect(parseListingMeta('Ténis novos.\n\n[cat:tenis_sapatilhas][cur:USD]', 'apparel'))
      .toEqual({ description: 'Ténis novos.', displayCategory: 'tenis_sapatilhas', currency: 'USD' });
  });
  it('without a suffix, the sub-category comes from the database category', () => {
    expect(parseListingMeta('Relógio.', 'gastronomy')).toEqual({ description: 'Relógio.', displayCategory: 'relogios_acessorios', currency: 'E' });
  });
});

describe('a listing as the catalogue returns it', () => {
  it('carries its organization, its own columns for sub-category and currency, and no seller', () => {
    const item = toMarketItem(row, 'fallback.png');
    expect(item).toMatchObject({
      price: 12.5, currency: 'EUR', displayCategory: 'livros_ebooks', description: 'Um guia.', image: 'fallback.png',
      organization: { id: 'o1', name: 'A Tech', verified: true, countryCode: 'PT' }, isMine: false, rating: null, salesCount: 0,
      stock: null, status: 'active', available: true,
    });
    expect('seller' in item).toBe(false);
  });
  it('no rating when nobody rated it (it used to print 5.0); the server\'s word on availability wins', () => {
    expect(toMarketItem({ ...row, rating: '4.2', available: false, stock: 0, status: 'sold_out' }, 'f.png')).toMatchObject({ rating: 4.2, available: false, stock: 0, status: 'sold_out' });
    expect(toMarketItem({ ...row, status: 'paused' }, 'f.png').available).toBe(false);
  });
  it('reads the listing details and drops what is malformed', () => {
    const physical = {
      ...row, is_digital: false, condition: 'like_new', brand: 'Nike', is_imported: true, imported_from: 'PT', location_country: 'AO', location_city: 'Luanda',
      pickup_available: true, local_contact: false, shipping_options: [{ to: 'PT', price: 125, days: 7 }, { to: 'bad' }], stock: 3, organization: null,
    };
    expect(toMarketItem(physical, 'f.png')).toMatchObject({
      condition: 'like_new', brand: 'Nike', isImported: true, importedFrom: 'PT', locationCountry: 'AO', locationCity: 'Luanda',
      pickupAvailable: true, localContact: false, shipping: [{ to: 'PT', price: 125, days: 7 }], stock: 3, organization: null,
    });
    expect(toMarketItem({ ...physical, condition: 'broken', imported_from: 'Portugal', shipping_options: 'x', stock: 'many' as unknown as number }, 'f.png'))
      .toMatchObject({ condition: 'new', importedFrom: null, shipping: [], stock: null });
  });
  it('only a listing\'s own picture or a safe URL reaches an <img>', () => {
    expect(toMarketItem({ ...row, image: '/media/market-listings/o1/x.jpg' }, 'f.png').image).toBe('/media/market-listings/o1/x.jpg');
    expect(toMarketItem({ ...row, image: 'javascript:alert(1)' }, 'f.png').image).toBe('f.png');
  });
});

describe('the catalogue is one call per page, filtered and sorted by the database', () => {
  it('browsing: the filters chosen, offset and limit from the range', async () => {
    answer = { enabled: true, items: [row] };
    const items = await fetchMarketPage({ from: 24, to: 47 }, { subcategory: 'moda_feminina', sort: 'price_asc', condition: 'used', kind: 'physical' }, 'f.png');
    expect(calls).toEqual([['market_browse', { p_subcategory: 'moda_feminina', p_condition: 'used', p_kind: 'physical', p_sort: 'price_asc', p_offset: 24, p_limit: 24 }]]);
    expect(items).toHaveLength(1);
  });
  it('a sub-category alone still works; "all" sends nulls', async () => {
    answer = { enabled: true, items: [] };
    await fetchMarketPage({ from: 0, to: 23 }, 'all', 'f.png');
    expect(calls[0]).toEqual(['market_browse', { p_subcategory: null, p_condition: null, p_kind: null, p_sort: 'newest', p_offset: 0, p_limit: 24 }]);
  });
  it('an unknown sub-category reads nothing at all', async () => {
    expect(await fetchMarketPage({ from: 0, to: 23 }, 'x;drop', 'f.png')).toEqual([]);
    expect(calls).toEqual([]);
  });
  it('a closed catalogue (switch off) is an empty page, not an error', async () => {
    answer = { enabled: false, items: [] };
    expect(await fetchMarketPage({ from: 0, to: 23 }, 'all', 'f.png')).toEqual([]);
  });
  it('search results are hydrated by id, at most 50 at a time, and nothing is asked for nothing', async () => {
    expect(await fetchMarketItemsByIds([], 'f.png')).toEqual([]);
    expect(calls).toEqual([]);
    answer = [row];
    await fetchMarketItemsByIds(Array.from({ length: 60 }, (_, i) => `id${i}`), 'f.png');
    expect((calls[0][1] as { p_ids: string[] }).p_ids).toHaveLength(50);
  });
  it('one product by its id, or null', async () => {
    answer = { ...row, description: 'Um guia completo.', available: true };
    expect((await fetchMarketItem('m1', 'f.png'))?.description).toBe('Um guia completo.');
    expect(calls[0]).toEqual(['market_get_item', { p_item_id: 'm1' }]);
    answer = null;
    expect(await fetchMarketItem('m2', 'f.png')).toBeNull();
  });
});

describe('the buyer\'s orders', () => {
  it('come from one call, with where each one stands', async () => {
    answer = [{
      id: 'p1', item_id: 'm1', item_name: 'Guia', quantity: 2, price_paid: '25', unit_price: '12.5', created_at: '2026-10-08T10:00:00Z',
      status_changed_at: '2026-10-08T11:00:00Z', status: 'shipped', tracking_code: 'RR1', delivery_method: 'ship', organization: { name: 'A Tech' },
      seller_name: 'Ana', image: null, is_digital: false,
    }];
    const [record] = await fetchMyPurchases('f.png');
    expect(calls).toEqual([['market_my_purchases', undefined]]);
    expect(record).toMatchObject({ quantity: 2, price: 25, unitPrice: 12.5, status: 'shipped', trackingCode: 'RR1', deliveryMethod: 'ship', organizationName: 'A Tech', image: 'f.png' });
    answer = [{ id: 'p2', item_id: null, item_name: 'X', price_paid: '1', created_at: '2026-10-08T10:00:00Z', status: 'weird' }];
    expect((await fetchMyPurchases('f.png'))[0]).toMatchObject({ status: 'paid', quantity: 1, deliveryMethod: null, organizationName: '' });
  });
});

describe('the market page', () => {
  const PAGE = readSource('src/pages/MarketPage.tsx');
  const FACTS = readSource('src/components/market/MarketListingFacts.tsx');
  // The cart, the save behind it and the composer-style search are shared with the organization's page.
  const CONTROLS = readSource('src/components/market/marketControls.tsx');
  it('reads a page at a time and searches on the server', () => {
    expect(PAGE).toContain("searchType: 'market_item',");
    expect(PAGE).not.toMatch(/\bmarketItems\b/);
    expect(PAGE).toContain('<DirectoryFooter {...directory} />');
  });
  it('a listing\'s page reads it by its id', () => {
    expect(PAGE).toContain('queryFn: () => fetchMarketItem(itemId!, fallbackImage),');
  });
  it('the rating only when there is one, drawn in one place; no raw blue (AGENTS.md)', () => {
    expect(PAGE).not.toContain('bg-blue-600');
    expect(PAGE).not.toMatch(/item\.rating/);
    expect((FACTS.match(/item\.rating !== null &&/g) ?? []).length).toBe(1);
  });
  it('stays light: no shop and no form here (selling lives in HIMMIH Business), the wallet is read only while a purchase is confirmed', () => {
    expect(PAGE).not.toMatch(/MarketSellForm|fetchMySales|fetchMyMarketItems|from\('market_items'\)/);
    expect(PAGE).toContain("navigateToTrustedBusinessOrigin(`${businessOrigin()}/market`)");
    expect(PAGE).toContain('enabled: Boolean(myId) && Boolean(checkoutItem),');
    expect(PAGE).not.toMatch(/useEffect\(/);
  });
  it('the cart in the bar opens the cart collection; saving goes through the one RPC', () => {
    expect(CONTROLS).toContain('to={CART_COLLECTION_ROUTE}');
    expect(CONTROLS).toContain("cartName: t('savedCartName')");
    expect(readSource('src/lib/savedCollections.ts')).toContain("supabase.rpc('save_market_item', { p_item_id: itemId, p_cart_name: cartName })");
  });
  it('categories are pages; product search lupa is on the front page only (owner, 2026-12-06)', () => {
    expect(PAGE).toContain('categoryId ? MARKET_CATEGORIES.find((entry) => entry.id === categoryId) ?? null : null');
    expect(PAGE).toContain('enabled: !itemId && !purchasesOpen && (Boolean(category) || frontSearching)');
    expect(PAGE).toContain("subcategory: category?.id ?? 'all'");
    expect(PAGE).not.toMatch(/searchFilters|MarketCategoryStrip|PageFilterBar/);
    // Front page: PageHeader.search (group-topic lupa). Category pages no longer mount MarketSearchBar.
    expect(PAGE).toContain('search={{');
    expect(PAGE).toContain('marketSearchPlaceholder');
    expect(PAGE).not.toContain('<MarketSearchBar');
    expect(CONTROLS).toContain('<ExpandingSearchBar'); // still used by organization shop
    expect(CONTROLS).toContain('SEARCH_MAX_QUERY_LENGTH');
    expect(CONTROLS).not.toContain('market-search-avatar');
    expect(readSource('src/App.tsx')).toContain('<Route path="/market/category/:categoryId" element={<MarketPage />} />');
    // Front-page search: an empty page of results with more behind it is no verdict.
    expect(PAGE).toContain('!(directory.searching && directory.hasMore)');
    // A purchase confirmed anywhere in the market shows the buyer the order: the orders view.
    expect(PAGE).toContain('navigate(MARKET_PURCHASES_ROUTE);');
  });
  it('the shop sits beside Back on every market screen, the cart alone on the right (owner, 2026-10-09)', () => {
    expect(PAGE).toContain('const leftControl = <SellControl />;');
    expect(PAGE).toContain('const bar = <CartControl count={saving.savedCount} />;');
    expect(PAGE.match(/left=\{leftControl\} right=\{bar\}/g)).toHaveLength(4);
  });
  it('the buyer\'s orders live in the cart, not as a tab of the market (owner, 2026-10-29)', () => {
    expect(PAGE).not.toContain('UiTabStrip');
    expect(PAGE).toContain("const purchasesOpen = marketSearch.get('view') === 'purchases';");
    expect(PAGE).toContain('backTo={CART_COLLECTION_ROUTE} title={t(\'myPurchases\')}');
    expect(readSource('src/lib/savedCollections.ts')).toContain("export const MARKET_PURCHASES_ROUTE = '/market?view=purchases';");
    const cart = readSource('src/pages/SavedCollectionPage.tsx');
    expect(cart).toContain('{(isCart || isCartCollection) && !selecting && (');
    expect(cart).toContain('<Link to={MARKET_PURCHASES_ROUTE}');
  });
  it('a category page asks for its own rows, never shows another category\'s, and an unknown id leads back', () => {
    expect(PAGE).toContain('queryKey: [...queryKeys.market.list(), categoryFilters.subcategory,');
    expect(PAGE).toContain('const loadingRows = directory.isLoading || (directory.isUpdating && items.length === 0);');
    expect(PAGE).toContain('{!loadingRows && <DirectoryFooter {...directory} />}');
    expect(PAGE).toContain('exclude={category.id}');
    expect(PAGE).toContain('if (categoryId && !category) return <Navigate to="/market" replace />;');
    expect(readSource('src/App.tsx')).toContain('<Route path="/market/category" element={<Navigate to="/market" replace />} />');
  });
  it('the purchase sends the quantity and the delivery chosen; a product of the viewer\'s own organization is never bought', () => {
    expect(PAGE).toContain('quantity_param: checkoutItem.isDigital ? 1 : quantity,');
    expect(PAGE).toContain('delivery_param: checkoutItem.isDigital ? undefined : deliveryChoice || undefined,');
    expect(PAGE).toContain('if (item.isMine) {');
    expect(PAGE).toContain('disabled={processing || walletBalance === null || walletBalance < total}');
  });
});

describe('the product list\'s pictures', () => {
  it('fill their square edge to edge (owner, 2026-10-29): no grey bars beside the photo', () => {
    const css = readSource('src/components/market/market.css');
    expect(css).not.toContain('.market-cell-media > img { object-fit: contain; }');
    expect(css).toMatch(/\.market-cell-media > img \{[^}]*object-fit: cover;/);
  });
  it('the product page shows the photo whole, in its own shape (owner, 2026-10-29)', () => {
    const css = readSource('src/components/market/market.css');
    const heroStart = css.indexOf('.market-hero > img {');
    expect(heroStart).toBeGreaterThan(-1);
    const hero = css.slice(heroStart, css.indexOf('}', heroStart) + 1);
    expect(hero).toMatch(/height:\s*auto/);
    expect(hero).toMatch(/object-fit:\s*contain/);
    expect(hero).not.toMatch(/min-height:/);
    expect(css).toMatch(/\.market-hero \{[^}]*min-height:\s*200px;/s);
    expect(css).not.toMatch(/\.market-hero \{[^}]*aspect-ratio: 1;/);
  });
});

describe('similar products on a product\'s page (owner, 2026-10-29)', () => {
  it('reads the product\'s own category once, ranks it against the product, and shows them beside it on a computer', () => {
    const PAGE = readSource('src/pages/MarketPage.tsx');
    expect(PAGE).toContain("queryKey: [...queryKeys.market.list(), 'similar', similarCategory]");
    expect(PAGE).toContain('rankSimilarProducts(listing.data, similarPool.data, 6)');
    expect(PAGE).toContain('{similarProducts.length > 0 && (');
    const css = readSource('src/components/market/market.css');
    expect(css).toContain('.market-detail-info { grid-column: 2; grid-row: 1 / span 2; }');
    expect(css).toContain('.market-detail-similar { grid-column: 1; grid-row: 2; }');
  });
});
