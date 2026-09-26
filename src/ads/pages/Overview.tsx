import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Info, Plus } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb, useDeliveryLive } from '../AdsManagerShell';
import { costPer, formatCompact, formatDate, formatMoney, formatNumber, formatPercent } from '../format';
import { Card, EmptyState, ErrorNote, MetricCard, Notice, PageHeader, Segmented, Spinner, StatusBadge } from '../ui';
import { Invitations } from './GetStarted';
import { CHART_METRICS, type ChartMetric } from '../chartMetrics';
import type { CampaignListItem, SeriesPoint } from '../types';

const OverviewChart = lazy(() => import('./OverviewChart'));

const RANGES = [{ value: '7', label: '7 days' }, { value: '30', label: '30 days' }, { value: '90', label: '90 days' }] as const;
type Range = typeof RANGES[number]['value'];

export function rangeLabel(days: number): string {
  const to = new Date();
  const from = new Date(Date.now() - (days - 1) * 86_400_000);
  const fmt = (d: Date) => d.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  return `${fmt(from)} – ${fmt(to)}`;
}

export function DeliveryNotice() {
  const live = useDeliveryLive();
  if (live) return null;
  return (
    <Notice icon={<Info className="mt-0.5 h-4 w-4 shrink-0 text-ads-accent-text" aria-hidden="true" />}>
      <span className="font-semibold text-ads-text">Ad delivery has not launched yet.</span>{' '}
      You can build, fund and submit campaigns and get them reviewed, but no ads are shown to HIMMIH members until delivery launches.
      Results below stay at zero until then.
    </Notice>
  );
}

