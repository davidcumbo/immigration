import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Lock, Plus } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { startDeposit } from '../api';
import { formatDate, formatMoney, LEDGER_LABELS, parseMoneyToCents } from '../format';
import { Card, Dialog, EmptyState, ErrorNote, Field, MetricCard, Notice, PageHeader, Spinner, Tabs } from '../ui';
import { safeHttpsHref } from '../../lib/safeUrl';
import { useAdsT } from '../i18n';

interface BillingData {
  ledger: { available_cents: number; reserved_cents: number; spent_cents: number; deposited_cents: number; currency: string } | null;
  entries: Array<{ transaction_id: string; entry_type: string; amount_cents: number; currency: string; delta_available_cents: number;
    available_after_cents: number; campaign_name: string | null; reason: string | null; created_at: string }>;
  payments: Array<{ id: string; amount_cents: number; refunded_cents: number; currency: string; status: string; created_at: string }>;
  limits: { min_deposit_cents: number; max_deposit_cents: number };
}

// Read through t() as billing.payment.<status>; an unknown status shows as its code.
const PAYMENT_STATUSES = ['PENDING', 'SUCCEEDED', 'EXPIRED', 'FAILED', 'REFUNDED', 'DISPUTED'];

/** Leaves for Stripe-hosted Checkout only. Card data never touches HIMMIH. */
export function navigateToTrustedCheckout(url: string): boolean {
  const href = safeHttpsHref(url);
  if (!href || !href.startsWith('https://checkout.stripe.com/')) return false;
  window.location.assign(href);
  return true;
}

function AddFundsDialog({ open, onClose, accountId, currency, min, max, suggested }: {
  open: boolean; onClose(): void; accountId: string; currency: string; min: number; max: number; suggested?: number;
}) {
  const { t } = useAdsT();
  const [amount, setAmount] = useState(suggested ? String(Math.ceil(suggested / 100)) : '100');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function pay(event?: FormEvent) {
    event?.preventDefault();
    const cents = parseMoneyToCents(amount);
    if (cents === null || cents < min || cents > max) {
      setError(t('billing.amountRange', { min: formatMoney(min, currency), max: formatMoney(max, currency) }));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { url } = await startDeposit(accountId, cents);
      if (!navigateToTrustedCheckout(url)) { setError(t('billing.checkoutBlocked')); setBusy(false); }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('billing.paymentFailed'));
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} title={t('overview.cta.addFunds')} onClose={onClose}
      footer={<><button type="button" className="ads-btn" onClick={onClose}>{t('common.cancel')}</button><button type="button" className="ads-btn-primary" onClick={() => pay()} disabled={busy}>{busy ? t('billing.openingPayment') : t('billing.continueToPayment')}</button></>}>
      <form className="space-y-4" onSubmit={pay}>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t('billing.suggested')}>
          {[5000, 10000, 25000, 50000].map((preset) => (
            <button key={preset} type="button" className="ads-chip" aria-pressed={parseMoneyToCents(amount) === preset} onClick={() => setAmount(String(preset / 100))}>{formatMoney(preset, currency)}</button>
          ))}
        </div>
        <Field label={t('billing.amountLabel', { currency })} htmlFor="deposit-amount" hint={t('billing.amountHint', { min: formatMoney(min, currency), max: formatMoney(max, currency) })}>
          <input id="deposit-amount" className="ads-input w-48" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <p className="flex items-start gap-2 text-xs text-ads-muted">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {t('billing.stripeNote')}
        </p>
        <ErrorNote message={error} />
      </form>
    </Dialog>
  );
}

