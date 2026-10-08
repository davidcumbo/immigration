/**
 * HIMMIH BUY's vocabulary, shared by immitrip.com (the catalogue, the cart, the purchase) and
 * business.immitrip.com (the shop that lists and sells). Framework-free on purpose — no React, no
 * Supabase client, no dictionary — so the Business entry may reach it (src/business/shellIsolation.test.ts)
 * and the Guardados chunk that draws a saved product stays as light as it is.
 *
 * The database is the authority (migration 20261008120000_himmih_business_market.sql); what is
 * mirrored here is checked first so a person is told before a round trip.
 */

// ── the coin ──────────────────────────────────────────────────────────────────────────────

/** The currency id persisted on market rows ('E' since the first listing; renaming would orphan them). */
export const MARKET_COIN_ID = 'E';
export const MARKET_COIN_SYMBOL = 'PpC';
export const MARKET_COIN_NAME = 'PanfiloCoins';

// ── categories ────────────────────────────────────────────────────────────────────────────

export type MarketDbCategory = 'apparel' | 'art' | 'guides' | 'services' | 'gastronomy';

/** The sub-category a product is filed under; `dbCategory` is the coarse column the table checks
 *  (the same map as `market_db_category` in the database). `labelKey` is the social dictionary's key. */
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

export function isMarketSubcategory(value: unknown): value is string {
  return typeof value === 'string' && MARKET_CATEGORIES.some((c) => c.id === value);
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
  { id: MARKET_COIN_ID, symbol: MARKET_COIN_SYMBOL, labelKey: 'currencyEmigrantCoins', rate: 1 },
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
  return !currencyId || currencyId === MARKET_COIN_ID;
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
  return `${MARKET_COIN_SYMBOL} ${priceInCoins.toFixed(1)}`;
}

/** The table accepts 0.10 to 99,999,999.99 coins. */
export const MARKET_PRICE_LIMITS = { min: 0.1, max: 99_999_999.99 } as const;

// ── condition ─────────────────────────────────────────────────────────────────────────────

export const MARKET_CONDITIONS = ['new', 'like_new', 'used', 'refurbished'] as const;
export type MarketCondition = (typeof MARKET_CONDITIONS)[number];

export function isMarketCondition(value: unknown): value is MarketCondition {
  return typeof value === 'string' && (MARKET_CONDITIONS as readonly string[]).includes(value);
}

// ── status: a product, an order ───────────────────────────────────────────────────────────

export const MARKET_LISTING_STATUSES = ['draft', 'active', 'paused', 'sold_out', 'archived'] as const;
export type MarketListingStatus = (typeof MARKET_LISTING_STATUSES)[number];

export function isMarketListingStatus(value: unknown): value is MarketListingStatus {
  return typeof value === 'string' && (MARKET_LISTING_STATUSES as readonly string[]).includes(value);
}

/** What `business_market_set_listing_status` accepts from each status. */
export const MARKET_LISTING_TRANSITIONS: Readonly<Record<MarketListingStatus, readonly MarketListingStatus[]>> = {
  draft: ['active', 'archived'],
  active: ['paused', 'archived'],
  paused: ['active', 'archived'],
  sold_out: ['active', 'paused', 'archived'],
  archived: [],
};

export const MARKET_ORDER_STATUSES = ['paid', 'processing', 'shipped', 'delivered', 'cancelled'] as const;
export type MarketOrderStatus = (typeof MARKET_ORDER_STATUSES)[number];

export function isMarketOrderStatus(value: unknown): value is MarketOrderStatus {
  return typeof value === 'string' && (MARKET_ORDER_STATUSES as readonly string[]).includes(value);
}

/** What `business_market_set_order_status` accepts from each status (a digital order is delivered at once). */
export const MARKET_ORDER_TRANSITIONS: Readonly<Record<MarketOrderStatus, readonly MarketOrderStatus[]>> = {
  paid: ['processing', 'shipped', 'cancelled'],
  processing: ['shipped', 'cancelled'],
  shipped: ['delivered'],
  delivered: [],
  cancelled: [],
};

/** Orders still in the shop's hands. */
export const MARKET_OPEN_ORDER_STATUSES: readonly MarketOrderStatus[] = ['paid', 'processing', 'shipped'];

export const MARKET_DELIVERY_METHODS = ['ship', 'pickup', 'local', 'digital'] as const;
export type MarketDeliveryMethod = (typeof MARKET_DELIVERY_METHODS)[number];

// ── stock, quantity ───────────────────────────────────────────────────────────────────────

/** `stock` null = not counted (a digital product, or made to order). */
export const MARKET_STOCK_MAX = 1_000_000;
export const MARKET_ORDER_QUANTITY_MAX = 99;
/** Under this many units left the shop's home warns, and the catalogue says "last units". */
export const MARKET_LOW_STOCK = 3;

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

/** What the listing form holds for one destination before it is checked. */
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

// ── photos ────────────────────────────────────────────────────────────────────────────────

/** The picture a listing shows when it has none of its own. */
export const MARKET_FALLBACK_IMAGE = 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?q=80&w=600';

/**
 * The six ready-made covers the listing form offers ("Usar Preset"), each named after a category.
 * The database holds the same list (`market_preset_images()`, migration 20261008140000) and
 * accepts a cover only when it is one of these or a photo uploaded for the organization.
 */
export const MARKET_PRESET_IMAGES: ReadonlyArray<{ url: string; category: string }> = [
  { url: 'https://images.unsplash.com/photo-1542291026-7eec264c27ff?q=80&w=600', category: 'tenis_sapatilhas' },
  { url: 'https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?q=80&w=600', category: 'telemoveis_tecnologia' },
  { url: 'https://images.unsplash.com/photo-1507679799987-c73779587ccf?q=80&w=600', category: 'moda_masculina' },
  { url: 'https://images.unsplash.com/photo-1515886657613-9f3515b0c78f?q=80&w=600', category: 'moda_feminina' },
  { url: 'https://images.unsplash.com/photo-1523275335684-37898b6baf30?q=80&w=600', category: 'relogios_acessorios' },
  { url: 'https://images.unsplash.com/photo-1549298916-b41d501d3772?q=80&w=600', category: 'outros' },
];

export function isMarketPresetImage(url: unknown): url is string {
  return typeof url === 'string' && MARKET_PRESET_IMAGES.some((preset) => preset.url === url);
}

// ── text ──────────────────────────────────────────────────────────────────────────────────

/** `name`, `brand`, `location_city`, `description`: what the form may send. */
export const MARKET_TEXT_LIMITS = { name: 150, brand: 60, city: 80, description: 5000, note: 1000, tracking: 80 } as const;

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
