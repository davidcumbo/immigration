import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Pencil } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { rpc } from '../api';
import { centsToInput, costPer, formatCompact, formatDate, formatMoney, formatPercent, OBJECTIVES, parseMoneyToCents } from '../format';
import { AdPreview, BudgetBar, Card, ErrorNote, Field, Notice, PageHeader, Spinner, Stat, StatusBadge } from '../ui';
import { PauseToggle } from './Campaigns';
import type { AccountSummary } from './Overview';
import type { CreativeRow } from './Creatives';

export interface CampaignDetailData {
  campaign: {
    id: string; name: string; objective: string | null; status: string; budget_type: 'LIFETIME' | 'DAILY' | null; budget_cents: number | null;
    currency: string; start_at: string | null; end_at: string | null; review_note: string | null; policy_review: string[] | null;
    version: number; submitted_at: string | null; approved_at: string | null;
  };
  ad_set: {
    placements: string[]; billing_event: 'CPM' | 'CPC'; bid_cents: number | null; frequency_cap_per_day: number;
    targeting: { destination_countries?: string[]; current_countries?: string[]; languages?: string[]; contexts?: string[] };
  } | null;
  creative_ids: string[];
  budget: { total_cents: number; reserved_cents: number; spent_cents: number } | null;
  metrics: { impressions: number; clicks: number; conversions: number; spend_cents: number };
}

function BudgetChange({ accountId, detail, onDone }: { accountId: string; detail: CampaignDetailData; onDone(): void }) {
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
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not change the budget.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3">
      <Field label={detail.campaign.budget_type === 'DAILY' ? 'Daily budget (EUR)' : 'Lifetime budget (EUR)'} htmlFor="budget-change"
        hint="Raising the budget reserves the difference from your balance. Lowering it returns the difference, but never below what has been spent.">
        <input id="budget-change" className="ads-input" inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />
      </Field>
      <ErrorNote message={error} />
      <button type="button" className="ads-btn-primary" onClick={save} disabled={busy}>Update budget</button>
    </div>
  );
}