export function Billing() {
  useCrumb(null);
  const { account, can, summary } = useAds();
  const { t } = useAdsT();
  const [params] = useSearchParams();
  const canRead = can('billing.read');
  const canPay = can('billing.write');
  const billing = useRpc<BillingData>('ads_billing_overview', account && canRead ? { p_account_id: account.id } : null);
  const [tab, setTab] = useState<'ledger' | 'payments'>('ledger');
  const [open, setOpen] = useState(false);
  const activity = useMemo(() => billing.data?.entries ?? [], [billing.data]);

  if (!account) return null;
  if (!canRead) {
    return (<><PageHeader title={t('nav.billing')} /><Card><p className="text-sm text-ads-text-2">{t('billing.noAccess')}</p></Card></>);
  }
  const b = billing.data;
  const currency = b?.ledger?.currency ?? account.currency;

  return (
    <>
      <PageHeader title={t('nav.billing')} description={t('billing.description')}
        actions={canPay ? <button type="button" className="ads-btn-primary" onClick={() => setOpen(true)}><Plus className="h-4 w-4" aria-hidden="true" />{t('overview.cta.addFunds')}</button> : undefined} />
      {params.get('deposit') === 'success' && <div className="mb-4"><Notice tone="info">{t('billing.depositSuccess')}</Notice></div>}
      {params.get('deposit') === 'cancelled' && <div className="mb-4"><Notice>{t('billing.depositCancelled')}</Notice></div>}
      <ErrorNote message={billing.error} onRetry={billing.reload} />

      <section aria-label={t('billing.balances')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard label={t('billing.availableBalance')} value={formatMoney(b?.ledger?.available_cents ?? 0, currency)} hint={t('billing.availableHint')} />
        <MetricCard label={t('billing.reserved')} value={formatMoney(b?.ledger?.reserved_cents ?? 0, currency)} hint={t('billing.reservedHint')} />
        <MetricCard label={t('balance.spentThisMonth')} value={formatMoney(summary?.ledger?.spent_this_month_cents ?? 0, currency)} />
        <MetricCard label={t('billing.totalDeposited')} value={formatMoney(b?.ledger?.deposited_cents ?? 0, currency)} />
      </section>

      <Card className="mt-4" flush>
        <div className="px-4 pt-2"><Tabs<'ledger' | 'payments'> label={t('billing.history')} value={tab} onChange={setTab}
          tabs={[{ value: 'ledger', label: t('billing.activity') }, { value: 'payments', label: t('billing.cardPayments') }]} /></div>
        {billing.loading && !b ? <Spinner /> : tab === 'ledger' ? (
          !activity.length ? <EmptyState title={t('billing.noActivityTitle')} body={t('billing.noActivityBody')} /> : (
            <div className="overflow-x-auto">
              <table className="ads-table">
                <caption className="sr-only">{t('billing.activityCaption')}</caption>
                <thead><tr><th>{t('col.date')}</th><th>{t('col.type')}</th><th>{t('col.reference')}</th><th className="num">{t('col.amount')}</th><th className="num">{t('billing.availableAfter')}</th><th>{t('col.status')}</th></tr></thead>
                <tbody>
                  {activity.map((e) => (
                    <tr key={e.transaction_id}>
                      <td className="whitespace-nowrap">{formatDate(e.created_at, true)}</td>
                      <td className="whitespace-nowrap font-semibold text-ads-text">{LEDGER_LABELS[e.entry_type] ?? e.entry_type}</td>
                      <td className="max-w-[16rem]"><span className="block truncate">{e.campaign_name ?? e.reason ?? '—'}</span><span className="block font-mono text-[11px] text-ads-muted">{e.transaction_id.slice(0, 8)}</span></td>
                      <td className="num">{e.delta_available_cents > 0 ? '+' : e.delta_available_cents < 0 ? '−' : ''}{formatMoney(e.amount_cents, e.currency)}</td>
                      <td className="num">{formatMoney(e.available_after_cents, e.currency)}</td>
                      <td>{t('billing.completed')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : !b?.payments.length ? <EmptyState title={t('billing.noPayments')} /> : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">{t('billing.paymentsCaption')}</caption>
              <thead><tr><th>{t('col.date')}</th><th>{t('col.type')}</th><th>{t('col.reference')}</th><th className="num">{t('col.amount')}</th><th className="num">{t('billing.refunded')}</th><th>{t('col.status')}</th></tr></thead>
              <tbody>
                {b.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap">{formatDate(p.created_at, true)}</td>
                    <td>{t('billing.cardDeposit')}</td>
                    <td className="font-mono text-xs">{p.id.slice(0, 8)}</td>
                    <td className="num">{formatMoney(p.amount_cents, p.currency)}</td>
                    <td className="num">{p.refunded_cents ? formatMoney(p.refunded_cents, p.currency) : '—'}</td>
                    <td>{PAYMENT_STATUSES.includes(p.status) ? t(`billing.payment.${p.status}`) : p.status}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {open && <AddFundsDialog open={open} onClose={() => setOpen(false)} accountId={account.id} currency={currency}
        min={b?.limits.min_deposit_cents ?? 2000} max={b?.limits.max_deposit_cents ?? 1000000} />}
    </>
  );
}

export { AddFundsDialog };
