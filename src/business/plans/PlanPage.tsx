import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Briefcase, Check, Copy, CreditCard, Gem, Landmark, Lock, MessageCircle, Sparkles, UserSearch, Users } from 'lucide-react';
import { useBusiness, useRpc } from '../BusinessContext';
import { captureTransferEvidence, rpc } from '../api';
import { Card, Dialog, DialogCancelButton, DialogPrimaryButton, EmptyState, ErrorNote, Notice, PageHeader, Spinner } from '../ui';
import { formatCount, formatDate } from '../format';
import { useBusinessT } from '../i18n';
import { himmihSupportHref } from '../himmih';
import { safeExternalHref } from '../../lib/safeUrl';
import { CardReturnNotice, payByCard, useBackForwardReset, useCardMethods, useCardReturn } from '../payments/card';
import { daysLeft, formatUsd, monthlyCents, savingPercent } from './money';
import type { PlanOffer, PlanOverview, TransferRequest } from './types';

function durationLabel(t: ReturnType<typeof useBusinessT>['t'], months: number): string {
  return months === 1 ? t('plan.duration.one') : months === 12 ? t('plan.duration.year') : t('plan.duration.months', { count: months });
}

/** One place in use out of the plan's limit, as a thin bar (the accent until it is full). */
function Usage({ icon: Icon, label, used, max }: { icon: typeof Users; label: string; used: number; max: number }) {
  const { t } = useBusinessT();
  const percent = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 100;
  return (
    <div className="flex flex-col gap-2 rounded-lg border border-biz-border bg-biz-surface px-4 py-3">
      <span className="flex items-center justify-between gap-3 text-sm">
        <span className="flex items-center gap-2 font-semibold text-biz-text"><Icon className="h-4 w-4" aria-hidden="true" />{label}</span>
        <span className="font-bold text-biz-text">{t('plan.usage.of', { used: formatCount(used), max: formatCount(max) })}</span>
      </span>
      <span className="block h-1.5 w-full overflow-hidden rounded-full bg-biz-surface-2" role="meter" aria-valuemin={0} aria-valuemax={max} aria-valuenow={used} aria-label={label}>
        <span className={`block h-full rounded-full ${used >= max ? 'bg-biz-text-2' : 'bg-biz-accent'}`} style={{ width: `${percent}%` }} />
      </span>
    </div>
  );
}

function TransferSteps({ request, onClose }: { request: TransferRequest; onClose?: () => void }) {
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
    <div className="flex flex-col gap-4" data-testid="business-plan-transfer">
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
      <ol className="flex list-decimal flex-col gap-2 pl-5 text-sm text-biz-text-2">
        <li>{t('plan.transfer.step1', { amount: formatUsd(request.amount_cents), reference: request.reference })}</li>
        <li>{t('plan.transfer.step2')}</li>
        <li>{t('plan.transfer.step3', { name: request.plan_name })}</li>
      </ol>
      <div className="flex flex-wrap gap-2">
        {support && (
          <a href={safeExternalHref(support)} target="_blank" rel="noopener noreferrer" className="biz-btn-primary">
            <MessageCircle className="h-4 w-4" aria-hidden="true" />{t('plan.transfer.openSupport')}
          </a>
        )}
        {onClose && <button type="button" className="biz-btn" onClick={onClose}>{t('common.close')}</button>}
      </div>
    </div>
  );
}

