import React from 'react';
import { Link } from 'react-router-dom';
import { Bookmark, Loader2, Trash2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import type { MarketItem } from '../../lib/marketDirectory';
import { MarketPrice, MarketRating, MarketTags, useMarketText } from './MarketListingFacts';
import './market.css';

/**
 * One cell of the market grid, shaped like Amazon's: the picture, the title, the rating and
 * sales, the price large, one line on delivery, then "Comprar". The bookmark on the picture is
 * the platform's save: a saved product goes to the "Carrinho" collection in Guardados.
 */
export function MarketProductCard({
  item,
  isOwn,
  saved,
  canSave,
  saving,
  onToggleSave,
  onBuy,
  onRemove,
}: {
  item: MarketItem;
  isOwn: boolean;
  saved: boolean;
  /** Signed in: the bookmark is drawn. */
  canSave: boolean;
  saving: boolean;
  onToggleSave: (item: MarketItem) => void;
  onBuy: (item: MarketItem) => void;
  onRemove: (item: MarketItem) => void;
}) {
  const { t } = useLanguage();
  const text = useMarketText();
  const href = `/market/${item.id}`;

  return (
    <article className="market-cell">
      <Link to={href} className="market-cell-media" aria-label={item.name}>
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
          onClick={() => onToggleSave(item)}
        >
          {saving ? <Loader2 size={18} className="animate-spin" /> : <Bookmark size={18} fill={saved ? 'currentColor' : 'none'} />}
        </button>
      )}
      <div className="market-cell-body">
        <Link to={href} className="market-cell-title">{item.name}</Link>
        <MarketRating item={item} />
        <MarketPrice item={item} />
        <p className="market-cell-meta">{text.deliverySummary(item)}</p>
        <p className="market-cell-meta">{t('byLabel')} {item.seller.name}</p>
        <div className="market-cell-actions">
          {isOwn ? (
            <>
              <span className="ui-chip">{t('yourItem')}</span>
              <button type="button" className="ui-control" onClick={() => onRemove(item)} aria-label={t('removeAdvertisedProduct')} title={t('removeAdvertisedProduct')}>
                <Trash2 size={16} />
              </button>
            </>
          ) : (
            <button type="button" className="ui-pill ui-pill--primary ui-pill--keep-label" onClick={() => onBuy(item)}>
              {t('marketBuyNow')}
            </button>
          )}
        </div>
      </div>
    </article>
  );
}
