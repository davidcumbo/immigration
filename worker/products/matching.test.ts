import { describe, expect, it } from 'vitest';
import { rankProducts, toMatchableProduct, type MatchableProduct } from './matching';

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const org = (name: string, verified = true, country: string | null = 'PT') => ({ id: id(900), name, verified, country_code: country });

const ADAPTER: MatchableProduct = { id: id(1), name: 'Adaptador de tomada universal', price: 12, currency: 'EUR', category: 'apparel', subcategory: 'telemoveis_tecnologia', brand: 'Volt', condition: 'new', digital: false, location_country: 'PT', location_city: 'Lisboa', organization: org('Loja do Emigrante'), rating: 4.6, sales_count: 120, stock: 30, ships: true };
const SIM: MatchableProduct = { id: id(2), name: 'Cartão SIM pré-pago Portugal', price: 15, currency: 'EUR', category: 'apparel', subcategory: 'telemoveis_tecnologia', brand: null, condition: 'new', digital: false, location_country: 'PT', location_city: 'Porto', organization: org('Loja do Emigrante'), rating: null, sales_count: 800, stock: null, ships: true };
const GUIDE: MatchableProduct = { id: id(3), name: 'Guia digital: primeiro mês em Portugal', price: 9, currency: 'EUR', category: 'guides', subcategory: 'livros', brand: null, condition: 'new', digital: true, location_country: null, location_city: null, organization: org('Editora Caminho', false, 'BR'), rating: 4.9, sales_count: 40, stock: null, ships: false };
const SNEAKERS: MatchableProduct = { id: id(4), name: 'Ténis de corrida', price: 80, currency: 'EUR', category: 'apparel', subcategory: 'tenis_sapatilhas', brand: 'Runa', condition: 'new', digital: false, location_country: 'BR', location_city: 'São Paulo', organization: org('Loja Rio', true, 'BR'), rating: 4.1, sales_count: 10, stock: 5, ships: false };
const ALL = [SNEAKERS, GUIDE, SIM, ADAPTER];
const NOTHING = { destinationCode: null, cityWords: [], queryWords: [], category: null, digital: null, maxPrice: null };

describe('rankProducts — what was asked, in the destination, from verified sellers', () => {
  it('"adaptador" finds the adapter only, in the destination, from a verified seller', () => {
    const ranked = rankProducts(ALL, { ...NOTHING, destinationCode: 'PT', queryWords: ['adaptador'] });
    expect(ranked.map((m) => m.product.name)).toEqual(['Adaptador de tomada universal']);
    expect(ranked[0].reasons).toEqual(['name_match', 'in_destination', 'verified_seller']);
  });

  it('nothing named: the destination\'s products first, then digital ones, then what ships; the city when given', () => {
    const ranked = rankProducts(ALL, { ...NOTHING, destinationCode: 'PT', cityWords: ['porto'] });
    expect(ranked.map((m) => m.product.name)).toEqual(['Cartão SIM pré-pago Portugal', 'Adaptador de tomada universal', 'Guia digital: primeiro mês em Portugal', 'Ténis de corrida']);
    expect(ranked[0].reasons).toEqual(['in_destination', 'in_city', 'verified_seller']);
    expect(ranked[2].reasons).toEqual(['digital']);
    expect(ranked[3].reasons).toEqual(['verified_seller']);
  });

  it('a category, a price ceiling and "digital only" are filters, not scores', () => {
    expect(rankProducts(ALL, { ...NOTHING, category: 'tenis_sapatilhas' }).map((m) => m.product.name)).toEqual(['Ténis de corrida']);
    expect(rankProducts(ALL, { ...NOTHING, maxPrice: 10 }).map((m) => m.product.name)).toEqual(['Guia digital: primeiro mês em Portugal']);
    expect(rankProducts(ALL, { ...NOTHING, digital: true }).map((m) => m.product.name)).toEqual(['Guia digital: primeiro mês em Portugal']);
    expect(rankProducts(ALL, { ...NOTHING, digital: false }, 2)).toHaveLength(2);
  });
});

describe('the cached market_browse item → a matchable product', () => {
  it('reads the listing fields and the seller, and refuses what is not on sale', () => {
    expect(toMatchableProduct({ id: id(1), name: ' Adaptador ', price: '12.50', currency: 'eur', category: 'apparel', subcategory: 'telemoveis_tecnologia', is_digital: false, location_country: 'pt', location_city: 'Lisboa', shipping_options: [{ method: 'ship' }], sales_count: '3', rating: null, stock: 4, organization: { id: id(900), name: 'Loja', verified: true, country_code: 'PT' } }))
      .toEqual({ id: id(1), name: 'Adaptador', price: 12.5, currency: 'EUR', category: 'apparel', subcategory: 'telemoveis_tecnologia', brand: null, condition: null, digital: false, location_country: 'PT', location_city: 'Lisboa', organization: { id: id(900), name: 'Loja', verified: true, country_code: 'PT' }, rating: null, sales_count: 3, stock: 4, ships: true });
    expect(toMatchableProduct({ id: id(2), name: 'Vendido', status: 'sold_out' })).toBeNull();
    expect(toMatchableProduct({ id: 'nope', name: 'x' })).toBeNull();
    expect(toMatchableProduct({ id: id(3), name: 'Sem loja', organization: null })).toMatchObject({ organization: null, ships: false, sales_count: 0 });
  });
});
