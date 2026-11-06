import { useMemo, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Check, Copy, Landmark, Lock, MessageCircle, Plus } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { rpc, startDeposit } from '../api';
import { formatDate, formatMoney, LEDGER_LABELS, parseMoneyToCents } from '../format';
import { Card, Dialog, EmptyState, ErrorNote, Field, MetricCard, Notice, PageHeader, Spinner, Tabs } from '../ui';
import { safeExternalHref, safeHttpsHref } from '../../lib/safeUrl';
import { socialOrigin } from '../../lib/adsHandoff';
import { useAdsT } from '../i18n';

/** A deposit by bank transfer (ads_transfer_deposit_json): the request and its HA- reference. */
export interface TransferDeposit {
  id: string;
  reference: string;
  amount_cents: number;
  currency: string;
  status: 'PENDING' | 'CONFIRMED' | 'REJECTED' | 'CANCELLED';
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
}

interface BillingData {
  ledger: { available_cents: number; reserved_cents: number; spent_cents: number; deposited_cents: number; currency: string } | null;
  entries: Array<{ transaction_id: string; entry_type: string; amount_cents: number; currency: string; delta_available_cents: number;
    available_after_cents: number; campaign_name: string | null; reason: string | null; created_at: string }>;
  payments: Array<{ id: string; amount_cents: number; refunded_cents: number; currency: string; status: string; created_at: string }>;
  limits: { min_deposit_cents: number; max_deposit_cents: number };
  /** Absent until 20261106150100 is applied: the page then offers the card only, as before. */
  transfer?: { enabled: boolean; pending: TransferDeposit | null; recent: TransferDeposit[] };
}

// Read through t() as billing.payment.<status> / billing.transferStatus.<status>; an unknown status shows as its code.
const PAYMENT_STATUSES = ['PENDING', 'SUCCEEDED', 'EXPIRED', 'FAILED', 'REFUNDED', 'DISPUTED'];
const TRANSFER_STATUSES = ['PENDING', 'CONFIRMED', 'REJECTED', 'CANCELLED'];

/** Leaves for Stripe-hosted Checkout only. Card data never touches HIMMIH. */
export function navigateToTrustedCheckout(url: string): boolean {
  const href = safeHttpsHref(url);
  if (!href || !href.startsWith('https://checkout.stripe.com/')) return false;
  window.location.assign(href);
  return true;
}

/** The conversation with HIMMIH support on immitrip.com, where the bank details are given and the proof is sent. */
function supportHref(): string | undefined {
  return safeExternalHref(`${socialOrigin()}/messages?type=admin`);
}

/** The reference to write on the transfer, what to do with it, and where to send the proof. */
export function TransferSteps({ deposit }: { deposit: TransferDeposit }) {
  const { t } = useAdsT();
  const [copied, setCopied] = useState(false);
  const support = supportHref();
  async function copy() {
    try {
      await navigator.clipboard.writeText(deposit.reference);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // The reference stays on screen, in large type, to copy by hand.
    }
  }
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-ads-border bg-ads-surface-2 px-4 py-3">
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-ads-muted">{t('billing.transfer.reference')}</span>
          <span className="block font-mono text-lg font-bold tracking-wider text-ads-text">{deposit.reference}</span>
        </span>
        <button type="button" className="ads-btn" onClick={() => void copy()}>
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {copied ? t('billing.transfer.copied') : t('billing.transfer.copy')}
        </button>
      </div>
      <ol className="list-decimal space-y-1.5 pl-5 text-sm text-ads-text-2">
        <li>{t('billing.transfer.step1', { amount: formatMoney(deposit.amount_cents, deposit.currency), reference: deposit.reference })}</li>
        <li>{t('billing.transfer.step2')}</li>
        <li>{t('billing.transfer.step3')}</li>
      </ol>
      {support && (
        <a href={safeExternalHref(support)} target="_blank" rel="noopener noreferrer" className="ads-btn-primary inline-flex">
          <MessageCircle className="h-4 w-4" aria-hidden="true" />{t('billing.transfer.openSupport')}
        </a>
      )}
    </div>
  );
}

type Method = 'card' | 'transfer';

/**
 * Adding funds: by card (Stripe Checkout, as always) or — when HIMMIH has switched it on — by bank
 * transfer, which creates a payment request with an HA- reference and changes nothing until HIMMIH
 * confirms the money arrived.
 */
