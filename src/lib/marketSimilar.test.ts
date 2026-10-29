import { describe, expect, it } from 'vitest';
import type { MarketItem } from './marketDirectory';
import { nameStems, rankSimilarProducts } from './marketSimilar';

const item = (id: string, name: string, price: number, extra: Partial<MarketItem> = {}): MarketItem => ({
  id, name, price, category: 'art', displayCategory: 'telemoveis_tecnologia', currency: 'USD', description: '', image: '/x.webp',
  organization: null, isMine: false, rating: null, salesCount: 0, isDigital: false, condition: 'new', brand: null,
  isImported: false, importedFrom: null, locationCountry: 'AO', locationCity: null, pickupAvailable: false, localContact: false,
  shipping: [], stock: null, status: 'active', available: true, ...extra,
});

describe('similar products: really the same kind of thing', () => {
  const foldable = item('p0', 'Smartphone de ecrã dobrável', 121.05, { condition: 'like_new', brand: 'Samsung' });

  it('compares names by their words, without accents, case, little words or plurals', () => {
    expect([...nameStems('Smartphone de ecrã dobrável')]).toEqual(['smart', 'ecra', 'dobra']);
    expect(nameStems('Smartphones DOBRÁVEIS')).toEqual(new Set(['smart', 'dobra']));
  });

  it('puts the products named alike, of the same brand and price range first; never the product itself or one off sale', () => {
    const candidates = [
      foldable,
      item('p1', 'Capa de silicone para telemóvel', 9),
      item('p2', 'Smartphone dobrável 5G', 140, { brand: 'Samsung' }),
      item('p3', 'Smartphone prateado de três câmaras', 72.63),
      item('p4', 'Smartphone dobrável compacto', 118, { available: false }),
      item('p5', 'Auriculares sem fios', 120),
    ];
    const ranked = rankSimilarProducts(foldable, candidates).map((entry) => entry.item.id);
    expect(ranked.slice(0, 2)).toEqual(['p2', 'p3']);
    expect(ranked).not.toContain('p0');
    expect(ranked).not.toContain('p4');
    // A case at a twelfth of the price, sharing no word, comes last.
    expect(ranked.at(-1)).toBe('p1');
  });

  it('a close price ranks ahead of a far one when the names say nothing', () => {
    const ranked = rankSimilarProducts(item('a', 'Relógio', 100), [item('b', 'Pulseira', 900), item('c', 'Bracelete', 110)]);
    expect(ranked.map((entry) => entry.item.id)).toEqual(['c', 'b']);
  });

  it('shows at most the number asked for, each product once', () => {
    const many = Array.from({ length: 20 }, (_, n) => item(`q${n % 10}`, `Smartphone ${n}`, 100));
    const ranked = rankSimilarProducts(foldable, many, 6);
    expect(ranked).toHaveLength(6);
    expect(new Set(ranked.map((entry) => entry.item.id)).size).toBe(6);
  });
});
