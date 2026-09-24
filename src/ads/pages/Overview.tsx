import { lazy, Suspense, useState } from 'react';
import { Link } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { costPer, formatCompact, formatDate, formatMoney, formatPercent, VERIFICATION_LABELS } from '../format';
import { Card, EmptyState, ErrorNote, Notice, PageHeader, Spinner, Stat, StatusBadge, Tabs } from '../ui';
import { Invitations } from './GetStarted';
import type { SeriesPoint } from './OverviewChart';

const OverviewChart = lazy(() => import('./OverviewChart'));

export interface AccountSummary {
  account: { id: string; name: string; tier: string; advertiser_type: string; verification_level: string; currency: string; high_risk: boolean; business_page: { id: string; name: string } | null };
  role: string;
  permissions: Record<string, boolean>;
  ledger: { available_cents: number; reserved_cents: number; spent_cents: number; spent_this_month_cents: number } | null;
  metrics_30d: { impressions: number; clicks: number; conversions: number; spend_cents: number } | null;
  campaign_counts: Record<string, number>;
  pending_verification: boolean;
}

interface CampaignRow {
  id: string; name: string; status: string; budget_cents: number | null; total_budget_cents: number | null; spent_cents: number | null;
  start_at: string | null; end_at: string | null; impressions: number; clicks: number;
}

export function Overview() {
  const { account } = useAds();
  const summary = useRpc<AccountSummary>('ads_account_summary', account ? { p_account_id: account.id } : null);
  const series = useRpc<SeriesPoint[]>('ads_account_timeseries', account && summary.data?.permissions['reports.read'] ? { p_account_id: account.id, p_days: 30 } : null);
  const recent = useRpc<{ items: CampaignRow[] }>('ads_list_campaigns', account ? { p_account_id: account.id, p_limit: 5 } : null);
  const [metric, setMetric] = useState<'impressions' | 'clicks' | 'spend_cents'>('impressions');

  if (!account) return null;
  if (summary.loading && !summary.data) return <Spinner />;
  if (summary.error) return <ErrorNote message={summary.error} onRetry={summary.reload} />;
  const s = summary.data;
  if (!s) return null;
  const m = s.metrics_30d;
  const currency = s.account.currency;
  const active = (s.campaign_counts.ACTIVE ?? 0) + (s.campaign_counts.LIMITED ?? 0);
  const hasDelivery = Boolean(series.data?.some((p) => p.impressions > 0));

  return (
    <>
      <PageHeader
        title={`Welcome, ${s.account.name}`}
        description={<>{VERIFICATION_LABELS[s.account.verification_level]} · {s.account.tier === 'basic' ? 'Professional' : s.account.tier === 'business' ? 'Business' : 'Enterprise'} advertiser</>}
        actions={s.permissions['campaigns.write'] ? <Link to="/campaigns/new" className="ads-btn-primary"><Plus className="h-4 w-4" aria-hidden="true" />Create campaign</Link> : undefined}
      />
      <Invitations />

      {s.account.high_risk && !['BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED'].includes(s.account.verification_level) && (
        <div className="mb-6">
          <Notice tone="info">
            {s.pending_verification
              ? 'Your business verification is under review. Campaigns can be prepared and submitted, and go live once verification is approved.'
              : <>Advertisers in this category need business verification before ads go live. <Link className="font-bold underline" to="/settings?tab=verification">Request verification</Link></>}
          </Notice>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {s.ledger ? (
          <>
            <Stat label="Available balance" value={formatMoney(s.ledger.available_cents, currency)} hint={`${formatMoney(s.ledger.reserved_cents, currency)} reserved for campaigns`} />
            <Stat label="Spent this month" value={formatMoney(s.ledger.spent_this_month_cents, currency)} />
          </>
        ) : null}
        <Stat label="Active campaigns" value={active} hint={`${s.campaign_counts.PENDING_REVIEW ?? 0} in review`} />
        {m && <Stat label="Impressions (30 days)" value={formatCompact(m.impressions)} />}
        {m && (
          <>
            <Stat label="Clicks" value={formatCompact(m.clicks)} />
            <Stat label="CTR" value={formatPercent(m.clicks, m.impressions)} />
            <Stat label="Average CPC" value={costPer(m.spend_cents, m.clicks, 1, currency)} />
            <Stat label="Average CPM" value={costPer(m.spend_cents, m.impressions, 1000, currency)} />
            <Stat label="Conversions" value={formatCompact(m.conversions)} hint="Messages and leads, where tracked" />
          </>
        )}
      </div>

      {s.permissions['reports.read'] && (
        <Card className="mt-6" title="Last 30 days" actions={
          <div className="-mb-5"><Tabs<'impressions' | 'clicks' | 'spend_cents'> value={metric} onChange={setMetric} tabs={[
            { value: 'impressions', label: 'Impressions' }, { value: 'clicks', label: 'Clicks' }, { value: 'spend_cents', label: 'Spend' },
          ]} /></div>
        }>
          {series.loading && !series.data ? <Spinner /> : !hasDelivery ? (
            <EmptyState title="No delivery yet" body="Results appear here once your approved campaigns start delivering. Reporting is updated from aggregated data, not on every view." />
          ) : (
            <Suspense fallback={<Spinner label="Loading chart" />}>
              <OverviewChart series={series.data ?? []} metric={metric} currency={currency} />
            </Suspense>
          )}
        </Card>
      )}

      <Card className="mt-6" title="Recent campaigns" actions={<Link to="/campaigns" className="text-sm font-bold text-[#1d9bf0]">View all</Link>}>
        {recent.loading && !recent.data ? <Spinner /> : !recent.data?.items.length ? (
          <EmptyState title="No campaigns yet" body="Create your first campaign: choose an objective, audience context, placements and budget." />
        ) : (
          <ul className="divide-y divide-[#343536]">
            {recent.data.items.map((c) => (
              <li key={c.id}>
                <Link to={`/campaigns/${c.id}`} className="flex flex-col gap-1 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <span className="font-bold text-white">{c.name}</span>
                  <span className="flex items-center gap-3 text-sm text-[#818384]">
                    <StatusBadge status={c.status} />
                    <span>{formatDate(c.start_at)} – {formatDate(c.end_at)}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </>
  );
}
