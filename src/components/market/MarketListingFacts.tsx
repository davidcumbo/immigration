import React, { useMemo } from 'react';
import { MapPin, Package, PackageCheck, Plane, Star, Truck, UserCheck, Zap } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import {
  CONDITION_LABEL_KEY,
  MARKET_LOW_STOCK,
  categoryLabelKey,
  countryName,
  formatCoins,
  isCoins,
  listingPriceParts,
  stripLeadingEmoji,
  type MarketCondition,
  type ShippingOption,
} from '../../lib/marketListing';
import type { MarketItem } from '../../lib/marketDirectory';
import { cn } from '../../lib/utils';
import './market.css';

/**
 * The words a listing is described with — the same on the grid card, the listing page, the
 * checkout and the seller's own list, so a product never says one thing in one place and
 * another elsewhere. Pure formatting over the listing; nothing here reads the network.
 */
export function useMarketText() {
  const { t, language } = useLanguage();
  return useMemo(() => {
    const country = (code: string | null | undefined) => countryName(language, code);
    const condition = (value: MarketCondition) => t(CONDITION_LABEL_KEY[value]);
    const category = (item: Pick<MarketItem, 'displayCategory' | 'category'>) =>
      stripLeadingEmoji(t(categoryLabelKey(item.displayCategory, item.category)));
    const sales = (count: number) => (count === 1 ? t('marketSalesOne') : t('marketSales').replace('{count}', String(count)));
    const days = (count: number) => (count === 1 ? t('marketShippingDaysOne') : t('marketShippingDays').replace('{days}', String(count)));
    const shippingCost = (option: ShippingOption, currency: string | undefined) => {
      if (option.price === 0) return t('marketShippingFree');
      const { symbol, amount } = listingPriceParts(option.price, currency);
      return `${symbol} ${amount}`;
    };
    /** "Lisboa, Portugal" / "Portugal" / "". */
    const place = (item: Pick<MarketItem, 'locationCity' | 'locationCountry'>) =>
      [item.locationCity, country(item.locationCountry)].filter(Boolean).join(', ');
    /** One line for the grid: the first way the product reaches the buyer. */
    const deliverySummary = (item: MarketItem) => {
      if (item.isDigital) return t('marketKindDigital');
      if (item.shipping.length > 0) {
        const first = country(item.shipping[0].to);
        const more = item.shipping.length - 1;
        return `${t('marketShipsTo')} ${first}${more > 0 ? ` +${more}` : ''}`;
      }
      if (item.pickupAvailable) return t('marketPickup');
      if (item.localContact) return t('marketLocalContactShort');
      return t('marketDeliveryToArrange');
    };
    /** "Últimas 2" / "Esgotado" / "Indisponível de momento" — or nothing, when there is nothing to say. */
    const stockLine = (item: Pick<MarketItem, 'stock' | 'status' | 'available' | 'isDigital'>) => {
      if (!item.available) return item.status === 'sold_out' || item.stock === 0 ? t('marketOutOfStock') : t('marketUnavailable');
      if (item.isDigital || item.stock === null) return '';
      if (item.stock <= MARKET_LOW_STOCK) return t('marketLowStock').replace('{count}', String(item.stock));
      return '';
    };
    return { country, condition, category, sales, days, shippingCost, place, deliverySummary, stockLine };
  }, [t, language]);
}

/**
 * The price, in the listing's currency, with its coin equivalent when that is not coins. The grid
 * card passes `coins={false}`: there it is only the title and the price (owner's rule, 2026-10-08).
 */
export function MarketPrice({ item, large = false, coins = true, className }: {
  item: Pick<MarketItem, 'price' | 'currency'>;
  large?: boolean;
  coins?: boolean;
  className?: string;
}) {
  const { symbol, amount } = listingPriceParts(item.price, item.currency);
  return (
    <div className={cn('market-price', large && 'market-price--large', className)}>
      <span className="market-price-symbol">{symbol}</span>
      <span className="market-price-amount">{amount}</span>
      {coins && !isCoins(item.currency) && <span className="market-price-coins">{formatCoins(item.price)}</span>}
    </div>
  );
}

