import React, { Suspense, lazy, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { CircleAlert, Download, Loader2, Package, Plus, ShoppingBag, ShoppingCart, Store, Trash2, TrendingUp, X } from 'lucide-react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLanguage } from '../lib/LanguageContext';
import { useAuth } from '../lib/AuthContext';
import { supabase } from '../lib/supabase';
import { useToast } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { PageHeader } from '../components/ui/PageHeader';
import { UiEmptyState, UiField, UiSectionLabel, UiTabStrip } from '../components/ui/Surface';
import { Skeleton } from '../components/ui/Skeleton';
import { PageFilterBar, filterSelectClassName } from '../components/ui/PageFilters';
import { DirectoryFooter } from '../components/ui/DirectoryFooter';
import { queryKeys } from '../lib/queryKeys';
import { publicContentQueryOptions, sensitiveQueryOptions } from '../lib/queryOptions';
import { useDirectoryList } from '../hooks/useDirectoryList';
import { useRouteUiState } from '../hooks/useRouteUiState';
import {
  countMyMarketItems, fetchMarketItem, fetchMarketItemsByIds, fetchMarketPage, fetchMarketWallet,
  fetchMyMarketItems, fetchMyPurchases, fetchMySales, type MarketItem,
} from '../lib/marketDirectory';
import {
  CONDITION_LABEL_KEY, DEFAULT_MARKET_FILTERS, MARKET_CATEGORIES, MARKET_CONDITIONS, MARKET_FALLBACK_IMAGE,
  MARKET_KINDS, MARKET_SORTS, SORT_LABEL_KEY, formatListingPrice, isMarketCondition, isMarketKind, isMarketSort,
  matchesMarketFilters, stripLeadingEmoji, type MarketBrowseFilters,
} from '../lib/marketListing';
import { CART_COLLECTION_ROUTE, toSavedCollectionError } from '../lib/savedCollections';
import { useSavedMarketItemIds, useToggleMarketSaved } from '../hooks/useSavedCollections';
import { CoinAmount } from '../components/CoinAmount';
import { MarketProductCard } from '../components/market/MarketProductCard';
import { MARKET_CART_CONTROL_ID, flyToCart } from '../components/market/flyToCart';
import { MarketDeliveryRows, MarketDetailRows, MarketPrice, MarketRating, MarketTags, useMarketText } from '../components/market/MarketListingFacts';
import '../components/market/market.css';

// The listing form is the heaviest part of the page and most visits never open it.
const MarketSellForm = lazy(() => import('../components/market/MarketSellForm').then((m) => ({ default: m.MarketSellForm })));

type MarketTab = 'browse' | 'sell' | 'my-shop' | 'purchases';
const MARKET_TABS: readonly MarketTab[] = ['browse', 'sell', 'my-shop', 'purchases'];
const isMarketTab = (value: unknown): value is MarketTab => typeof value === 'string' && (MARKET_TABS as readonly string[]).includes(value);

const fallbackImage = MARKET_FALLBACK_IMAGE;

function formatDate(iso: string, language: string): string {
  try {
    return new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date(iso));
  } catch {
    return iso.slice(0, 10);
  }
}

/** What a failed save says: the collections' own error texts (same as the Guardados dialogs). */
function useSaveErrorText() {
  const { t } = useLanguage();
  return (error: unknown) => {
    switch (toSavedCollectionError(error).code) {
      case 'LIMIT': return t('savedLimitReached');
      case 'LOCKED': return t('accountLockedApi');
      case 'RATE_LIMITED': return t('savedRateLimited');
      default: return t('savedActionFailed');
    }
  };
}

/**
 * The market's cart state and toggle (the save, drawn as a cart), shared by the grid and the listing page. Signed-out
 * readers get `canSave = false` and no request is made.
 */
function useMarketSaving() {
  const { t } = useLanguage();
  const { session } = useAuth();
  const { addToast } = useToast();
  const errorText = useSaveErrorText();
  const savedIds = useSavedMarketItemIds();
  const toggle = useToggleMarketSaved();
  const [pendingId, setPendingId] = useState<string | null>(null);

  /** `source` is the product's picture: adding to the cart makes it leap to the bar's cart. */
  const toggleSaved = async (item: MarketItem, source?: HTMLElement | null) => {
    if (!session) {
      addToast(t('toastLoginToBuy'), 'error');
      return;
    }
    if (pendingId) return;
    const saved = savedIds.ids.has(item.id);
    if (!saved) flyToCart(source);
    setPendingId(item.id);
    try {
      const result = await toggle.mutateAsync({ itemId: item.id, saved, cartName: t('savedCartName') });
      if (result.saved && !result.collectionId) addToast(t('savedLimitReached'), 'error');
    } catch (error) {
      addToast(errorText(error), 'error');
    } finally {
      setPendingId(null);
    }
  };

  return { canSave: !!session, savedIds: savedIds.ids, savedCount: savedIds.count, pendingId, toggleSaved };
}

