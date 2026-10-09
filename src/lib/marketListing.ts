/**
 * The market's vocabulary as immitrip.com uses it. The part both sites share (categories,
 * currencies, condition, status, shipping, countries) lives in src/market/vocabulary.ts and is
 * re-exported here; what follows is the social app's own: the dictionary keys its screens show,
 * the browse filters, and the reading of a description the old form wrote with a suffix.
 */
// Only what immitrip.com reads (the catalogue, a product, the cart, an order); the listing
// form's part of the vocabulary stays with HIMMIH Business.
export {
  MARKET_CATEGORIES, MARKET_CONDITIONS, MARKET_FALLBACK_IMAGE, MARKET_LOW_STOCK, MARKET_ORDER_QUANTITY_MAX,
  countryName, formatCoins, formatListingPrice, isCoins, isCountryCode, isMarketCondition,
  isMarketListingStatus, isMarketOrderStatus, listingPriceParts, parseShippingOptions,
} from '../market/vocabulary';
export type { MarketCondition, MarketDeliveryMethod, MarketListingStatus, MarketOrderStatus, ShippingOption } from '../market/vocabulary';
import { MARKET_CATEGORIES, MARKET_COIN_ID, type MarketCondition, type MarketOrderStatus } from '../market/vocabulary';

// ── categories, as the social dictionary names them ───────────────────────────────────────

/** The sub-category a listing without one shows, from its database category. */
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

/**
 * The category labels in the dictionaries open with a pictogram ("👟 Ténis & Sapatilhas"); the
 * platform's screens carry no emoji (design system), so the chips and selects show the words.
 */
export function stripLeadingEmoji(label: string): string {
  return label.replace(/^(?:\p{Extended_Pictographic}|\p{Emoji_Component}|️|‍)+\s*/u, '').trim() || label;
}

export function categoryLabelKey(displayCategory: string | undefined, dbCategory: string): string {
  const id = displayCategory || legacySubcategory(dbCategory);
  return MARKET_CATEGORIES.find((c) => c.id === id)?.labelKey ?? 'catOtherProductsPlain';
}

/** A category's own page (owner's rule, 2026-10-09): its products and its search. */
export function marketCategoryPath(categoryId: string): string {
  return `/market/category/${encodeURIComponent(categoryId)}`;
}

/**
 * A listing the old form wrote carried its sub-category and currency at the END of the
 * description — "…\n\n[cat:tenis_sapatilhas][cur:E]". The database read those back into their own
 * columns (migration 20261008120000); this stays for any text that still carries the suffix.
 */
export function parseListingMeta(rawDescription: string | null | undefined, dbCategory: string): {
  description: string;
  displayCategory: string;
  currency: string;
} {
  let description = rawDescription ?? '';
  let displayCategory = legacySubcategory(dbCategory);
  let currency = MARKET_COIN_ID;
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
      currency = cur[1];
      description = description.replace(/\s*\[cur:[A-Z]+\]$/, '');
    }
  }
  return { description, displayCategory, currency };
}

// ── condition and order status, as the social dictionary names them ───────────────────────

export const CONDITION_LABEL_KEY: Record<MarketCondition, string> = {
  new: 'marketConditionNew',
  like_new: 'marketConditionLikeNew',
  used: 'marketConditionUsed',
  refurbished: 'marketConditionRefurbished',
};

export const ORDER_STATUS_LABEL_KEY: Record<MarketOrderStatus, string> = {
  paid: 'marketOrderPaid',
  processing: 'marketOrderProcessing',
  shipped: 'marketOrderShipped',
  delivered: 'marketOrderDelivered',
  cancelled: 'marketOrderCancelled',
};

// ── browse filters ────────────────────────────────────────────────────────────────────────

export const MARKET_SORTS = ['newest', 'best_selling', 'price_asc', 'price_desc'] as const;
export type MarketSort = (typeof MARKET_SORTS)[number];

export const SORT_LABEL_KEY: Record<MarketSort, string> = {
  newest: 'marketSortNewest',
  best_selling: 'marketSortBestSelling',
  price_asc: 'marketSortPriceAsc',
  price_desc: 'marketSortPriceDesc',
};

export const MARKET_KINDS = ['all', 'physical', 'digital'] as const;
export type MarketKind = (typeof MARKET_KINDS)[number];

export interface MarketBrowseFilters {
  subcategory: string;
  sort: MarketSort;
  condition: MarketCondition | 'all';
  kind: MarketKind;
}

export const DEFAULT_MARKET_FILTERS: MarketBrowseFilters = { subcategory: 'all', sort: 'newest', condition: 'all', kind: 'all' };

export function isMarketSort(value: unknown): value is MarketSort {
  return typeof value === 'string' && (MARKET_SORTS as readonly string[]).includes(value);
}

export function isMarketKind(value: unknown): value is MarketKind {
  return typeof value === 'string' && (MARKET_KINDS as readonly string[]).includes(value);
}

/** The filters a search result must still pass (the database applied them while browsing). */
export function matchesMarketFilters(
  item: { displayCategory?: string; category: string; condition: MarketCondition; isDigital: boolean },
  filters: MarketBrowseFilters,
): boolean {
  if (filters.subcategory !== 'all' && (item.displayCategory || item.category) !== filters.subcategory) return false;
  if (filters.condition !== 'all' && item.condition !== filters.condition) return false;
  if (filters.kind === 'digital' && !item.isDigital) return false;
  if (filters.kind === 'physical' && item.isDigital) return false;
  return true;
}
