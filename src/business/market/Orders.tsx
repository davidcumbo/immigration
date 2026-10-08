import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { ClipboardList } from 'lucide-react';
import { useBusiness } from '../BusinessContext';
import { rpc } from '../api';
import { Card, EmptyState, ErrorNote, PageHeader, Spinner } from '../ui';
import { countryName, formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import { MARKET_ORDER_STATUSES, type MarketOrderStatus } from '../../market/vocabulary';
import type { Order } from './types';
import { OrderStatusBadge, ProductThumb, coins } from './shared';

const FILTERS = ['open', 'all', ...MARKET_ORDER_STATUSES] as const;
type Filter = typeof FILTERS[number];
const PAGE = 50;

/** Every order of the shop, newest first, a page at a time; "open" is what still needs the shop's hands. */
export function Orders() {
  const { organization } = useBusiness();
  const { t } = useBusinessT();
  const [filter, setFilter] = useState<Filter>('open');
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const orgId = organization?.id ?? null;

  async function load(before: string | null): Promise<Order[]> {
    const status: MarketOrderStatus | null = filter === 'open' || filter === 'all' ? null : filter;
    return rpc<Order[]>('business_market_list_orders', { p_org_id: orgId, p_status: status, p_open: filter === 'open', p_limit: PAGE, p_before: before });
  }

  useEffect(() => {
    if (!orgId) return undefined;
    let active = true;
    setOrders(null);
    setError(null);
    load(null)
      .then((page) => { if (active) { setOrders(page); setMore(page.length === PAGE); } })
      .catch((err) => { if (active) { setOrders([]); setError(err instanceof Error ? err.message : t('error.loadFailed')); } });
    return () => { active = false; };
  }, [orgId, filter]); // eslint-disable-line react-hooks/exhaustive-deps

  async function loadMore() {
    const last = orders?.[orders.length - 1];
    if (!last) return;
    setLoadingMore(true);
    try {
      const page = await load(last.created_at);
      setOrders((current) => [...(current ?? []), ...page]);
      setMore(page.length === PAGE);
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.loadFailed'));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <div className="flex flex-col gap-5" data-testid="business-market-orders">
      <PageHeader eyebrow={<Link to="/market" className="hover:underline">{t('product.market.title')}</Link>} title={t('market.orders')} description={t('market.ordersDescription')} />
      <div className="flex flex-wrap gap-1" aria-label={t('market.filterByStatus')}>
        {FILTERS.map((value) => (
          <button key={value} type="button" aria-pressed={filter === value} className="biz-chip" onClick={() => setFilter(value)}>
            {value === 'open' ? t('market.filter.open') : value === 'all' ? t('market.filter.all') : t(`market.orderStatus.${value}`)}
          </button>
        ))}
      </div>
      <ErrorNote message={error} />
      {orders === null ? <Spinner /> : (
        <Card flush>
          {orders.length === 0 ? (
            <EmptyState icon={<ClipboardList className="h-6 w-6" aria-hidden="true" />} title={t('market.noOrders')} body={t('market.noOrdersBody')} />
          ) : (
            <ul className="divide-y divide-biz-border">
              {orders.map((order) => (
                <li key={order.id}>
                  <Link to={`/market/orders/${order.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-biz-hover">
                    <ProductThumb url={order.image} size={40} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-bold text-biz-text">{order.item_name} <span className="font-semibold text-biz-muted">× {order.quantity}</span></span>
                      <span className="block truncate text-xs text-biz-muted">
                        {order.buyer?.name ?? order.buyer?.username ?? t('members.unnamed')} · {coins(order.price_paid)}
                        {order.delivery_method ? ` · ${t(`market.deliveryMethod.${order.delivery_method}`)}${order.delivery_country ? ` (${countryName(order.delivery_country)})` : ''}` : ''}
                        {' · '}{formatDateTime(order.created_at)}
                      </span>
                    </span>
                    <OrderStatusBadge status={order.status} />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {more && (
            <div className="flex justify-center border-t border-biz-border p-3">
              <button type="button" className="biz-btn" disabled={loadingMore} onClick={() => void loadMore()}>{loadingMore ? t('common.loading') : t('activity.more')}</button>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
