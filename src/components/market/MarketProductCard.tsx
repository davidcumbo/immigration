import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, ShoppingCart } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import type { MarketItem } from '../../lib/marketDirectory';
import { MarketPrice } from './MarketListingFacts';
import './market.css';
import { mediaSrc } from '../../lib/platform';
import { useDataSaver } from '../media/HeldPhoto';

/**
 * One card of the market grid, in eBay's format (owner's rule, 2026-10-08): the picture in a rounded
 * square box with the cart control on its corner, then only the title and the price. The whole card
 * opens the listing, where everything else is. The cart control is the platform's save: a saved
 * product goes to the "Carrinho" collection in Guardados, and the symbol fills when it is there.
 *
 * `tile` is the small form an organization's page lists its products in (market.css `.market-cell--tile`):
 * four across, the name centred under the picture, no cart control — the saving props are unused there.
 */
export function MarketProductCard({
  item,
  isOwn,
  saved,
  canSave,
  saving,
  onToggleSave,
  tile = false,
}: {
  item: MarketItem;
  isOwn: boolean;
  saved: boolean;
  /** Signed in: the cart control is drawn. */
  canSave: boolean;
  saving: boolean;
  /** `source` is the picture the "fly to cart" animation starts from. */
  onToggleSave: (item: MarketItem, source: HTMLElement | null) => void;
  tile?: boolean;
}) {
  const { t } = useLanguage();
  const saver = useDataSaver();
  const href = `/market/${item.id}`;
  const media = useRef<HTMLAnchorElement>(null);

  return (
    <article className={cn('market-cell', tile && 'market-cell--tile')}>
      <Link ref={media} to={href} className="market-cell-media" aria-label={item.name}>
        {saver ? null : <img src={mediaSrc(item.image)} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />}
      </Link>
      {canSave && !isOwn && !tile && (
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
      <Link to={href} className="market-cell-body">
        <span className="market-cell-title">{item.name}</span>
        <MarketPrice item={item} coins={false} />
      </Link>
    </article>
  );
}