function PlanCard({ offer, plans, data, busy, card, onTransfer, onCard }: {
  offer: PlanOffer; plans: PlanOffer[]; data: PlanOverview; busy: string | null;
  /** The card is open for this plan (the server's answer for the organization). */
  card: boolean;
  onTransfer(offer: PlanOffer): void; onCard(offer: PlanOffer): void;
}) {
  const { t } = useBusinessT();
  const { organization } = useBusiness();
  const saving = savingPercent(offer, plans);
  const verified = organization?.verification_status === 'VERIFIED';
  const canPay = data.can_buy && verified && !data.pending_request;
  const current = data.status === 'active' && data.plan_code === offer.code;
  return (
    <section className={`biz-card dash-enter flex flex-col gap-4 p-5 ${offer.featured ? 'border-biz-accent' : ''}`} style={offer.featured ? { borderWidth: 2 } : undefined}
      aria-label={offer.name} data-testid={`business-plan-${offer.code}`}>
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-biz-text">{offer.name}</h2>
        {offer.featured && <span className="rounded-full bg-biz-accent px-2 py-0.5 text-xs font-black text-black">{t('plan.featured')}</span>}
        {current && <span className="rounded-full border border-biz-accent px-2 py-0.5 text-xs font-bold text-biz-accent-text">{t('plan.current')}</span>}
      </header>
      <div>
        <p className="text-sm font-semibold text-biz-muted">{durationLabel(t, offer.duration_months)}</p>
        <p className="mt-1 text-[32px] font-black leading-none tracking-tight text-biz-text">{formatUsd(offer.price_cents)}</p>
        <p className="mt-1.5 text-xs text-biz-muted">
          {offer.duration_months > 1 ? t('plan.perMonth', { amount: formatUsd(monthlyCents(offer.price_cents, offer.duration_months)) }) : t('plan.billedOnce')}
          {saving > 0 && <> · <span className="font-bold text-biz-accent-text">{t('plan.saving', { percent: saving })}</span></>}
        </p>
      </div>
      <ul className="flex flex-col gap-2 text-sm text-biz-text-2">
        <li className="flex items-start gap-2"><Users className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{t('plan.includes.members', { count: offer.max_members })}</li>
        <li className="flex items-start gap-2"><Briefcase className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{t('plan.includes.jobs', { count: offer.max_open_jobs })}</li>
        {offer.includes_talents && <li className="flex items-start gap-2"><UserSearch className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{t('plan.includes.talents')}</li>}
        {offer.includes_panfilo && <li className="flex items-start gap-2"><Sparkles className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />{t('plan.includes.panfilo')}</li>}
      </ul>
      {canPay && (
        <div className="mt-auto flex flex-col gap-2">
          {card && (
            <button type="button" className="biz-btn-primary justify-center" disabled={busy !== null} onClick={() => onCard(offer)}
              aria-busy={busy === `card:${offer.code}`}>
              <CreditCard className="h-4 w-4" aria-hidden="true" />{busy === `card:${offer.code}` ? t('plan.opening') : t('plan.payCard')}
            </button>
          )}
          <button type="button" className={card ? 'biz-btn justify-center' : 'biz-btn-primary justify-center'} data-guide="biz-plan-pay" disabled={busy !== null} onClick={() => onTransfer(offer)}>
            <Landmark className="h-4 w-4" aria-hidden="true" />{t('plan.payTransfer')}
          </button>
        </div>
      )}
    </section>
  );
}