function AddFundsDialog({ open, onClose, accountId, currency, min, max, suggested, pendingTransfer, onTransferRequested }: {
  open: boolean; onClose(): void; accountId: string; currency: string; min: number; max: number; suggested?: number;
  /** The transfer already waiting, when the caller knows it (the Billing page). */
  pendingTransfer?: TransferDeposit | null;
  onTransferRequested?(): void;
}) {
  const { t } = useAdsT();
  const { bootstrap } = useAds();
  const transferOn = bootstrap?.config.settings?.['billing.transfer_deposits'] === true;
  const [method, setMethod] = useState<Method>('card');
  const [amount, setAmount] = useState(suggested ? String(Math.ceil(suggested / 100)) : '100');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<TransferDeposit | null>(null);
  const waiting = created ?? pendingTransfer ?? null;

  function amountCents(): number | null {
    const cents = parseMoneyToCents(amount);
    if (cents === null || cents < min || cents > max) {
      setError(t('billing.amountRange', { min: formatMoney(min, currency), max: formatMoney(max, currency) }));
      return null;
    }
    return cents;
  }

  async function pay(event?: FormEvent) {
    event?.preventDefault();
    if (method === 'transfer') return requestTransfer();
    const cents = amountCents();
    if (cents === null) return;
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

  async function requestTransfer() {
    if (waiting) return;
    const cents = amountCents();
    if (cents === null) return;
    setBusy(true);
    setError(null);
    try {
      setCreated(await rpc<TransferDeposit>('ads_request_transfer_deposit', { p_account_id: accountId, p_amount_cents: cents }));
      onTransferRequested?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('billing.paymentFailed'));
    } finally {
      setBusy(false);
    }
  }

  const showForm = method === 'card' || !waiting;
  const footer = method === 'transfer' && waiting
    ? <button type="button" className="ads-btn" onClick={onClose}>{t('common.close')}</button>
    : (
      <>
        <button type="button" className="ads-btn" onClick={onClose}>{t('common.cancel')}</button>
        <button type="button" className="ads-btn-primary" onClick={() => void pay()} disabled={busy}>
          {method === 'transfer'
            ? (busy ? t('billing.transfer.creating') : t('billing.transfer.create'))
            : (busy ? t('billing.openingPayment') : t('billing.continueToPayment'))}
        </button>
      </>
    );

  return (
    <Dialog open={open} title={t('overview.cta.addFunds')} onClose={onClose} footer={footer}>
      <div className="space-y-4">
        {transferOn && (
          <Tabs<Method> label={t('billing.method')} value={method} onChange={(next) => { setMethod(next); setError(null); }}
            tabs={[{ value: 'card', label: t('billing.methodCard') }, { value: 'transfer', label: t('billing.methodTransfer') }]} />
        )}
        {method === 'transfer' && waiting && (
          <>
            {created
              ? <p className="text-sm font-bold text-ads-text">{t('billing.transfer.createdTitle')}</p>
              : <Notice>{t('billing.transfer.alreadyWaiting')}</Notice>}
            <TransferSteps deposit={waiting} />
          </>
        )}
        {showForm && (
          <form className="space-y-4" onSubmit={pay}>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('billing.suggested')}>
              {[5000, 10000, 25000, 50000].map((preset) => (
                <button key={preset} type="button" className="ads-chip" aria-pressed={parseMoneyToCents(amount) === preset} onClick={() => setAmount(String(preset / 100))}>{formatMoney(preset, currency)}</button>
              ))}
            </div>
            <Field label={t('billing.amountLabel', { currency })} htmlFor="deposit-amount" hint={t('billing.amountHint', { min: formatMoney(min, currency), max: formatMoney(max, currency) })}>
              <input id="deposit-amount" className="ads-input w-48" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
            {method === 'transfer' ? (
              <p className="flex items-start gap-2 text-xs text-ads-muted">
                <Landmark className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {t('billing.transfer.body')}
              </p>
            ) : (
              <p className="flex items-start gap-2 text-xs text-ads-muted">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                {t('billing.stripeNote')}
              </p>
            )}
          </form>
        )}
        <ErrorNote message={error} />
      </div>
    </Dialog>
  );
}

