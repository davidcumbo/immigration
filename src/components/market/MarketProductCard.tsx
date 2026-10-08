import React, { useRef } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, ShoppingCart } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import type { MarketItem } from '../../lib/marketDirectory';
import { MarketPrice, MarketRating, MarketTags, useMarketText } from './MarketListingFacts';
import './market.css';

/**
 * One cell of the market grid, compact as Amazon's and eBay's product tiles (owner's rule,
 * 2026-10-08): the picture, two lines of title, the rating and sales, the price, one line on
 * delivery — and nothing else. The whole tile opens the listing, where the buy box is. The cart
 * control on the picture is the platform's save: a saved product goes to the "Carrinho"
 * collection in Guardados, and the symbol fills when it is there.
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
  const text = useMarketText();
  const href = `/market/${item.id}`;
  const media = useRef<HTMLAnchorElement>(null);

  return (
    <article className="market-cell">
      <Link ref={media} to={href} className="market-cell-media" aria-label={item.name}>
        <img src={item.image} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
        <MarketTags item={item} />
      </Link>
      {canSave && !isOwn && (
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
        <MarketRating item={item} />
        <MarketPrice item={item} />
        <span className="market-cell-meta">{isOwn ? t('yourItem') : text.deliverySummary(item)}</span>
      </Link>
    </article>
  );
}
