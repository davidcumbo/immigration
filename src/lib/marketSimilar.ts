import type { MarketItem } from './marketDirectory';

/**
 * "Produtos semelhantes" on a product's page (the owner, 2026-10-29: "que os produtos sejam
 * realmente semelhantes"). The candidates are the product's own category (one page of it, the
 * same read the category's page makes); within it each is scored by what makes two products the
 * same kind of thing to a buyer:
 *
 *  - the words of the name — "Smartphone de ecrã dobrável" and "Smartphone dobrável 5G" share
 *    "smartphone" and "dobrável" (accents, case and words like "de" do not count; a word matches
 *    its plural by its first five letters) — the strongest signal;
 *  - the same brand;
 *  - a price in the same range (twice or half the price is still close; ten times is not);
 *  - the same condition (new, like new, used), digital or physical, and the same country.
 *
 * A product that is not on sale, or is this product, is never suggested; one that shares no word,
 * brand or price range with it comes after every one that does. Pure: no I/O, tested on its own.
 */

const STOPWORDS = new Set([
  'de', 'da', 'do', 'das', 'dos', 'e', 'em', 'com', 'para', 'por', 'a', 'o', 'as', 'os', 'um', 'uma',
  'the', 'and', 'with', 'for', 'of', 'in', 'on', 'et', 'le', 'la', 'les', 'des', 'du', 'pour', 'avec',
  'el', 'los', 'las', 'del', 'y', 'con', 'para',
]);

/** The words of a product's name, as comparable stems. */
export function nameStems(name: string): Set<string> {
  return new Set(
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((word) => word.length >= 2 && !STOPWORDS.has(word))
      .map((word) => (word.length > 5 ? word.slice(0, 5) : word)),
  );
}

function overlap(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const word of a) if (b.has(word)) shared += 1;
  // Dice coefficient: one shared word of two counts as much as two of four.
  return (2 * shared) / (a.size + b.size);
}

/** 1 for the same price, falling to 0 at four times (or a quarter of) it. */
function priceCloseness(a: number, b: number): number {
  if (!(a > 0) || !(b > 0)) return 0;
  const distance = Math.abs(Math.log(a / b)) / Math.log(4);
  return Math.max(0, 1 - distance);
}

export interface SimilarProduct {
  item: MarketItem;
  score: number;
}

export function rankSimilarProducts(product: MarketItem, candidates: readonly MarketItem[], limit = 6): SimilarProduct[] {
  const words = nameStems(product.name);
  const brand = product.brand?.trim().toLowerCase() || null;
  const seen = new Set<string>([product.id]);
  const scored: SimilarProduct[] = [];
  for (const candidate of candidates) {
    if (seen.has(candidate.id) || !candidate.available) continue;
    seen.add(candidate.id);
    let score = 50 * overlap(words, nameStems(candidate.name));
    if (brand && candidate.brand?.trim().toLowerCase() === brand) score += 25;
    score += 15 * priceCloseness(product.price, candidate.price);
    if (candidate.condition === product.condition) score += 4;
    if (candidate.isDigital === product.isDigital) score += 3;
    if (product.locationCountry && candidate.locationCountry === product.locationCountry) score += 3;
    scored.push({ item: candidate, score });
  }
  return scored
    .sort((a, b) => b.score - a.score || b.item.salesCount - a.item.salesCount)
    .slice(0, Math.max(0, limit));
}
