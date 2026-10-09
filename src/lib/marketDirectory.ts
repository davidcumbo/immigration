import { supabase } from './supabase';
import { safeHref } from './safeUrl';
import {
  DEFAULT_MARKET_FILTERS,
  isCountryCode,
  isMarketCondition,
  isMarketListingStatus,
  isMarketOrderStatus,
  parseListingMeta,
  parseShippingOptions,
  type MarketBrowseFilters,
  type MarketCondition,
  type MarketDeliveryMethod,
  type MarketListingStatus,
  type MarketOrderStatus,
  type ShippingOption,
} from './marketListing';

export { legacySubcategory, parseListingMeta } from './marketListing';

/**
 * HIMMIH BUY's data as immitrip.com reads it: one call per page of the catalogue, one for a
 * product's page, one for the search's results, one for the buyer's orders. Every product
 * belongs to an organization on HIMMIH Business (migration 20261008120000), and the organization's
 * name and verification travel inside each answer — the social app never joins, never reads
 * the shop's tables, never carries a seller's profile. What the shop manages (products, stock,
 * orders) lives on business.immitrip.com.
 */
export interface MarketOrganization {
  id: string;
  name: string;
  verified: boolean;
  countryCode: string | null;
}

export interface MarketItem {
  id: string;
  name: string;
  price: number;
  category: string;
  displayCategory?: string;
  currency?: string;
  description: string;
  image: string;
  /** The organization that sells it; null only for a product archived before organizations existed. */
  organization: MarketOrganization | null;
  /** The viewer belongs to the organization that sells it. */
  isMine: boolean;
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
  /** Units left, or null when the shop does not count them. */
  stock: number | null;
  status: MarketListingStatus;
  /** On sale right now: active, from an active organization, with HIMMIH BUY open. */
  available: boolean;
}

/** What `market_listing_json` (plus `is_mine` / `available`) returns. */
interface MarketListingRow {
  id: string;
  name: string;
  price: number | string;
  currency?: string | null;
  category: string;
  subcategory?: string | null;
  description?: string | null;
  image: string | null;
  rating: number | string | null;
  sales_count: number | null;
  is_digital: boolean | null;
  status?: string | null;
  condition?: string | null;
  brand?: string | null;
  is_imported?: boolean | null;
  imported_from?: string | null;
  location_country?: string | null;
  location_city?: string | null;
  pickup_available?: boolean | null;
  local_contact?: boolean | null;
  shipping_options?: unknown;
  stock?: number | null;
  organization?: { id: string; name: string; verified?: boolean | null; country_code?: string | null } | null;
  is_mine?: boolean | null;
  available?: boolean | null;
}

/** A stored picture URL reaches an <img> only through the platform's URL check (AGENTS.md). */
export function safeListingImage(value: unknown, fallbackImage: string): string {
  return (typeof value === 'string' && safeHref(value, { allowRelative: true })) || fallbackImage;
}

export function toMarketItem(row: MarketListingRow, fallbackImage: string): MarketItem {
  // The sub-category and currency are columns now; a description that still carries the old
  // suffix (none should) is read the old way.
  const meta = parseListingMeta(row.description, row.category);
  const status = isMarketListingStatus(row.status) ? row.status : 'active';
  return {
    id: row.id,
    name: row.name,
    price: Number(row.price),
    category: row.category,
    displayCategory: row.subcategory || meta.displayCategory,
    currency: row.currency || meta.currency,
    description: meta.description,
    image: safeListingImage(row.image, fallbackImage),
    organization: row.organization
      ? { id: row.organization.id, name: row.organization.name, verified: Boolean(row.organization.verified), countryCode: isCountryCode(row.organization.country_code) ? row.organization.country_code : null }
      : null,
    isMine: Boolean(row.is_mine),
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
    stock: typeof row.stock === 'number' && Number.isFinite(row.stock) ? row.stock : null,
    status,
    available: typeof row.available === 'boolean' ? row.available : status === 'active',
  };
}

function rows(value: unknown): MarketListingRow[] {
  return Array.isArray(value) ? (value as MarketListingRow[]) : [];
}

