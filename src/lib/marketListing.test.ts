import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readSource } from '../test/readSource';
import en from './i18n/locales/en';
import pt from './i18n/locales/pt';
import fr from './i18n/locales/fr';
import es from './i18n/locales/es';
import { countryName, formatListingPrice, listingPriceParts, marketCategoryPath, matchesMarketFilters, parseListingMeta, parseShippingOptions, stripLeadingEmoji } from './marketListing';
import {
  MARKET_CATEGORIES, MARKET_COUNTRY_CODES, MARKET_LISTING_TRANSITIONS, MARKET_ORDER_TRANSITIONS, SHIPPING_LIMITS,
  countryOptions, shippingOptionsFromDrafts, validateShippingOptions,
} from '../market/vocabulary';

const MIGRATION = readSource('supabase/migrations/20261007160000_market_listing_details_and_cart.sql');
const BUSINESS_MIGRATION = readSource('supabase/migrations/20261008120000_himmih_business_market.sql');

describe('category pages', () => {
  // route-audit checks literal link targets only; this pins the one a helper builds.
  it('every category has its page under the route App.tsx declares', () => {
    expect(marketCategoryPath('tenis_sapatilhas')).toBe('/market/category/tenis_sapatilhas');
    for (const category of MARKET_CATEGORIES) expect(marketCategoryPath(category.id)).toMatch(/^\/market\/category\/[a-z_]+$/);
    expect(readSource('src/App.tsx')).toContain('<Route path="/market/category/:categoryId" element={<MarketPage />} />');
  });
  it('every category has its picture in the grid', () => {
    for (const category of MARKET_CATEGORIES) expect(existsSync(`public/market-categories/v1/${category.id}.webp`)).toBe(true);
  });
  it('every category name reaches a title or a tile without an emoji, in every language', () => {
    for (const dict of [en, pt, fr, es]) {
      for (const category of MARKET_CATEGORIES) {
        const title = stripLeadingEmoji(dict[category.labelKey] ?? '');
        expect(title.length).toBeGreaterThan(0);
        expect(title).not.toMatch(/\p{Extended_Pictographic}/u);
      }
    }
  });
});

describe('shipping destinations', () => {
  it('mirror the limits the database enforces', () => {
    expect(SHIPPING_LIMITS).toEqual({ options: 12, maxDays: 180, maxPrice: 1_000_000 });
    expect(MIGRATION).toContain('when jsonb_array_length(p) > 12 then false');
    expect(MIGRATION).toContain('not between 1 and 180');
    expect(MIGRATION).toContain('> 1000000');
    expect(MIGRATION).toContain("coalesce(o ->> 'to', '') !~ '^[A-Z]{2}$'");
  });

  it('accept a list the database would accept and name the first rule a bad one breaks', () => {
    expect(validateShippingOptions([{ to: 'PT', price: 12.5, days: 7 }, { to: 'AO', price: 0, days: 21 }])).toBeNull();
    expect(validateShippingOptions([{ to: 'pt', price: 1, days: 3 }])).toBe('country');
    expect(validateShippingOptions([{ to: 'PT', price: 1, days: 3 }, { to: 'PT', price: 2, days: 4 }])).toBe('duplicate');
    expect(validateShippingOptions([{ to: 'PT', price: -1, days: 3 }])).toBe('price');
    expect(validateShippingOptions([{ to: 'PT', price: 1, days: 0 }])).toBe('days');
    expect(validateShippingOptions([{ to: 'PT', price: 1, days: 2.5 }])).toBe('days');
    expect(validateShippingOptions([{ to: 'PT', price: 1, days: 181 }])).toBe('days');
    expect(validateShippingOptions(Array.from({ length: 13 }, (_, i) => ({ to: `A${String.fromCharCode(65 + i)}`, price: 1, days: 3 })))).toBe('count');
  });

  it('read whatever the column holds and drop what is malformed, never throw', () => {
    expect(parseShippingOptions([{ to: 'PT', price: 12.5, days: 7 }, { to: 'xx' }, 'nonsense', null])).toEqual([{ to: 'PT', price: 12.5, days: 7 }]);
    expect(parseShippingOptions('[]')).toEqual([]);
    expect(parseShippingOptions(undefined)).toEqual([]);
  });

  it('turn what the form holds into coins at the listing currency, ignoring an empty row', () => {
    const { options, problem } = shippingOptionsFromDrafts(
      [{ to: 'PT', price: '12,50', days: '7' }, { to: 'AO', price: '', days: '21' }, { to: '', price: '', days: '' }],
      10,
    );
    expect(problem).toBeNull();
    expect(options).toEqual([{ to: 'PT', price: 125, days: 7 }, { to: 'AO', price: 0, days: 21 }]);
    expect(shippingOptionsFromDrafts([{ to: 'PT', price: 'abc', days: '7' }], 10).problem).toBe('price');
    expect(shippingOptionsFromDrafts([{ to: 'PT', price: '1', days: '' }], 10).problem).toBe('days');
  });
});

