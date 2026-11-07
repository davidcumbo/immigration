import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ArrowDown, ArrowUp, ArrowUpDown, ChevronLeft, ChevronRight, Pause, Play, Plus, Search } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { rpc } from '../api';
import { formatDate, formatMoney, formatNumber, formatPercent, OBJECTIVES } from '../format';
import { BudgetBar, Card, EmptyState, ErrorNote, Notice, PageHeader, Spinner, StatusBadge, Tabs } from '../ui';
import { DeliveryNotice } from './Overview';
import { useAdsT } from '../i18n';
import type { CampaignListItem } from '../types';

// Tab labels are read through t() at render (campaigns.filter.<value>).
const FILTERS = ['ALL', 'ACTIVE', 'APPROVED', 'PENDING_REVIEW', 'PENDING_PAYMENT', 'DRAFT', 'PAUSED', 'COMPLETED', 'REJECTED'] as const;
type Filter = typeof FILTERS[number];
const PAGE_SIZE = 25;

type SortKey = 'name' | 'status' | 'budget' | 'spent' | 'impressions' | 'clicks' | 'ctr' | 'start' | 'end';
const objectiveLabel = (code: string | null) => OBJECTIVES.find((o) => o.code === code)?.label ?? '—';
const ctr = (c: CampaignListItem) => (c.impressions ? c.clicks / c.impressions : 0);

const SORT_VALUE: Record<SortKey, (c: CampaignListItem) => string | number> = {
  name: (c) => c.name.toLowerCase(),
  status: (c) => c.status,
  budget: (c) => c.total_budget_cents ?? c.budget_cents ?? 0,
  spent: (c) => c.spent_cents ?? 0,
  impressions: (c) => c.impressions,
  clicks: (c) => c.clicks,
  ctr,
  start: (c) => c.start_at ?? '',
  end: (c) => c.end_at ?? '',
};

export function canPause(status: string) { return ['ACTIVE', 'APPROVED', 'LIMITED'].includes(status); }
export function canResume(status: string) { return status === 'PAUSED'; }

