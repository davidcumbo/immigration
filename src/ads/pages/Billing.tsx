import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Lock, Plus } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import {
  AdsApiError, captureManualDepositEvidence, confirmDeposit, getBillingMethods, requestManualDeposit, startDeposit, type ManualDepositRow,
} from '../api';
import { ManualDepositList } from '../components/ManualDepositList';
import { PaymentMethodChoice, type DepositMethod } from '../components/PaymentMethodChoice';
import { formatDate, formatMoney, LEDGER_LABELS, parseMoneyToCents } from '../format';
import { Card, Dialog, DialogCancelButton, DialogPrimaryButton, EmptyState, ErrorNote, Field, MetricCard, Notice, PageHeader, Spinner, Tabs } from '../ui';
import { navigateToTrustedOrigin, socialOrigin } from '../../lib/adsHandoff';
import { navigateToCheckout } from '../../lib/navigateToCheckout';
import type { AdsMethodsResponse, CheckoutState } from '../../lib/paymentContract';
import { forgetPendingCheckout, readPaymentReturn, readPendingCheckout, rememberPendingCheckout } from '../../lib/paymentReturn';
import { PAYMENT_RESUME_OFFSETS_MS, settleCheckout } from '../../lib/paymentSettle';
import { Interpolate, useAdsT } from '../i18n';

interface BillingData {
  ledger: { available_cents: number; reserved_cents: number; spent_cents: number; deposited_cents: number; currency: string } | null;
  entries: Array<{ transaction_id: string; entry_type: string; amount_cents: number; currency: string; delta_available_cents: number;
    available_after_cents: number; campaign_name: string | null; reason: string | null; created_at: string }>;
  payments: Array<{ id: string; amount_cents: number; refunded_cents: number; currency: string; status: string; created_at: string }>;
  limits: { min_deposit_cents: number; max_deposit_cents: number };
}

// Read through t() as billing.payment.<status>; an unknown status shows as its code.
const PAYMENT_STATUSES = ['PENDING', 'SUCCEEDED', 'EXPIRED', 'FAILED', 'REFUNDED', 'DISPUTED'];

/** The ways of adding funds that are open now. A failed or missing answer is "none": the dialog never offers a way it was not told is open. */
function openMethods(methods: AdsMethodsResponse | null): DepositMethod[] {
  return [...(methods?.card.open === true ? ['card' as const] : []), ...(methods?.manual.open === true ? ['manual' as const] : [])];
}

/** Where the transfer details arrive: the HIMMIH support conversation, on the HIMMIH origin. */
function openSupportMessages() {
  navigateToTrustedOrigin(`${socialOrigin()}/messages?type=admin`);
}

