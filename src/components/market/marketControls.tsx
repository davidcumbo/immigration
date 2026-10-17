import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Search, ShoppingCart, Store } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { useAuth } from '../../lib/AuthContext';
import { useToast } from '../../lib/ToastContext';
import { Avatar } from '../Avatar';
import { SEARCH_MAX_QUERY_LENGTH } from '../../lib/searchClient';
import { businessOrigin, navigateToTrustedBusinessOrigin } from '../../lib/businessHandoff';
import type { MarketItem } from '../../lib/marketDirectory';
import { CART_COLLECTION_ROUTE, toSavedCollectionError } from '../../lib/savedCollections';
import { useSavedMarketItemIds, useToggleMarketSaved } from '../../hooks/useSavedCollections';
import { MARKET_CART_CONTROL_ID, flyToCart } from './flyToCart';
import './market.css';

/**
 * The pieces every HIMMIH BUY screen shares — the market's pages (src/pages/MarketPage.tsx) and an
 * organization's page (src/pages/OrganizationPage.tsx): the cart in the bar and the save behind it,
 * the shop's way into HIMMIH Business, and the search drawn as the comment composer.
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

export type MarketSaving = ReturnType<typeof useMarketSaving>;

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
    <button type="button" className="ui-control" aria-label={t('marketSellOnBusiness')} title={t('marketSellOnBusiness')}
      onClick={() => navigateToTrustedBusinessOrigin(`${businessOrigin()}/market`)}>
      <Store size={20} />
    </button>
  );
}

/**
 * A search inside HIMMIH BUY, drawn exactly as the comment composer (CommentSection, owner's rule
 * 2026-10-09): the reader's avatar, the field, the round blue control — the composer's look is
 * restated for a page in market.css (`.market-search`). The results follow the typing; the control
 * (or the keyboard's search key) hands focus to the results, which puts a phone's keyboard away and
 * tells a screen reader where they are. The text is cut at the Worker's limit here too: iOS counts
 * `maxLength` in characters as drawn, not in the UTF-16 units the Worker counts.
 */
export function MarketSearchBar({ value, onChange, onSubmit, label }: { value: string; onChange: (value: string) => void; onSubmit: () => void; label: string }) {
  const { t } = useLanguage();
  const { session } = useAuth();
  return (
    <div role="search" className="market-search">
      <div className="market-search-avatar" aria-hidden="true">
        <Avatar src={session?.user.user_metadata.avatar_url} className="w-full h-full" />
      </div>
      <input
        type="text"
        enterKeyHint="search"
        maxLength={SEARCH_MAX_QUERY_LENGTH}
        value={value}
        onChange={(event) => onChange(event.target.value.slice(0, SEARCH_MAX_QUERY_LENGTH))}
        onKeyDown={(event) => event.key === 'Enter' && onSubmit()}
        placeholder={label}
        aria-label={label}
        className="ui-input min-w-0 flex-1"
      />
      <button
        type="button"
        onClick={onSubmit}
        disabled={!value.trim()}
        aria-label={t('search')}
        className="ui-control ui-control--primary disabled:cursor-not-allowed"
      >
        <Search size={18} />
      </button>
    </div>
  );
}
