import { useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAds, useRpc } from '../AdsContext';
import { startDeposit } from '../api';
import { formatDate, formatMoney, LEDGER_LABELS, parseMoneyToCents } from '../format';
import { Card, EmptyState, ErrorNote, Field, Notice, PageHeader, Spinner, Stat } from '../ui';
import { safeHttpsHref } from '../../lib/safeUrl';
import type { AccountSummary } from './Overview';

interface BillingData {
  ledger: { available_cents: number; reserved_cents: number; spent_cents: number; deposited_cents: number; currency: string } | null;
  entries: Array<{ transaction_id: string; entry_type: string; amount_cents: number; currency: string; delta_available_cents: number;
    available_after_cents: number; campaign_name: string | null; reason: string | null; created_at: string }>;
  payments: Array<{ id: string; amount_cents: number; refunded_cents: number; currency: string; status: string; created_at: string }>;
  limits: { min_deposit_cents: number; max_deposit_cents: number };
}

const PAYMENT_LABELS: Record<string, string> = {
  PENDING: 'Not completed', SUCCEEDED: 'Paid', EXPIRED: 'Expired', FAILED: 'Failed', REFUNDED: 'Refunded', DISPUTED: 'Disputed',
};

/** Leaves for Stripe-hosted Checkout only. Card data never touches HIMMIH. */
export function navigateToTrustedCheckout(url: string): boolean {
  const href = safeHttpsHref(url);
  if (!href || !href.startsWith('https://checkout.stripe.com/')) return false;
  window.location.assign(href);
  return true;
}

export function Billing() {
  const { account } = useAds();
  const [params] = useSearchParams();
  const summary = useRpc<AccountSummary>('ads_account_summary', account ? { p_account_id: account.id } : null);
  const canRead = Boolean(summary.data?.permissions['billing.read']);
  const canPay = Boolean(summary.data?.permissions['billing.write']);
  const billing = useRpc<BillingData>('ads_billing_overview', account && canRead ? { p_account_id: account.id } : null);
  const [amount, setAmount] = useState('100');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!account) return null;
  if (summary.loading && !summary.data) return <Spinner />;
  if (!canRead) {
    return (<><PageHeader title="Billing" /><Card><p className="text-[#d7dadc]">Your role on this account does not include billing. Ask an owner or billing manager.</p></Card></>);
  }
  const b = billing.data;
  const currency = b?.ledger?.currency ?? account.currency;
  const min = b?.limits.min_deposit_cents ?? 2000;
  const max = b?.limits.max_deposit_cents ?? 1000000;

  async function deposit(event: FormEvent) {
    event.preventDefault();
    const cents = parseMoneyToCents(amount);
    if (cents === null || cents < min || cents > max) {
      setError(`Enter an amount between ${formatMoney(min, currency)} and ${formatMoney(max, currency)}.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const { url } = await startDeposit(account!.id, cents);
      if (!navigateToTrustedCheckout(url)) {
        setError('The payment page could not be opened.');
        setBusy(false);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment could not start.');
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader title="Billing" description="Prepaid balance. Campaigns reserve their budget when submitted and can never spend more than you added." />
      {params.get('deposit') === 'success' && <div className="mb-4"><Notice tone="info">Payment received by Stripe. Your balance updates as soon as Stripe confirms it — usually within a minute.</Notice></div>}
      {params.get('deposit') === 'cancelled' && <div className="mb-4"><Notice>Payment cancelled. Nothing was charged.</Notice></div>}
      <ErrorNote message={billing.error} onRetry={billing.reload} />

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Available" value={formatMoney(b?.ledger?.available_cents ?? 0, currency)} />
        <Stat label="Reserved" value={formatMoney(b?.ledger?.reserved_cents ?? 0, currency)} hint="Held for submitted campaigns" />
        <Stat label="Spent" value={formatMoney(b?.ledger?.spent_cents ?? 0, currency)} />
        <Stat label="Deposited" value={formatMoney(b?.ledger?.deposited_cents ?? 0, currency)} />
      </div>

      {canPay && (
        <Card title="Add funds" className="mt-6">
          <form className="flex flex-col gap-4 sm:flex-row sm:items-end" onSubmit={deposit}>
            <div className="flex flex-wrap gap-2">
              {[5000, 10000, 25000, 50000].map((preset) => (
                <button key={preset} type="button" className="ads-chip" aria-pressed={parseMoneyToCents(amount) === preset} onClick={() => setAmount(String(preset / 100))}>
                  {formatMoney(preset, currency)}
                </button>
              ))}
            </div>
            <Field label="Amount (EUR)" htmlFor="deposit-amount">
              <input id="deposit-amount" className="ads-input w-40" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            <button type="submit" className="ads-btn-primary" disabled={busy}>{busy ? 'Opening Stripe…' : 'Pay by card'}</button>
          </form>
          <p className="ads-hint mt-3">Card payments are processed on Stripe's secure page. HIMMIH never receives card numbers or security codes.</p>
          <ErrorNote message={error} />
        </Card>
      )}

      <Card title="Transactions" className="mt-6">
        {billing.loading && !b ? <Spinner /> : !b?.entries.length ? <EmptyState title="No transactions yet" /> : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <thead><tr><th>Date</th><th>Type</th><th>Campaign</th><th className="num">Amount</th><th className="num">Available after</th></tr></thead>
              <tbody>
                {b.entries.map((e) => (
                  <tr key={e.transaction_id}>
                    <td className="whitespace-nowrap">{formatDate(e.created_at, true)}</td>
                    <td>{LEDGER_LABELS[e.entry_type] ?? e.entry_type}{e.reason && e.entry_type !== 'SPEND' ? <span className="block text-xs text-[#818384]">{e.reason}</span> : null}</td>
                    <td>{e.campaign_name ?? '—'}</td>
                    <td className="num whitespace-nowrap">{e.delta_available_cents > 0 ? '+' : e.delta_available_cents < 0 ? '−' : ''}{formatMoney(e.amount_cents, e.currency)}</td>
                    <td className="num whitespace-nowrap">{formatMoney(e.available_after_cents, e.currency)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Card payments" className="mt-6">
        {!b?.payments.length ? <EmptyState title="No card payments yet" /> : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <thead><tr><th>Date</th><th>Status</th><th className="num">Amount</th><th className="num">Refunded</th></tr></thead>
              <tbody>
                {b.payments.map((p) => (
                  <tr key={p.id}>
                    <td className="whitespace-nowrap">{formatDate(p.created_at, true)}</td>
                    <td>{PAYMENT_LABELS[p.status] ?? p.status}</td>
                    <td className="num">{formatMoney(p.amount_cents, p.currency)}</td>
                    <td className="num">{p.refunded_cents ? formatMoney(p.refunded_cents, p.currency) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
