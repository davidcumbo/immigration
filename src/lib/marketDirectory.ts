import { supabase } from './supabase';
import { safeHref } from './safeUrl';
import {
  DEFAULT_MARKET_FILTERS,
  isCountryCode,
  isMarketCondition,
  legacyDbCategoryFor,
  parseListingMeta,
  parseShippingOptions,
  type MarketBrowseFilters,
  type MarketCondition,
  type ShippingOption,
} from './marketListing';

export { legacySubcategory, parseListingMeta } from './marketListing';

/**
 * The market's data, a page at a time (hooks/useDirectoryList.ts): the browse tab (active
 * listings, in the order and under the filters chosen), the seller's own shop (all their
 * listings), and one listing for its page. It used to read every listing on every visit and
 * filter in the browser.
 *
 * A listing's sub-category and currency live at the END of its description —
 * "…\n\n[cat:tenis_sapatilhas][cur:E]", written by the sell form — and a listing without that
 * suffix takes its sub-category from the database category (`legacySubcategory`). The browse
 * filter applies that same rule in the database (`subcategoryFilter`). The listing's other
 * details (condition, origin, delivery) are real columns since migration 20261007160000.
 */
export const MARKET_COLUMNS = 'id, name, price, category, description, image, seller_id, rating, sales_count, is_digital, status, created_at, '
  + 'condition, brand, is_imported, imported_from, location_country, location_city, pickup_available, local_contact, shipping_options, '
  + 'seller:profiles(id, full_name, username, avatar_url)';

export interface MarketItem {
  id: string;
  name: string;
  price: number;
  category: string;
  displayCategory?: string;
  currency?: string;
  description: string;
  image: string;
  seller: {
    name: string;
    avatar?: string;
    id: string;
  };
  /** The listing's own rating, or null when it has none — never a default. */
  rating: number | null;
  salesCount: number;
  isDigital: boolean;
  condition: MarketCondition;
  brand: string | null;
  isImported: boolean;
  /** ISO 3166-1 alpha-2, when the seller said where it was imported from. */
  importedFrom: string | null;
  /** Where the product is now: ISO country, free-text city. */
  locationCountry: string | null;
  locationCity: string | null;
  pickupAvailable: boolean;
  /** Someone in the country hands the product over while the seller is abroad. */
  localContact: boolean;
  shipping: ShippingOption[];
}

interface MarketRow {
  id: string;
  name: string;
  price: number | string;
  category: string;
  description: string | null;
  image: string | null;
  seller_id: string;
  rating: number | string | null;
  sales_count: number | null;
  is_digital: boolean | null;
  condition?: string | null;
  brand?: string | null;
  is_imported?: boolean | null;
  imported_from?: string | null;
  location_country?: string | null;
  location_city?: string | null;
  pickup_available?: boolean | null;
  local_contact?: boolean | null;
  shipping_options?: unknown;
  seller: { id: string; full_name: string | null; username: string | null; avatar_url: string | null } | null;
}

/** A stored picture URL reaches an <img> only through the platform's URL check (AGENTS.md). */
export function safeListingImage(value: unknown, fallbackImage: string): string {
  return (typeof value === 'string' && safeHref(value, { allowRelative: true })) || fallbackImage;
}

export function toMarketItem(row: MarketRow, fallbackImage: string): MarketItem {
  const meta = parseListingMeta(row.description, row.category);
  return {
    id: row.id,
    name: row.name,
    price: Number(row.price),
    category: row.category,
    displayCategory: meta.displayCategory,
    currency: meta.currency,
    description: meta.description,
    image: safeListingImage(row.image, fallbackImage),
    seller: {
      id: row.seller_id,
      name: row.seller?.full_name || row.seller?.username || 'Emigrante',
      avatar: row.seller?.avatar_url ?? undefined,
    },
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    salesCount: row.sales_count || 0,
    isDigital: Boolean(row.is_digital),
    condition: isMarketCondition(row.condition) ? row.condition : 'new',
    brand: typeof row.brand === 'string' && row.brand.trim() ? row.brand : null,
    isImported: Boolean(row.is_imported),
    importedFrom: isCountryCode(row.imported_from) ? row.imported_from : null,
    locationCountry: isCountryCode(row.location_country) ? row.location_country : null,
    locationCity: typeof row.location_city === 'string' && row.location_city.trim() ? row.location_city : null,
    pickupAvailable: Boolean(row.pickup_available),
    localContact: Boolean(row.local_contact),
    shipping: parseShippingOptions(row.shipping_options),
  };
}

export function matchesSubcategory(item: Pick<MarketItem, 'displayCategory' | 'category'>, subcategory: string): boolean {
  return subcategory === 'all' || (item.displayCategory || item.category) === subcategory;
}

/**
 * The browse filter for one sub-category, as a PostgREST `or`: the listings whose suffix names it,
 * and — for the five sub-categories a database category maps to — the listings without a suffix
 * in that database category. `_` (any one character) stands for the `:` the value grammar
 * reserves; a sub-category is a lowercase key, checked here, so nothing else reaches the pattern.
 */
export function subcategoryFilter(subcategory: string): string | null {
  if (!/^[a-z_]+$/.test(subcategory)) return null;
  const suffix = `description.like.*[cat_${subcategory}]*`;
  const legacy = legacyDbCategoryFor(subcategory);
  return legacy ? `${suffix},and(category.eq.${legacy},description.not.like.*[cat_*)` : suffix;
}

/** The order each sort means — `id` last, so a page boundary is never ambiguous. */
export const MARKET_SORT_ORDER: Record<MarketBrowseFilters['sort'], ReadonlyArray<readonly [column: string, ascending: boolean]>> = {
  newest: [['created_at', false], ['id', false]],
  best_selling: [['sales_count', false], ['created_at', false], ['id', false]],
  price_asc: [['price', true], ['id', true]],
  price_desc: [['price', false], ['id', false]],
};

