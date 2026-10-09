import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Archive, Pause, Pencil, Play } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Card, EmptyState, ErrorNote, Notice, PageHeader, Spinner, Stat } from '../ui';
import { countryName, formatDate, formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import { MARKET_LISTING_TRANSITIONS, MARKET_ORDER_STATUSES, parseShippingOptions, type MarketListingStatus } from '../../market/vocabulary';
import type { Listing } from './types';
import { ListingStatusBadge, OrderStatusBadge, ProductThumb, coins, listingPrice, shippingLine, stockLabel } from './shared';

/** One product: its facts, where it stands, its orders — and the switch that puts it on sale. */
export function ListingView() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { organization, can } = useBusiness();
  const { t } = useBusinessT();
  const listing = useRpc<Listing>('business_market_get_listing', organization && id ? { p_org_id: organization.id, p_item_id: id } : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const manage = can('market.manage');

  if (!organization) return null;
  if (listing.error) return <ErrorNote message={listing.error} onRetry={listing.reload} />;
  const item = listing.data;
  if (!item) return <Spinner />;

  async function setStatus(status: MarketListingStatus) {
    if (status === 'archived' && !window.confirm(t('market.archiveConfirm', { name: item!.name }))) return;
    setBusy(true);
    setError(null);
    try {
      await rpc('business_market_set_listing_status', { p_org_id: organization!.id, p_item_id: item!.id, p_status: status });
      listing.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(false);
    }
  }

  const allowed = MARKET_LISTING_TRANSITIONS[item.status];
  const canPublish = allowed.includes('active') && (item.status !== 'sold_out' || item.stock === null || item.stock > 0);
  const shipping = parseShippingOptions(item.shipping_options);
  const orders = item.orders ?? {};
  const openOrders = (orders.paid ?? 0) + (orders.processing ?? 0) + (orders.shipped ?? 0);
  const unverified = organization.verification_status !== 'VERIFIED';

  return (
    <div className="flex flex-col gap-5" data-testid="business-market-listing">
      <PageHeader eyebrow={<Link to="/market" className="hover:underline">{t('product.market.title')}</Link>} title={item.name}
        description={<span className="flex flex-wrap items-center gap-2"><ListingStatusBadge status={item.status} /><span>{t(`market.category.${item.subcategory}`)}</span></span>}
        actions={manage && item.status !== 'archived' && (
          <>
            {canPublish && (
              <button type="button" className="biz-btn-primary" disabled={busy} onClick={() => void setStatus('active')}>
                <Play className="h-4 w-4" aria-hidden="true" />{t('market.action.active')}
              </button>
            )}
            {allowed.includes('paused') && (
              <button type="button" className="biz-btn" disabled={busy} onClick={() => void setStatus('paused')}>
                <Pause className="h-4 w-4" aria-hidden="true" />{t('market.action.paused')}
              </button>
            )}
            <Link to={`/market/${item.id}/edit`} className="biz-btn"><Pencil className="h-4 w-4" aria-hidden="true" />{t('common.edit')}</Link>
            <button type="button" className="biz-btn" disabled={busy} onClick={() => void setStatus('archived')}>
              <Archive className="h-4 w-4" aria-hidden="true" />{t('market.action.archived')}
            </button>
          </>
        )} />
      {item.status === 'draft' && unverified && manage && <Notice tone="info">{t('market.verifyToPublish')} <Link to="/verification" className="font-bold underline">{t('nav.verification')}</Link></Notice>}
      {item.status === 'draft' && !unverified && manage && <Notice tone="info">{t('market.draftNotice')}</Notice>}
      {item.status === 'sold_out' && manage && <Notice tone="warning">{t('market.soldOutNotice')}</Notice>}
      <ErrorNote message={error} />

      <div className="grid gap-3 sm:grid-cols-3">
        <Stat label={t('market.field.price')} value={listingPrice(item)} hint={item.rating != null ? t('market.rating', { value: Number(item.rating).toFixed(1) }) : undefined} />
        <Stat label={t('market.field.stock')} value={stockLabel(item.stock, t)} hint={openOrders > 0 ? t('market.openOrders', { count: openOrders }) : undefined} />
        <Stat label={t('market.sold')} value={item.sales_count} hint={item.published_at ? t('market.publishedOn', { date: formatDate(item.published_at) }) : t('market.notPublished')} />
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card title={t('market.section.product')}>
          <div className="flex flex-col gap-4">
            <ProductThumb url={item.image} size={160} className="self-start" />
            <dl className="biz-dl">
              <dt>{t('market.field.condition')}</dt><dd>{t(`market.condition.${item.condition}`)}</dd>
              {item.brand && <><dt>{t('market.field.brand')}</dt><dd>{item.brand}</dd></>}
              <dt>{t('market.field.kind')}</dt><dd>{item.is_digital ? t('market.kind.digital') : t('market.kind.physical')}</dd>
              {!item.is_digital && (
                <>
                  <dt>{t('market.field.location')}</dt><dd>{[item.location_city, countryName(item.location_country)].filter(Boolean).join(', ') || '—'}</dd>
                  <dt>{t('market.field.imported')}</dt><dd>{item.is_imported ? (item.imported_from ? t('market.importedFrom', { country: countryName(item.imported_from) }) : t('common.yes')) : t('common.no')}</dd>
                </>
              )}
              <dt>{t('market.createdOn')}</dt><dd>{formatDateTime(item.created_at)}</dd>
            </dl>
            {item.description && <p className="whitespace-pre-line text-sm text-biz-text-2">{item.description}</p>}
          </div>
        </Card>

        <div className="flex flex-col gap-5">
          <Card title={t('market.section.delivery')}>
            {item.is_digital ? <p className="text-sm text-biz-text-2">{t('market.delivery.digitalBody')}</p> : (
              <ul className="flex flex-col gap-2 text-sm text-biz-text-2">
                {shipping.map((option) => <li key={option.to}>{shippingLine(option, item.currency, t)}</li>)}
                {item.pickup_available && <li>{t('market.delivery.pickup')}</li>}
                {item.local_contact && <li>{t('market.delivery.local')}</li>}
                {shipping.length === 0 && !item.pickup_available && !item.local_contact && <li className="text-biz-muted">{t('market.delivery.none')}</li>}
              </ul>
            )}
          </Card>

          <Card title={t('market.orders')} flush actions={<Link to="/market/orders" className="biz-btn h-8">{t('market.allOrders')}</Link>}>
            <div className="flex flex-wrap gap-2 border-b border-biz-border px-4 py-3">
              {MARKET_ORDER_STATUSES.map((status) => (
                <span key={status} className="inline-flex items-center gap-1 rounded-full border border-biz-border px-2 py-0.5 text-xs font-semibold text-biz-text-2">
                  {t(`market.orderStatus.${status}`)} <span className="font-bold text-biz-text">{orders[status] ?? 0}</span>
                </span>
              ))}
            </div>
            {!item.recent_orders || item.recent_orders.length === 0 ? <EmptyState title={t('market.noOrdersForProduct')} /> : (
              <ul className="divide-y divide-biz-border">
                {item.recent_orders.map((order) => (
                  <li key={order.id}>
                    <Link to={`/market/orders/${order.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-biz-hover">
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-biz-text">{order.buyer?.name ?? order.buyer?.username ?? t('members.unnamed')}</span>
                        <span className="block text-xs text-biz-muted">{t('market.quantityShort', { count: order.quantity })} · {coins(order.price_paid)} · {formatDateTime(order.created_at)}</span>
                      </span>
                      <OrderStatusBadge status={order.status} />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>
      {item.status === 'archived' && manage && (
        <div className="flex justify-end"><button type="button" className="biz-btn" onClick={() => navigate('/market')}>{t('market.backToShop')}</button></div>
      )}
    </div>
  );
}
