/**
 * Which HIMMIH BUY products fit what a member asks for.
 *
 * The products come from market_browse through the platform cache (worker/cache/panfiloPlatform.ts):
 * on sale, from active and verified organizations, the same for everyone. Here they are ranked for
 * one member: the words asked ("adaptador de tomada", "cartão SIM"), a category, the member's
 * destination (a product already in that country, a digital one that needs no shipping, one the
 * seller ships), a city, a price ceiling, and the seller's verification.
 *
 * Every reason is a code the page translates, never prose from a model. Pure: no I/O.
 */
import { foldWords } from "../jobs/matching";

export interface MatchableProduct {
  id: string;
  name: string;
  price: number | null;
  currency: string | null;
  category: string | null;
  subcategory: string | null;
  brand: string | null;
  condition: string | null;
  digital: boolean;
  /** ISO country where the product is now, or null. */
  location_country: string | null;
  location_city: string | null;
  organization: { id: string; name: string; verified: boolean; country_code: string | null } | null;
  rating: number | null;
  sales_count: number;
  stock: number | null;
  /** The seller lists at least one shipping option. */
  ships: boolean;
}

export interface ProductMatchProfile {
  destinationCode: string | null;
  cityWords: readonly string[];
  queryWords: readonly string[];
  /** A category or sub-category key ("tenis_sapatilhas"), when asked. */
  category: string | null;
  /** True: digital products only; false: physical only; null: both. */
  digital: boolean | null;
  maxPrice: number | null;
}

export type ProductMatchReason = "name_match" | "category_match" | "in_destination" | "digital" | "ships" | "in_city" | "verified_seller";

export interface ProductMatch {
  product: MatchableProduct;
  score: number;
  reasons: ProductMatchReason[];
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO = /^[A-Z]{2}$/;

function cleanText(value: unknown, max: number): string | null {
  return typeof value === "string" && value.trim() ? value.trim().slice(0, max) : null;
}

function iso(value: unknown): string | null {
  const code = cleanText(value, 2)?.toUpperCase() ?? null;
  return code && ISO.test(code) ? code : null;
}

function amount(value: unknown): number | null {
  const n = typeof value === "number" ? value : typeof value === "string" ? Number(value) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : null;
}

/** A cached market_browse item → the shape the ranking reads; null when it is not a product on sale. */
export function toMatchableProduct(row: Record<string, unknown>): MatchableProduct | null {
  if (typeof row.id !== "string" || !UUID.test(row.id)) return null;
  const name = cleanText(row.name, 160);
  if (!name) return null;
  if (typeof row.status === "string" && row.status !== "active") return null;
  const organization = row.organization && typeof row.organization === "object" ? row.organization as Record<string, unknown> : null;
  return {
    id: row.id,
    name,
    price: amount(row.price),
    currency: cleanText(row.currency, 5)?.toUpperCase() ?? null,
    category: cleanText(row.category, 40),
    subcategory: cleanText(row.subcategory, 40),
    brand: cleanText(row.brand, 60),
    condition: cleanText(row.condition, 20),
    digital: row.is_digital === true,
    location_country: iso(row.location_country),
    location_city: cleanText(row.location_city, 80),
    organization: organization && typeof organization.id === "string" && typeof organization.name === "string"
      ? { id: organization.id, name: organization.name.slice(0, 120), verified: organization.verified === true, country_code: iso(organization.country_code) }
      : null,
    rating: amount(row.rating),
    sales_count: Math.max(0, Math.trunc(amount(row.sales_count) ?? 0)),
    stock: typeof row.stock === "number" && Number.isFinite(row.stock) ? Math.trunc(row.stock) : null,
    ships: Array.isArray(row.shipping_options) && row.shipping_options.length > 0,
  };
}

function nameMatches(product: MatchableProduct, queryWords: readonly string[]): boolean {
  const words = queryWords.filter((word) => word.length >= 3);
  if (words.length === 0) return false;
  const haystack = [...foldWords(product.name), ...foldWords(product.brand), ...foldWords(product.subcategory), ...foldWords(product.category)];
  return words.every((word) => haystack.some((candidate) => candidate.startsWith(word)));
}

function scoreProduct(product: MatchableProduct, profile: ProductMatchProfile): ProductMatch | null {
  if (profile.maxPrice !== null && product.price !== null && product.price > profile.maxPrice) return null;
  if (profile.digital !== null && product.digital !== profile.digital) return null;
  const reasons: ProductMatchReason[] = [];
  let score = 0;
  if (profile.category !== null) {
    if (product.subcategory !== profile.category && product.category !== profile.category) return null;
    reasons.push("category_match");
    score += 30;
  }
  if (profile.queryWords.length > 0) {
    // The member named what they want: a product that is not it is not an answer.
    if (!nameMatches(product, profile.queryWords)) return null;
    reasons.push("name_match");
    score += 40;
  }
  if (profile.destinationCode !== null && product.location_country === profile.destinationCode) {
    reasons.push("in_destination");
    score += 25;
  } else if (product.digital) {
    reasons.push("digital");
    score += 15;
  } else if (product.ships) {
    reasons.push("ships");
    score += 5;
  }
  const cityWords = foldWords(product.location_city);
  if (profile.cityWords.length > 0 && profile.cityWords.every((word) => cityWords.includes(word))) {
    reasons.push("in_city");
    score += 10;
  }
  if (product.organization?.verified) {
    reasons.push("verified_seller");
    score += 5;
  }
  // Tie-break on what buyers already said: sales, then rating.
  score += Math.min(product.sales_count, 10_000) / 10_000 + (product.rating ?? 0) / 100;
  return { product, score, reasons };
}

/** The products that fit, best first; one that is not what was asked for is left out. */
export function rankProducts(products: readonly MatchableProduct[], profile: ProductMatchProfile, limit = 10): ProductMatch[] {
  return products
    .map((product) => scoreProduct(product, profile))
    .filter((match): match is ProductMatch => match !== null)
    .sort((a, b) => b.score - a.score || a.product.name.localeCompare(b.product.name))
    .slice(0, Math.max(1, Math.min(limit, 50)));
}