function AddFundsDialog({ open, onClose, accountId, currency, min, max, suggested, onRequested }: {
  open: boolean; onClose(): void; accountId: string; currency: string; min: number; max: number; suggested?: number;
  /** A bank-transfer request was registered: the Billing page reloads its list. */
  onRequested?(): void;
}) {
  const { t } = useAdsT();
  const [amount, setAmount] = useState(suggested ? String(Math.ceil(suggested / 100)) : '100');
  // undefined = still asking; null = the answer was "both closed" (or no answer, which is the same).
  const [methods, setMethods] = useState<AdsMethodsResponse | null | undefined>(undefined);
  const [picked, setPicked] = useState<DepositMethod>('card');
  const [busy, setBusy] = useState(false);
  // The state above is a render behind; a second Enter or tap in the same tick must still find the guard shut.
  const working = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [requested, setRequested] = useState<ManualDepositRow | null>(null);

  useEffect(() => {
    let active = true;
    getBillingMethods(accountId).then((answer) => { if (active) setMethods(answer); });
    return () => { active = false; };
  }, [accountId]);

  // Coming back to this page from the payment page with the back button (bfcache) must not leave the
  // dialog stuck on "Opening secure payment…".
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      forgetPendingCheckout();
      working.current = false;
      setBusy(false);
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const offered = methods === undefined ? [] : openMethods(methods);
  const method = offered.includes(picked) ? picked : offered[0];
  // Both ways closed, whatever the reason: today's honest note instead of a payment path that cannot work.
  const closed = methods !== undefined && !method;

  function release() {
    working.current = false;
    setBusy(false);
  }

  async function submit(event?: FormEvent) {
    event?.preventDefault();
    if (working.current || !method) return;
    const cents = parseMoneyToCents(amount);
    if (cents === null || cents < min || cents > max) {
      setError(t('billing.amountRange', { min: formatMoney(min, currency), max: formatMoney(max, currency) }));
      return;
    }
    working.current = true;
    setBusy(true);
    setError(null);
    try {
      if (method === 'card') {
        const started = await startDeposit(accountId, cents);
        // Remembered before leaving: a sign-in in between can drop the return link's query.
        rememberPendingCheckout({ checkoutId: started.checkout_id, purpose: 'ad_deposit' });
        // On success the page is leaving, so the dialog stays busy.
        if (started.mode !== 'hosted' || !navigateToCheckout(started.url)) {
          forgetPendingCheckout();
          setError(t('billing.checkoutBlocked'));
          release();
        }
      } else {
        // The location and the selfie first, each only if allowed: the HA- reference then carries the moment and the place.
        await captureManualDepositEvidence();
        setRequested(await requestManualDeposit(accountId, cents));
        onRequested?.();
        release();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('billing.paymentFailed'));
      release();
    }
  }

  if (requested) {
    const reference = <strong className="select-all font-mono">{requested.reference}</strong>;
    return (
      <Dialog open={open} title={t('overview.cta.addFunds')} onClose={onClose}
        footer={<>
          <DialogCancelButton onClick={onClose} label={t('common.close')} />
          <DialogPrimaryButton label={t('billing.manual.openMessages')} onClick={openSupportMessages} icon="arrow" />
        </>}>
        <div className="space-y-3 text-sm text-ads-text" role="status">
          <p className="font-semibold"><Interpolate template={t('billing.manual.requested')} values={{ reference }} /></p>
          <p className="text-ads-text-2">
            <Interpolate template={t('billing.manual.instructions')} values={{ amount: <strong>{formatMoney(requested.amount_cents, requested.currency)}</strong>, reference }} />
          </p>
        </div>
      </Dialog>
    );
  }

  return (
    <Dialog open={open} title={t('overview.cta.addFunds')} onClose={onClose}
      footer={<>
        <DialogCancelButton onClick={onClose} label={t('common.cancel')} />
        {!closed && (
          <DialogPrimaryButton
            label={method === 'manual'
              ? (busy ? t('billing.manual.sending') : t('billing.manual.request'))
              : (busy ? t('billing.openingPayment') : t('billing.continueToPayment'))}
            onClick={() => submit()}
            disabled={busy || !method}
            busy={busy}
            icon="arrow"
          />
        )}
      </>}>
      <form className="space-y-4" onSubmit={submit}>
        {!closed && (
          <>
            <div className="flex flex-wrap gap-2" role="group" aria-label={t('billing.suggested')} data-guide="ads-deposit-amounts">
              {[5000, 10000, 25000, 50000].map((preset) => (
                <button key={preset} type="button" className="ads-chip" aria-pressed={parseMoneyToCents(amount) === preset} onClick={() => setAmount(String(preset / 100))}>{formatMoney(preset, currency)}</button>
              ))}
            </div>
            <Field label={t('billing.amountLabel', { currency })} htmlFor="deposit-amount" hint={t('billing.amountHint', { min: formatMoney(min, currency), max: formatMoney(max, currency) })}>
              <input id="deposit-amount" className="ads-input w-full max-w-xs" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </Field>
          </>
        )}
        {method && <PaymentMethodChoice methods={offered} value={method} onChange={setPicked} disabled={busy} />}
        {method === 'card' && (
          <p className="flex items-start gap-2 text-xs text-ads-muted">
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            {t('billing.cardNote')}
          </p>
        )}
        {closed && <Notice>{t('billing.method.none')}</Notice>}
        <ErrorNote message={error} />
      </form>
    </Dialog>
  );
}

/** What the page says about the card payment the advertiser just came back from. */
type DepositReturn =
  | { phase: 'confirming' }
  | { phase: 'still' }
  | { phase: 'cancelled' }
  | { phase: 'settled'; state: CheckoutState };

const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/**
 * Coming back from the hosted payment page. The return link carries only OUR checkout id; what
 * happened is asked of the server (never read from the address). The Ads cookie is SameSite=Strict, so
 * the document request of this cross-site arrival carries no cookie — harmless, because this page is a
 * static shell and every call it makes afterwards is same-site and carries the session.
 */