export function Overview() {
  useCrumb(null);
  const { account, summary, summaryError, refreshSummary, can, bootstrap } = useAds();
  const [range, setRange] = useState<Range>('30');
  const [metric, setMetric] = useState<ChartMetric>('spend_cents');
  const canReports = can('reports.read');
  const series = useRpc<SeriesPoint[]>('ads_account_timeseries', account && canReports ? { p_account_id: account.id, p_days: Number(range) } : null);
  const recent = useRpc<{ items: CampaignListItem[] }>('ads_list_campaigns', account ? { p_account_id: account.id, p_limit: 6 } : null);

  const totals = useMemo(() => (series.data ?? []).reduce((t, p) => ({
    spend: t.spend + p.spend_cents, impressions: t.impressions + p.impressions, clicks: t.clicks + p.clicks, conversions: t.conversions + p.conversions,
  }), { spend: 0, impressions: 0, clicks: 0, conversions: 0 }), [series.data]);

  if (!account) return null;
  if (summaryError) return <ErrorNote message={summaryError} onRetry={refreshSummary} />;
  if (!summary) return <Spinner />;
  const currency = summary.account.currency;
  const counts = summary.campaign_counts;
  const active = (counts.ACTIVE ?? 0) + (counts.LIMITED ?? 0);
  const hasDelivery = totals.impressions > 0;

  const attention = [
    counts.PENDING_PAYMENT && { text: `${counts.PENDING_PAYMENT} campaign(s) waiting for funds`, to: '/billing', cta: 'Add funds' },
    counts.REJECTED && { text: `${counts.REJECTED} campaign(s) not approved`, to: '/campaigns?status=REJECTED', cta: 'Review notes' },
    counts.DRAFT && { text: `${counts.DRAFT} draft campaign(s)`, to: '/campaigns?status=DRAFT', cta: 'Continue' },
    summary.account.high_risk && !['BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED'].includes(summary.account.verification_level) && !summary.pending_verification
      && { text: 'Business verification required before ads can go live', to: '/verification', cta: 'Verify' },
  ].filter(Boolean) as Array<{ text: string; to: string; cta: string }>;

  return (
    <>
      <PageHeader
        title="Overview"
        description={<>{summary.account.name} · {canReports ? rangeLabel(Number(range)) : 'Account summary'}</>}
        actions={(
          <>
            {canReports && <Segmented<Range> label="Date range" options={RANGES} value={range} onChange={setRange} />}
            {can('campaigns.write') && <Link to="/campaigns/new" className="ads-btn-primary"><Plus className="h-4 w-4" aria-hidden="true" />Create campaign</Link>}
          </>
        )}
      />
      {!!bootstrap?.invitations.length && <div className="mb-4"><Invitations /></div>}
      <div className="mb-4"><DeliveryNotice /></div>

      <section aria-label="Key results" className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {canReports && (
          <>
            <MetricCard label="Amount spent" value={formatMoney(totals.spend, currency)} />
            <MetricCard label="Impressions" value={formatNumber(totals.impressions)} />
            <MetricCard label="Clicks" value={formatNumber(totals.clicks)} />
            <MetricCard label="CTR" value={formatPercent(totals.clicks, totals.impressions)} />
            <MetricCard label="Average CPC" value={costPer(totals.spend, totals.clicks, 1, currency)} />
          </>
        )}
        <MetricCard label="Active campaigns" value={active} hint={`${counts.PENDING_REVIEW ?? 0} in review`} />
      </section>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        {canReports && (
          <Card className="xl:col-span-2" title="Performance" actions={<Segmented<ChartMetric> label="Chart metric" options={CHART_METRICS} value={metric} onChange={setMetric} />}>
            <ErrorNote message={series.error} onRetry={series.reload} />
            {series.loading && !series.data ? <Spinner /> : !hasDelivery ? (
              <EmptyState title="No delivery data yet" body="Daily results appear here once approved campaigns deliver. Dashboards read pre-aggregated daily totals, never raw events." />
            ) : (
              <Suspense fallback={<Spinner label="Loading chart" />}>
                <OverviewChart series={series.data ?? []} metric={metric} currency={currency} />
              </Suspense>
            )}
          </Card>
        )}
        <div className={`flex min-w-0 flex-col gap-4 ${canReports ? '' : 'xl:col-span-3'}`}>
          {summary.ledger && (
            <Card title="Balance" actions={can('billing.read') ? <Link to="/billing" className="text-sm font-semibold text-ads-accent-text hover:underline">Billing</Link> : undefined}>
              <dl className="divide-y divide-ads-border text-sm">
                {([
                  ['Available', summary.ledger.available_cents],
                  ['Reserved for campaigns', summary.ledger.reserved_cents],
                  ['Spent this month', summary.ledger.spent_this_month_cents],
                ] as const).map(([label, cents]) => (
                  <div key={label} className="flex items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0">
                    <dt className="text-ads-muted">{label}</dt>
                    <dd className="font-bold tabular-nums text-ads-text">{formatMoney(cents, currency)}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}
          <Card title="Needs attention" className="flex-1">
            {attention.length === 0 ? <p className="text-sm text-ads-muted">Nothing needs your attention.</p> : (
              <ul className="divide-y divide-ads-border">
                {attention.map((item) => (
                  <li key={item.text} className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0">
                    <span className="text-sm text-ads-text-2">{item.text}</span>
                    <Link to={item.to} className="inline-flex shrink-0 items-center gap-1 text-sm font-semibold text-ads-accent-text hover:underline">
                      {item.cta}<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <Card className="mt-4" title="Recent campaigns" flush actions={<Link to="/campaigns" className="text-sm font-semibold text-ads-accent-text hover:underline">View all</Link>}>
        {recent.loading && !recent.data ? <Spinner /> : !recent.data?.items.length ? (
          <EmptyState title="No campaigns yet" body="Create a campaign: choose an objective, an audience context, placements and a prepaid budget."
            action={can('campaigns.write') ? <Link to="/campaigns/new" className="ads-btn-primary">Create campaign</Link> : undefined} />
        ) : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">Recently updated campaigns</caption>
              <thead><tr><th>Status</th><th>Campaign</th><th className="num">Spent</th><th className="num">Impressions</th><th className="num">Clicks</th><th>Schedule</th></tr></thead>
              <tbody>
                {recent.data.items.map((c) => (
                  <tr key={c.id}>
                    <td><StatusBadge status={c.status} startAt={c.start_at} /></td>
                    <td className="max-w-[22rem]"><Link to={`/campaigns/${c.id}`} className="block truncate font-semibold text-ads-text hover:underline">{c.name}</Link></td>
                    <td className="num">{formatMoney(c.spent_cents ?? 0, c.currency)}</td>
                    <td className="num">{formatCompact(c.impressions)}</td>
                    <td className="num">{formatCompact(c.clicks)}</td>
                    <td className="whitespace-nowrap text-xs">{formatDate(c.start_at)} – {formatDate(c.end_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}