/** The star, "4.8 · 12 vendas" — the rating only when there is one (never a default). */
export function MarketRating({ item }: { item: Pick<MarketItem, 'rating' | 'salesCount'> }) {
  const text = useMarketText();
  return (
    <div className="market-rating">
      {item.rating !== null && (
        <>
          <Star size={12} className="fill-current" aria-hidden="true" />
          <span className="market-rating-value">{item.rating.toFixed(1)}</span>
          <span aria-hidden="true">·</span>
        </>
      )}
      <span>{text.sales(item.salesCount)}</span>
    </div>
  );
}

/** The corner tags on a picture: imported, digital. */
export function MarketTags({ item }: { item: Pick<MarketItem, 'isImported' | 'isDigital'> }) {
  const { t } = useLanguage();
  if (!item.isImported && !item.isDigital) return null;
  return (
    <div className="market-cell-tags" aria-hidden="true">
      {item.isImported && <span className="market-tag">{t('marketImported')}</span>}
      {item.isDigital && <span className="market-tag">{t('marketKindDigital')}</span>}
    </div>
  );
}

function FactRow({ icon, title, desc }: { icon: React.ReactNode; title: React.ReactNode; desc?: React.ReactNode }) {
  return (
    <div className="ui-row ui-row--media">
      <span className="ui-row-thumb">{icon}</span>
      <div className="min-w-0">
        <p className="ui-row-title">{title}</p>
        {desc && <p className="ui-row-desc">{desc}</p>}
      </div>
      <span />
    </div>
  );
}

/** The listing page's "Entrega" card: every way the product reaches the buyer. */
export function MarketDeliveryRows({ item }: { item: MarketItem }) {
  const { t } = useLanguage();
  const text = useMarketText();
  if (item.isDigital) {
    return <FactRow icon={<Zap size={18} />} title={t('marketKindDigital')} desc={t('digitalAvailableImmediately')} />;
  }
  const rows: React.ReactNode[] = [];
  for (const option of item.shipping) {
    rows.push(
      <FactRow
        key={`ship-${option.to}`}
        icon={<Truck size={18} />}
        title={`${t('marketShipsTo')} ${text.country(option.to)}`}
        desc={`${text.shippingCost(option, item.currency)} · ${text.days(option.days)}`}
      />,
    );
  }
  if (item.pickupAvailable) {
    const place = text.place(item);
    rows.push(<FactRow key="pickup" icon={<PackageCheck size={18} />} title={t('marketPickup')} desc={place ? t('marketPickupIn').replace('{place}', place) : undefined} />);
  }
  if (item.localContact) {
    rows.push(<FactRow key="local" icon={<UserCheck size={18} />} title={t('marketLocalContactShort')} desc={t('marketLocalContactDesc')} />);
  }
  if (rows.length === 0) {
    rows.push(<FactRow key="arrange" icon={<Package size={18} />} title={t('marketDeliveryToArrange')} />);
  }
  return <>{rows}</>;
}

/** The listing page's "Detalhes" card: condition, brand, origin, where it is. */
export function MarketDetailRows({ item }: { item: MarketItem }) {
  const { t } = useLanguage();
  const text = useMarketText();
  const place = text.place(item);
  return (
    <>
      <div className="ui-row">
        <p className="ui-row-title">{t('marketConditionLabel')}</p>
        <span className="ui-row-desc">{text.condition(item.condition)}</span>
      </div>
      {item.brand && (
        <div className="ui-row">
          <p className="ui-row-title">{t('marketBrand')}</p>
          <span className="ui-row-desc">{item.brand}</span>
        </div>
      )}
      <div className="ui-row">
        <p className="ui-row-title">{t('category')}</p>
        <span className="ui-row-desc">{text.category(item)}</span>
      </div>
      {item.isImported && (
        <FactRow
          icon={<Plane size={18} />}
          title={t('marketImported')}
          desc={item.importedFrom ? t('marketImportedFrom').replace('{country}', text.country(item.importedFrom)) : undefined}
        />
      )}
      {place && !item.isDigital && (
        <FactRow icon={<MapPin size={18} />} title={t('marketLocation')} desc={place} />
      )}
    </>
  );
}
