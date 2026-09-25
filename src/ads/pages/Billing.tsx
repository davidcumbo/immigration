import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Lock, Plus } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { startDeposit } from '../api';
import { formatDate, formatMoney, LEDGER_LABELS, parseMoneyToCents } from '../format';
import { Card, Dialog, EmptyState, ErrorNote, Field, MetricCard, Notice, PageHeader, Spinner, Tabs } from '../ui';
import { safeHttpsHref } from '../../lib/safeUrl';

interface BillingData {
  ledger: { available_cents: number; reserved_cents: number; spent_cents: number; deposited_cents: number; currency: string } | null;
  entries: Array<{ transaction_id: string; entry_type: string; amount_cents: number; currency: string; delta_available_cents: number;
    available_after_cents: number; campaign_name: string | null; reason: string | null; created_at: string }>;
  payments: Array<{ id: string; amount_cents: number; refunded_cents: number; currency: string; status: string; created_at: string }>;
  limits: { min_deposit_cents: number; max_deposit_cents: number };
}

const PAYMENT_STATUS: Record<string, string> = {
  PENDING: 'Not completed', SUCCEEDED: 'Paid', EXPIRED: 'Expired', FAILED: 'Failed', REFUNDED: 'Refunded', DISPUTED: 'Disputed',
};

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
  const [amount, setAmount] = useState(suggested ? String(Math.ceil(suggested / 100)) : '100');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function pay(event?: FormEvent) {
    event?.preventDefault();
    const cents = parseMoneyToCents(amount);
    if (cents === null || cents < min || cents > max) {
      setError(`Enter an amount between ${formatMoney(min, currency)} and ${formatMoney(max, currency)}.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { url } = await startDeposit(accountId, cents);
      if (!navigateToTrustedCheckout(url)) { setError('The payment page could not be opened.'); setBusy(false); }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment could not start.');
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} title="Add funds" onClose={onClose}
      footer={<><button type="button" className="ads-btn" onClick={onClose}>Cancel</button><button type="button" className="ads-btn-primary" onClick={() => pay()} disabled={busy}>{busy ? 'Opening secure payment…' : 'Continue to payment'}</button></>}>
      <form className="space-y-4" onSubmit={pay}>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Suggested amounts">
          {[5000, 10000, 25000, 50000].map((preset) => (
            <button key={preset} type="button" className="ads-chip" aria-pressed={parseMoneyToCents(amount) === preset} onClick={() => setAmount(String(preset / 100))}>{formatMoney(preset, currency)}</button>
          ))}
        </div>
        <Field label={`Amount (${currency})`} htmlFor="deposit-amount" hint={`Between ${formatMoney(min, currency)} and ${formatMoney(max, currency)}.`}>
          <input id="deposit-amount" className="ads-input w-48" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
        <p className="flex items-start gap-2 text-xs text-ads-muted">
          <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          You pay on Stripe's secure page. HIMMIH never receives card numbers or security codes. Funds become available once Stripe confirms the payment.
        </p>
        <ErrorNote message={error} />
      </form>
    </Dialog>
  );
}

export function Billing() {
  useCrumb(null);
  const { account, can, summary } = useAds();
  const [params] = useSearchParams();
  const canRead = can('billing.read');
  const canPay = can('billing.write');
  const billing = useRpc<BillingData>('ads_billing_overview', account && canRead ? { p_account_id: account.id } : null);
  const [tab, setTab] = useState<'ledger' | 'payments'>('ledger');
  const [open, setOpen] = useState(false);
  const activity = useMemo(() => billing.data?.entries ?? [], [billing.data]);

  if (!account) return null;
  if (!canRead) {
    return (<><PageHeader title="Billing" /><Card><p className="text-sm text-ads-text-2">Your role on this account does not include billing. Ask an owner, admin or billing manager.</p></Card></>);
  }
  const b = billing.data;
  const currency = b?.ledger?.currency ?? account.currency;

  return (
    <>
      <PageHeader title="Billing" description="Prepaid advertising balance. Submitted campaigns reserve their budget and can never spend more than you added."
        actions={canPay ? <button type="button" className="ads-btn-primary" onClick={() => setOpen(true)}><Plus className="h-4 w-4" aria-hidden="true" />Add funds</button> : undefined} />
      {params.get('deposit') === 'success' && <div className="mb-4"><Notice tone="info">Payment received by Stripe. Your balance updates as soon as Stripe confirms it — usually within a minute.</Notice></div>}
      {params.get('deposit') === 'cancelled' && <div className="mb-4"><Notice>Payment cancelled. Nothing was charged.</Notice></div>}
      <ErrorNote message={billing.error} onRetry={billing.reload} />

      <section aria-label="Balances" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard label="Available balance" value={formatMoney(b?.ledger?.available_cents ?? 0, currency)} hint="Free for new campaigns" />
        <MetricCard label="Reserved" value={formatMoney(b?.ledger?.reserved_cents ?? 0, currency)} hint="Held for submitted campaigns" />
        <MetricCard label="Spent this month" value={formatMoney(summary?.ledger?.spent_this_month_cents ?? 0, currency)} />
        <MetricCard label="Total deposited" value={formatMoney(b?.ledger?.deposited_cents ?? 0, currency)} />
      </section>

      <Card className="mt-4" flush>
        <div className="px-4 pt-2"><Tabs<'ledger' | 'payments'> label="Billing history" value={tab} onChange={setTab}
          tabs={[{ value: 'ledger', label: 'Balance activity' }, { value: 'payments', label: 'Card payments' }]} /></div>
        {billing.loading && !b ? <Spinner /> : tab === 'ledger' ? (
          !activity.length ? <EmptyState title="No activity yet" body="Deposits, reservations, delivery charges and releases appear here. History is append-only." /> : (
            <div className="overflow-x-auto">
              <table className="ads-table">
                <caption className="sr-only">Balance activity, newest first</caption>
                <thead><tr><th>Date</th><th>Type</th><th>Reference</th><th className="num">Amount</th><th className="num">Available after</th><th>Status</th></tr></thead>
                <tbody>
                  {activity.map((e) => (
                    <tr key={e.transaction_id}>
                      <td className="whitespace-nowrap">{formatDate(e.created_at, true)}</td>
                      <td className="whitespace-nowrap font-semibold text-ads-text">{LEDGER_LABELS[e.entry_type] ?? e.entry_type}</td>
                      <td className="max-w-[16rem]"><span className="block truncate">{e.campaign_name ?? e.reason ?? '—'}</span><span className="block font-mono text-[11px] text-ads-muted">{e.transaction_id.slice(0, 8)}</span></td>
                      <td className="num">{e.delta_available_cents > 0 ? '+' : e.delta_available_cents < 0 ? '−' : ''}{formatMoney(e.amount_cents, e.currency)}</td>
                      <td className="num">{formatMoney(e.available_after_cents, e.currency)}</td>
                      <td>Completed</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : !b?.payments.length ? <EmptyState title="No card payments yet" /> : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">Card payments, newest first</caption>
              <thead><tr><th>Date</th><th>Type</th><th>Reference</th><th className="num">Amount</th><th className="num">Refunded</th><th>Status</th></tr></thead>
              <tbody>
                {b.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap">{formatDate(p.created_at, true)}</td>
                    <td>Card deposit</td>
                    <td className="font-mono text-xs">{p.id.slice(0, 8)}</td>
                    <td className="num">{formatMoney(p.amount_cents, p.currency)}</td>
                    <td className="num">{p.refunded_cents ? formatMoney(p.refunded_cents, p.currency) : '—'}</td>
                    <td>{PAYMENT_STATUS[p.status] ?? p.status}</td>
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
