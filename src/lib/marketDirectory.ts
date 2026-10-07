import { supabase } from './supabase';

/**
 * The market's data, a page at a time (hooks/useDirectoryList.ts): the browse tab (active
 * listings, newest first), the seller's own shop (all their listings), and one listing for its
 * page. It used to read every listing on every visit and filter in the browser.
 *
 * A listing's sub-category and currency live at the END of its description —
 * "…\n\n[cat:tenis_sapatilhas][cur:E]", written by the listing form — and a listing without that
 * suffix takes its sub-category from the database category (`legacySubcategory`). The browse
 * filter applies that same rule in the database (`subcategoryFilter`).
 */
export const MARKET_COLUMNS = 'id, name, price, category, description, image, seller_id, rating, sales_count, is_digital, status, created_at, seller:profiles(id, full_name, username, avatar_url)';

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
}

/** The sub-category a listing without the suffix shows, from its database category. */
const LEGACY_SUBCATEGORY: Readonly<Record<string, string>> = {
  apparel: 'tenis_sapatilhas',
  art: 'telemoveis_tecnologia',
  guides: 'moda_masculina',
  services: 'moda_feminina',
  gastronomy: 'relogios_acessorios',
};

export function legacySubcategory(dbCategory: string): string {
  return LEGACY_SUBCATEGORY[dbCategory] ?? dbCategory;
}

/** The description without its bookkeeping suffix, and what the suffix said. */
export function parseListingMeta(rawDescription: string | null | undefined, dbCategory: string): {
  description: string;
  displayCategory: string;
  currency: string;
} {
  let description = rawDescription ?? '';
  let displayCategory = legacySubcategory(dbCategory);
  let currency = 'E';
  const both = description.match(/\[cat:([a-z_]+)\]\[cur:([A-Z]+)\]$/);
  if (both) {
    displayCategory = both[1];
    currency = both[2];
    description = description.replace(/\s*\[cat:[a-z_]+\]\[cur:[A-Z]+\]$/, '');
  } else {
    const cat = description.match(/\[cat:([a-z_]+)\]$/);
    if (cat) {
      displayCategory = cat[1];
      description = description.replace(/\s*\[cat:[a-z_]+\]$/, '');
    }
    const cur = description.match(/\[cur:([A-Z]+)\]$/);
    if (cur) {
      // The capture group is the first one (this read [2] and lost the currency).
      currency = cur[1];
      description = description.replace(/\s*\[cur:[A-Z]+\]$/, '');
    }
  }
  return { description, displayCategory, currency };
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
  seller: { id: string; full_name: string | null; username: string | null; avatar_url: string | null } | null;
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
    image: row.image || fallbackImage,
    seller: {
      id: row.seller_id,
      name: row.seller?.full_name || row.seller?.username || 'Emigrante',
      avatar: row.seller?.avatar_url ?? undefined,
    },
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    salesCount: row.sales_count || 0,
    isDigital: Boolean(row.is_digital),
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
  const legacy = Object.entries(LEGACY_SUBCATEGORY).find(([, sub]) => sub === subcategory)?.[0];
  return legacy ? `${suffix},and(category.eq.${legacy},description.not.like.*[cat_*)` : suffix;
}

export async function fetchMarketPage(range: { from: number; to: number }, subcategory: string, fallbackImage: string): Promise<MarketItem[]> {
  let query = supabase.from('market_items').select(MARKET_COLUMNS).eq('status', 'active');
  const filter = subcategory === 'all' ? null : subcategoryFilter(subcategory);
  if (subcategory !== 'all' && !filter) return [];
  if (filter) query = query.or(filter);
  const { data, error } = await query
    .order('created_at', { ascending: false })
    .order('id', { ascending: false })
    .range(range.from, range.to);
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