/** A transfer waiting for the money: its reference and steps, and the way to withdraw it. */
function PendingTransfer({ deposit, accountId, canPay, onChanged }: { deposit: TransferDeposit; accountId: string; canPay: boolean; onChanged(): void }) {
  const { t } = useAdsT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function cancel() {
    if (!window.confirm(t('billing.transfer.cancelConfirm'))) return;
    setBusy(true);
    setError(null);
    try {
      await rpc('ads_cancel_transfer_deposit', { p_account_id: accountId, p_deposit_id: deposit.id });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.actionFailed'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Card className="mb-4" title={t('billing.transfer.pendingTitle')}
      description={t('billing.transfer.pendingBody', { amount: formatMoney(deposit.amount_cents, deposit.currency), date: formatDate(deposit.created_at, true) })}
      actions={canPay ? <button type="button" className="ads-btn" disabled={busy} onClick={() => void cancel()}>{t('billing.transfer.cancel')}</button> : undefined}>
      <TransferSteps deposit={deposit} />
      <ErrorNote message={error} />
    </Card>
  );
}

type HistoryTab = 'ledger' | 'payments' | 'transfers';

export function Billing() {
  useCrumb(null);
  const { account, can, summary } = useAds();
  const { t } = useAdsT();
  const [params] = useSearchParams();
  const canRead = can('billing.read');
  const canPay = can('billing.write');
  const billing = useRpc<BillingData>('ads_billing_overview', account && canRead ? { p_account_id: account.id } : null);
  const [tab, setTab] = useState<HistoryTab>('ledger');
  const [open, setOpen] = useState(false);
  const activity = useMemo(() => billing.data?.entries ?? [], [billing.data]);

  if (!account) return null;
  if (!canRead) {
    return (<><PageHeader title={t('nav.billing')} /><Card><p className="text-sm text-ads-text-2">{t('billing.noAccess')}</p></Card></>);
  }
  const b = billing.data;
  const currency = b?.ledger?.currency ?? account.currency;
  const transfers = b?.transfer?.recent ?? [];
  const showTransfers = Boolean(b?.transfer?.enabled || transfers.length);
  const historyTabs: Array<{ value: HistoryTab; label: string }> = [
    { value: 'ledger', label: t('billing.activity') },
    { value: 'payments', label: t('billing.cardPayments') },
    ...(showTransfers ? [{ value: 'transfers' as const, label: t('billing.transfers') }] : []),
  ];
  const shown: HistoryTab = tab === 'transfers' && !showTransfers ? 'ledger' : tab;

  return (
    <>
      <PageHeader title={t('nav.billing')} description={t('billing.description')}
        actions={canPay ? <button type="button" className="ads-btn-primary" onClick={() => setOpen(true)}><Plus className="h-4 w-4" aria-hidden="true" />{t('overview.cta.addFunds')}</button> : undefined} />
      {params.get('deposit') === 'success' && <div className="mb-4"><Notice tone="info">{t('billing.depositSuccess')}</Notice></div>}
      {params.get('deposit') === 'cancelled' && <div className="mb-4"><Notice>{t('billing.depositCancelled')}</Notice></div>}
      <ErrorNote message={billing.error} onRetry={billing.reload} />
      {b?.transfer?.pending && <PendingTransfer deposit={b.transfer.pending} accountId={account.id} canPay={canPay} onChanged={billing.reload} />}

      <section aria-label={t('billing.balances')} className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <MetricCard label={t('billing.availableBalance')} value={formatMoney(b?.ledger?.available_cents ?? 0, currency)} hint={t('billing.availableHint')} />
        <MetricCard label={t('billing.reserved')} value={formatMoney(b?.ledger?.reserved_cents ?? 0, currency)} hint={t('billing.reservedHint')} />
        <MetricCard label={t('balance.spentThisMonth')} value={formatMoney(summary?.ledger?.spent_this_month_cents ?? 0, currency)} />
        <MetricCard label={t('billing.totalDeposited')} value={formatMoney(b?.ledger?.deposited_cents ?? 0, currency)} />
      </section>

      <Card className="mt-4" flush>
        <div className="px-4 pt-2"><Tabs<HistoryTab> label={t('billing.history')} value={shown} onChange={setTab} tabs={historyTabs} /></div>
        {billing.loading && !b ? <Spinner /> : shown === 'ledger' ? (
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
        ) : shown === 'payments' ? (!b?.payments.length ? <EmptyState title={t('billing.noPayments')} /> : (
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
        )) : !transfers.length ? <EmptyState title={t('billing.noTransfers')} body={t('billing.transfer.body')} /> : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">{t('billing.transfersCaption')}</caption>
              <thead><tr><th>{t('col.date')}</th><th>{t('col.reference')}</th><th className="num">{t('col.amount')}</th><th>{t('col.status')}</th></tr></thead>
              <tbody>
                {transfers.map((d) => (
                  <tr key={d.id}>
                    <td className="whitespace-nowrap">{formatDate(d.created_at, true)}</td>
                    <td className="font-mono text-xs text-ads-text">{d.reference}</td>
                    <td className="num">{formatMoney(d.amount_cents, d.currency)}</td>
                    <td>
                      <span className="block">{TRANSFER_STATUSES.includes(d.status) ? t(`billing.transferStatus.${d.status}`) : d.status}</span>
                      {d.status === 'REJECTED' && d.review_note && <span className="block text-xs text-ads-muted">{t('billing.transfer.reason', { note: d.review_note })}</span>}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {open && <AddFundsDialog open={open} onClose={() => setOpen(false)} accountId={account.id} currency={currency}
        min={b?.limits.min_deposit_cents ?? 2000} max={b?.limits.max_deposit_cents ?? 1000000}
        pendingTransfer={b?.transfer?.pending ?? null} onTransferRequested={billing.reload} />}
    </>
  );
}

export { AddFundsDialog };