export function CampaignDetail() {
  const { id } = useParams();
  const { account } = useAds();
  const navigate = useNavigate();
  const detail = useRpc<CampaignDetailData>('ads_get_campaign', account && id ? { p_account_id: account.id, p_campaign_id: id } : null);
  const summary = useRpc<AccountSummary>('ads_account_summary', account ? { p_account_id: account.id } : null);
  const creatives = useRpc<CreativeRow[]>('ads_list_creatives', account ? { p_account_id: account.id } : null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);

  if (!account) return null;
  if (detail.loading && !detail.data) return <Spinner />;
  if (detail.error) return <ErrorNote message={detail.error} onRetry={detail.reload} />;
  const d = detail.data;
  if (!d) return null;
  const c = d.campaign;
  const canWrite = Boolean(summary.data?.permissions['campaigns.write']);
  const editable = ['DRAFT', 'PENDING_PAYMENT', 'REJECTED'].includes(c.status);
  const live = ['APPROVED', 'ACTIVE', 'PAUSED', 'LIMITED'].includes(c.status);
  const selected = (creatives.data ?? []).filter((cr) => d.creative_ids.includes(cr.id));

  async function act(name: string, args: Record<string, unknown>, message: (r: any) => string) {
    setBusy(true);
    setActionError(null);
    setResult(null);
    try {
      const r = await rpc(name, { p_account_id: account!.id, p_campaign_id: c.id, ...args });
      setResult(message(r));
      detail.reload();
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
        description={<span className="inline-flex flex-wrap items-center gap-2"><StatusBadge status={c.status} />{OBJECTIVES.find((o) => o.code === c.objective)?.label ?? 'No objective yet'} · {formatDate(c.start_at, true)} – {formatDate(c.end_at, true)}</span>}
        actions={canWrite ? (
          <>
            {editable && <Link to={`/campaigns/${c.id}/edit`} className="ads-btn"><Pencil className="h-4 w-4" aria-hidden="true" />Edit</Link>}
            {c.status === 'DRAFT' && <Link to={`/campaigns/${c.id}/edit?step=review`} className="ads-btn-primary">Review and submit</Link>}
            {c.status === 'PENDING_PAYMENT' && (
              <button type="button" className="ads-btn-primary" disabled={busy} onClick={() => act('ads_submit_campaign', { p_expected_version: c.version },
                (r) => (r?.status === 'PENDING_REVIEW' ? 'Submitted for review. Funds are reserved.' : 'Still waiting for funds. Add balance in Billing.'))}>
                Submit again
              </button>
            )}
            {['PENDING_REVIEW', 'PENDING_PAYMENT'].includes(c.status) && (
              <button type="button" className="ads-btn" disabled={busy} onClick={() => act('ads_withdraw_campaign', {}, () => 'Withdrawn. Reserved funds were returned to your balance.')}>
                Withdraw
              </button>
            )}
            <PauseToggle accountId={account.id} campaign={c} onChanged={detail.reload} />
            {live && (
              <button type="button" className="ads-btn" disabled={busy} onClick={() => {
                if (window.confirm('End this campaign now? Unspent budget returns to your balance. This cannot be undone.')) {
                  act('ads_end_campaign', {}, () => 'Campaign ended. Unspent budget was returned to your balance.');
                }
              }}>End campaign</button>
            )}
          </>
        ) : undefined}
      />

      <div className="space-y-4">
        {result && <Notice tone="info">{result}</Notice>}
        <ErrorNote message={actionError} />
        {c.status === 'PENDING_PAYMENT' && (
          <Notice tone="info">This campaign needs more balance before it can be reviewed. <button type="button" className="font-bold underline" onClick={() => navigate('/billing')}>Add funds</button></Notice>
        )}
        {c.status === 'PENDING_REVIEW' && <Notice>HIMMIH is reviewing this campaign. Most reviews finish within one business day. Paying does not approve an ad; review does.</Notice>}
        {c.review_note && <Notice>Reviewer note: {c.review_note}</Notice>}
      </div>

      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Spent" value={formatMoney(d.budget?.spent_cents ?? 0, c.currency)} hint={d.budget ? `of ${formatMoney(d.budget.total_cents, c.currency)}` : undefined} />
        <Stat label="Impressions" value={formatCompact(d.metrics.impressions)} />
        <Stat label="Clicks" value={formatCompact(d.metrics.clicks)} hint={`CTR ${formatPercent(d.metrics.clicks, d.metrics.impressions)}`} />
        <Stat label="Cost per click" value={costPer(d.metrics.spend_cents, d.metrics.clicks, 1, c.currency)} />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <div className="space-y-6 lg:col-span-2">
          <Card title="Budget">
            {d.budget ? (
              <div className="space-y-3">
                <BudgetBar spent={d.budget.spent_cents} total={d.budget.total_cents} />
                <p className="text-sm text-[#d7dadc]">
                  {formatMoney(d.budget.spent_cents, c.currency)} spent · {formatMoney(d.budget.reserved_cents, c.currency)} still reserved ·
                  {' '}{c.budget_type === 'DAILY' ? `${formatMoney(c.budget_cents ?? 0, c.currency)} per day` : 'lifetime budget'}
                </p>
              </div>
            ) : <p className="text-sm text-[#818384]">Funds are reserved when the campaign is submitted.</p>}
            {live && canWrite && <div className="mt-5 border-t border-[#343536] pt-5"><BudgetChange accountId={account.id} detail={d} onDone={detail.reload} /></div>}
          </Card>

          <Card title="Ad set">
            {d.ad_set ? (
              <dl className="grid gap-4 text-sm sm:grid-cols-2">
                <div><dt className="text-[#818384]">Placements</dt><dd className="font-bold text-white">{d.ad_set.placements.join(', ') || '—'}</dd></div>
                <div><dt className="text-[#818384]">Billing</dt><dd className="font-bold text-white">{d.ad_set.billing_event} · max bid {d.ad_set.bid_cents ? formatMoney(d.ad_set.bid_cents, c.currency) : '—'}</dd></div>
                <div><dt className="text-[#818384]">Destinations</dt><dd className="font-bold text-white">{d.ad_set.targeting.destination_countries?.join(', ') || 'Any'}</dd></div>
                <div><dt className="text-[#818384]">Viewer countries</dt><dd className="font-bold text-white">{d.ad_set.targeting.current_countries?.join(', ') || 'Any'}</dd></div>
                <div><dt className="text-[#818384]">Languages</dt><dd className="font-bold text-white">{d.ad_set.targeting.languages?.join(', ') || 'Any'}</dd></div>
                <div><dt className="text-[#818384]">Contexts</dt><dd className="font-bold text-white">{d.ad_set.targeting.contexts?.join(', ') || 'Any'}</dd></div>
                <div><dt className="text-[#818384]">Frequency cap</dt><dd className="font-bold text-white">{d.ad_set.frequency_cap_per_day} per person per day</dd></div>
              </dl>
            ) : <p className="text-sm text-[#818384]">No ad set yet.</p>}
          </Card>
        </div>

        <Card title={`Ads (${selected.length})`}>
          <div className="space-y-4">
            {selected.length ? selected.map((cr) => (
              <AdPreview key={cr.id} creative={cr} advertiser={account.name} />
            )) : <p className="text-sm text-[#818384]">No ads attached.</p>}
          </div>
        </Card>
      </div>
    </>
  );
}