describe('the listing description suffix the old form wrote', () => {
  it('is still read, for any text that carries it', () => {
    expect(parseListingMeta('Ténis novos.\n\n[cat:tenis_sapatilhas][cur:EUR]', 'apparel')).toEqual({ description: 'Ténis novos.', displayCategory: 'tenis_sapatilhas', currency: 'EUR' });
  });
});

describe('the vocabulary both sites share mirrors the database (20261008120000)', () => {
  it('every sub-category the client offers is one the database accepts, mapped to the same coarse category', () => {
    for (const { id, dbCategory } of MARKET_CATEGORIES) {
      expect(BUSINESS_MIGRATION, id).toContain(`'${id}'`);
      // "outros" is the map's `else` branch; every other sub-category has its own `when`.
      if (id === 'outros') expect(BUSINESS_MIGRATION).toMatch(new RegExp(`else '${dbCategory}'\\s+end;`));
      else expect(BUSINESS_MIGRATION, `${id} → ${dbCategory}`).toMatch(new RegExp(`when '${id}' then '${dbCategory}'`));
    }
    expect((BUSINESS_MIGRATION.match(/when '[a-z_]+' then '(apparel|art|guides|services|gastronomy)'/g) ?? []).length).toBe(MARKET_CATEGORIES.length - 1);
  });
  it('the product and order transitions are the ones the RPCs accept', () => {
    expect(MARKET_LISTING_TRANSITIONS.draft).toEqual(['active', 'archived']);
    expect(MARKET_LISTING_TRANSITIONS.archived).toEqual([]);
    expect(BUSINESS_MIGRATION).toContain("(p_status = 'active' and v_item.status in ('draft', 'paused', 'sold_out'))");
    expect(BUSINESS_MIGRATION).toContain("(p_status = 'archived' and v_item.status <> 'archived')");
    expect(MARKET_ORDER_TRANSITIONS.paid).toEqual(['processing', 'shipped', 'cancelled']);
    expect(MARKET_ORDER_TRANSITIONS.shipped).toEqual(['delivered']);
    expect(BUSINESS_MIGRATION).toContain("(v_order.status = 'paid' and p_status in ('processing', 'shipped', 'cancelled'))");
    expect(BUSINESS_MIGRATION).toContain("(v_order.status = 'shipped' and p_status = 'delivered')");
  });
  it('the API role no longer writes products; every write is a Business function that checks the role', () => {
    expect(BUSINESS_MIGRATION).toContain('revoke insert, update, delete on public.market_items from authenticated;');
    for (const fn of ['business_market_save_listing', 'business_market_set_listing_status', 'business_market_set_order_status', 'business_market_add_order_note']) {
      expect(BUSINESS_MIGRATION, fn).toMatch(new RegExp(`function public\\.${fn}\\([\\s\\S]*?business_market_require\\(p_org_id, 'market\\.manage'\\)`));
    }
    expect(BUSINESS_MIGRATION).toContain("revoke all on public.market_order_events from public, anon, authenticated;");
  });
});

describe('prices', () => {
  it('show the listing currency, with coins to one decimal and money to two', () => {
    expect(listingPriceParts(45, 'E')).toEqual({ symbol: 'PpC', amount: '45.0' });
    expect(formatListingPrice(125, 'EUR')).toBe('€ 12.50');
    expect(formatListingPrice(45, undefined)).toBe('PpC 45.0');
  });
});