/** One page of the market under `filters`. A sub-category alone (a string) still works. */
export async function fetchMarketPage(
  range: { from: number; to: number },
  filtersOrSubcategory: MarketBrowseFilters | string,
  fallbackImage: string,
): Promise<MarketItem[]> {
  const filters: MarketBrowseFilters = typeof filtersOrSubcategory === 'string'
    ? { ...DEFAULT_MARKET_FILTERS, subcategory: filtersOrSubcategory }
    : filtersOrSubcategory;
  let query = supabase.from('market_items').select(MARKET_COLUMNS).eq('status', 'active');
  const filter = filters.subcategory === 'all' ? null : subcategoryFilter(filters.subcategory);
  if (filters.subcategory !== 'all' && !filter) return [];
  if (filter) query = query.or(filter);
  if (filters.condition !== 'all') query = query.eq('condition', filters.condition);
  if (filters.kind !== 'all') query = query.eq('is_digital', filters.kind === 'digital');
  const [[firstColumn, firstAscending], ...rest] = MARKET_SORT_ORDER[filters.sort] ?? MARKET_SORT_ORDER.newest;
  let ordered = query.order(firstColumn, { ascending: firstAscending });
  for (const [column, ascending] of rest) ordered = ordered.order(column, { ascending });
  const { data, error } = await ordered.range(range.from, range.to);
  if (error) throw error;
  return ((data ?? []) as unknown as MarketRow[]).map((row) => toMarketItem(row, fallbackImage));
}

export async function fetchMarketItemsByIds(ids: string[], fallbackImage: string): Promise<MarketItem[]> {
  const { data, error } = await supabase.from('market_items').select(MARKET_COLUMNS).eq('status', 'active').in('id', ids);
  if (error) throw error;
  return ((data ?? []) as unknown as MarketRow[]).map((row) => toMarketItem(row, fallbackImage));
}

/** The seller's own listings, every status (RLS shows a seller theirs), newest first. */
export async function fetchMyMarketItems(range: { from: number; to: number }, sellerId: string, fallbackImage: string): Promise<MarketItem[]> {
  const { data, error } = await supabase
    .from('market_items')
    .select(MARKET_COLUMNS)
    .eq('seller_id', sellerId)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(range.from, range.to);
  if (error) throw error;
  return ((data ?? []) as unknown as MarketRow[]).map((row) => toMarketItem(row, fallbackImage));
}

/** How many listings the seller has — the shop's count, not the length of the page shown. */
export async function countMyMarketItems(sellerId: string): Promise<number> {
  const { count, error } = await supabase.from('market_items').select('id', { count: 'exact', head: true }).eq('seller_id', sellerId);
  if (error) throw error;
  return count ?? 0;
}

/** One listing for its page — whatever page of the market was loaded. */
export async function fetchMarketItem(id: string, fallbackImage: string): Promise<MarketItem | null> {
  const { data, error } = await supabase.from('market_items').select(MARKET_COLUMNS).eq('id', id).maybeSingle();
  if (error) throw error;
  return data ? toMarketItem(data as unknown as MarketRow, fallbackImage) : null;
}

// ── the buyer's and the seller's records ─────────────────────────────────────────────────

export interface MarketWallet {
  balance: number;
  totalSpent: number;
  totalEarned: number;
}

/** The viewer's wallet; null until the server-side trigger has opened one. */
export async function fetchMarketWallet(viewerId: string): Promise<MarketWallet | null> {
  const { data, error } = await supabase
    .from('market_wallets')
    .select('balance, total_spent, total_earned')
    .eq('id', viewerId)
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return { balance: Number(data.balance), totalSpent: Number(data.total_spent || 0), totalEarned: Number(data.total_earned || 0) };
}

export interface PurchaseRecord {
  id: string;
  itemId: string | null;
  itemName: string;
  price: number;
  createdAt: string;
  sellerName: string;
  image: string;
  isDigital: boolean;
}

export async function fetchMyPurchases(buyerId: string, fallbackImage: string): Promise<PurchaseRecord[]> {
  const { data, error } = await supabase
    .from('market_purchases')
    .select('id, item_id, item_name, price_paid, is_digital, created_at, seller:profiles!market_purchases_seller_id_fkey(full_name, username), item:market_items(image)')
    .eq('buyer_id', buyerId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []).map((d: any) => ({
    id: d.id,
    itemId: d.item_id ?? null,
    itemName: d.item_name,
    price: Number(d.price_paid),
    createdAt: d.created_at,
    sellerName: d.seller?.full_name || d.seller?.username || '',
    image: safeListingImage(d.item?.image, fallbackImage),
    isDigital: Boolean(d.is_digital),
  }));
}

export interface SaleRecord {
  id: string;
  itemName: string;
  price: number;
  createdAt: string;
  buyerName: string;
}

export async function fetchMySales(sellerId: string): Promise<SaleRecord[]> {
  const { data, error } = await supabase
    .from('market_purchases')
    .select('id, item_name, price_paid, created_at, buyer:profiles!market_purchases_buyer_id_fkey(full_name, username)')
    .eq('seller_id', sellerId)
    .order('created_at', { ascending: false })
    .limit(100);
  if (error) throw error;
  return (data ?? []).map((d: any) => ({
    id: d.id,
    itemName: d.item_name,
    price: Number(d.price_paid),
    createdAt: d.created_at,
    buyerName: d.buyer?.full_name || d.buyer?.username || '',
  }));
}
