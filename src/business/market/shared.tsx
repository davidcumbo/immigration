import { Package } from 'lucide-react';
import { useBusinessT } from '../i18n';
import { activeBusinessLocale } from '../i18n/runtime';
import { countryName } from '../format';
import {
  MARKET_COIN_SYMBOL, MARKET_LOW_STOCK, formatListingPrice, isCoins,
  type MarketListingStatus, type MarketOrderStatus, type ShippingOption,
} from '../../market/vocabulary';
import type { Listing } from './types';

/** Status drawn by shape and words; only "on sale" and "delivered" use the accent. */
export function ListingStatusBadge({ status }: { status: MarketListingStatus }) {
  const { t } = useBusinessT();
  const tone = status === 'active' ? 'border-biz-accent text-biz-accent-text'
    : status === 'archived' ? 'border-biz-border text-biz-muted'
      : 'border-biz-border-strong text-biz-text-2';
  return <span className={`inline-flex shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>{t(`market.status.${status}`)}</span>;
}

export function OrderStatusBadge({ status }: { status: MarketOrderStatus }) {
  const { t } = useBusinessT();
  const tone = status === 'delivered' ? 'border-biz-accent text-biz-accent-text'
    : status === 'cancelled' ? 'border-biz-border text-biz-muted'
      : 'border-biz-border-strong text-biz-text-2';
  return <span className={`inline-flex shrink-0 whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-semibold ${tone}`}>{t(`market.orderStatus.${status}`)}</span>;
}

/** Coins, as the shop's money is counted: "12.5 PpC". */
export function coins(value: number | string | null | undefined): string {
  const n = Number(value ?? 0);
  return `${new Intl.NumberFormat(activeBusinessLocale(), { minimumFractionDigits: 1, maximumFractionDigits: 2 }).format(Number.isFinite(n) ? n : 0)} ${MARKET_COIN_SYMBOL}`;
}

/** The listing's price in its own currency, with the coins it is sold for when that differs. */
export function listingPrice(listing: Pick<Listing, 'price' | 'currency'>): string {
  const own = formatListingPrice(Number(listing.price), listing.currency);
  return isCoins(listing.currency) ? own : `${own} · ${coins(listing.price)}`;
}

/** A product photo, or a quiet placeholder. Only the platform's own media paths and https are loaded. */
export function ProductThumb({ url, size = 48, className = '' }: { url: string | null | undefined; size?: number; className?: string }) {
  const safe = url && (url.startsWith('/media/') || url.startsWith('https://')) ? url : null;
  return safe ? (
    <img src={safe} alt="" width={size} height={size} className={`shrink-0 rounded-lg border border-biz-border object-cover ${className}`} style={{ width: size, height: size }} loading="lazy" decoding="async" referrerPolicy="no-referrer" />
  ) : (
    <span aria-hidden="true" className={`flex shrink-0 items-center justify-center rounded-lg border border-biz-border bg-biz-surface-2 text-biz-muted ${className}`} style={{ width: size, height: size }}>
      <Package className="h-5 w-5" aria-hidden="true" />
    </span>
  );
}

/** "In stock · 12", "Last units · 2", "Sold out" or "Not counted". */
export function stockLabel(stock: number | null, t: (key: string, vars?: Record<string, string | number>) => string): string {
  if (stock === null || stock === undefined) return t('market.stock.uncounted');
  if (stock <= 0) return t('market.stock.none');
  if (stock <= MARKET_LOW_STOCK) return t('market.stock.low', { count: stock });
  return t('market.stock.some', { count: stock });
}

export function shippingLine(option: ShippingOption, currency: string, t: (key: string, vars?: Record<string, string | number>) => string): string {
  const cost = option.price === 0 ? t('market.shipping.free') : formatListingPrice(option.price, currency);
  return `${countryName(option.to)} · ${cost} · ${t('market.shipping.days', { count: option.days })}`;
}
