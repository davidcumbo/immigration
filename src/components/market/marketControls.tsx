import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ShoppingCart, Store } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useToast } from '../../lib/ToastContext';
import { SEARCH_MAX_QUERY_LENGTH } from '../../lib/searchClient';
import { businessOrigin, navigateToTrustedBusinessOrigin } from '../../lib/businessHandoff';
import type { MarketItem } from '../../lib/marketDirectory';
import { CART_COLLECTION_ROUTE, toSavedCollectionError } from '../../lib/savedCollections';
import { useSavedMarketItemIds, useToggleMarketSaved } from '../../hooks/useSavedCollections';
import { MARKET_CART_CONTROL_ID, flyToCart } from './flyToCart';
import { ExpandingSearchBar } from '../ui/ExpandingSearchBar';
import './market.css';

/**
 * Shared HIMMIH BUY controls: cart (market front / category bars), save-to-cart behind product
 * cards, Business handoff, and ExpandingSearchBar for surfaces that do not own PageHeader.search
 * (organization shop still uses PageHeader.search on OrganizationPage).
 */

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
 * The market's cart state and toggle (the save, drawn as a cart), shared by every grid and the listing
 * page. Signed-out readers get `canSave = false` and no request is made.
 */
export function useMarketSaving() {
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
export function CartControl({ count }: { count: number }) {
  const { t } = useLanguage();
  return (
    <Link id={MARKET_CART_CONTROL_ID} to={CART_COLLECTION_ROUTE} className="ui-control market-cart" aria-label={t('marketCartOpen')} title={t('marketCartOpen')}>
      <ShoppingCart size={20} />
      {count > 0 && <span className="market-cart-count" aria-hidden="true">{count > 99 ? '99+' : count}</span>}
    </Link>
  );
}

/** Selling happens in HIMMIH Business: the shop opens there, with its own sign-in handoff. */
export function SellControl() {
  const { t } = useLanguage();
  return (
    <button type="button" className="ui-control" data-guide="market-sell" aria-label={t('marketSellOnBusiness')} title={t('marketSellOnBusiness')}
      onClick={() => navigateToTrustedBusinessOrigin(`${businessOrigin()}/market`)}>
      <Store size={20} />
    </button>
  );
}

/**
 * HIMMIH BUY search — group-topic lupa that expands into a filled field.
 * Closing (or clearing) hands focus to the results via onSubmit.
 */
export function MarketSearchBar({ value, onChange, onSubmit, label }: { value: string; onChange: (value: string) => void; onSubmit: () => void; label: string }) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(() => value.trim().length > 0);
  return (
    <ExpandingSearchBar
      open={open}
      value={value}
      onValueChange={(next) => onChange(next.slice(0, SEARCH_MAX_QUERY_LENGTH))}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) onSubmit();
      }}
      onSubmit={onSubmit}
      placeholder={label}
      label={label}
      closeLabel={t('close') || 'Close'}
      submitLabel={t('search') || 'Search'}
      className="market-search"
    />
  );
}
