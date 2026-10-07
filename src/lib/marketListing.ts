import { COIN_CURRENCY_ID, COIN_SYMBOL } from './panfiloCoins';

/**
 * The market listing's vocabulary — categories, currencies, condition, delivery — shared by the
 * browse grid, the listing page, the sell form, the Guardados tile and the tests. Pure: no
 * Supabase import, so the Guardados chunk that draws a saved product stays as light as it is.
 *
 * What the database holds (migration 20261007160000): `condition`, `brand`, `is_imported` +
 * `imported_from`, `location_country` + `location_city`, `pickup_available`, `local_contact`
 * and `shipping_options` — a JSON list of {to, price, days}, validated there by
 * `market_shipping_options_valid`. The client checks the same rules first (below) so it can
 * say so before a round trip; the database is the authority.
 */

// ── categories ────────────────────────────────────────────────────────────────────────────

export type MarketDbCategory = 'apparel' | 'art' | 'guides' | 'services' | 'gastronomy';

/** The sub-category the sell form offers; `dbCategory` is the coarse column the table checks. */
export const MARKET_CATEGORIES: ReadonlyArray<{ id: string; dbCategory: MarketDbCategory; labelKey: string }> = [
  { id: 'tenis_sapatilhas', dbCategory: 'apparel', labelKey: 'catSneakers' },
  { id: 'telemoveis_tecnologia', dbCategory: 'art', labelKey: 'catPhones' },
  { id: 'moda_masculina', dbCategory: 'guides', labelKey: 'catMensFashion' },
  { id: 'moda_feminina', dbCategory: 'services', labelKey: 'catWomensFashion' },
  { id: 'relogios_acessorios', dbCategory: 'gastronomy', labelKey: 'catWatches' },
  { id: 'computadores_tablets', dbCategory: 'art', labelKey: 'catComputers' },
  { id: 'eletrodomesticos_cozinha', dbCategory: 'gastronomy', labelKey: 'catAppliances' },
  { id: 'perfumes_cosmeticos', dbCategory: 'services', labelKey: 'catPerfumes' },
  { id: 'saude_suplementos', dbCategory: 'services', labelKey: 'catHealth' },
  { id: 'desporto_fitness', dbCategory: 'apparel', labelKey: 'catSports' },
  { id: 'consolas_jogos', dbCategory: 'art', labelKey: 'catGaming' },
  { id: 'joias_bijuteria', dbCategory: 'guides', labelKey: 'catJewellery' },
  { id: 'livros_ebooks', dbCategory: 'guides', labelKey: 'catBooks' },
  { id: 'casa_jardim_decoracao', dbCategory: 'gastronomy', labelKey: 'catHomeGarden' },
  { id: 'malas_mochilas', dbCategory: 'apparel', labelKey: 'catBags' },
  { id: 'calcado_feminino', dbCategory: 'apparel', labelKey: 'catWomensFootwear' },
  { id: 'auscultadores_colunas', dbCategory: 'art', labelKey: 'catHeadphones' },
  { id: 'brinquedos_hobbies', dbCategory: 'art', labelKey: 'catToys' },
  { id: 'animais_estimacao', dbCategory: 'gastronomy', labelKey: 'catPets' },
  { id: 'ferramentas_bricolage', dbCategory: 'services', labelKey: 'catTools' },
  { id: 'camaras_fotografia', dbCategory: 'art', labelKey: 'catCameras' },
  { id: 'acessorios_carros', dbCategory: 'services', labelKey: 'catCarAccessories' },
  { id: 'oculos_acessorios', dbCategory: 'apparel', labelKey: 'catGlasses' },
  { id: 'bebes_criancas', dbCategory: 'guides', labelKey: 'catBabies' },
  { id: 'outros', dbCategory: 'apparel', labelKey: 'catOtherProducts' },
];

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

