import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Pencil, Wallet } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb, useDeliveryLive } from '../AdsManagerShell';
import { rpc } from '../api';
import { centsToInput, costPer, formatDate, formatMoney, formatNumber, formatPercent, OBJECTIVES, parseMoneyToCents } from '../format';
import { targetingParts } from '../targeting';
import { AdPreview, BudgetBar, Card, Dialog, ErrorNote, Field, MetricCard, Notice, PageHeader, Spinner, StatusBadge } from '../ui';
import { PauseToggle } from './Campaigns';
import type { CampaignDetailData, CreativeRow } from '../types';

function BudgetDialog({ accountId, detail, open, onClose, onDone }: { accountId: string; detail: CampaignDetailData; open: boolean; onClose(): void; onDone(): void }) {
  const [value, setValue] = useState(centsToInput(detail.campaign.budget_cents));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function save() {
    const cents = parseMoneyToCents(value);
    if (cents === null || cents <= 0) {
      setError('Enter an amount such as 150 or 150.50.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await rpc('ads_change_campaign_budget', { p_account_id: accountId, p_campaign_id: detail.campaign.id, p_budget_cents: cents, p_expected_version: detail.campaign.version });
      onDone();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change the budget.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open={open} title="Change budget" onClose={onClose}
      footer={<><button type="button" className="ads-btn" onClick={onClose}>Cancel</button><button type="button" className="ads-btn-primary" onClick={save} disabled={busy}>Update budget</button></>}>
      <div className="space-y-3">
        <Field label={detail.campaign.budget_type === 'DAILY' ? 'Daily budget (EUR)' : 'Lifetime budget (EUR)'} htmlFor="budget-change"
          hint="Raising the budget reserves the difference from your balance. Lowering it returns the difference, never below what has already been spent.">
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
      setActionError(err instanceof Error ? err.message : 'Action failed.');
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
            <span>{OBJECTIVES.find((o) => o.code === c.objective)?.label ?? 'No objective yet'}</span>
            <span aria-hidden="true">·</span>
            <span>{formatDate(c.start_at, true)} – {formatDate(c.end_at, true)}</span>
          </span>
        )}
        actions={canWrite ? (
          <>
            {editable && <Link to={`/campaigns/${c.id}/edit`} className="ads-btn"><Pencil className="h-4 w-4" aria-hidden="true" />Edit</Link>}
            {c.status === 'DRAFT' && <Link to={`/campaigns/${c.id}/edit?step=review`} className="ads-btn-primary">Review and submit</Link>}
            {c.status === 'PENDING_PAYMENT' && (
              <button type="button" className="ads-btn-primary" disabled={busy} onClick={() => act('ads_submit_campaign', { p_expected_version: c.version },
                (r) => (r?.status === 'PENDING_REVIEW' ? 'Submitted for review. The budget is reserved from your balance.' : 'Still waiting for funds. Add balance in Billing.'))}>
                Submit again
              </button>
            )}
            {['PENDING_REVIEW', 'PENDING_PAYMENT'].includes(c.status) && (
              <button type="button" className="ads-btn" disabled={busy} onClick={() => act('ads_withdraw_campaign', {}, () => 'Withdrawn. Reserved funds were returned to your balance.')}>Withdraw</button>
            )}
            {live && <button type="button" className="ads-btn" onClick={() => setBudgetOpen(true)}><Wallet className="h-4 w-4" aria-hidden="true" />Change budget</button>}
            <PauseToggle accountId={account.id} campaign={c} onChanged={() => { detail.reload(); refreshSummary(); }} />
            {live && (
              <button type="button" className="ads-btn" disabled={busy} onClick={() => {
                if (window.confirm('End this campaign now? Unspent budget returns to your balance. This cannot be undone.')) {
                  act('ads_end_campaign', {}, () => 'Campaign ended. Unspent budget was returned to your balance.');
                }
              }}>End</button>
            )}
          </>
        ) : undefined}
      />

      <div className="space-y-3">
        {result && <Notice tone="info">{result}</Notice>}
        <ErrorNote message={actionError} />
        {c.status === 'PENDING_PAYMENT' && (
          <Notice tone="info">This campaign needs more balance before it can be reviewed. <button type="button" className="font-semibold underline" onClick={() => navigate('/billing')}>Add funds</button></Notice>
        )}
        {c.status === 'PENDING_REVIEW' && <Notice>HIMMIH is reviewing this campaign. Payment never approves an ad — review does.</Notice>}
        {c.review_note && <Notice>Reviewer note: {c.review_note}</Notice>}
        {live && !deliveryLive && <Notice>Approved, but not delivering: ad delivery to HIMMIH members has not launched yet. Nothing is spent until it does.</Notice>}
      </div>

      <section aria-label="Results" className="mt-4 grid grid-cols-2 gap-3 md:grid-cols-4">
        <MetricCard label="Amount spent" value={formatMoney(d.budget?.spent_cents ?? 0, c.currency)} hint={d.budget ? `of ${formatMoney(d.budget.total_cents, c.currency)}` : undefined} />
        <MetricCard label="Impressions" value={formatNumber(d.metrics.impressions)} />
        <MetricCard label="Clicks" value={formatNumber(d.metrics.clicks)} hint={`CTR ${formatPercent(d.metrics.clicks, d.metrics.impressions)}`} />
        <MetricCard label="Average CPC" value={costPer(d.metrics.spend_cents, d.metrics.clicks, 1, c.currency)} />
      </section>

      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <Card title="Budget">
            {d.budget ? (
              <div className="space-y-2">
                <BudgetBar spent={d.budget.spent_cents} total={d.budget.total_cents} />
                <p className="text-sm text-ads-text-2">
                  {formatMoney(d.budget.spent_cents, c.currency)} spent · {formatMoney(d.budget.reserved_cents, c.currency)} reserved ·{' '}
                  {c.budget_type === 'DAILY' ? `${formatMoney(c.budget_cents ?? 0, c.currency)} per day` : 'lifetime budget'}
                </p>
              </div>
            ) : <p className="text-sm text-ads-muted">The budget is reserved from your balance when the campaign is submitted.</p>}
          </Card>

          <Card title="Ad set">
            {d.ad_set ? (
              <dl className="grid gap-x-6 gap-y-3 text-sm sm:grid-cols-2">
                <div><dt className="text-ads-muted">Placements</dt><dd className="font-semibold text-ads-text">{d.ad_set.placements.join(', ') || '—'}</dd></div>
                <div><dt className="text-ads-muted">Billing</dt><dd className="font-semibold text-ads-text">{d.ad_set.billing_event} · max bid {d.ad_set.bid_cents ? formatMoney(d.ad_set.bid_cents, c.currency) : '—'}</dd></div>
                {targetingParts(d.ad_set.targeting, contextLabels).map(([k, v]) => (
                  <div key={k}><dt className="text-ads-muted">{k}</dt><dd className="font-semibold text-ads-text">{v}</dd></div>
                ))}
                <div><dt className="text-ads-muted">Frequency cap</dt><dd className="font-semibold text-ads-text">{d.ad_set.frequency_cap_per_day} per person per day</dd></div>
              </dl>
            ) : <p className="text-sm text-ads-muted">No ad set yet.</p>}
          </Card>
        </div>

        <Card title={`Ads (${selected.length})`}>
          <div className="space-y-3">
            {selected.length ? selected.map((cr) => <AdPreview key={cr.id} creative={cr} advertiser={account.name} />)
              : <p className="text-sm text-ads-muted">No ads attached.</p>}
          </div>
        </Card>
      </div>
      {budgetOpen && <BudgetDialog accountId={account.id} detail={d} open={budgetOpen} onClose={() => setBudgetOpen(false)} onDone={() => { detail.reload(); refreshSummary(); }} />}
    </>
  );
}
