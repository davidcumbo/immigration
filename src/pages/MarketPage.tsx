import { useRef, useState, useMemo } from 'react';
import { Link, Navigate, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { CART_COLLECTION_ROUTE, MARKET_PURCHASES_ROUTE } from '../lib/savedCollections';
import { AnimatePresence, motion } from 'motion/react';
import { Building2, ChevronRight, CircleAlert, Download, Loader2, Package, ShoppingBag, ShoppingCart, Store, X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { PageHeader } from '../components/ui/PageHeader';
import { UiEmptyState, UiField, UiSectionLabel } from '../components/ui/Surface';
import { Skeleton } from '../components/ui/Skeleton';
import { FilterDialog, filterSelectClassName } from '../components/ui/PageFilters';
import { DirectoryFooter } from '../components/ui/DirectoryFooter';
import { VerifiedBadge } from '../components/VerifiedBadge';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions, sensitiveQueryOptions } from '../lib/queryOptions';
import { useDirectoryList } from '../hooks/useDirectoryList';
import { useGoBack } from '../hooks/useGoBack';
import { businessOrigin, navigateToTrustedBusinessOrigin } from '../lib/businessHandoff';
import { isDirectorySearch } from '../lib/directoryList';
import { fetchMarketItem, fetchMarketItemsByIds, fetchMarketPage, fetchMarketWallet, fetchMyPurchases, type MarketItem } from '../lib/marketDirectory';
import {
  CONDITION_LABEL_KEY, DEFAULT_MARKET_FILTERS, MARKET_CATEGORIES, MARKET_CONDITIONS, MARKET_FALLBACK_IMAGE, MARKET_KINDS,
  MARKET_ORDER_QUANTITY_MAX, MARKET_SORTS, ORDER_STATUS_LABEL_KEY, SORT_LABEL_KEY, formatListingPrice, isMarketCondition, isMarketKind,
  isMarketSort, legacySubcategory, marketCategoryPath, matchesMarketFilters, stripLeadingEmoji, type MarketBrowseFilters,
} from '../lib/marketListing';
import { rankSimilarProducts } from '../lib/marketSimilar';
import { CoinAmount } from '../components/CoinAmount';
import { MarketProductCard } from '../components/market/MarketProductCard';
import { MarketCategoryGrid } from '../components/market/MarketCategoryGrid';
import { CartControl, SellControl, useMarketSaving } from '../components/market/marketControls';
import { MarketDeliveryRows, MarketDetailRows, MarketPrice, MarketRating, MarketTags, useMarketText } from '../components/market/MarketListingFacts';
import { organizationPath } from '../lib/organizationPage';
import '../components/market/market.css';
import { mediaSrc } from '../lib/platform';
import { ListingReportButton } from '../components/ListingReportButton';
import { SEARCH_MAX_QUERY_LENGTH } from '../lib/searchClient';

/**
 * HIMMIH BUY on immitrip.com: the catalogue and the buying. Every product is sold by an
 * organization on HIMMIH Business — listing, stock and orders are managed there
 * (business.immitrip.com/market), so this page carries no form and no shop: one call per page
 * of a category, one for a product, one for the buyer's own orders, and the purchase.
 *
 * Three screens: `/market` (categories + product search lupa), `/market/category/:categoryId`
 * (that category's products) and `/market/:id` (one product). Search lives on the front page
 * (owner, 2026-12-06) — not inside a category.
 */

const fallbackImage = MARKET_FALLBACK_IMAGE;

function formatDate(iso: string, language: string): string {
  try {
    return new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

/** The organization behind a product: its name and whether HIMMIH verified it. */
function OrganizationLine({ item }: { item: MarketItem }) {
  const { t } = useLanguage();
  if (!item.organization) return null;
  return (
    <p className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
      <Building2 size={14} className="text-accent" aria-hidden="true" />
      <span className="truncate">{item.organization.name}</span>
      {item.organization.verified && <VerifiedBadge size={15} label={t('marketVerifiedOrg')} />}
    </p>
  );
}

export function MarketPage() {
  const { t, language } = useLanguage();
  const { session } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const text = useMarketText();
  // `/market/:id` is the listing page (the itemId branch below), `/market/category/:categoryId` a
  // category's page, `/market` alone the categories and the buyer's orders.
  const { id: itemId, categoryId } = useParams<{ id?: string; categoryId?: string }>();
  const category = categoryId ? MARKET_CATEGORIES.find((entry) => entry.id === categoryId) ?? null : null;
  // The listing page's picture: where "fly to cart" starts from there.
  const hero = useRef<HTMLDivElement>(null);
  // A category's results heading: where a submitted search sends the focus.
  const resultsHeading = useRef<HTMLHeadingElement>(null);
  const myId = session?.user?.id ?? null;

  // The buyer's orders are a view of /market opened from the cart (`?view=purchases`, the owner,
  // 2026-10-29): the market's front page is the categories alone, with no tabs.
  const [marketSearch] = useSearchParams();
  const purchasesOpen = marketSearch.get('view') === 'purchases';
  const [searchQuery, setSearchQuery] = useState('');
  const [showSearch, setShowSearch] = useState(false);
  const [filters, setFilters] = useState<MarketBrowseFilters>(DEFAULT_MARKET_FILTERS);
  const setFilter = <K extends keyof MarketBrowseFilters>(key: K, value: MarketBrowseFilters[K]) =>
    setFilters((current) => ({ ...current, [key]: value }));
  // Filters belong to one category: another category, or the categories page, starts clean; a
  // product opened in between keeps them for the way back. Front-page search is cleared when
  // entering a category (search lives only on `/market`).
  const [scope, setScope] = useState<string | null>(category?.id ?? null);
  const nextScope = itemId ? scope : category?.id ?? null;
  if (nextScope !== scope) {
    setScope(nextScope);
    setSearchQuery('');
    setShowSearch(false);
    setFilters(DEFAULT_MARKET_FILTERS);
  }
  const categoryFilters: MarketBrowseFilters = { ...filters, subcategory: category?.id ?? 'all' };
  const frontSearching = !category && !itemId && !purchasesOpen && isDirectorySearch(searchQuery);

  const saving = useMarketSaving();

  // Category browse, or front-page product search (hooks/useDirectoryList.ts). The front page
  // asks for rows only once the lupa has a real query — never a full catalogue dump.
  const directory = useDirectoryList<MarketItem>({
    queryKey: [...queryKeys.market.list(), categoryFilters.subcategory, filters.sort, filters.condition, filters.kind],
    search: searchQuery,
    searchType: 'market_item',
    browse: (range) => fetchMarketPage(range, categoryFilters, fallbackImage),
    hydrate: (ids) => fetchMarketItemsByIds(ids, fallbackImage),
    enabled: !itemId && !purchasesOpen && (Boolean(category) || frontSearching),
  });
  const purchases = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [...queryKeys.market.list(), 'purchases', myId],
    queryFn: () => fetchMyPurchases(fallbackImage),
    enabled: Boolean(myId) && purchasesOpen && !itemId && !categoryId,
  });
  // One listing's page, read by its id — whatever page of the market was loaded.
  const listing = useQuery({
    ...publicContentQueryOptions(),
    queryKey: [...queryKeys.market.list(), 'one', itemId],
    queryFn: () => fetchMarketItem(itemId!, fallbackImage),
    enabled: Boolean(itemId),
  });
  // "Produtos semelhantes": the product's own category, one page of it (newest first, what the
  // category's page reads), ranked against this product (lib/marketSimilar.ts). Asked once the
  // product is known, and kept for the visit: going from one product to a similar one asks nothing.
  const similarCategory = listing.data ? (listing.data.displayCategory || legacySubcategory(listing.data.category)) : null;
  const similarPool = useQuery({
    ...publicContentQueryOptions(),
    queryKey: [...queryKeys.market.list(), 'similar', similarCategory],
    queryFn: () => fetchMarketPage({ from: 0, to: 47 }, { ...DEFAULT_MARKET_FILTERS, subcategory: similarCategory as string }, fallbackImage),
    enabled: Boolean(itemId && similarCategory),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
  const similarProducts = useMemo(
    () => (listing.data && similarPool.data ? rankSimilarProducts(listing.data, similarPool.data, 6).map((entry) => entry.item) : []),
    [listing.data, similarPool.data],
  );
  const refreshMarket = () => queryClient.invalidateQueries({ queryKey: queryKeys.market.list() });
  // Back on a category or a product is the browser's (the page left keeps its place); opened from
  // a link, a product falls back to its category and a category to the categories.
  const backCategory = MARKET_CATEGORIES.find((entry) => entry.id === listing.data?.displayCategory);
  const goBack = useGoBack(itemId && backCategory ? marketCategoryPath(backCategory.id) : '/market', { replace: true });

  // Checkout: the wallet is read only when a purchase is being confirmed, not on every visit.
  const [checkoutItem, setCheckoutItem] = useState<MarketItem | null>(null);
  const [quantity, setQuantity] = useState(1);
  const [deliveryChoice, setDeliveryChoice] = useState('');
  const [shippingAddress, setShippingAddress] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [processing, setProcessing] = useState(false);
  const wallet = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [...queryKeys.market.list(), 'wallet', myId],
    queryFn: () => fetchMarketWallet(myId!),
    enabled: Boolean(myId) && Boolean(checkoutItem),
  });
  // null = not known (still loading, or the read failed): a purchase is never confirmed on an
  // unknown balance. A person whose wallet row does not exist yet has nothing to spend.
  const walletBalance = wallet.data ? wallet.data.balance : wallet.isSuccess ? 0 : null;
  const total = checkoutItem ? Math.round(checkoutItem.price * quantity * 100) / 100 : 0;
  const maxQuantity = (item: MarketItem) => (item.isDigital ? 1 : Math.max(1, Math.min(MARKET_ORDER_QUANTITY_MAX, item.stock ?? MARKET_ORDER_QUANTITY_MAX)));

  const openCheckout = (item: MarketItem) => {
    if (!session) {
      addToast(t('toastLoginToBuy'), 'error');
      return;
    }
    if (item.isMine) {
      addToast(t('toastCannotBuyOwnProduct'), 'error');
      return;
    }
    setCheckoutItem(item);
    setQuantity(1);
    setDeliveryChoice(item.shipping[0] ? `ship:${item.shipping[0].to}` : item.pickupAvailable ? 'pickup' : item.localContact ? 'local' : '');
    setShippingAddress('');
    setContactPhone('');
  };

  const processPurchase = async () => {
    if (!session || !checkoutItem) return;
    if (!checkoutItem.isDigital && shippingAddress.trim().length < 5) {
      addToast(t('toastFillShippingAddress'), 'error');
      return;
    }
    if (walletBalance === null) {
      addToast(t('toastErrConnection'), 'error');
      return;
    }
    if (walletBalance < total) {
      addToast(t('toastInsufficientCoins'), 'error');
      return;
    }
    setProcessing(true);
    try {
      const { error } = await supabase.rpc('process_market_purchase', {
        item_id_param: checkoutItem.id,
        shipping_address_param: checkoutItem.isDigital ? undefined : shippingAddress.trim(),
        contact_phone_param: checkoutItem.isDigital ? undefined : contactPhone.trim() || undefined,
        quantity_param: checkoutItem.isDigital ? 1 : quantity,
        delivery_param: checkoutItem.isDigital ? undefined : deliveryChoice || undefined,
      });
      if (error) {
        console.error('Erro no RPC process_market_purchase:', error);
        addToast(t('errPurchaseFailedPrefix') + error.message, 'error');
        return;
      }
      addToast(`${t('purchaseCompletePrefix')} ${checkoutItem.name}`, 'success');
      void refreshMarket();
      setCheckoutItem(null);
      navigate(MARKET_PURCHASES_ROUTE);
    } catch (error) {
      console.error('Exceção ao efetuar checkout:', error);
      addToast(t('toastErrConnection'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  // A search answers for the text; the filters chosen still apply to what it found.
  const items = directory.items.filter((item) => matchesMarketFilters(item, categoryFilters));

  const deliveryOptions = (item: MarketItem) => [
    ...item.shipping.map((option) => ({
      id: `ship:${option.to}`,
      label: `${t('marketShipsTo')} ${text.country(option.to)} · ${text.shippingCost(option, item.currency)} · ${text.days(option.days)}`,
    })),
    ...(item.pickupAvailable ? [{ id: 'pickup', label: t('marketPickup') }] : []),
    ...(item.localContact ? [{ id: 'local', label: t('marketLocalContactShort') }] : []),
  ];

  // The purchase confirmation IS a dialog (the platform confirms bookings and credit purchases
  // the same way). Both the market and the listing page mount it: whichever is on screen when
  // "Comprar" is pressed shows it.
  const checkoutModal = (
    <AnimatePresence>
      {checkoutItem && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setCheckoutItem(null)}
            className="absolute inset-0 bg-black/85 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 20 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 20 }}
            role="dialog"
            aria-modal="true"
            aria-label={t('confirmPayment')}
            className="ui-card ui-card--flush ui-liquid-dialog relative flex max-h-[min(88vh,760px)] w-full max-w-md flex-col overflow-hidden text-left"
          >
            <header className="ui-sheet-head">
              <h2 className="ui-section-label">{t('confirmPayment')}</h2>
              <button type="button" onClick={() => setCheckoutItem(null)} className="ui-control" aria-label={t('cancel')}>
                <X size={18} />
              </button>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto">
              <div className="ui-row ui-row--media">
                <span className="ui-row-thumb"><img src={mediaSrc(checkoutItem.image)} alt="" /></span>
                <div className="min-w-0">
                  <p className="ui-row-title truncate">{checkoutItem.name}</p>
                  {checkoutItem.organization && <p className="ui-row-desc">{t('marketSoldBy')} {checkoutItem.organization.name}</p>}
                </div>
                <span />
              </div>

              {!checkoutItem.isDigital ? (
                <>
                  {maxQuantity(checkoutItem) > 1 && (
                    <UiField label={t('marketQuantity')}>
                      <select value={quantity} onChange={(event) => setQuantity(Number(event.target.value) || 1)}>
                        {Array.from({ length: maxQuantity(checkoutItem) }, (_, index) => index + 1).map((value) => (
                          <option key={value} value={value}>{value}</option>
                        ))}
                      </select>
                    </UiField>
                  )}
                  {deliveryOptions(checkoutItem).length > 0 && (
                    <UiField label={t('marketDeliveryOption')}>
                      <select value={deliveryChoice} onChange={(event) => setDeliveryChoice(event.target.value)}>
                        {deliveryOptions(checkoutItem).map((option) => (
                          <option key={option.id} value={option.id}>{option.label}</option>
                        ))}
                      </select>
                    </UiField>
                  )}
                  <UiField label={<>{t('deliveryAddress')} <span className="text-accent">*</span></>}>
                    <input
                      type="text"
                      required
                      value={shippingAddress}
                      onChange={(event) => setShippingAddress(event.target.value)}
                      placeholder={t('addressPlaceholder')}
                      autoComplete="street-address"
                    />
                  </UiField>
                  <UiField label={t('contactPhoneLabel')}>
                    <input
                      type="tel"
                      value={contactPhone}
                      onChange={(event) => setContactPhone(event.target.value)}
                      placeholder="+351 912 345 678"
                      autoComplete="tel"
                    />
                  </UiField>
                  {deliveryChoice.startsWith('ship:') && <p className="market-hint">{t('marketShippingPaidToSeller')}</p>}
                </>
              ) : (
                <div className="ui-row">
                  <div className="min-w-0">
                    <p className="ui-row-title">{t('instantActivation')}</p>
                    <p className="ui-row-desc">{t('digitalAvailableImmediately')}</p>
                  </div>
                  <span />
                </div>
              )}

              <div className="ui-row">
                <p className="ui-row-title">{t('productPrice')}</p>
                <span className="ui-row-title tabular-nums">{formatListingPrice(checkoutItem.price, checkoutItem.currency)}{quantity > 1 ? ` × ${quantity}` : ''}</span>
              </div>
              <div className="ui-row">
                <p className="ui-row-title">{t('networkFeePanfilo')}</p>
                <span className="ui-row-desc">{t('freeUppercase')}</span>
              </div>
              <div className="ui-row">
                <p className="ui-row-title">{t('totalToDebit')}</p>
                <span className="ui-row-title"><CoinAmount value={total} decimals={1} className="font-semibold text-accent" /></span>
              </div>
              <div className="ui-row">
                <p className="ui-row-title">{t('yourCurrentBalance')}</p>
                {wallet.isLoading ? (
                  <Loader2 size={16} className="animate-spin text-muted-foreground" aria-hidden="true" />
                ) : (
                  <span className="ui-row-title">
                    <CoinAmount value={walletBalance ?? 0} className={cn(walletBalance !== null && walletBalance < total && 'text-error')} />
                  </span>
                )}
              </div>
              {walletBalance !== null && walletBalance < total && (
                <p className="market-error" role="alert">
                  <CircleAlert size={14} aria-hidden="true" />
                  {t('toastInsufficientCoins')}
                </p>
              )}
              {wallet.isError && (
                <p className="market-error" role="alert">
                  <CircleAlert size={14} aria-hidden="true" />
                  {t('toastErrConnection')}
                </p>
              )}
            </div>

            <div className="flex justify-end gap-2 border-t border-border p-4">
              <button type="button" onClick={() => setCheckoutItem(null)} className="ui-pill ui-pill--keep-label">{t('cancel')}</button>
              <button
                type="button"
                onClick={() => void processPurchase()}
                disabled={processing || walletBalance === null || walletBalance < total}
                className="ui-pill ui-pill--primary ui-pill--keep-label"
              >
                {processing && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}
                {processing ? t('processingLabel') : t('confirmPurchase')}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );

  const leftControl = <SellControl />;
  const bar = <CartControl count={saving.savedCount} />;

  // ── the listing page (/market/:id) — Amazon's shape: picture, buy box, delivery, details ──
  if (itemId) {
    const item = listing.data ?? null;

    if (!item) {
      return (
        <div className="ui-shell ui-shell--wide">
          <PageHeader className="market-bar" onBack={goBack} title={t('migrantMarketTitle')} left={leftControl} right={bar} />
          {listing.isLoading ? (
            <div className="market-detail" aria-busy="true">
              <section className="ui-card"><Skeleton className="aspect-square w-full rounded-none" /></section>
              <div>
                <section className="ui-card ui-card--padded space-y-3">
                  <Skeleton className="h-5 w-3/4" />
                  <Skeleton className="h-4 w-1/3" />
                  <Skeleton className="h-8 w-1/2" />
                  <Skeleton className="h-10 w-full" />
                </section>
              </div>
            </div>
          ) : (
            <UiEmptyState
              icon={<ShoppingBag size={26} />}
              title={t('listingNotFound')}
              desc={t('listingNotFoundDesc')}
              action={<Link to="/market" className="ui-pill ui-pill--keep-label">{t('goToMarket')}</Link>}
            />
          )}
        </div>
      );
    }

    const isSaved = saving.savedIds.has(item.id);
    const stockLine = text.stockLine(item);

    return (
      <div className="ui-shell ui-shell--wide">
        <PageHeader className="market-bar" onBack={goBack} title={t('migrantMarketTitle')} left={leftControl} right={bar} />

        <div className="market-detail">
          <section className="ui-card">
            <div ref={hero} className="market-hero">
              <img src={mediaSrc(item.image)} alt={item.name} decoding="async" referrerPolicy="no-referrer" />
              <MarketTags item={item} />
            </div>
          </section>

          <div className="market-detail-info">
            <section className="ui-card ui-card--padded">
              <p className="ui-row-desc">{text.category(item)}</p>
              <p className="ui-row-title mt-1 break-words">{item.name}</p>
              <div className="mt-2"><MarketRating item={item} /></div>
            </section>

            <UiSectionLabel>{t('salePrice')}</UiSectionLabel>
            <section className="ui-card">
              <div className="ui-row">
                <MarketPrice item={item} large />
                <span />
              </div>
              {stockLine && (
                <div className="ui-row">
                  <p className={cn('ui-row-desc', !item.available && 'market-unavailable')}>{stockLine}</p>
                  <span />
                </div>
              )}
              <div className="market-buy-actions">
                {item.isMine ? (
                  <span className="ui-pill ui-pill--keep-label cursor-default">{t('marketOwnOrganization')}</span>
                ) : !item.available ? (
                  <span className="ui-pill ui-pill--keep-label cursor-default">{t('marketUnavailable')}</span>
                ) : (
                  <>
                    <button type="button" onClick={() => openCheckout(item)} className="ui-pill ui-pill--primary ui-pill--keep-label">
                      {t('marketBuyNow')}
                    </button>
                    {saving.canSave && (
                      <button
                        type="button"
                        onClick={() => void saving.toggleSaved(item, hero.current)}
                        disabled={saving.pendingId === item.id}
                        aria-pressed={isSaved}
                        className="ui-pill ui-pill--keep-label"
                      >
                        {saving.pendingId === item.id
                          ? <Loader2 size={16} className="animate-spin" aria-hidden="true" />
                          : <ShoppingCart size={16} aria-hidden="true" fill={isSaved ? 'currentColor' : 'none'} />}
                        {isSaved ? t('marketInCart') : t('marketSaveToCart')}
                      </button>
                    )}
                  </>
                )}
              </div>
              <div className="ui-row">
                <p className="ui-row-desc">{t('noHiddenCosts')}</p>
                <span />
              </div>
            </section>

            <UiSectionLabel>{t('marketDelivery')}</UiSectionLabel>
            <section className="ui-card"><MarketDeliveryRows item={item} /></section>

            <UiSectionLabel>{t('marketDetails')}</UiSectionLabel>
            <section className="ui-card"><MarketDetailRows item={item} /></section>

            {item.organization && (
              <>
                <UiSectionLabel>{t('marketSoldBy')}</UiSectionLabel>
                <section className="ui-card">
                  {/* The seller opens its own page: everything it sells, its jobs, what it is (owner, 2026-10-10). */}
                  <Link to={organizationPath(item.organization.id)} className="ui-row ui-row--media market-org-row">
                    <span className="ui-row-thumb ui-row-thumb--round"><Building2 size={18} /></span>
                    <div className="min-w-0">
                      <OrganizationLine item={item} />
                      <p className="ui-row-desc">{item.organization.verified ? t('marketVerifiedOrg') : t('marketOrgOnBusiness')}</p>
                    </div>
                    <ChevronRight size={18} className="text-muted-foreground" aria-hidden="true" />
                  </Link>
                </section>
              </>
            )}

            <UiSectionLabel>{t('productServiceDescription')}</UiSectionLabel>
            <section className="ui-card ui-card--padded">
              <p className="market-description">{item.description}</p>
            </section>
            {!item.isMine && myId ? <ListingReportButton targetType="product" targetId={item.id} /> : null}
          </div>

          {/* Below everything on a phone; on a computer under the photo, beside the product's
              facts (market.css). Shown only when the category has others to suggest. */}
          {similarProducts.length > 0 && (
            <section className="market-detail-similar" aria-label={t('marketSimilarProducts')}>
              <UiSectionLabel>{t('marketSimilarProducts')}</UiSectionLabel>
              <div className="market-grid market-grid--similar">
                {similarProducts.map((similar) => (
                  <MarketProductCard
                    key={similar.id}
                    item={similar}
                    isOwn={similar.isMine}
                    saved={saving.savedIds.has(similar.id)}
                    canSave={saving.canSave}
                    saving={saving.pendingId === similar.id}
                    onToggleSave={(target, source) => void saving.toggleSaved(target, source)}
                  />
                ))}
              </div>
            </section>
          )}
        </div>

        {checkoutModal}
      </div>
    );
  }

  // A category that does not exist (an old link, a typo) leads back to the categories.
  if (categoryId && !category) return <Navigate to="/market" replace />;

  // ── a category's page (/market/category/:categoryId): its products, the others ──
  if (category) {
    const sectionLabel = t(SORT_LABEL_KEY[filters.sort]);
    // Opening another category keeps the previous one's rows on screen while its own load; none of
    // them is in this category, so that moment is the loading state, not "nothing found".
    const loadingRows = directory.isLoading || (directory.isUpdating && items.length === 0);

    return (
      <div className="ui-shell ui-shell--wide">
        <PageHeader className="market-bar" onBack={goBack} title={stripLeadingEmoji(t(category.labelKey))} left={leftControl} right={bar} />
        {/* The filters keep their dialog, its trigger in the bar; the category is the page itself. */}
        <FilterDialog title={t('filters')} triggerLabel={t('filters')}>
          <select
            value={filters.sort}
            onChange={(event) => { if (isMarketSort(event.target.value)) setFilter('sort', event.target.value); }}
            className={filterSelectClassName}
            aria-label={t('marketSortLabel')}
          >
            {MARKET_SORTS.map((sort) => <option key={sort} value={sort}>{t(SORT_LABEL_KEY[sort])}</option>)}
          </select>
          <select
            value={filters.condition}
            onChange={(event) => setFilter('condition', isMarketCondition(event.target.value) ? event.target.value : 'all')}
            className={filterSelectClassName}
            aria-label={t('marketConditionLabel')}
          >
            <option value="all">{t('marketConditionAny')}</option>
            {MARKET_CONDITIONS.map((value) => <option key={value} value={value}>{t(CONDITION_LABEL_KEY[value])}</option>)}
          </select>
          <select
            value={filters.kind}
            onChange={(event) => { if (isMarketKind(event.target.value)) setFilter('kind', event.target.value); }}
            className={filterSelectClassName}
            aria-label={t('marketKindLabel')}
          >
            {MARKET_KINDS.map((kind) => (
              <option key={kind} value={kind}>
                {kind === 'all' ? t('marketKindAll') : kind === 'physical' ? t('marketKindPhysical') : t('marketKindDigital')}
              </option>
            ))}
          </select>
        </FilterDialog>

        <h2 className="ui-section-label market-results-label">{sectionLabel}</h2>
        {loadingRows ? (
          <div className="market-grid" aria-busy="true" aria-label={t('searchingRealAds')}>
            {Array.from({ length: 8 }, (_, index) => (
              <div key={index} className="market-cell" aria-hidden="true">
                <Skeleton className="aspect-square w-full rounded-2xl" />
                <div className="market-cell-body">
                  <Skeleton className="h-3.5 w-5/6" />
                  <Skeleton className="h-3.5 w-1/2" />
                  <Skeleton className="h-5 w-2/5" />
                </div>
              </div>
            ))}
          </div>
        ) : items.length === 0 && !directory.isError ? (
          <UiEmptyState
            icon={<ShoppingBag size={26} />}
            title={t('noProductFound')}
            desc={t('noResultsForFilter')}
            action={
              <button type="button" onClick={() => navigateToTrustedBusinessOrigin(`${businessOrigin()}/market`)} className="ui-pill ui-pill--primary ui-pill--keep-label">
                {t('marketSellOnBusiness')}
              </button>
            }
          />
        ) : (
          <div className={cn('market-grid transition-opacity', directory.isUpdating && 'opacity-60')} aria-busy={directory.isUpdating}>
            {items.map((item) => (
              <MarketProductCard
                key={item.id}
                item={item}
                isOwn={item.isMine}
                saved={saving.savedIds.has(item.id)}
                canSave={saving.canSave}
                saving={saving.pendingId === item.id}
                onToggleSave={(target, source) => void saving.toggleSaved(target, source)}
              />
            ))}
          </div>
        )}
        {!loadingRows && <DirectoryFooter {...directory} />}

        {/* The other categories, at the foot of the page (owner's rule, 2026-10-09). */}
        <UiSectionLabel>{t('marketOtherCategories')}</UiSectionLabel>
        <MarketCategoryGrid label={t('marketOtherCategories')} exclude={category.id} />

        {checkoutModal}
      </div>
    );
  }

  // ── the market's front page: categories + product search lupa ───────────────────────────────
  if (!purchasesOpen) {
    const searchActive = showSearch || searchQuery.trim().length > 0;
    const loadingRows = frontSearching && (directory.isLoading || (directory.isUpdating && items.length === 0));
    return (
      <div className="ui-shell ui-shell--wide">
        <PageHeader
          className="market-bar"
          backTo="/"
          title={t('migrantMarketTitle')}
          left={leftControl} right={bar}
          search={{
            open: showSearch,
            value: searchQuery,
            onValueChange: (next) => setSearchQuery(next.slice(0, SEARCH_MAX_QUERY_LENGTH)),
            onOpenChange: (open) => {
              setShowSearch(open);
              if (!open) setSearchQuery('');
            },
            onSubmit: () => resultsHeading.current?.focus({ preventScroll: true }),
            placeholder: t('marketSearchPlaceholder'),
            label: t('marketSearchPlaceholder'),
            closeLabel: t('close') || 'Close',
            submitLabel: t('search') || 'Search',
          }}
        />
        {searchActive ? (
          <>
            <h2 ref={resultsHeading} tabIndex={-1} className="ui-section-label market-results-label">
              {frontSearching ? t('marketResults') : t('marketSearchPlaceholder')}
            </h2>
            {loadingRows ? (
              <div className="market-grid" aria-busy="true" aria-label={t('searchingRealAds')}>
                {Array.from({ length: 8 }, (_, index) => (
                  <div key={index} className="market-cell" aria-hidden="true">
                    <Skeleton className="aspect-square w-full rounded-2xl" />
                    <div className="market-cell-body">
                      <Skeleton className="h-3.5 w-5/6" />
                      <Skeleton className="h-3.5 w-1/2" />
                      <Skeleton className="h-5 w-2/5" />
                    </div>
                  </div>
                ))}
              </div>
            ) : frontSearching && items.length === 0 && !directory.isError && !(directory.searching && directory.hasMore) ? (
              <UiEmptyState
                icon={<ShoppingBag size={26} />}
                title={t('noProductFound')}
                desc={t('noResultsForFilter')}
              />
            ) : frontSearching ? (
              <div className={cn('market-grid transition-opacity', directory.isUpdating && 'opacity-60')} aria-busy={directory.isUpdating}>
                {items.map((item) => (
                  <MarketProductCard
                    key={item.id}
                    item={item}
                    isOwn={item.isMine}
                    saved={saving.savedIds.has(item.id)}
                    canSave={saving.canSave}
                    saving={saving.pendingId === item.id}
                    onToggleSave={(target, source) => void saving.toggleSaved(target, source)}
                  />
                ))}
              </div>
            ) : null}
            {frontSearching && !loadingRows && <DirectoryFooter {...directory} />}
          </>
        ) : (
          <MarketCategoryGrid label={t('marketCategories')} />
        )}
        {checkoutModal}
      </div>
    );
  }

  // ── the buyer's orders, opened from the cart ───────────────────────────────────────────────
  return (
    <div className="ui-shell ui-shell--wide">
      <PageHeader className="market-bar" backTo={CART_COLLECTION_ROUTE} title={t('myPurchases')} right={bar} />

      {!myId ? (
          <UiEmptyState icon={<Package size={26} />} title={t('toastLoginToBuy')} />
        ) : (
          <>
            <UiSectionLabel>{t('myPurchaseHistory')}</UiSectionLabel>
            {purchases.isLoading ? (
              <section className="ui-card" aria-busy="true" aria-label={t('searchingPurchaseHistory')}>
                {Array.from({ length: 3 }, (_, index) => (
                  <div key={index} className="ui-row ui-row--media" aria-hidden="true">
                    <Skeleton className="h-11 w-11 rounded-[10px]" />
                    <div className="space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
                    <span />
                  </div>
                ))}
              </section>
            ) : (purchases.data ?? []).length === 0 ? (
              <UiEmptyState
                icon={<Package size={26} />}
                title={t('noPurchasesMade')}
                desc={t('noPurchasesDesc')}
                action={
                  <button type="button" onClick={() => navigate('/market')} className="ui-pill ui-pill--primary ui-pill--keep-label">
                    {t('goToMarket')}
                  </button>
                }
              />
            ) : (
              <section className="ui-card">
                {(purchases.data ?? []).map((record) => (
                  <div key={record.id} className="ui-row ui-row--media">
                    {record.itemId ? (
                      <Link to={`/market/${record.itemId}`} className="ui-row-thumb"><img src={mediaSrc(record.image)} alt="" loading="lazy" /></Link>
                    ) : (
                      <span className="ui-row-thumb"><img src={mediaSrc(record.image)} alt="" loading="lazy" /></span>
                    )}
                    <div className="min-w-0">
                      <p className="ui-row-title truncate">{record.itemName}{record.quantity > 1 ? ` × ${record.quantity}` : ''}</p>
                      <p className="ui-row-desc">
                        {record.organizationName ? `${t('marketSoldBy')} ${record.organizationName} · ` : ''}{formatDate(record.createdAt, language)} · <CoinAmount value={record.price} decimals={1} />
                        {record.trackingCode ? ` · ${t('marketTracking')} ${record.trackingCode}` : ''}
                      </p>
                    </div>
                    {record.isDigital && record.status === 'delivered' ? (
                      <button
                        type="button"
                        onClick={() => addToast(t('toastGuideDownloaded'), 'success')}
                        className="ui-pill"
                        aria-label={t('downloadGuide')}
                        title={t('downloadGuide')}
                      >
                        <Download size={16} aria-hidden="true" />
                        <span className="ui-pill-label">{t('downloadGuide')}</span>
                      </button>
                    ) : (
                      <span className={cn('ui-chip ui-chip--sm', record.status === 'delivered' && 'ui-chip--accent')}>{t(ORDER_STATUS_LABEL_KEY[record.status])}</span>
                    )}
                  </div>
                ))}
              </section>
            )}
          </>
        )}

      {checkoutModal}
    </div>
  );
}

export default MarketPage;
