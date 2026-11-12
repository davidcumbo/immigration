import { useState } from 'react';
import { Check, Copy, CreditCard, Landmark, Lock, MessageCircle } from 'lucide-react';
import { captureTransferEvidence, rpc } from '../api';
import { Dialog, ErrorNote, Notice } from '../ui';
import { formatCount, formatDate, formatDateTime } from '../format';
import { useBusinessT } from '../i18n';
import { himmihSupportHref } from '../himmih';
import { safeExternalHref } from '../../lib/safeUrl';
import type { StartEmbeddedCheckoutResponse } from '../../lib/paymentContract';
import { formatUsd } from '../plans/money';
import { payByCard, useBackForwardReset, useCardMethods } from '../payments/card';
import { BusinessPaymentElementModal } from '../payments/PaymentElementModal';
import type { CreditPack, CreditRequest, PanfiloStatus, PanfiloUsageWindow } from './types';

function Meter({ label, window }: { label: string; window: PanfiloUsageWindow }) {
  const { t } = useBusinessT();
  const percent = Math.max(0, Math.min(100, Math.round(Number(window.percent) || 0)));
  return (
    <div className="flex flex-col gap-1.5">
      <span className="flex items-center justify-between gap-3 text-sm">
        <span className="font-semibold text-biz-text">{label}</span>
        <span className="font-bold text-biz-text">{percent}%</span>
      </span>
      <span className="block h-1.5 w-full overflow-hidden rounded-full bg-biz-surface-2" role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-label={label}>
        {/* The chat's own rule: the accent blue moving towards red as it fills, one colour at a time. */}
        <span className="block h-full rounded-full" style={{ width: `${percent}%`, backgroundColor: `color-mix(in srgb, var(--biz-danger) ${percent}%, #1d9bf0)` }} />
      </span>
      {window.resets_at && <span className="text-xs text-biz-muted">{t('panfilo.credits.resets', { date: formatDateTime(window.resets_at) })}</span>}
    </div>
  );
}