export function PauseToggle({ accountId, campaign, onChanged }: { accountId: string; campaign: { id: string; status: string; name?: string }; onChanged(): void }) {
  const { t } = useAdsT();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pause = canPause(campaign.status);
  if (!pause && !canResume(campaign.status)) return null;
  async function toggle() {
    setBusy(true);
    setError(null);
    try {
      await rpc('ads_set_campaign_paused', { p_account_id: accountId, p_campaign_id: campaign.id, p_paused: pause });
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : t('common.updateFailed'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button type="button" className="ads-btn h-8 px-2.5" onClick={toggle} disabled={busy} aria-label={t(pause ? 'campaigns.pauseNamed' : 'campaigns.resumeNamed', { name: campaign.name ?? t('search.campaign') })}>
        {pause ? <Pause className="h-3.5 w-3.5" aria-hidden="true" /> : <Play className="h-3.5 w-3.5" aria-hidden="true" />}
        {pause ? t('campaigns.pause') : t('campaigns.resume')}
      </button>
      {error && <span role="alert" className="text-xs font-semibold text-ads-danger">{error}</span>}
    </span>
  );
}

function SortHeader({ label, sortKey, sort, onSort, numeric = false }: {
  label: string; sortKey: SortKey; sort: { key: SortKey; dir: 1 | -1 }; onSort(key: SortKey): void; numeric?: boolean;
}) {
  const active = sort.key === sortKey;
  const Icon = !active ? ArrowUpDown : sort.dir === 1 ? ArrowUp : ArrowDown;
  return (
    <th className={numeric ? 'num' : undefined} aria-sort={active ? (sort.dir === 1 ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className="ads-sort" onClick={() => onSort(sortKey)}>
        {label}<Icon className={`h-3 w-3 ${active ? '' : 'opacity-50'}`} aria-hidden="true" />
      </button>
    </th>
  );
}

export function Campaigns() {
  useCrumb(null);
  const { account, can, refreshSummary } = useAds();
  const { t, tn } = useAdsT();
  const [params, setParams] = useSearchParams();
  const requested = params.get('status') as Filter | null;
  const filter: Filter = requested && FILTERS.includes(requested) ? requested : 'ALL';
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'start', dir: -1 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkResult, setBulkResult] = useState<string | null>(null);
  const list = useRpc<{ items: CampaignListItem[] }>('ads_list_campaigns', account ? {
    p_account_id: account.id, p_status: filter === 'ALL' ? null : filter, p_limit: PAGE_SIZE, p_offset: page * PAGE_SIZE,
  } : null);
  const canWrite = can('campaigns.write');

  useEffect(() => { setPage(0); setSelected(new Set()); }, [filter, account?.id]);
  useEffect(() => { setSelected(new Set()); }, [page]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    const items = (list.data?.items ?? []).filter((c) => !q || c.name.toLowerCase().includes(q));
    const value = SORT_VALUE[sort.key];
    return [...items].sort((a, b) => (value(a) > value(b) ? sort.dir : value(a) < value(b) ? -sort.dir : 0));
  }, [list.data, query, sort]);

  if (!account) return null;
  const onSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: key === 'name' ? 1 : -1 }));
  const allSelected = rows.length > 0 && rows.every((c) => selected.has(c.id));
  const chosen = rows.filter((c) => selected.has(c.id));
  const pausable = chosen.filter((c) => canPause(c.status));
  const resumable = chosen.filter((c) => canResume(c.status));

  async function bulk(pause: boolean) {
    const targets = pause ? pausable : resumable;
    setBulkBusy(true);
    setBulkResult(null);
    let done = 0;
    for (const c of targets) {
      try {
        await rpc('ads_set_campaign_paused', { p_account_id: account!.id, p_campaign_id: c.id, p_paused: pause });
        done += 1;
      } catch {
        // Counted below; each campaign is authorized and validated on its own.
      }
    }
    setBulkBusy(false);
    setBulkResult(tn(pause ? 'campaigns.bulkPaused' : 'campaigns.bulkResumed', targets.length, { done }));
    setSelected(new Set());
    list.reload();
    refreshSummary();
  }

  const hasNext = (list.data?.items.length ?? 0) === PAGE_SIZE;

  return (
    <>
      <PageHeader
        title={t('nav.campaigns')}
        description={t('campaigns.description')}
        actions={canWrite ? <Link to="/campaigns/new" className="ads-btn-primary" data-guide="ads-create-campaign"><Plus className="h-4 w-4" aria-hidden="true" />{t('campaigns.create')}</Link> : undefined}
      />
      <div className="mb-4"><DeliveryNotice /></div>
      <Tabs<Filter> label={t('campaigns.statusTabs')} tabs={FILTERS.map((value) => ({ value, label: t(`campaigns.filter.${value}`) }))} value={filter}
        onChange={(v) => setParams(v === 'ALL' ? {} : { status: v }, { replace: true })} />

      <Card flush>
        <div className="flex flex-wrap items-center gap-2 border-b border-ads-border p-3">
          <label className="relative w-full sm:w-72">
            <span className="sr-only">{t('campaigns.searchLabel')}</span>
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-ads-muted" aria-hidden="true" />
            <input className="ads-input pl-8" type="search" placeholder={t('campaigns.searchPlaceholder')} value={query} maxLength={120} onChange={(e) => setQuery(e.target.value)} />
          </label>
          {canWrite && chosen.length > 0 && (
            <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('campaigns.bulkActions')}>
              <span className="text-sm text-ads-muted">{tn('common.selected', chosen.length)}</span>
              <button type="button" className="ads-btn h-8" disabled={bulkBusy || !pausable.length} onClick={() => bulk(true)}>
                <Pause className="h-3.5 w-3.5" aria-hidden="true" />{t('campaigns.pause')} {pausable.length || ''}
              </button>
              <button type="button" className="ads-btn h-8" disabled={bulkBusy || !resumable.length} onClick={() => bulk(false)}>
                <Play className="h-3.5 w-3.5" aria-hidden="true" />{t('campaigns.resume')} {resumable.length || ''}
              </button>
            </div>
          )}
          <div className="ml-auto flex items-center gap-1 text-sm text-ads-muted">
            <span>{t('common.page', { page: page + 1 })}</span>
            <button type="button" className="ads-icon-btn" disabled={page === 0} onClick={() => setPage((p) => Math.max(0, p - 1))} aria-label={t('common.previousPage')}><ChevronLeft className="h-4 w-4" aria-hidden="true" /></button>
            <button type="button" className="ads-icon-btn" disabled={!hasNext} onClick={() => setPage((p) => p + 1)} aria-label={t('common.nextPage')}><ChevronRight className="h-4 w-4" aria-hidden="true" /></button>
          </div>
        </div>
        {bulkResult && <div className="border-b border-ads-border p-3"><Notice tone="info">{bulkResult}</Notice></div>}
        <ErrorNote message={list.error} onRetry={list.reload} />

        {list.loading && !list.data ? <Spinner /> : !rows.length ? (
          <EmptyState title={query ? t('campaigns.noSearchMatch') : t('campaigns.noneHere')}
            body={filter === 'ALL' && !query ? t('campaigns.startHint') : t('common.tryAnotherFilter')}
            action={canWrite && filter === 'ALL' && !query ? <Link to="/campaigns/new" className="ads-btn-primary">{t('campaigns.create')}</Link> : undefined} />
        ) : (
          <>
            <div className="hidden overflow-x-auto md:block">
              <table className="ads-table">
                <caption className="sr-only">{t('campaigns.tableCaption')}</caption>
                <thead>
                  <tr>
                    {canWrite && (
                      <th className="w-10"><input type="checkbox" className="ads-checkbox" aria-label={t('campaigns.selectAll')} checked={allSelected}
                        onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((c) => c.id)))} /></th>
                    )}
                    <SortHeader label={t('col.status')} sortKey="status" sort={sort} onSort={onSort} />
                    <SortHeader label={t('col.campaign')} sortKey="name" sort={sort} onSort={onSort} />
                    <th className="hidden xl:table-cell">{t('col.objective')}</th>
                    <SortHeader label={t('col.budget')} sortKey="budget" sort={sort} onSort={onSort} numeric />
                    <SortHeader label={t('metric.amountSpent')} sortKey="spent" sort={sort} onSort={onSort} numeric />
                    <SortHeader label={t('metric.impressions')} sortKey="impressions" sort={sort} onSort={onSort} numeric />
                    <SortHeader label={t('metric.clicks')} sortKey="clicks" sort={sort} onSort={onSort} numeric />
                    <SortHeader label={t('metric.ctr')} sortKey="ctr" sort={sort} onSort={onSort} numeric />
                    <SortHeader label={t('col.start')} sortKey="start" sort={sort} onSort={onSort} />
                    <SortHeader label={t('col.end')} sortKey="end" sort={sort} onSort={onSort} />
                    {canWrite && <th><span className="sr-only">{t('col.actions')}</span></th>}
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c) => (
                    <tr key={c.id} aria-selected={selected.has(c.id)}>
                      {canWrite && (
                        <td><input type="checkbox" className="ads-checkbox" aria-label={t('common.selectNamed', { name: c.name })} checked={selected.has(c.id)}
                          onChange={() => setSelected((s) => { const next = new Set(s); if (next.has(c.id)) next.delete(c.id); else next.add(c.id); return next; })} /></td>
                      )}
                      <td><StatusBadge status={c.status} startAt={c.start_at} /></td>
                      <td className="max-w-[18rem]"><Link to={`/campaigns/${c.id}`} className="block truncate font-semibold text-ads-text hover:underline">{c.name}</Link></td>
                      <td className="hidden xl:table-cell">{objectiveLabel(c.objective)}</td>
                      <td className="num">
                        {c.budget_cents == null ? '—'
                          : c.budget_type === 'DAILY' ? t('common.perDayShort', { amount: formatMoney(c.budget_cents, c.currency) })
                            : formatMoney(c.budget_cents, c.currency)}
                      </td>
                      <td className="num">
                        <span className="block">{c.spent_cents != null ? formatMoney(c.spent_cents, c.currency) : '—'}</span>
                        {c.total_budget_cents ? <span className="mt-1 block w-24 ml-auto"><BudgetBar spent={c.spent_cents ?? 0} total={c.total_budget_cents} /></span> : null}
                      </td>
                      <td className="num">{formatNumber(c.impressions)}</td>
                      <td className="num">{formatNumber(c.clicks)}</td>
                      <td className="num">{formatPercent(c.clicks, c.impressions)}</td>
                      <td className="whitespace-nowrap">{formatDate(c.start_at)}</td>
                      <td className="whitespace-nowrap">{formatDate(c.end_at)}</td>
                      {canWrite && <td className="text-right"><PauseToggle accountId={account.id} campaign={c} onChanged={() => { list.reload(); refreshSummary(); }} /></td>}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Phones: compact monitoring rows — status, spend, delivery, pause/resume. */}
            <ul className="divide-y divide-ads-border md:hidden">
              {rows.map((c) => (
                <li key={c.id} className="p-3">
                  <div className="flex items-start justify-between gap-3">
                    <Link to={`/campaigns/${c.id}`} className="min-w-0 font-semibold text-ads-text">{c.name}</Link>
                    <StatusBadge status={c.status} startAt={c.start_at} />
                  </div>
                  <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
                    <div><dt className="text-ads-muted">{t('col.spent')}</dt><dd className="font-semibold text-ads-text">{formatMoney(c.spent_cents ?? 0, c.currency)}</dd></div>
                    <div><dt className="text-ads-muted">{t('metric.impressionsShort')}</dt><dd className="font-semibold text-ads-text">{formatNumber(c.impressions)}</dd></div>
                    <div><dt className="text-ads-muted">{t('metric.ctr')}</dt><dd className="font-semibold text-ads-text">{formatPercent(c.clicks, c.impressions)}</dd></div>
                  </dl>
                  {c.total_budget_cents ? <div className="mt-2"><BudgetBar spent={c.spent_cents ?? 0} total={c.total_budget_cents} /></div> : null}
                  {canWrite && <div className="mt-2 flex justify-end"><PauseToggle accountId={account.id} campaign={c} onChanged={() => { list.reload(); refreshSummary(); }} /></div>}
                </li>
              ))}
            </ul>
          </>
        )}
      </Card>
    </>
  );
}