/** The database category a sub-category without a suffix maps from, if any. */
export function legacyDbCategoryFor(subcategory: string): string | undefined {
  return Object.entries(LEGACY_SUBCATEGORY).find(([, sub]) => sub === subcategory)?.[0];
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

/**
 * A listing's sub-category and currency live at the END of its description —
 * "…\n\n[cat:tenis_sapatilhas][cur:E]", written by the sell form. A listing without the suffix
 * takes its sub-category from the database category.
 */
export function parseListingMeta(rawDescription: string | null | undefined, dbCategory: string): {
  description: string;
  displayCategory: string;
  currency: string;
} {
  let description = rawDescription ?? '';
  let displayCategory = legacySubcategory(dbCategory);
  let currency = COIN_CURRENCY_ID;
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

export function withListingMeta(description: string, subcategory: string, currency: string): string {
  return `${description}\n\n[cat:${subcategory}][cur:${currency}]`;
}

// ── currencies ────────────────────────────────────────────────────────────────────────────

export interface MarketCurrency {
  id: string;
  symbol: string;
  labelKey: string;
  /** Coins per unit of this currency: a price in coins is `amount * rate`. */
  rate: number;
}

export const MARKET_CURRENCIES: readonly MarketCurrency[] = [
  { id: COIN_CURRENCY_ID, symbol: COIN_SYMBOL, labelKey: 'currencyEmigrantCoins', rate: 1 },
  { id: 'EUR', symbol: '€', labelKey: 'currencyEur', rate: 10 },
  { id: 'USD', symbol: '$', labelKey: 'currencyUsd', rate: 9.5 },
  { id: 'GBP', symbol: '£', labelKey: 'currencyGbp', rate: 12 },
  { id: 'CHF', symbol: 'CHF', labelKey: 'currencyChf', rate: 10.5 },
  { id: 'BRL', symbol: 'R$', labelKey: 'currencyBrl', rate: 1.6 },
  { id: 'AOA', symbol: 'Kz', labelKey: 'currencyAoa', rate: 0.01 },
  { id: 'XOF', symbol: 'FCFA', labelKey: 'currencyXof', rate: 0.015 },
  { id: 'MZN', symbol: 'MT', labelKey: 'currencyMzn', rate: 0.14 },
  { id: 'CAD', symbol: 'C$', labelKey: 'currencyCad', rate: 7 },
  { id: 'AUD', symbol: 'A$', labelKey: 'currencyAud', rate: 6.5 },
  { id: 'JPY', symbol: '¥', labelKey: 'currencyJpy', rate: 0.06 },
];

export function currencyOf(id: string | undefined | null): MarketCurrency {
  return MARKET_CURRENCIES.find((c) => c.id === id) ?? MARKET_CURRENCIES[0];
}

export function isCoins(currencyId: string | undefined | null): boolean {
  return !currencyId || currencyId === COIN_CURRENCY_ID;
}

/** A price stored in coins, as the listing's own currency shows it: `{ symbol, amount }`. */
export function listingPriceParts(priceInCoins: number, currencyId: string | undefined | null): { symbol: string; amount: string } {
  const currency = currencyOf(currencyId);
  const value = priceInCoins / currency.rate;
  return { symbol: currency.symbol, amount: value.toFixed(isCoins(currencyId) ? 1 : 2) };
}

export function formatListingPrice(priceInCoins: number, currencyId: string | undefined | null): string {
  const { symbol, amount } = listingPriceParts(priceInCoins, currencyId);
  return `${symbol} ${amount}`;
}

export function formatCoins(priceInCoins: number): string {
  return `${COIN_SYMBOL} ${priceInCoins.toFixed(1)}`;
}

// ── condition ─────────────────────────────────────────────────────────────────────────────

export const MARKET_CONDITIONS = ['new', 'like_new', 'used', 'refurbished'] as const;
export type MarketCondition = (typeof MARKET_CONDITIONS)[number];

export const CONDITION_LABEL_KEY: Record<MarketCondition, string> = {
  new: 'marketConditionNew',
  like_new: 'marketConditionLikeNew',
  used: 'marketConditionUsed',
  refurbished: 'marketConditionRefurbished',
};

export function isMarketCondition(value: unknown): value is MarketCondition {
  return typeof value === 'string' && (MARKET_CONDITIONS as readonly string[]).includes(value);
}

// ── shipping ──────────────────────────────────────────────────────────────────────────────

/**
 * One destination the seller ships to. `price` is in coins, like the listing price. A type
 * literal, not an interface, so a list of them is assignable to the column's `Json` type.
 */
export type ShippingOption = {
  to: string;
  price: number;
  days: number;
};

/** Mirrored from `market_shipping_options_valid` (migration 20261007160000). */
export const SHIPPING_LIMITS = { options: 12, maxDays: 180, maxPrice: 1_000_000 } as const;

export type ShippingProblem = 'count' | 'country' | 'duplicate' | 'price' | 'days';

export function isCountryCode(value: unknown): value is string {
  return typeof value === 'string' && /^[A-Z]{2}$/.test(value);
}

function isShippingOption(value: unknown): value is ShippingOption {
  if (typeof value !== 'object' || value === null) return false;
  const o = value as Record<string, unknown>;
  return isCountryCode(o.to)
    && typeof o.price === 'number' && Number.isFinite(o.price) && o.price >= 0 && o.price <= SHIPPING_LIMITS.maxPrice
    && typeof o.days === 'number' && Number.isInteger(o.days) && o.days >= 1 && o.days <= SHIPPING_LIMITS.maxDays;
}

/** The first rule a list breaks, or null when the database would accept it. */
export function validateShippingOptions(options: ReadonlyArray<Partial<ShippingOption>>): ShippingProblem | null {
  if (options.length > SHIPPING_LIMITS.options) return 'count';
  const seen = new Set<string>();
  for (const option of options) {
    if (!isCountryCode(option.to)) return 'country';
    if (seen.has(option.to)) return 'duplicate';
    seen.add(option.to);
    if (typeof option.price !== 'number' || !Number.isFinite(option.price) || option.price < 0 || option.price > SHIPPING_LIMITS.maxPrice) return 'price';
    if (typeof option.days !== 'number' || !Number.isInteger(option.days) || option.days < 1 || option.days > SHIPPING_LIMITS.maxDays) return 'days';
  }
  return null;
}

/** The read side: whatever the column holds, as options — anything malformed is left out. */
export function parseShippingOptions(value: unknown): ShippingOption[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isShippingOption).map((o) => ({ to: o.to, price: o.price, days: o.days }));
}

/** What the sell form holds for one destination before it is checked. */
export interface ShippingDraft {
  to: string;
  /** As typed, in the listing's currency. */
  price: string;
  days: string;
}

/** Drafts → options in coins, or the first problem. An empty draft row is ignored. */
export function shippingOptionsFromDrafts(drafts: readonly ShippingDraft[], rate: number):
  { options: ShippingOption[]; problem: ShippingProblem | null } {
  const filled = drafts.filter((d) => d.to || d.price.trim() || d.days.trim());
  const options = filled.map((d) => {
    const price = d.price.trim() === '' ? 0 : Number(d.price.replace(',', '.'));
    const days = Number(d.days.trim());
    return {
      to: d.to,
      price: Number.isFinite(price) ? Math.round(price * rate * 100) / 100 : Number.NaN,
      days: Number.isFinite(days) ? days : Number.NaN,
    };
  });
  return { options, problem: validateShippingOptions(options) };
}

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

// ── countries ─────────────────────────────────────────────────────────────────────────────

/**
 * ISO 3166-1 alpha-2, the inhabited ones (no Antarctica, no uninhabited islands) plus XK. Names
 * come from the browser's own CLDR data (Intl.DisplayNames) in the reader's language — nothing
 * to download — and fall back to the code where a browser has no name for one.
 */
export const MARKET_COUNTRY_CODES: readonly string[] = (
  'AD AE AF AG AI AL AM AO AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BW BY BZ '
  + 'CA CD CF CG CH CI CK CL CM CN CO CR CU CV CW CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR '
  + 'GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GT GU GW GY HK HN HR HT HU ID IE IL IM IN IQ IR IS IT JE JM JO JP '
  + 'KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ '
  + 'MR MS MT MU MV MW MX MY MZ NA NC NE NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PR PS PT PW PY QA RE '
  + 'RO RS RU RW SA SB SC SD SE SG SH SI SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TG TH TJ TK TL TM TN TO TR TT '
  + 'TV TW TZ UA UG US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'
).split(' ');

const regionNames = new Map<string, Intl.DisplayNames | null>();

function regions(language: string): Intl.DisplayNames | null {
  if (!regionNames.has(language)) {
    try {
      regionNames.set(language, new Intl.DisplayNames([language], { type: 'region' }));
    } catch {
      regionNames.set(language, null);
    }
  }
  return regionNames.get(language) ?? null;
}

export function countryName(language: string, code: string | null | undefined): string {
  if (!isCountryCode(code)) return '';
  try {
    return regions(language)?.of(code) ?? code;
  } catch {
    return code;
  }
}

const optionCache = new Map<string, ReadonlyArray<{ code: string; name: string }>>();

/** Every country, named in `language` and sorted by that name — once per language per session. */
export function countryOptions(language: string): ReadonlyArray<{ code: string; name: string }> {
  let options = optionCache.get(language);
  if (!options) {
    const collator = new Intl.Collator(language);
    options = MARKET_COUNTRY_CODES
      .map((code) => ({ code, name: countryName(language, code) || code }))
      .sort((a, b) => collator.compare(a.name, b.name));
    optionCache.set(language, options);
  }
  return options;
}

/** The picture a listing shows when it has none of its own. */
export const MARKET_FALLBACK_IMAGE = 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?q=80&w=600';

/** `location_city`, `brand`: what the form may send. */
export const MARKET_TEXT_LIMITS = { name: 150, brand: 60, city: 80, description: 5000 } as const;
