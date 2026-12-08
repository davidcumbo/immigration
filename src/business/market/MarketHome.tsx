import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList, Pause, Pencil, Play, Plus, Store, TriangleAlert } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Card, EmptyState, ErrorNote, Notice, PageHeader, Spinner, Stat } from '../ui';
import { formatDate } from '../format';
import { useBusinessT } from '../i18n';
import { MARKET_LISTING_STATUSES, MARKET_LISTING_TRANSITIONS, type MarketListingStatus } from '../../market/vocabulary';
import type { Listing, MarketSummary } from './types';
import { ListingStatusBadge, ProductThumb, coins, listingPrice, stockLabel } from './shared';

const FILTERS = ['all', ...MARKET_LISTING_STATUSES] as const;
type Filter = typeof FILTERS[number];

/**
 * The shop's home: what sells, what waits to be shipped, what is running out — and every product,
 * with the quick actions a day needs (publish, pause, edit). Money is counted in PanfiloCoins, the
 * coins the catalogue on immitrip.com is paid in.
 */
export function MarketHome() {
  const { organization, can } = useBusiness();
  const { t } = useBusinessT();
  const args = organization ? { p_org_id: organization.id } : null;
  const summary = useRpc<MarketSummary>('business_market_summary', args);
  const listings = useRpc<Listing[]>('business_market_list_listings', args);
  const [filter, setFilter] = useState<Filter>('all');
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const manage = can('market.manage');
  const verified = organization?.verification_status === 'VERIFIED';
  const count = (status: MarketListingStatus) => summary.data?.listings[status] ?? 0;

  async function setStatus(listing: Listing, status: MarketListingStatus) {
    if (busyId) return;
    if (status === 'archived' && !window.confirm(t('market.archiveConfirm', { name: listing.name }))) return;
    setBusyId(listing.id);
    setError(null);
    try {
      await rpc('business_market_set_listing_status', { p_org_id: organization!.id, p_item_id: listing.id, p_status: status });
      listings.reload();
      summary.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusyId(null);
    }
  }

  const visible = (listings.data ?? []).filter((l) => filter === 'all' || l.status === filter);

  return (
    <div className="flex flex-col gap-5" data-testid="business-market">
      <PageHeader title={t('product.market.title')} description={t('market.description')}
        actions={<>
          <Link to="/market/orders" className="biz-btn">
            <ClipboardList className="h-4 w-4" aria-hidden="true" />{t('market.orders')}
            {summary.data && summary.data.to_fulfil > 0 && <span className="rounded-full bg-biz-accent px-1.5 text-xs font-black text-black">{summary.data.to_fulfil}</span>}
          </Link>
          {manage && <Link to="/market/new" className="biz-btn-primary" data-guide="biz-new-product"><Plus className="h-4 w-4" aria-hidden="true" />{t('market.newProduct')}</Link>}
        </>} />
      {!verified && manage && <Notice tone="info">{t('market.verifyToPublish')} <Link to="/verification" className="font-bold underline">{t('nav.verification')}</Link></Notice>}
      <ErrorNote message={error ?? summary.error ?? listings.error} onRetry={() => { summary.reload(); listings.reload(); }} />

      {summary.data && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label={t('market.stat.onSale')} value={count('active')} hint={t('market.stat.onSaleHint', { drafts: count('draft'), paused: count('paused') + count('sold_out') })} />
          <Stat label={t('market.stat.toFulfil')} value={summary.data.to_fulfil} hint={t('market.stat.toFulfilHint', { shipped: summary.data.orders.shipped ?? 0 })} />
          <Stat label={t('market.stat.revenue30')} value={coins(summary.data.revenue.last_30_days)} hint={t('market.stat.revenueTotal', { total: coins(summary.data.revenue.total) })} />
          <Stat label={t('market.stat.orders30')} value={summary.data.revenue.orders_30_days} hint={t('market.stat.units30', { count: summary.data.revenue.units_30_days })} />
        </div>
      )}

      {summary.data && summary.data.low_stock.length > 0 && (
        <Card title={t('market.lowStock')} description={t('market.lowStockBody')} flush>
          <ul className="divide-y divide-biz-border">
            {summary.data.low_stock.map((item) => (
              <li key={item.id}>
                <Link to={`/market/${item.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-biz-hover">
                  <TriangleAlert className="h-4 w-4 shrink-0 text-biz-danger" aria-hidden="true" />
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-biz-text">{item.name}</span>
                  <span className="shrink-0 text-xs font-semibold text-biz-danger">{stockLabel(item.stock, t)}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!listings.data && !listings.error ? <Spinner /> : listings.data && (
        <Card title={t('market.products')} flush
          actions={listings.data.length > 0 && (
            <div className="flex flex-wrap gap-1" aria-label={t('market.filterByStatus')}>
              {FILTERS.map((value) => (
                <button key={value} type="button" aria-pressed={filter === value} className="biz-chip" onClick={() => setFilter(value)}>
                  {value === 'all' ? t('market.filter.all') : t(`market.status.${value}`)}
                  {value !== 'all' && summary.data ? ` ${count(value)}` : ''}
                </button>
              ))}
            </div>
          )}>
          {listings.data.length === 0 ? (
            <EmptyState icon={<Store className="h-6 w-6" aria-hidden="true" />} title={t('market.noProducts')} body={t('market.noProductsBody')}
              action={manage && <Link to="/market/new" className="biz-btn-primary"><Plus className="h-4 w-4" aria-hidden="true" />{t('market.newProduct')}</Link>} />
          ) : visible.length === 0 ? (
            <EmptyState title={t('market.noProductsInFilter')} />
          ) : (
            <ul className="divide-y divide-biz-border">
              {visible.map((listing) => (
                <li key={listing.id} className="biz-action-row">
                  <Link to={`/market/${listing.id}`} className="biz-action-row-main flex min-w-0 items-center gap-3 hover:underline">
                    <ProductThumb url={listing.image} />
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-biz-text">{listing.name}</span>
                      <span className="block text-xs text-biz-muted">
                        {listingPrice(listing)} · {stockLabel(listing.stock, t)} · {t('market.soldCount', { count: listing.sales_count })}
                        {listing.open_orders ? ` · ${t('market.openOrders', { count: listing.open_orders })}` : ''}
                        {listing.published_at ? ` · ${t('market.publishedOn', { date: formatDate(listing.published_at) })}` : ''}
                      </span>
                    </span>
                  </Link>
                  <div className="biz-action-row-actions items-center">
                    <ListingStatusBadge status={listing.status} />
                    {manage && listing.status !== 'archived' && (
                      <span className="flex gap-1">
                        {MARKET_LISTING_TRANSITIONS[listing.status].includes('active') && (listing.status !== 'sold_out' || listing.stock === null || listing.stock > 0) && (
                          <button type="button" className="biz-icon-btn" disabled={busyId === listing.id} onClick={() => void setStatus(listing, 'active')} aria-label={t('market.publishName', { name: listing.name })} title={t('market.action.active')}>
                            <Play className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                        {listing.status === 'active' && (
                          <button type="button" className="biz-icon-btn" disabled={busyId === listing.id} onClick={() => void setStatus(listing, 'paused')} aria-label={t('market.pauseName', { name: listing.name })} title={t('market.action.paused')}>
                            <Pause className="h-4 w-4" aria-hidden="true" />
                          </button>
                        )}
                        <Link to={`/market/${listing.id}/edit`} className="biz-icon-btn" aria-label={t('market.editName', { name: listing.name })} title={t('common.edit')}>
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </Link>
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}

      {summary.data && summary.data.top_products.length > 0 && (
        <Card title={t('market.topProducts')} flush>
          <ul className="divide-y divide-biz-border">
            {summary.data.top_products.map((item) => (
              <li key={item.id}>
                <Link to={`/market/${item.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-biz-hover">
                  <ProductThumb url={item.image} size={36} />
                  <span className="min-w-0 flex-1 truncate text-sm font-bold text-biz-text">{item.name}</span>
                  <span className="shrink-0 text-xs font-semibold text-biz-text-2">{t('market.soldCount', { count: item.sales_count })}</span>
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
