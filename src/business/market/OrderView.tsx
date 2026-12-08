import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Ban, CheckCircle2, MessageSquare, PackageCheck, Send, StickyNote, Truck } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { rpc } from '../api';
import { Avatar, Card, ErrorNote, Field, Notice, PageHeader, Spinner } from '../ui';
import { countryName, formatDateTime } from '../format';
import { himmihMessageHref, himmihProfileHref } from '../himmih';
import { useBusinessT } from '../i18n';
import { safeExternalHref } from '../../lib/safeUrl';
import { MARKET_ORDER_TRANSITIONS, MARKET_TEXT_LIMITS, type MarketOrderStatus } from '../../market/vocabulary';
import type { OrderDetail, OrderEvent } from './types';
import { OrderStatusBadge, ProductThumb, coins } from './shared';

const STEP_ICON = { processing: PackageCheck, shipped: Truck, delivered: CheckCircle2, cancelled: Ban } as const;

/**
 * One order: the product, the buyer, where it goes, where it stands — and the next step. Cancelling
 * refunds the buyer at once (the database moves the coins) and asks for the reason it records.
 */
export function OrderView() {
  const { id } = useParams();
  const { organization, can } = useBusiness();
  const { t } = useBusinessT();
  const order = useRpc<OrderDetail>('business_market_get_order', organization && id ? { p_org_id: organization.id, p_order_id: id } : null);
  const [busy, setBusy] = useState<MarketOrderStatus | 'note' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tracking, setTracking] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [cancelling, setCancelling] = useState(false);
  const manage = can('market.manage');

  if (!organization) return null;
  if (order.error) return <ErrorNote message={order.error} onRetry={order.reload} />;
  const item = order.data;
  if (!item) return <Spinner />;
  const next = MARKET_ORDER_TRANSITIONS[item.status];

  async function move(status: MarketOrderStatus) {
    setBusy(status);
    setError(null);
    try {
      await rpc('business_market_set_order_status', {
        p_org_id: organization!.id, p_order_id: item!.id, p_status: status,
        p_note: status === 'cancelled' ? reason.trim() || null : null,
        p_tracking: status === 'shipped' ? tracking.trim() || null : null,
      });
      setCancelling(false);
      setReason('');
      setTracking('');
      order.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  async function addNote(event: FormEvent) {
    event.preventDefault();
    if (!note.trim()) return;
    setBusy('note');
    setError(null);
    try {
      await rpc('business_market_add_order_note', { p_org_id: organization!.id, p_order_id: item!.id, p_note: note.trim() });
      setNote('');
      order.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  const buyerName = item.buyer?.name ?? item.buyer?.username ?? t('members.unnamed');
  // Both are fixed HIMMIH addresses built from a checked user id (src/business/himmih.ts, safeExternalHref).
  const profileHref = himmihProfileHref(item.buyer?.id);
  const messageHref = himmihMessageHref(item.buyer?.id);
  const eventLine = (event: OrderEvent) => {
    if (event.kind === 'paid') return t('market.event.paid');
    if (event.kind === 'note') return t('market.event.note');
    if (event.kind === 'cancelled') return t('market.event.cancelled');
    return t('market.event.statusChanged', { status: t(`market.orderStatus.${event.to_status ?? item.status}`) });
  };

  return (
    <div className="flex flex-col gap-5" data-testid="business-market-order">
      <PageHeader eyebrow={<Link to="/market/orders" className="hover:underline">{t('market.orders')}</Link>}
        title={t('market.orderTitle', { number: item.id.slice(0, 8).toUpperCase() })}
        description={<span className="flex flex-wrap items-center gap-2"><OrderStatusBadge status={item.status} /><span>{formatDateTime(item.created_at)}</span></span>} />
      <ErrorNote message={error} />

      <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <div className="flex flex-col gap-5">
          <Card title={t('market.section.product')}>
            <div className="flex items-start gap-3">
              <ProductThumb url={item.image} size={72} />
              <div className="min-w-0 flex-1">
                {item.item_id ? <Link to={`/market/${item.item_id}`} className="block truncate font-bold text-biz-text hover:underline">{item.item_name}</Link>
                  : <p className="truncate font-bold text-biz-text">{item.item_name}</p>}
                <dl className="biz-dl mt-2">
                  <dt>{t('market.quantity')}</dt><dd>{item.quantity}</dd>
                  <dt>{t('market.unitPrice')}</dt><dd>{coins(item.unit_price)}</dd>
                  <dt>{t('market.total')}</dt><dd className="font-bold text-biz-text">{coins(item.price_paid)}</dd>
                  {item.listing && <><dt>{t('market.field.stock')}</dt><dd>{item.listing.stock === null ? t('market.stock.uncounted') : item.listing.stock}</dd></>}
                </dl>
              </div>
            </div>
          </Card>

          <Card title={t('market.buyer')}>
            <div className="biz-action-row px-0 py-0">
              <div className="biz-action-row-main flex min-w-0 items-center gap-3">
                <Avatar name={buyerName} url={item.buyer?.avatar_url} size={40} />
                <div className="min-w-0">
                  <p className="font-bold text-biz-text">{buyerName}</p>
                  {item.buyer?.username && <p className="text-xs text-biz-muted">@{item.buyer.username}</p>}
                </div>
              </div>
              <div className="biz-action-row-actions">
                {profileHref && <a className="biz-btn" href={safeExternalHref(profileHref)} target="_blank" rel="noopener noreferrer">{t('admin.viewProfile')}</a>}
                {messageHref && <a className="biz-btn biz-btn--keep-label" href={safeExternalHref(messageHref)} target="_blank" rel="noopener noreferrer"><MessageSquare className="h-4 w-4" aria-hidden="true" />{t('admin.sendMessage')}</a>}
              </div>
            </div>
          </Card>

          <Card title={t('market.section.delivery')}>
            <dl className="biz-dl">
              <dt>{t('market.deliveryMethodLabel')}</dt>
              <dd>{item.delivery_method ? t(`market.deliveryMethod.${item.delivery_method}`) : '—'}{item.delivery_country ? ` · ${countryName(item.delivery_country)}` : ''}</dd>
              {manage && !item.is_digital && (
                <>
                  <dt>{t('market.address')}</dt><dd className="whitespace-pre-line">{item.shipping_address || '—'}</dd>
                  <dt>{t('market.phone')}</dt><dd>{item.contact_phone || '—'}</dd>
                </>
              )}
              {item.tracking_code && <><dt>{t('market.tracking')}</dt><dd className="font-mono">{item.tracking_code}</dd></>}
              {item.cancel_reason && <><dt>{t('market.cancelReason')}</dt><dd>{item.cancel_reason}</dd></>}
            </dl>
            {!manage && !item.is_digital && <p className="mt-3 text-xs text-biz-muted">{t('market.addressPrivate')}</p>}
          </Card>
        </div>

        <div className="flex flex-col gap-5">
          {manage && next.length > 0 && (
            <Card title={t('market.nextStep')} description={t('market.nextStepBody')}>
              <div className="flex flex-col gap-3">
                {next.includes('shipped') && (
                  <Field label={t('market.tracking')} htmlFor="mk-tracking" hint={t('market.trackingHint')}>
                    <input id="mk-tracking" className="biz-input" value={tracking} maxLength={MARKET_TEXT_LIMITS.tracking} onChange={(e) => setTracking(e.target.value)} />
                  </Field>
                )}
                <div className="flex flex-wrap gap-2">
                  {next.filter((s) => s !== 'cancelled').map((status) => {
                    const Icon = STEP_ICON[status as keyof typeof STEP_ICON] ?? CheckCircle2;
                    return (
                      <button key={status} type="button" className="biz-btn-primary" disabled={busy !== null} onClick={() => void move(status)}>
                        <Icon className="h-4 w-4" aria-hidden="true" />{busy === status ? t('common.saving') : t(`market.orderAction.${status}`)}
                      </button>
                    );
                  })}
                  {next.includes('cancelled') && !cancelling && (
                    <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => setCancelling(true)}>
                      <Ban className="h-4 w-4" aria-hidden="true" />{t('market.orderAction.cancelled')}
                    </button>
                  )}
                </div>
                {cancelling && (
                  <div className="flex flex-col gap-3 rounded-lg border border-biz-danger p-3">
                    <Notice tone="warning">{t('market.cancelWarning', { amount: coins(item.price_paid) })}</Notice>
                    <Field label={t('market.cancelReason')} htmlFor="mk-reason" required>
                      <textarea id="mk-reason" className="biz-textarea" rows={2} value={reason} maxLength={MARKET_TEXT_LIMITS.note} onChange={(e) => setReason(e.target.value)} />
                    </Field>
                    <div className="flex justify-end gap-2">
                      <button type="button" className="biz-btn" disabled={busy !== null} onClick={() => setCancelling(false)}>{t('common.back')}</button>
                      <button type="button" className="biz-btn" disabled={busy !== null || reason.trim().length < 3} onClick={() => void move('cancelled')}>
                        <Ban className="h-4 w-4" aria-hidden="true" />{busy === 'cancelled' ? t('common.saving') : t('market.cancelConfirm')}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </Card>
          )}

          <Card title={t('market.history')} flush>
            <ol className="divide-y divide-biz-border">
              {item.events.map((event) => (
                <li key={event.id} className="flex items-start gap-3 px-4 py-3">
                  {event.kind === 'note' ? <StickyNote className="mt-0.5 h-4 w-4 shrink-0 text-biz-text-2" aria-hidden="true" /> : <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-biz-accent-text" aria-hidden="true" />}
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold text-biz-text">{eventLine(event)}</span>
                    {event.note && <span className="block whitespace-pre-line text-sm text-biz-text-2">{event.note}</span>}
                    <span className="block text-xs text-biz-muted">
                      {formatDateTime(event.created_at)}{event.actor_kind === 'buyer' ? ` · ${t('market.byBuyer')}` : event.actor_name ? ` · ${event.actor_name}` : ''}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
            {manage && (
              <form onSubmit={addNote} className="flex items-end gap-2 border-t border-biz-border p-4">
                <div className="min-w-0 flex-1">
                  <Field label={t('market.addNote')} htmlFor="mk-note" hint={t('market.noteHint')}>
                    <input id="mk-note" className="biz-input" value={note} maxLength={MARKET_TEXT_LIMITS.note} onChange={(e) => setNote(e.target.value)} />
                  </Field>
                </div>
                <button type="submit" className="biz-btn mb-5" disabled={busy !== null || !note.trim()}><Send className="h-4 w-4" aria-hidden="true" />{t('common.add')}</button>
              </form>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