function useDepositReturn(onCompleted: () => void): DepositReturn | null {
  const [params, setParams] = useSearchParams();
  const search = params.toString();
  const [outcome, setOutcome] = useState<DepositReturn | null>(null);
  const completed = useRef(onCompleted);
  completed.current = onCompleted;

  useEffect(() => {
    const returned = readPaymentReturn(search, readPendingCheckout());
    if (!returned) return;
    // Only the hosted page's own return link says the advertiser was there and may have paid. A stored entry
    // found without it (he pressed Back without paying, or a sign-in dropped the query) and a cancel link prove
    // nothing: the server is asked once and, unless it already knows an outcome, nothing is promised.
    const cameFromHostedPage = returned.kind === 'return' && !returned.fromStorage;
    let cancelled = false;
    let unknown = false;
    if (cameFromHostedPage) setOutcome({ phase: 'confirming' });
    settleCheckout({
      confirm: async () => {
        try {
          return await confirmDeposit(returned.checkoutId);
        } catch (err) {
          // A checkout the server does not know will never become known: stop, and forget it.
          if (err instanceof AdsApiError && err.code === 'not_found') { unknown = true; forgetPendingCheckout(); }
          throw err;
        }
      },
      sleep,
      isCancelled: () => cancelled,
      offsetsMs: cameFromHostedPage ? undefined : PAYMENT_RESUME_OFFSETS_MS,
    }).then((answer) => {
      if (cancelled) return;
      setParams({}, { replace: true });
      if (returned.kind === 'cancelled' && (!answer || answer.checkout.state === 'expired' || answer.checkout.state === 'failed')) {
        forgetPendingCheckout();
        setOutcome({ phase: 'cancelled' });
        return;
      }
      if (!answer) {
        // Out of attempts: the sweeper finishes a paid deposit unattended, and a reload must not ask again.
        forgetPendingCheckout();
        setOutcome(unknown || !cameFromHostedPage ? null : { phase: 'still' });
        return;
      }
      forgetPendingCheckout();
      setOutcome({ phase: 'settled', state: answer.checkout.state });
      if (answer.checkout.state === 'completed') completed.current();
    });
    return () => { cancelled = true; };
  }, [search, setParams]);

  return outcome;
}

function DepositReturnNotice({ outcome }: { outcome: DepositReturn }) {
  const { t } = useAdsT();
  if (outcome.phase === 'confirming') return <Notice tone="info">{t('billing.depositProcessing')}</Notice>;
  if (outcome.phase === 'still') return <Notice tone="info">{t('billing.depositStillConfirming')}</Notice>;
  if (outcome.phase === 'cancelled') return <Notice>{t('billing.depositCancelled')}</Notice>;
  switch (outcome.state) {
    case 'completed': return <Notice tone="info">{t('billing.depositSuccess')}</Notice>;
    case 'failed': return <ErrorNote message={t('billing.depositFailed')} />;
    case 'review': return <Notice tone="info">{t('billing.depositReview')}</Notice>;
    case 'closed': return <Notice tone="info">{t('billing.depositClosed')}</Notice>;
    // expired (and, defensively, a state that is not terminal): nothing was received.
    default: return <Notice>{t('billing.depositFailed')}</Notice>;
  }
}

export function Billing() {
  useCrumb(null);
  const { account, can, summary } = useAds();
  const { t } = useAdsT();
  const canRead = can('billing.read');
  const canPay = can('billing.write');
  const billing = useRpc<BillingData>('ads_billing_overview', account && canRead ? { p_account_id: account.id } : null);
  const manualDeposits = useRpc<ManualDepositRow[]>('ads_list_manual_deposits', account && canRead ? { p_account_id: account.id } : null);
  const depositReturn = useDepositReturn(billing.reload);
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
        actions={canPay ? <button type="button" className="ads-btn-primary" data-guide="ads-add-funds" onClick={() => setOpen(true)}><Plus className="h-4 w-4" aria-hidden="true" />{t('overview.cta.addFunds')}</button> : undefined} />
      {depositReturn && <div className="mb-4"><DepositReturnNotice outcome={depositReturn} /></div>}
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
      <ManualDepositList rows={manualDeposits.data ?? []} canCancel={canPay} onChanged={manualDeposits.reload} />
      {open && <AddFundsDialog open={open} onClose={() => setOpen(false)} accountId={account.id} currency={currency}
        min={b?.limits.min_deposit_cents ?? 2000} max={b?.limits.max_deposit_cents ?? 1000000} onRequested={manualDeposits.reload} />}
    </>
  );
}

export { AddFundsDialog };