/** One page of the catalogue under `filters`, applied by the database. A sub-category alone (a string) still works. */
export async function fetchMarketPage(
  range: { from: number; to: number },
  filtersOrSubcategory: MarketBrowseFilters | string,
  fallbackImage: string,
): Promise<MarketItem[]> {
  const filters: MarketBrowseFilters = typeof filtersOrSubcategory === 'string'
    ? { ...DEFAULT_MARKET_FILTERS, subcategory: filtersOrSubcategory }
    : filtersOrSubcategory;
  if (filters.subcategory !== 'all' && !/^[a-z_]+$/.test(filters.subcategory)) return [];
  const { data, error } = await supabase.rpc('market_browse', {
    p_subcategory: filters.subcategory === 'all' ? null : filters.subcategory,
    p_condition: filters.condition === 'all' ? null : filters.condition,
    p_kind: filters.kind === 'all' ? null : filters.kind,
    p_sort: filters.sort,
    p_offset: Math.max(0, range.from),
    p_limit: Math.max(1, range.to - range.from + 1),
  });
  if (error) throw error;
  const payload = (data ?? {}) as { enabled?: boolean; items?: unknown };
  if (payload.enabled === false) return [];
  return rows(payload.items).map((row) => toMarketItem(row, fallbackImage));
}

/** The products a search found (on sale only), for its results. */
export async function fetchMarketItemsByIds(ids: string[], fallbackImage: string): Promise<MarketItem[]> {
  if (ids.length === 0) return [];
  const { data, error } = await supabase.rpc('market_items_by_ids', { p_ids: ids.slice(0, 50) });
  if (error) throw error;
  return rows(data).map((row) => toMarketItem(row, fallbackImage));
}

/** One product for its page, with its description and whether it can be bought right now; null when there is no such product. */
export async function fetchMarketItem(id: string, fallbackImage: string): Promise<MarketItem | null> {
  const { data, error } = await supabase.rpc('market_get_item', { p_item_id: id });
  if (error) throw error;
  return data && typeof data === 'object' && !Array.isArray(data) ? toMarketItem(data as unknown as MarketListingRow, fallbackImage) : null;
}

// ── the buyer's records ──────────────────────────────────────────────────────────────────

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
  quantity: number;
  /** The total paid, in coins. */
  price: number;
  unitPrice: number;
  createdAt: string;
  statusChangedAt: string;
  status: MarketOrderStatus;
  trackingCode: string | null;
  deliveryMethod: MarketDeliveryMethod | null;
  organizationName: string;
  sellerName: string;
  image: string;
  isDigital: boolean;
}

interface PurchaseRow {
  id: string;
  item_id: string | null;
  item_name: string;
  quantity?: number | null;
  price_paid: number | string;
  unit_price?: number | string | null;
  created_at: string;
  status_changed_at?: string | null;
  status?: string | null;
  tracking_code?: string | null;
  delivery_method?: string | null;
  organization?: { name?: string | null } | null;
  seller_name?: string | null;
  image?: string | null;
  is_digital?: boolean | null;
}

const DELIVERY_METHODS: readonly string[] = ['ship', 'pickup', 'local', 'digital'];

/** The viewer's own orders, newest first, each with where it stands. */
export async function fetchMyPurchases(fallbackImage: string): Promise<PurchaseRecord[]> {
  const { data, error } = await supabase.rpc('market_my_purchases');
  if (error) throw error;
  return (Array.isArray(data) ? (data as unknown as PurchaseRow[]) : []).map((d) => ({
    id: d.id,
    itemId: d.item_id ?? null,
    itemName: d.item_name,
    quantity: Math.max(1, Number(d.quantity ?? 1)),
    price: Number(d.price_paid),
    unitPrice: Number(d.unit_price ?? d.price_paid),
    createdAt: d.created_at,
    statusChangedAt: d.status_changed_at ?? d.created_at,
    status: isMarketOrderStatus(d.status) ? d.status : 'paid',
    trackingCode: typeof d.tracking_code === 'string' && d.tracking_code ? d.tracking_code : null,
    deliveryMethod: typeof d.delivery_method === 'string' && DELIVERY_METHODS.includes(d.delivery_method) ? (d.delivery_method as MarketDeliveryMethod) : null,
    organizationName: d.organization?.name ?? '',
    sellerName: d.seller_name ?? '',
    image: safeListingImage(d.image, fallbackImage),
    isDigital: Boolean(d.is_digital),
  }));
}
