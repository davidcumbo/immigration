import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Pencil, Wallet } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb, useDeliveryLive } from '../AdsManagerShell';
import { rpc } from '../api';
import { centsToInput, costPer, formatDate, formatMoney, formatNumber, formatPercent, OBJECTIVES, parseMoneyToCents, placementLabel } from '../format';
import { targetingParts } from '../targeting';
import { AdPreview, BudgetBar, Card, Dialog, DialogCancelButton, DialogPrimaryButton, ErrorNote, Field, MetricCard, Notice, PageHeader, Spinner, StatusBadge } from '../ui';
import { PauseToggle } from './Campaigns';
import { useAdsT } from '../i18n';
import type { CampaignDetailData, CreativeRow } from '../types';

function BudgetDialog({ accountId, detail, open, onClose, onDone }: { accountId: string; detail: CampaignDetailData; open: boolean; onClose(): void; onDone(): void }) {
  const { t } = useAdsT();
  const [value, setValue] = useState(centsToInput(detail.campaign.budget_cents));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    const cents = parseMoneyToCents(value);
    if (cents === null || cents <= 0) {
      setError(t('budget.enterAmount'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await rpc('ads_change_campaign_budget', { p_account_id: accountId, p_campaign_id: detail.campaign.id, p_budget_cents: cents, p_expected_version: detail.campaign.version });
      onDone();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('budget.changeFailed'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} title={t('budget.change')} onClose={onClose}
      footer={<>
        <DialogCancelButton onClick={onClose} label={t('common.cancel')} />
        <DialogPrimaryButton label={t('budget.update')} onClick={save} disabled={busy} busy={busy} icon="check" />
      </>}>
      <div className="space-y-3">
        <Field label={detail.campaign.budget_type === 'DAILY' ? t('budget.dailyAmount') : t('budget.lifetimeAmount')} htmlFor="budget-change"
          hint={t('budget.changeHint')}>
          <input id="budget-change" className="ads-input" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
        </Field>
        <ErrorNote message={error} />
      </div>
    </Dialog>
  );
}

export function CampaignDetail() {
  const { id } = useParams();
  const { account, bootstrap, can, refreshSummary } = useAds();
  const { t, tn } = useAdsT();
  const navigate = useNavigate();
  const deliveryLive = useDeliveryLive();
  const detail = useRpc<CampaignDetailData>('ads_get_campaign', account && id ? { p_account_id: account.id, p_campaign_id: id } : null);
  const creatives = useRpc<CreativeRow[]>('ads_list_creatives', account ? { p_account_id: account.id } : null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [budgetOpen, setBudgetOpen] = useState(false);
  useCrumb(detail.data?.campaign.name ?? null);

  if (!account) return null;
  if (detail.loading && !detail.data) return <Spinner />;
  if (detail.error) return <ErrorNote message={detail.error} onRetry={detail.reload} />;
  const d = detail.data;
  if (!d) return null;
  const c = d.campaign;
  const canWrite = can('campaigns.write');
  const editable = ['DRAFT', 'PENDING_PAYMENT', 'REJECTED'].includes(c.status);
  const live = ['APPROVED', 'ACTIVE', 'PAUSED', 'LIMITED'].includes(c.status);
  // Actually serving right now — the states ingestion bills (an APPROVED campaign has not started).
  const running = ['ACTIVE', 'LIMITED'].includes(c.status);
  const bookable = (bootstrap?.config.placements ?? []).filter((p) => p.bookable).map((p) => p.code);
  const selected = (creatives.data ?? []).filter((cr) => d.creative_ids.includes(cr.id));
  const contextLabels = Object.fromEntries((bootstrap?.config.contexts ?? []).map((ctx) => [ctx.code, ctx.label]));

  async function act(name: string, args: Record<string, unknown>, message: (r: any) => string) {
    setBusy(true);
    setActionError(null);
    setResult(null);
    try {
      const r = await rpc(name, { p_account_id: account!.id, p_campaign_id: c.id, ...args });
      setResult(message(r));
      detail.reload();
      refreshSummary();
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.actionFailed'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <PageHeader
        title={c.name}
        description={(
          <span className="inline-flex flex-wrap items-center gap-2">
            <StatusBadge status={c.status} startAt={c.start_at} />
            <span>{OBJECTIVES.find((o) => o.code === c.objective)?.label ?? t('detail.noObjective')}</span>
            <span aria-hidden="true">·</span>
            <span>{formatDate(c.start_at, true)} – {formatDate(c.end_at, true)}</span>
          </span>
        )}
        actions={canWrite ? (
          <>
            {editable && <Link to={`/campaigns/${c.id}/edit`} className="ads-btn"><Pencil className="h-4 w-4" aria-hidden="true" />{t('common.edit')}</Link>}
            {c.status === 'DRAFT' && <Link to={`/campaigns/${c.id}/edit?step=review`} className="ads-btn-primary">{t('detail.reviewAndSubmit')}</Link>}
            {c.status === 'PENDING_PAYMENT' && (
              <button type="button" className="ads-btn-primary" disabled={busy} onClick={() => act('ads_submit_campaign', { p_expected_version: c.version },
                (r) => (r?.status === 'PENDING_REVIEW' ? t('detail.submittedForReview') : t('detail.stillWaitingFunds')))}>
                {t('detail.submitAgain')}
              </button>
            )}
            {['PENDING_REVIEW', 'PENDING_PAYMENT'].includes(c.status) && (
              <button type="button" className="ads-btn" disabled={busy} onClick={() => act('ads_withdraw_campaign', {}, () => t('detail.withdrawn'))}>{t('detail.withdraw')}</button>
            )}
            {live && <button type="button" className="ads-btn" onClick={() => setBudgetOpen(true)}><Wallet className="h-4 w-4" aria-hidden="true" />{t('budget.change')}</button>}
            <PauseToggle accountId={account.id} campaign={c} onChanged={() => { detail.reload(); refreshSummary(); }} />
            {live && (
              <button type="button" className="ads-btn" disabled={busy} onClick={() => {
                if (window.confirm(t('detail.endConfirm'))) {
                  act('ads_end_campaign', {}, () => t('detail.ended'));
                }
              }}>{t('detail.end')}</button>
            )}
          </>
        ) : undefined}
      />

      <div className="space-y-3">
        {result && <Notice tone="info">{result}</Notice>}
        <ErrorNote message={actionError} />
        {c.status === 'PENDING_PAYMENT' && (
          <Notice tone="info">{t('detail.needsBalance')} <button type="button" className="font-semibold underline" onClick={() => navigate('/billing')}>{t('overview.cta.addFunds')}</button></Notice>
        )}
        {c.status === 'PENDING_REVIEW' && <Notice>{t('detail.inReview')}</Notice>}
        {c.review_note && <Notice>{t('detail.reviewerNote', { note: c.review_note })}</Notice>}
        {running && (d.delivering
          // Per campaign: where ITS ads are being shown, from each placement's switch and each ad's format.
          ? (d.delivering.length > 0
            ? <Notice tone="info">{t('detail.deliveringOn', { placements: d.delivering.map((p) => placementLabel(p)).join(', ') })}</Notice>
            : <Notice>{t('detail.notDeliveringYet')}</Notice>)
          : !deliveryLive && <Notice>{t('detail.approvedNotDelivering')}</Notice>)}
      </div>

      <section aria-label={t('detail.results')} className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricCard label={t('metric.amountSpent')} value={formatMoney(d.budget?.spent_cents ?? 0, c.currency)} hint={d.budget ? t('detail.ofTotal', { amount: formatMoney(d.budget.total_cents, c.currency) }) : undefined} />
        <MetricCard label={t('metric.impressions')} value={formatNumber(d.metrics.impressions)} />
        <MetricCard label={t('metric.clicks')} value={formatNumber(d.metrics.clicks)} hint={`${t('metric.ctr')} ${formatPercent(d.metrics.clicks, d.metrics.impressions)}`} />
        <MetricCard label={t('metric.avgCpc')} value={costPer(d.metrics.spend_cents, d.metrics.clicks, 1, c.currency)} />
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title={t('col.budget')}>
            {d.budget ? (
              <div className="space-y-2">
                <BudgetBar spent={d.budget.spent_cents} total={d.budget.total_cents} />
                <p className="text-sm text-ads-text-2">
                  {[
                    t('detail.amountSpent', { amount: formatMoney(d.budget.spent_cents, c.currency) }),
                    t('detail.amountReserved', { amount: formatMoney(d.budget.reserved_cents, c.currency) }),
                    c.budget_type === 'DAILY' ? t('common.perDay', { amount: formatMoney(c.budget_cents ?? 0, c.currency) }) : t('detail.lifetimeBudget'),
                  ].join(' · ')}
                </p>
              </div>
            ) : <p className="text-sm text-ads-muted">{t('detail.budgetOnSubmit')}</p>}
          </Card>

          <Card title={t('detail.adSet')}>
            {d.ad_set ? (
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                <div><dt className="text-ads-muted">{t('detail.placements')}</dt><dd className="font-semibold text-ads-text">{d.ad_set.placement_mode === 'AUTO'
                  ? t('detail.placementsAuto', { placements: bookable.map((p) => placementLabel(p)).join(', ') || '—' })
                  : d.ad_set.placements.map((p) => placementLabel(p)).join(', ') || '—'}</dd></div>
                <div><dt className="text-ads-muted">{t('nav.billing')}</dt><dd className="font-semibold text-ads-text">{d.ad_set.billing_event} · {t('detail.maxBid', { amount: d.ad_set.bid_cents ? formatMoney(d.ad_set.bid_cents, c.currency) : '—' })}</dd></div>
                {targetingParts(d.ad_set.targeting, contextLabels).map(([k, v]) => (
                  <div key={k}><dt className="text-ads-muted">{k}</dt><dd className="font-semibold text-ads-text">{v}</dd></div>
                ))}
                <div><dt className="text-ads-muted">{t('detail.frequencyCap')}</dt><dd className="font-semibold text-ads-text">{tn('detail.perPersonPerDay', d.ad_set.frequency_cap_per_day)}</dd></div>
              </dl>
            ) : <p className="text-sm text-ads-muted">{t('detail.noAdSet')}</p>}
          </Card>
        </div>

        <Card title={t('detail.adsCount', { count: selected.length })}>
          <div className="space-y-3">
            {selected.length ? selected.map((cr) => <AdPreview key={cr.id} creative={cr} advertiser={account.name} />)
              : <p className="text-sm text-ads-muted">{t('detail.noAds')}</p>}
          </div>
        </Card>
      </div>
      {budgetOpen && <BudgetDialog accountId={account.id} detail={d} open={budgetOpen} onClose={() => setBudgetOpen(false)} onDone={() => { detail.reload(); refreshSummary(); }} />}
    </>
  );
}