/** business.immitrip.com/plan — where the organization stands, the plans on sale, paying, the payments. */
export function PlanPage() {
  const { organization, bootstrap, can, reloadPlan } = useBusiness();
  const { t } = useBusinessT();
  const overview = useRpc<PlanOverview>('business_plan_overview', organization ? { p_org_id: organization.id } : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [transferPlan, setTransferPlan] = useState<PlanOffer | null>(null);
  const [created, setCreated] = useState<TransferRequest | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  // The card is asked about only where a member could pay (billing role, verified organization, nothing waiting by transfer).
  const cardAllowed = Boolean(overview.data?.can_buy && !overview.data.pending_request) && organization?.verification_status === 'VERIFIED';
  const cardItems = useCardMethods(organization?.id ?? null, 'business_plan', cardAllowed);
  const cardReturn = useCardReturn('business_plan', () => { overview.reload(); reloadPlan(); });
  useBackForwardReset(() => setBusy(null));

  if (!organization) return null;
  const data = overview.data;
  const isStaff = Boolean(bootstrap?.access.is_staff);

  async function requestTransfer() {
    if (!transferPlan) return;
    setBusy(`transfer:${transferPlan.code}`);
    setError(null);
    try {
      // The location and the selfie first, each only if allowed: the HB- reference then carries the moment and the place.
      await captureTransferEvidence('HB');
      const request = await rpc<TransferRequest>('business_plan_request_transfer', { p_org_id: organization!.id, p_plan_code: transferPlan.code });
      setCreated(request);
      overview.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  async function payPlanByCard(offer: PlanOffer) {
    setBusy(`card:${offer.code}`);
    setError(null);
    try {
      const result = await payByCard(organization!.id, 'business_plan', offer.code, t('card.blocked'));
      // Hosted plans leave the site; embedded is not used for business_plan.
      if (result.status === 'refused') {
        setError(result.message);
        setBusy(null);
      } else if (result.status === 'embedded') {
        setError(t('card.blocked'));
        setBusy(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
      setBusy(null);
    }
  }

  async function cancelRequest() {
    if (!data?.pending_request) return;
    setBusy('cancel');
    setError(null);
    try {
      await rpc('business_plan_cancel_request', { p_org_id: organization!.id, p_request_id: data.pending_request.id });
      setCancelOpen(false);
      overview.reload();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('error.generic'));
    } finally {
      setBusy(null);
    }
  }

  const closeTransfer = () => { setTransferPlan(null); setCreated(null); setError(null); };
  const verified = organization.verification_status === 'VERIFIED';
  const days = daysLeft(data?.active_until);

  return (
    <div className="flex flex-col gap-5" data-testid="business-plan">
      <PageHeader eyebrow="HIMMIH Business" title={t('plan.title')} description={t('plan.description')} />
      {cardReturn && <CardReturnNotice outcome={cardReturn} purpose="business_plan" />}
      <ErrorNote message={overview.error} onRetry={overview.reload} />
      {!data && !overview.error ? <Spinner /> : data && (
        <>
          {!data.enabled && <Notice>{isStaff ? t('plan.offStaff') : t('plan.off')}</Notice>}

          <Card title={t('plan.statusTitle')} flush>
            <div className="flex flex-col gap-4 p-5 pt-3">
              <div className="flex flex-wrap items-center gap-3">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-biz-surface-2 text-biz-accent-text"><Gem className="h-5 w-5" aria-hidden="true" /></span>
                <span className="min-w-0">
                  <span className="block text-lg font-bold text-biz-text" data-testid="business-plan-status">
                    {data.status === 'trial' ? t('plan.status.trial') : data.status === 'active' ? t('plan.status.active', { name: data.plan_name ?? '' }) : t('plan.status.none')}
                  </span>
                  <span className="block text-sm text-biz-muted">
                    {data.status === 'trial' ? t('plan.status.trialUntil', { date: formatDate(data.active_until), days })
                      : data.status === 'active' ? t('plan.status.activeUntil', { date: formatDate(data.active_until) })
                        : !data.trial_used && !verified && (data.trial_days ?? 0) > 0 ? t('plan.status.trialAtVerification', { days: data.trial_days ?? 30 })
                          : t('plan.status.noneBody')}
                  </span>
                </span>
              </div>
              {!data.trial_used && !verified && (data.trial_days ?? 0) > 0 && can('verification.manage') && (
                <Link to="/verification" className="biz-btn self-start">{t('nav.verification')}</Link>
              )}
              {data.limits && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Usage icon={Users} label={t('plan.usage.members')} used={data.usage.members + data.usage.pending_invitations} max={data.limits.members} />
                  <Usage icon={Briefcase} label={t('plan.usage.openJobs')} used={data.usage.open_jobs} max={data.limits.open_jobs} />
                </div>
              )}
              {data.limits && <p className="text-xs text-biz-muted">{t('plan.usage.note')}</p>}
            </div>
          </Card>

          {data.pending_request && (
            <Card title={t('plan.transfer.pendingTitle')} description={t('plan.transfer.pendingBody', {
              name: data.pending_request.plan_name, amount: formatUsd(data.pending_request.amount_cents), date: formatDate(data.pending_request.created_at),
            })}>
              <TransferSteps request={data.pending_request} />
              {data.can_buy && (
                <button type="button" className="biz-btn mt-4" onClick={() => setCancelOpen(true)}>{t('plan.transfer.cancel')}</button>
              )}
            </Card>
          )}
          {data.last_request && !data.pending_request && (
            <Notice tone="warning">{t('plan.transfer.rejected', { name: data.last_request.plan_name, note: data.last_request.review_note ?? '' })}</Notice>
          )}

          <div>
            <h2 className="mb-1 text-[15px] font-semibold text-biz-text">{t('plan.choose')}</h2>
            <p className="mb-3 text-xs text-biz-muted">{t('plan.chooseBody')}</p>
            {!data.can_buy && <div className="mb-3"><Notice>{t('plan.onlyBilling')}</Notice></div>}
            {data.can_buy && !verified && <div className="mb-3"><Notice tone="info">{t('plan.verifyFirst')}</Notice></div>}
            <ErrorNote message={transferPlan ? null : error} />
            {data.plans.length === 0 ? <EmptyState title={t('plan.noPlans')} /> : (
              <div className="mt-3 grid gap-4 md:grid-cols-3">
                {data.plans.map((offer) => (
                  <PlanCard key={offer.code} offer={offer} plans={data.plans} data={data} busy={busy} card={Boolean(cardItems?.[offer.code])}
                    onTransfer={(plan) => { setCreated(null); setError(null); setTransferPlan(plan); }} onCard={(plan) => void payPlanByCard(plan)} />
                ))}
              </div>
            )}
            {cardItems && (
              <p className="mt-3 flex items-start gap-2 text-xs text-biz-muted">
                <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />{t('card.note')}
              </p>
            )}
            <p className="mt-3 text-xs text-biz-muted">{t('plan.footnote')}</p>
          </div>

          {can('billing.read') && (
            <Card title={t('plan.payments')} flush>
              {data.payments.length === 0 ? <EmptyState title={t('plan.noPayments')} /> : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-left text-sm">
                    <thead className="text-xs text-biz-muted">
                      <tr>
                        <th className="px-5 py-2 font-semibold">{t('plan.paymentDate')}</th>
                        <th className="px-5 py-2 font-semibold">{t('plan.paymentPlan')}</th>
                        <th className="px-5 py-2 font-semibold">{t('plan.paymentPeriod')}</th>
                        <th className="px-5 py-2 font-semibold">{t('plan.paymentMethod')}</th>
                        <th className="px-5 py-2 text-right font-semibold">{t('plan.paymentAmount')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-biz-border">
                      {data.payments.map((payment) => (
                        <tr key={payment.id} className="text-biz-text-2">
                          <td className="px-5 py-2.5">{formatDate(payment.created_at)}</td>
                          <td className="px-5 py-2.5 font-semibold text-biz-text">{payment.plan_name}</td>
                          <td className="px-5 py-2.5">{formatDate(payment.period_start)} – {formatDate(payment.period_end)}</td>
                          <td className="px-5 py-2.5">{t(`plan.source.${payment.source}`)}{payment.status === 'reversed' && <> · <span className="font-semibold text-biz-text">{t('plan.reversed')}</span></>}</td>
                          <td className="px-5 py-2.5 text-right font-bold text-biz-text">{formatUsd(payment.amount_cents)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </>
      )}

      <Dialog open={transferPlan !== null} title={created ? t('plan.transfer.createdTitle') : t('plan.transfer.title')} onClose={closeTransfer}
        footer={created ? undefined : <>
          <DialogCancelButton onClick={closeTransfer} label={t('common.cancel')} />
          <DialogPrimaryButton
            label={busy ? t('common.sending') : t('plan.transfer.create')}
            disabled={busy !== null}
            busy={busy !== null}
            onClick={() => void requestTransfer()}
            icon="send"
          />
        </>}>
        {transferPlan && !created && (
          <div className="flex flex-col gap-3 text-sm text-biz-text-2">
            <p className="text-base font-bold text-biz-text">
              {t('plan.transfer.summary', { name: transferPlan.name, duration: durationLabel(t, transferPlan.duration_months), amount: formatUsd(transferPlan.price_cents) })}
            </p>
            <p>{t('plan.transfer.body')}</p>
            <ErrorNote message={error} />
          </div>
        )}
        {created && <TransferSteps request={created} onClose={closeTransfer} />}
      </Dialog>

      <Dialog open={cancelOpen} title={t('plan.transfer.cancelTitle')} onClose={() => setCancelOpen(false)}
        footer={<>
          <DialogCancelButton onClick={() => setCancelOpen(false)} label={t('common.close')} />
          <DialogPrimaryButton
            label={t('plan.transfer.cancel')}
            disabled={busy !== null}
            busy={busy !== null}
            onClick={() => void cancelRequest()}
            icon="check"
          />
        </>}>
        <p className="text-sm text-biz-text-2">{t('plan.transfer.cancelBody')}</p>
        <ErrorNote message={cancelOpen ? error : null} />
      </Dialog>
    </div>
  );
}
