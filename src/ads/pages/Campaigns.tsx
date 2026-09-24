import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Pause, Play, Plus } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { rpc } from '../api';
import { formatCompact, formatDate, formatMoney, OBJECTIVES } from '../format';
import { BudgetBar, Card, EmptyState, ErrorNote, PageHeader, Spinner, StatusBadge, Tabs } from '../ui';
import type { AccountSummary } from './Overview';

export interface CampaignListItem {
  id: string; name: string; objective: string | null; status: string; budget_type: string | null; budget_cents: number | null;
  currency: string; start_at: string | null; end_at: string | null; updated_at: string; review_note: string | null;
  total_budget_cents: number | null; reserved_cents: number | null; spent_cents: number | null;
  impressions: number; clicks: number; placements: string[] | null;
}

const FILTERS = [
  { value: 'ALL', label: 'All' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'PENDING_REVIEW', label: 'In review' },
  { value: 'PENDING_PAYMENT', label: 'Waiting for funds' },
  { value: 'DRAFT', label: 'Drafts' },
  { value: 'PAUSED', label: 'Paused' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'REJECTED', label: 'Not approved' },
] as const;
type Filter = typeof FILTERS[number]['value'];

const objectiveLabel = (code: string | null) => OBJECTIVES.find((o) => o.code === code)?.label ?? '—';

export function PauseToggle({ accountId, campaign, onChanged }: { accountId: string; campaign: { id: string; status: string; name?: string }; onChanged(): void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canPause = ['ACTIVE', 'APPROVED', 'LIMITED'].includes(campaign.status);
  const canResume = campaign.status === 'PAUSED';
  if (!canPause && !canResume) return null;
  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      await rpc('ads_set_campaign_paused', { p_account_id: accountId, p_campaign_id: campaign.id, p_paused: canPause });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not update.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button type="button" className="ads-btn px-3 py-1.5" onClick={toggle} disabled={busy} aria-label={`${canPause ? 'Pause' : 'Resume'} ${campaign.name ?? 'campaign'}`}>
        {canPause ? <Pause className="h-4 w-4" aria-hidden="true" /> : <Play className="h-4 w-4" aria-hidden="true" />}
        {canPause ? 'Pause' : 'Resume'}
      </button>
      {error && <span role="alert" className="text-xs text-white">{error}</span>}
    </span>
  );
}

export function Campaigns() {
  const { account } = useAds();
  const [filter, setFilter] = useState<Filter>('ALL');
  const summary = useRpc<AccountSummary>('ads_account_summary', account ? { p_account_id: account.id } : null);
  const list = useRpc<{ items: CampaignListItem[] }>('ads_list_campaigns', account ? {
    p_account_id: account.id, p_status: filter === 'ALL' ? null : filter, p_limit: 100,
  } : null);
  if (!account) return null;
  const canWrite = Boolean(summary.data?.permissions['campaigns.write']);
  const items = list.data?.items ?? [];

  return (
    <>
      <PageHeader title="Campaigns" description="Each campaign has one ad set (audience, placements, bid) and up to five ads."
        actions={canWrite ? <Link to="/campaigns/new" className="ads-btn-primary"><Plus className="h-4 w-4" aria-hidden="true" />Create campaign</Link> : undefined} />
      <Tabs<Filter> tabs={FILTERS.map((f) => ({ value: f.value, label: f.label }))} value={filter} onChange={setFilter} />
      <ErrorNote message={list.error} onRetry={list.reload} />
      {list.loading && !list.data ? <Spinner /> : !items.length ? (
        <Card><EmptyState title="No campaigns here" body={filter === 'ALL' ? 'Start with a campaign objective and a prepaid budget.' : 'Nothing matches this filter.'} /></Card>
      ) : (
        <>
          <div className="ads-card hidden overflow-x-auto md:block">
            <table className="ads-table">
              <thead>
                <tr>
                  <th>Campaign</th><th>Status</th><th className="hidden xl:table-cell">Objective</th><th className="num">Budget</th><th>Spent</th>
                  <th className="num">Impressions</th><th className="num">Clicks</th><th className="hidden 2xl:table-cell">Schedule</th><th><span className="sr-only">Actions</span></th>
                </tr>
              </thead>
              <tbody>
                {items.map((c) => (
                  <tr key={c.id}>
                    <td className="max-w-[16rem]"><Link to={`/campaigns/${c.id}`} className="block truncate font-bold text-white hover:underline">{c.name}</Link><span className="block text-xs text-[#818384] 2xl:hidden">{formatDate(c.start_at)} – {formatDate(c.end_at)}</span></td>
                    <td><StatusBadge status={c.status} /></td>
                    <td className="hidden xl:table-cell">{objectiveLabel(c.objective)}</td>
                    <td className="num">{c.budget_cents != null ? `${formatMoney(c.budget_cents, c.currency)}${c.budget_type === 'DAILY' ? '/day' : ''}` : '—'}</td>
                    <td className="min-w-[8rem]">
                      {c.total_budget_cents ? (
                        <div className="space-y-1">
                          <span className="text-xs">{formatMoney(c.spent_cents ?? 0, c.currency)} of {formatMoney(c.total_budget_cents, c.currency)}</span>
                          <BudgetBar spent={c.spent_cents ?? 0} total={c.total_budget_cents} />
                        </div>
                      ) : '—'}
                    </td>
                    <td className="num">{formatCompact(c.impressions)}</td>
                    <td className="num">{formatCompact(c.clicks)}</td>
                    <td className="hidden whitespace-nowrap text-xs 2xl:table-cell">{formatDate(c.start_at)} – {formatDate(c.end_at)}</td>
                    <td className="text-right">{canWrite && <PauseToggle accountId={account.id} campaign={c} onChanged={list.reload} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <ul className="space-y-3 md:hidden">
            {items.map((c) => (
              <li key={c.id} className="ads-card p-4">
                <div className="flex items-start justify-between gap-3">
                  <Link to={`/campaigns/${c.id}`} className="min-w-0 font-bold text-white">{c.name}</Link>
                  <StatusBadge status={c.status} />
                </div>
                <dl className="mt-3 grid grid-cols-3 gap-2 text-xs">
                  <div><dt className="text-[#818384]">Spent</dt><dd className="font-bold text-white">{formatMoney(c.spent_cents ?? 0, c.currency)}</dd></div>
                  <div><dt className="text-[#818384]">Impr.</dt><dd className="font-bold text-white">{formatCompact(c.impressions)}</dd></div>
                  <div><dt className="text-[#818384]">Clicks</dt><dd className="font-bold text-white">{formatCompact(c.clicks)}</dd></div>
                </dl>
                {c.total_budget_cents ? <div className="mt-3"><BudgetBar spent={c.spent_cents ?? 0} total={c.total_budget_cents} /></div> : null}
                {canWrite && <div className="mt-3 flex justify-end"><PauseToggle accountId={account.id} campaign={c} onChanged={list.reload} /></div>}
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