describe('browse filters applied to a search result', () => {
  const item = { displayCategory: 'tenis_sapatilhas', category: 'apparel', condition: 'used' as const, isDigital: false };
  it('match on sub-category, condition and kind', () => {
    expect(matchesMarketFilters(item, { subcategory: 'all', sort: 'newest', condition: 'all', kind: 'all' })).toBe(true);
    expect(matchesMarketFilters(item, { subcategory: 'moda_feminina', sort: 'newest', condition: 'all', kind: 'all' })).toBe(false);
    expect(matchesMarketFilters(item, { subcategory: 'all', sort: 'newest', condition: 'new', kind: 'all' })).toBe(false);
    expect(matchesMarketFilters(item, { subcategory: 'all', sort: 'newest', condition: 'used', kind: 'physical' })).toBe(true);
    expect(matchesMarketFilters(item, { subcategory: 'all', sort: 'newest', condition: 'all', kind: 'digital' })).toBe(false);
  });
});

describe('countries', () => {
  it('are canonical ISO 3166-1 alpha-2 codes, each once, with no uninhabited territories', () => {
    expect(new Set(MARKET_COUNTRY_CODES).size).toBe(MARKET_COUNTRY_CODES.length);
    for (const code of MARKET_COUNTRY_CODES) expect(code).toMatch(/^[A-Z]{2}$/);
    for (const code of ['PT', 'AO', 'BR', 'MZ', 'CV', 'GW', 'ST', 'TL', 'FR', 'GB', 'US']) expect(MARKET_COUNTRY_CODES).toContain(code);
    for (const code of ['AQ', 'BV', 'HM', 'UK', 'FX']) expect(MARKET_COUNTRY_CODES).not.toContain(code);
  });

  it('are named by the browser in the reader\'s language and fall back to the code', () => {
    expect(countryName('pt', 'PT')).toBe('Portugal');
    expect(countryName('en', 'DE')).toBe('Germany');
    expect(countryName('pt', 'xx')).toBe('');
    expect(countryName('pt', null)).toBe('');
    const options = countryOptions('pt');
    expect(options.length).toBe(MARKET_COUNTRY_CODES.length);
    expect(options.map((o) => o.name)).toEqual([...options.map((o) => o.name)].sort(new Intl.Collator('pt').compare));
    expect(countryOptions('pt')).toBe(options);
  });
});

describe('category labels', () => {
  it('lose the leading pictogram the dictionaries carry (no emoji on the platform)', () => {
    expect(stripLeadingEmoji('👟 Ténis & Sapatilhas')).toBe('Ténis & Sapatilhas');
    expect(stripLeadingEmoji('🕶️ Óculos & Acessórios')).toBe('Óculos & Acessórios');
    expect(stripLeadingEmoji('Outros Produtos')).toBe('Outros Produtos');
  });
});

describe('the migration', () => {
  it('adds the product target to saved_items as exactly one of the targets', () => {
    expect(MIGRATION).toContain("when 'market_item' then market_item_id is not null");
    expect(MIGRATION).toContain('+ (market_item_id is not null)::int = 1');
    expect(MIGRATION).toContain('idx_unique_user_market_item');
  });

  it('keeps the cart to one per person and the save RPC under RLS', () => {
    expect(MIGRATION).toContain("on public.saved_collections (user_id) where kind = 'cart'");
    expect(MIGRATION).toMatch(/function public\.save_market_item\(p_item_id uuid, p_cart_name text\)[\s\S]*security invoker/);
    expect(MIGRATION).toContain('revoke all on function public.save_market_item(uuid, text) from public, anon;');
    expect(MIGRATION).toContain('grant execute on function public.save_market_item(uuid, text) to authenticated;');
    expect(MIGRATION).toContain("when sqlstate 'P0001' then");
  });

  it('lets the API role run the CHECK validator (a CHECK runs with the writer\'s privileges), never anon', () => {
    expect(MIGRATION).toContain('revoke all on function public.market_shipping_options_valid(jsonb) from public, anon;');
    expect(MIGRATION).toContain('grant execute on function public.market_shipping_options_valid(jsonb) to authenticated;');
  });

  it('can be run twice: every constraint it adds is dropped first', () => {
    for (const name of ['market_items_condition_check', 'market_items_shipping_options_check', 'market_items_digital_delivery_check', 'saved_collections_kind_check', 'single_item_check']) {
      expect(MIGRATION, name).toContain(`drop constraint if exists ${name}`);
    }
  });

  it('never touches the purchase RPC: shipping is information, the coins debited stay the price', () => {
    expect(MIGRATION).not.toContain('process_market_purchase');
  });
});
