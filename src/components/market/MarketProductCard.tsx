import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, ShoppingCart } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import type { MarketItem } from '../../lib/marketDirectory';
import { Skeleton } from '../ui/Skeleton';
import { VerifiedBadge } from '../VerifiedBadge';
import { MarketPrice } from './MarketListingFacts';
import type { MarketSaving } from './marketControls';
import './market.css';

/**
 * One card of the market grid, in eBay's format (owner's rule, 2026-10-08): the picture in a rounded
 * square box with the cart control on its corner, then only the title and the price. The whole card
 * opens the listing, where everything else is. The cart control is the platform's save: a saved
 * product goes to the "Carrinho" collection in Guardados, and the symbol fills when it is there.
 *
 * Beside the cart, on the same corner, the platform's verification seal when HIMMIH verified the
 * organization that sells it (owner, 2026-10-17: "aí onde tem o carrinho no card, deve ter o símbolo de
 * verificado"). Where there is no cart (the reader's own product, or a reader not signed in), the seal
 * alone takes the corner.
 */
export function MarketProductCard({
  item,
  isOwn,
  saved,
  canSave,
  saving,
  onToggleSave,
}: {
  item: MarketItem;
  isOwn: boolean;
  saved: boolean;
  /** Signed in: the cart control is drawn. */
  canSave: boolean;
  saving: boolean;
  /** `source` is the picture the "fly to cart" animation starts from. */
  onToggleSave: (item: MarketItem, source: HTMLElement | null) => void;
}) {
  const { t } = useLanguage();
  const href = `/market/${item.id}`;
  const media = useRef<HTMLAnchorElement>(null);
  const verified = item.organization?.verified === true;
  const cart = canSave && !isOwn;

  return (
    <article className="market-cell">
      <Link ref={media} to={href} className="market-cell-media" aria-label={item.name}>
        <img src={item.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
      </Link>
      {(verified || cart) && (
        <div className="market-cell-corner">
          {verified && <VerifiedBadge className="market-cell-verified" label={t('marketVerifiedOrg')} />}
          {cart && (
            <button
              type="button"
              className="ui-control market-cell-save"
              aria-pressed={saved}
              aria-label={saved ? t('marketInCart') : t('marketSaveToCart')}
              title={saved ? t('marketInCart') : t('marketSaveToCart')}
              disabled={saving}
              onClick={() => onToggleSave(item, media.current)}
            >
              {saving ? <Loader2 size={18} className="animate-spin" /> : <ShoppingCart size={18} fill={saved ? 'currentColor' : 'none'} />}
            </button>
          )}
        </div>
      )}
      <Link to={href} className="market-cell-body">
        <span className="market-cell-title">{item.name}</span>
        <MarketPrice item={item} coins={false} />
      </Link>
    </article>
  );
}

/**
 * Products, wherever HIMMIH BUY lists them — a category's page and an organization's page — drawn by
 * this one grid, so they cannot drift apart (owner, 2026-10-17: an organization's products "exatamente
 * assim … como a página de produtos dentro duma categoria"). Two across on a phone, three on a tablet,
 * four on a desktop (market.css `.market-grid`). `updating` dims what is on screen while the next answer
 * is on its way.
 */
export function MarketProductGrid({ items, saving, updating = false }: { items: MarketItem[]; saving: MarketSaving; updating?: boolean }) {
  return (
    <div className={cn('market-grid transition-opacity', updating && 'opacity-60')} aria-busy={updating}>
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
  );
}

/** The same grid while its first products load: the cards' shapes, empty. */
export function MarketProductGridSkeleton({ label }: { label: string }) {
  return (
    <div className="market-grid" aria-busy="true" aria-label={label}>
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
  );
}