function TransferSteps({ request }: { request: CreditRequest }) {
  const { t } = useBusinessT();
  const [copied, setCopied] = useState(false);
  const support = himmihSupportHref();
  async function copy() {
    try {
      await navigator.clipboard.writeText(request.reference);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }
  return (
    <div className="flex flex-col gap-3" data-testid="panfilo-credits-transfer">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-biz-border bg-biz-surface-2 px-4 py-3">
        <span className="min-w-0">
          <span className="block text-xs font-semibold text-biz-muted">{t('plan.transfer.reference')}</span>
          <span className="block font-mono text-lg font-bold tracking-wider text-biz-text">{request.reference}</span>
        </span>
        <button type="button" className="biz-btn" onClick={() => void copy()}>
          {copied ? <Check className="h-4 w-4" aria-hidden="true" /> : <Copy className="h-4 w-4" aria-hidden="true" />}
          {copied ? t('plan.transfer.copied') : t('plan.transfer.copy')}
        </button>
      </div>
      <ol className="flex list-decimal flex-col gap-1.5 pl-5 text-sm text-biz-text-2">
        <li>{t('plan.transfer.step1', { amount: formatUsd(request.amount_cents), reference: request.reference })}</li>
        <li>{t('plan.transfer.step2')}</li>
        <li>{t('panfilo.credits.transferStep3', { credits: formatCount(request.credits) })}</li>
      </ol>
      {support && (
        <a href={safeExternalHref(support)} target="_blank" rel="noopener noreferrer" className="biz-btn self-start">
          <MessageCircle className="h-4 w-4" aria-hidden="true" />{t('plan.transfer.openSupport')}
        </a>
      )}
    </div>
  );
}

/**
 * The organization's Panfilo.ai allowance and its credits: the platform's session and weekly caps of
 * its plan, then the credits it bought — in US dollars, by bank transfer (a reference HIMMIH TRIP confirms) or by card
 * where the server says the card is open for the pack. Who may buy is the database's decision (billing roles,
 * verified organization); this only offers it. The return from the hosted page lands on the Panfilo.ai page
 * (PanfiloPage), which says what happened.
 */
export function PanfiloCredits({ open, onClose, status, orgId, verified, onChanged }: {
  open: boolean;
  onClose(): void;
  status: PanfiloStatus;
  orgId: string;
  verified: boolean;
  onChanged(): void;
}) {
  const { t } = useBusinessT();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [created, setCreated] = useState<CreditRequest | null>(null);
  const [embedded, setEmbedded] = useState<{ session: StartEmbeddedCheckoutResponse; pack: CreditPack } | null>(null);
  const usage = status.usage;
  const pending = created ?? status.pending_request;
  const cardItems = useCardMethods(orgId, 'business_credits', open && status.can_buy && verified && !pending);
  useBackForwardReset(() => setBusy(null));

  async function card(pack: CreditPack) {
    setBusy(`card:${pack.code}`);
    setError(null);
    try {
      const result = await payByCard(orgId, 'business_credits', pack.code, t('card.blocked'));
      if (result.status === 'embedded') {
        setEmbedded({ session: result.session, pack });
        setBusy(null);
        return;
      }
      if (result.status === 'refused') {
        setError(result.message);
        setBusy(null);
      }
      // status === 'leaving': keep busy until navigation completes.
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
      setBusy(null);
    }
  }

  async function transfer(pack: CreditPack) {
    setBusy(`transfer:${pack.code}`);
    setError(null);
    try {
      // The location and the selfie first, each only if allowed: the HC- reference then carries the moment and the place.
      await captureTransferEvidence('HC');
      setCreated(await rpc<CreditRequest>('business_credit_request_transfer', { p_org_id: orgId, p_pack_code: pack.code }));
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  async function cancel() {
    if (!pending) return;
    setBusy('cancel');
    setError(null);
    try {
      await rpc('business_credit_cancel_request', { p_org_id: orgId, p_request_id: pending.id });
      setCreated(null);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Dialog open={open} title={t('panfilo.credits.title')} onClose={() => { setCreated(null); setError(null); onClose(); }}>
      <div className="flex flex-col gap-5" data-testid="panfilo-credits">
        {usage && (
          <section className="flex flex-col gap-4">
            <p className="text-sm text-biz-text-2">
              {usage.plan ? t('panfilo.credits.planCaps', { name: usage.plan.name }) : t('panfilo.credits.noCaps')}
            </p>
            <Meter label={t('panfilo.credits.session')} window={usage.session} />
            <Meter label={t('panfilo.credits.week')} window={usage.week} />
            <div className="flex items-center justify-between rounded-lg border border-biz-border bg-biz-surface-2 px-4 py-3">
              <span className="text-sm font-semibold text-biz-text">{t('panfilo.credits.balance')}</span>
              <span className="text-lg font-black text-biz-text" data-testid="panfilo-credits-balance">{formatCount(usage.credits.balance)}</span>
            </div>
            <p className="text-xs text-biz-muted">{t('panfilo.credits.how')}</p>
          </section>
        )}

        {pending ? (
          <section className="flex flex-col gap-3">
            <h3 className="text-[15px] font-semibold text-biz-text">{created ? t('panfilo.credits.createdTitle') : t('panfilo.credits.pendingTitle')}</h3>
            <p className="text-sm text-biz-text-2">
              {t('panfilo.credits.pendingBody', { name: pending.pack_name, credits: formatCount(pending.credits), amount: formatUsd(pending.amount_cents), date: formatDate(pending.created_at) })}
            </p>
            <TransferSteps request={pending} />
            {status.can_buy && (
              <button type="button" className="biz-btn self-start" disabled={busy !== null} onClick={() => void cancel()}>{t('panfilo.credits.cancel')}</button>
            )}
          </section>
        ) : (
          <section className="flex flex-col gap-3">
            <h3 className="text-[15px] font-semibold text-biz-text">{t('panfilo.credits.buy')}</h3>
            {!status.can_buy && <Notice>{t('panfilo.credits.onlyBilling')}</Notice>}
            {status.can_buy && !verified && <Notice tone="info">{t('panfilo.credits.verifyFirst')}</Notice>}
            {status.packs.length === 0 ? <p className="text-sm text-biz-muted">{t('panfilo.credits.noPacks')}</p> : (
              <ul className="flex flex-col gap-2">
                {status.packs.map((pack) => (
                  <li key={pack.code} className="flex flex-col gap-3 rounded-lg border border-biz-border bg-biz-surface px-4 py-3" data-testid={`panfilo-pack-${pack.code}`}>
                    <span className="flex items-start justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block font-bold text-biz-text">{pack.name}</span>
                        <span className="block text-sm text-biz-muted">{t('panfilo.credits.packLine', { credits: formatCount(pack.credits) })}</span>
                      </span>
                      <span className="shrink-0 whitespace-nowrap text-lg font-black text-biz-text">{formatUsd(pack.price_cents)}</span>
                    </span>
                    {status.can_buy && verified && (
                      <span className="flex flex-wrap gap-2">
                        {cardItems?.[pack.code] && (
                          <button type="button" className="biz-btn-primary" disabled={busy !== null} onClick={() => void card(pack)} aria-label={`${t('plan.payCard')} — ${pack.name}`}
                            aria-busy={busy === `card:${pack.code}`}>
                            <CreditCard className="h-4 w-4" aria-hidden="true" />{busy === `card:${pack.code}` ? t('plan.opening') : t('panfilo.credits.card')}
                          </button>
                        )}
                        <button type="button" className={cardItems?.[pack.code] ? 'biz-btn' : 'biz-btn-primary'} disabled={busy !== null} onClick={() => void transfer(pack)} aria-label={`${t('plan.payTransfer')} — ${pack.name}`}>
                          <Landmark className="h-4 w-4" aria-hidden="true" />{busy === `transfer:${pack.code}` ? t('common.sending') : t('panfilo.credits.transfer')}
                        </button>
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {cardItems && (
              <p className="flex items-start gap-2 text-xs text-biz-muted">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{t('card.note')}
              </p>
            )}
            <p className="text-xs text-biz-muted">{t('panfilo.credits.footnote')}</p>
          </section>
        )}
        <ErrorNote message={error} />
      </div>
      {embedded !== null && (
        <BusinessPaymentElementModal
          session={embedded.session}
          itemLabel={embedded.pack.name}
          priceLabel={formatUsd(embedded.pack.price_cents)}
          onPaid={onChanged}
          onClose={() => setEmbedded(null)}
        />
      )}
    </Dialog>
  );
}