/** The cart in the bar: the round control every page's bar uses, with how many products it holds. */
function CartControl({ count }: { count: number }) {
  const { t } = useLanguage();
  return (
    <Link id={MARKET_CART_CONTROL_ID} to={CART_COLLECTION_ROUTE} className="ui-control market-cart" aria-label={t('marketCartOpen')} title={t('marketCartOpen')}>
      <ShoppingCart size={20} />
      {count > 0 && <span className="market-cart-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </Link>
  );
}

export function MarketPage() {
  const { t, language } = useLanguage();
  const { session } = useAuth();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const text = useMarketText();
  // `/market/:id` is the listing page (the itemId branch below); `/market` alone is the market.
  const { id: itemId } = useParams<{ id?: string }>();
  // The listing page's picture: where "fly to cart" starts from there.
  const hero = useRef<HTMLDivElement>(null);
  const myId = session?.user?.id ?? null;

  const [activeTab, setActiveTab] = useRouteUiState<MarketTab>(myId, '/market', 'tab', 'browse', isMarketTab);
  const [searchQuery, setSearchQuery] = useState('');
  const [filters, setFilters] = useState<MarketBrowseFilters>(DEFAULT_MARKET_FILTERS);
  const setFilter = <K extends keyof MarketBrowseFilters>(key: K, value: MarketBrowseFilters[K]) =>
    setFilters((current) => ({ ...current, [key]: value }));

  const saving = useMarketSaving();

  // The market, a page at a time and searched on the server (hooks/useDirectoryList.ts): the
  // filters chosen are applied by the database while browsing, and to what a search found.
  const directory = useDirectoryList<MarketItem>({
    queryKey: [...queryKeys.market.list(), filters.subcategory, filters.sort, filters.condition, filters.kind],
    search: searchQuery,
    searchType: 'market_item',
    browse: (range) => fetchMarketPage(range, filters, fallbackImage),
    hydrate: (ids) => fetchMarketItemsByIds(ids, fallbackImage),
    enabled: !itemId && activeTab === 'browse',
  });
  // The seller's own shop: every listing of theirs, every status, a page at a time.
  const myShopOpen = Boolean(myId) && activeTab === 'my-shop' && !itemId;
  const myShop = useDirectoryList<MarketItem>({
    queryKey: [...queryKeys.market.list(), 'mine', myId],
    search: '',
    searchType: 'market_item',
    browse: (range) => fetchMyMarketItems(range, myId!, fallbackImage),
    hydrate: (ids) => fetchMarketItemsByIds(ids, fallbackImage),
    enabled: myShopOpen,
  });
  const myCount = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [...queryKeys.market.list(), 'mine-count', myId],
    queryFn: () => countMyMarketItems(myId!),
    enabled: myShopOpen,
  });
  const sales = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [...queryKeys.market.list(), 'sales', myId],
    queryFn: () => fetchMySales(myId!),
    enabled: myShopOpen,
  });
  const purchases = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: [...queryKeys.market.list(), 'purchases', myId],
    queryFn: () => fetchMyPurchases(myId!, fallbackImage),
    enabled: Boolean(myId) && activeTab === 'purchases' && !itemId,
  });
  // One listing's page, read by its id — whatever page of the market was loaded.
  const listing = useQuery({
    ...publicContentQueryOptions(),
    queryKey: [...queryKeys.market.list(), 'one', itemId],
    queryFn: () => fetchMarketItem(itemId!, fallbackImage),
    enabled: Boolean(itemId),
  });
  const refreshMarket = () => queryClient.invalidateQueries({ queryKey: queryKeys.market.list() });

  // Checkout: the wallet is read only when a purchase is being confirmed, not on every visit.
  const [checkoutItem, setCheckoutItem] = useState<MarketItem | null>(null);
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

  const openCheckout = (item: MarketItem) => {
    if (!session) {
      addToast(t('toastLoginToBuy'), 'error');
      return;
    }
    if (item.seller.id === session.user.id) {
      addToast(t('toastCannotBuyOwnProduct'), 'error');
      return;
    }
    setCheckoutItem(item);
    setDeliveryChoice(item.shipping[0] ? `ship:${item.shipping[0].to}` : item.pickupAvailable ? 'pickup' : item.localContact ? 'local' : '');
    setShippingAddress('');
    setContactPhone('');
  };

  /** The delivery the buyer chose, as one line the seller reads in the order. */
  const deliveryLine = (item: MarketItem): string => {
    if (deliveryChoice.startsWith('ship:')) {
      const option = item.shipping.find((o) => `ship:${o.to}` === deliveryChoice);
      if (option) return `${t('marketShipsTo')} ${text.country(option.to)} · ${text.shippingCost(option, item.currency)} · ${text.days(option.days)}`;
    }
    if (deliveryChoice === 'pickup') return t('marketPickup');
    if (deliveryChoice === 'local') return t('marketLocalContactShort');
    return '';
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
    if (walletBalance < checkoutItem.price) {
      addToast(t('toastInsufficientCoins'), 'error');
      return;
    }
    setProcessing(true);
    try {
      const line = deliveryLine(checkoutItem);
      const { error } = await supabase.rpc('process_market_purchase', {
        item_id_param: checkoutItem.id,
        shipping_address_param: checkoutItem.isDigital ? undefined : (line ? `${line}\n${shippingAddress.trim()}` : shippingAddress.trim()),
        contact_phone_param: checkoutItem.isDigital ? undefined : contactPhone.trim() || undefined,
      });
      if (error) {
        console.error('Erro no RPC process_market_purchase:', error);
        addToast(t('errPurchaseFailedPrefix') + error.message, 'error');
        return;
      }
      addToast(`${t('purchaseCompletePrefix')} ${checkoutItem.name}`, 'success');
      void refreshMarket();
      setCheckoutItem(null);
      if (itemId) navigate('/market');
      setActiveTab('purchases');
    } catch (error) {
      console.error('Exceção ao efetuar checkout:', error);
      addToast(t('toastErrConnection'), 'error');
    } finally {
      setProcessing(false);
    }
  };

  // Remove own listing directly in market_items (governed by RLS).
  const removeListing = async (item: MarketItem) => {
    if (!session) return;
    if (!window.confirm(t('confirmRemoveListing'))) return;
    const { error } = await supabase.from('market_items').delete().eq('id', item.id).eq('seller_id', session.user.id);
    if (error) {
      console.error('Erro ao excluir item:', error);
      addToast(t('errRemoveListingPrefix') + error.message, 'error');
      return;
    }
    addToast(t('toastListingRemoved'), 'success');
    void refreshMarket();
  };

  // A search answers for the text; the filters chosen still apply to what it found.
  const items = directory.items.filter((item) => matchesMarketFilters(item, filters));
  const totalSales = (sales.data ?? []).reduce((sum, sale) => sum + sale.price, 0);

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
                <span className="ui-row-thumb"><img src={checkoutItem.image} alt="" /></span>
                <div className="min-w-0">
                  <p className="ui-row-title truncate">{checkoutItem.name}</p>
                  <p className="ui-row-desc">{t('byLabel')} {checkoutItem.seller.name}</p>
                </div>
                <span />
              </div>

              {!checkoutItem.isDigital ? (
                <>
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
                <span className="ui-row-title tabular-nums">{formatListingPrice(checkoutItem.price, checkoutItem.currency)}</span>
              </div>
              <div className="ui-row">
                <p className="ui-row-title">{t('networkFeePanfilo')}</p>
                <span className="ui-row-desc">{t('freeUppercase')}</span>
              </div>
              <div className="ui-row">
                <p className="ui-row-title">{t('totalToDebit')}</p>
                <span className="ui-row-title"><CoinAmount value={checkoutItem.price} decimals={1} className="font-semibold text-accent" /></span>
              </div>
              <div className="ui-row">
                <p className="ui-row-title">{t('yourCurrentBalance')}</p>
                {wallet.isLoading ? (
                  <Loader2 size={16} className="animate-spin text-muted-foreground" aria-hidden="true" />
                ) : (
                  <span className="ui-row-title">
                    <CoinAmount value={walletBalance ?? 0} className={cn(walletBalance !== null && walletBalance < checkoutItem.price && 'text-error')} />
                  </span>
                )}
              </div>
              {walletBalance !== null && walletBalance < checkoutItem.price && (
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
                disabled={processing || walletBalance === null || walletBalance < checkoutItem.price}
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

  // ── the listing page (/market/:id) — Amazon's shape: picture, buy box, delivery, details ──
  if (itemId) {
    const item = listing.data ?? null;
    const cart = <CartControl count={saving.savedCount} />;

    if (!item) {
      return (
        <div className="ui-shell ui-shell--wide">
          <PageHeader backTo="/market" title={t('migrantMarketTitle')} right={cart} />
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

    const isOwn = item.seller.id === session?.user?.id;
    const isSaved = saving.savedIds.has(item.id);

    return (
      <div className="ui-shell ui-shell--wide">
        <PageHeader backTo="/market" title={t('migrantMarketTitle')} right={cart} />

        <div className="market-detail">
          <section className="ui-card">
            <div ref={hero} className="market-hero">
              <img src={item.image} alt={item.name} decoding="async" referrerPolicy="no-referrer" />
              <MarketTags item={item} />
            </div>
          </section>

          <div>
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
              <div className="market-buy-actions">
                {isOwn ? (
                  <span className="ui-pill ui-pill--keep-label cursor-default">{t('yourListing')}</span>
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

            <UiSectionLabel>{t('sellerInformation')}</UiSectionLabel>
            <section className="ui-card">
              <Link to={`/profile/${item.seller.id}`} className="ui-row ui-row--media">
                <span className="ui-row-thumb ui-row-thumb--round">
                  {item.seller.avatar ? <img src={item.seller.avatar} alt="" /> : item.seller.name.charAt(0)}
                </span>
                <div className="min-w-0">
                  <p className="ui-row-title truncate">{item.seller.name}</p>
                  <p className="ui-row-desc">{t('registeredSeller')}</p>
                </div>
                <span />
              </Link>
            </section>
          </div>
        </div>

        <UiSectionLabel>{t('productServiceDescription')}</UiSectionLabel>
        <section className="ui-card ui-card--padded">
          <p className="market-description">{item.description}</p>
        </section>

        {checkoutModal}
      </div>
    );
  }

  // ── the market ─────────────────────────────────────────────────────────────────────────
  const sectionLabel = directory.searching
    ? t('marketResults')
    : filters.subcategory !== 'all'
      ? stripLeadingEmoji(t(MARKET_CATEGORIES.find((c) => c.id === filters.subcategory)?.labelKey ?? 'catOtherProductsPlain'))
      : t(SORT_LABEL_KEY[filters.sort]);

  return (
    <div className="ui-shell ui-shell--wide">
      <PageHeader backTo="/" title={t('migrantMarketTitle')} right={<CartControl count={saving.savedCount} />} />

      <UiTabStrip<MarketTab>
        className="mb-[14px]"
        label={t('migrantMarketTitle')}
        value={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'browse', label: t('exploreMarket'), icon: Store },
          { id: 'sell', label: t('publishListing'), icon: Plus },
          { id: 'my-shop', label: t('mySellerPanel'), icon: TrendingUp },
          { id: 'purchases', label: t('myPurchases'), icon: Package },
        ]}
      />

      {activeTab === 'browse' && (
        <>
          <PageFilterBar
            label={t('filters')}
            searchValue={searchQuery}
            onSearchChange={setSearchQuery}
            searchPlaceholder={t('marketSearchPlaceholder')}
          >
            <select
              value={filters.sort}
              onChange={(event) => { if (isMarketSort(event.target.value)) setFilter('sort', event.target.value); }}
              className={filterSelectClassName}
              aria-label={t('marketSortLabel')}
            >
              {MARKET_SORTS.map((sort) => <option key={sort} value={sort}>{t(SORT_LABEL_KEY[sort])}</option>)}
            </select>
            <select
              value={filters.subcategory}
              onChange={(event) => setFilter('subcategory', event.target.value)}
              className={filterSelectClassName}
              aria-label={t('category')}
            >
              <option value="all">{t('allProducts')}</option>
              {MARKET_CATEGORIES.map((category) => (
                <option key={category.id} value={category.id}>{stripLeadingEmoji(t(category.labelKey))}</option>
              ))}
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
          </PageFilterBar>

          {/* Shop by category: one sliding row of chips, as Amazon's department strip. */}
          <div className="market-categories" role="toolbar" aria-label={t('marketCategories')}>
            <button
              type="button"
              className={cn('ui-chip', filters.subcategory === 'all' && 'ui-chip--on')}
              aria-pressed={filters.subcategory === 'all'}
              onClick={() => setFilter('subcategory', 'all')}
            >
              {t('allProducts')}
            </button>
            {MARKET_CATEGORIES.map((category) => (
              <button
                key={category.id}
                type="button"
                className={cn('ui-chip', filters.subcategory === category.id && 'ui-chip--on')}
                aria-pressed={filters.subcategory === category.id}
                onClick={() => setFilter('subcategory', filters.subcategory === category.id ? 'all' : category.id)}
              >
                {stripLeadingEmoji(t(category.labelKey))}
              </button>
            ))}
          </div>

          <UiSectionLabel>{sectionLabel}</UiSectionLabel>
          {directory.isLoading ? (
            <section className="ui-card" aria-busy="true" aria-label={t('searchingRealAds')}>
              <div className="market-grid">
                {Array.from({ length: 8 }, (_, index) => (
                  <div key={index} className="market-cell" aria-hidden="true">
                    <Skeleton className="aspect-square w-full rounded-none" />
                    <div className="market-cell-body">
                      <Skeleton className="h-3 w-5/6" />
                      <Skeleton className="h-3 w-1/2" />
                      <Skeleton className="h-4 w-2/5" />
                      <Skeleton className="h-3 w-2/3" />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : items.length === 0 && !directory.isError ? (
            <UiEmptyState
              icon={<ShoppingBag size={26} />}
              title={t('noProductFound')}
              desc={t('noResultsForFilter')}
              action={
                <button type="button" onClick={() => setActiveTab('sell')} className="ui-pill ui-pill--primary ui-pill--keep-label">
                  {t('beFirstToPost')}
                </button>
              }
            />
          ) : (
            <section className={cn('ui-card transition-opacity', directory.isUpdating && 'opacity-60')} aria-busy={directory.isUpdating}>
              <div className="market-grid">
                {items.map((item) => (
                  <MarketProductCard
                    key={item.id}
                    item={item}
                    isOwn={item.seller.id === myId}
                    saved={saving.savedIds.has(item.id)}
                    canSave={saving.canSave}
                    saving={saving.pendingId === item.id}
                    onToggleSave={(target, source) => void saving.toggleSaved(target, source)}
                  />
                ))}
              </div>
            </section>
          )}
          <DirectoryFooter {...directory} />
        </>
      )}

      {activeTab === 'sell' && (
        <Suspense
          fallback={
            <section className="ui-card ui-card--padded space-y-3" aria-busy="true">
              {Array.from({ length: 5 }, (_, index) => <Skeleton key={index} className="h-11 w-full" />)}
            </section>
          }
        >
          <MarketSellForm onPublished={() => setActiveTab('browse')} onCancel={() => setActiveTab('browse')} />
        </Suspense>
      )}

      {activeTab === 'my-shop' && (
        !myId ? (
          <UiEmptyState icon={<Store size={26} />} title={t('toastLoginToCreateAds')} />
        ) : (
          <>
            <UiSectionLabel>{t('mySellerPanel')}</UiSectionLabel>
            <section className="ui-card">
              <div className="ui-row">
                <div className="min-w-0">
                  <p className="ui-row-title">{t('totalAdvertised')}</p>
                  <p className="ui-row-desc">{t('activeMarketListings')}</p>
                </div>
                <span className="ui-row-title tabular-nums">{myCount.data ?? myShop.items.length}</span>
              </div>
              <div className="ui-row">
                <div className="min-w-0">
                  <p className="ui-row-title">{t('salesMade')}</p>
                  <p className="ui-row-desc">{t('salesHistory')}</p>
                </div>
                <span className="ui-row-title tabular-nums">{sales.data?.length ?? 0}</span>
              </div>
              <div className="ui-row">
                <div className="min-w-0">
                  <p className="ui-row-title">{t('storeEarnings')}</p>
                  <p className="ui-row-desc">{t('volumeInEmigrantCoins')}</p>
                </div>
                <span className="ui-row-title"><CoinAmount value={totalSales} decimals={1} className="text-accent" /></span>
              </div>
            </section>

            <UiSectionLabel>{t('myActiveListings')}</UiSectionLabel>
            <section className="ui-card">
              {myShop.isLoading ? (
                <div aria-busy="true">
                  {Array.from({ length: 3 }, (_, index) => (
                    <div key={index} className="ui-row ui-row--media" aria-hidden="true">
                      <Skeleton className="h-11 w-11 rounded-[10px]" />
                      <div className="space-y-2"><Skeleton className="h-4 w-2/3" /><Skeleton className="h-3 w-1/3" /></div>
                      <span />
                    </div>
                  ))}
                </div>
              ) : myShop.items.length === 0 ? (
                <div className="ui-row">
                  <div className="min-w-0">
                    <p className="ui-row-title">{t('noItemsListedYet')}</p>
                    <p className="ui-row-desc">{t('publishToAppearHere')}</p>
                  </div>
                  <button type="button" onClick={() => setActiveTab('sell')} className="ui-chip">
                    <Plus size={14} aria-hidden="true" />
                    {t('newItem')}
                  </button>
                </div>
              ) : (
                myShop.items.map((item) => (
                  <div key={item.id} className="ui-row ui-row--media">
                    <Link to={`/market/${item.id}`} className="ui-row-thumb"><img src={item.image} alt="" loading="lazy" /></Link>
                    <div className="min-w-0">
                      <Link to={`/market/${item.id}`} className="ui-row-title block truncate">{item.name}</Link>
                      <p className="ui-row-desc">
                        {formatListingPrice(item.price, item.currency)} · {text.sales(item.salesCount)} · {item.isDigital ? t('marketKindDigital') : text.condition(item.condition)}
                      </p>
                    </div>
                    <button type="button" onClick={() => void removeListing(item)} className="ui-control" aria-label={t('removeItem')} title={t('removeItem')}>
                      <Trash2 size={16} />
                    </button>
                  </div>
                ))
              )}
            </section>
            <DirectoryFooter {...myShop} />

            <UiSectionLabel>{t('salesHistory')}</UiSectionLabel>
            <section className="ui-card">
              {sales.isLoading ? (
                <div className="ui-row" aria-busy="true"><Skeleton className="h-4 w-1/2" /><span /></div>
              ) : (sales.data ?? []).length === 0 ? (
                <div className="ui-row">
                  <div className="min-w-0">
                    <p className="ui-row-title">{t('noSalesYet')}</p>
                    <p className="ui-row-desc">{t('communitySimulatesPurchase')}</p>
                  </div>
                  <span />
                </div>
              ) : (
                (sales.data ?? []).map((sale) => (
                  <div key={sale.id} className="ui-row">
                    <div className="min-w-0">
                      <p className="ui-row-title truncate">{sale.itemName}</p>
                      <p className="ui-row-desc">{sale.buyerName ? `${t('byLabel')} ${sale.buyerName} · ` : ''}{formatDate(sale.createdAt, language)}</p>
                    </div>
                    <span className="ui-row-title"><CoinAmount value={sale.price} decimals={1} className="text-accent" /></span>
                  </div>
                ))
              )}
            </section>
          </>
        )
      )}

      {activeTab === 'purchases' && (
        !myId ? (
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
                  <button type="button" onClick={() => setActiveTab('browse')} className="ui-pill ui-pill--primary ui-pill--keep-label">
                    {t('goToMarket')}
                  </button>
                }
              />
            ) : (
              <section className="ui-card">
                {(purchases.data ?? []).map((record) => (
                  <div key={record.id} className="ui-row ui-row--media">
                    {record.itemId ? (
                      <Link to={`/market/${record.itemId}`} className="ui-row-thumb"><img src={record.image} alt="" loading="lazy" /></Link>
                    ) : (
                      <span className="ui-row-thumb"><img src={record.image} alt="" loading="lazy" /></span>
                    )}
                    <div className="min-w-0">
                      <p className="ui-row-title truncate">{record.itemName}</p>
                      <p className="ui-row-desc">
                        {record.sellerName ? `${t('sellerLabel')} ${record.sellerName} · ` : ''}{formatDate(record.createdAt, language)} · <CoinAmount value={record.price} decimals={1} />
                      </p>
                    </div>
                    {record.isDigital ? (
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
                      <span className="ui-chip ui-chip--sm">{t('inTransit')}</span>
                    )}
                  </div>
                ))}
              </section>
            )}
          </>
        )
      )}

      {checkoutModal}
    </div>
  );
}

export default MarketPage;
