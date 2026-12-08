import { lazy, Suspense, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Info, Plus } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb, useDeliveryLive } from '../AdsManagerShell';
import { costPer, formatCompact, formatDate, formatDayMonth, formatMoney, formatNumber, formatPercent } from '../format';
import { Card, EmptyState, ErrorNote, MetricCard, Notice, PageHeader, Segmented, Spinner, StatusBadge } from '../ui';
import { Invitations } from './GetStarted';
import { CHART_METRICS, type ChartMetric } from '../chartMetrics';
import { tn, useAdsT } from '../i18n';
import type { CampaignListItem, SeriesPoint } from '../types';

const OverviewChart = lazy(() => import('./OverviewChart'));

const RANGE_DAYS = ['7', '30', '90'] as const;
type Range = typeof RANGE_DAYS[number];

export function rangeLabel(days: number): string {
  const to = new Date();
  const from = new Date(Date.now() - (days - 1) * 86_400_000);
  return `${formatDayMonth(from)} – ${formatDayMonth(to)}`;
}

/** "7 days" / "30 dias" — for the range pickers here and in Reports. */
export function rangeOptions<T extends string>(days: readonly T[]): Array<{ value: T; label: string }> {
  return days.map((value) => ({ value, label: tn('common.days', Number(value)) }));
}

export function DeliveryNotice() {
  const live = useDeliveryLive();
  const { t } = useAdsT();
  if (live) return null;
  return (
    <Notice icon={<Info className="mt-0.5 h-4 w-4 shrink-0 text-ads-accent-text" aria-hidden="true" />}>
      <span className="font-semibold text-ads-text">{t('delivery.notLaunchedTitle')}</span>{' '}
      {t('delivery.notLaunchedBody')}
    </Notice>
  );
}

export function Overview() {
  useCrumb(null);
  const { account, summary, summaryError, refreshSummary, can, bootstrap } = useAds();
  const { t, tn } = useAdsT();
  const [range, setRange] = useState<Range>('30');
  const [metric, setMetric] = useState<ChartMetric>('spend_cents');
  const canReports = can('reports.read');
  const series = useRpc<SeriesPoint[]>('ads_account_timeseries', account && canReports ? { p_account_id: account.id, p_days: Number(range) } : null);
  const recent = useRpc<{ items: CampaignListItem[] }>('ads_list_campaigns', account && canReports ? { p_account_id: account.id, p_limit: 6 } : null);

  const totals = useMemo(() => (series.data ?? []).reduce((sum, p) => ({
    spend: sum.spend + p.spend_cents, impressions: sum.impressions + p.impressions, clicks: sum.clicks + p.clicks, conversions: sum.conversions + p.conversions,
  }), { spend: 0, impressions: 0, clicks: 0, conversions: 0 }), [series.data]);

  if (!account) return null;
  if (summaryError) return <ErrorNote message={summaryError} onRetry={refreshSummary} />;
  if (!summary) return <Spinner />;
  const currency = summary.account.currency;
  const counts = summary.campaign_counts;
  const active = (counts.ACTIVE ?? 0) + (counts.LIMITED ?? 0);
  const hasDelivery = totals.impressions > 0;

  const attention = [
    // Only what this member's role opens (nav.ts navVisible): a link into a hidden section would bounce.
    can('billing.read') && counts.PENDING_PAYMENT && { key: 'pay', text: tn('overview.attention.pendingPayment', counts.PENDING_PAYMENT), to: '/billing', cta: t('overview.cta.addFunds') },
    canReports && counts.REJECTED && { key: 'rej', text: tn('overview.attention.rejected', counts.REJECTED), to: '/campaigns?status=REJECTED', cta: t('overview.cta.reviewNotes') },
    canReports && counts.DRAFT && { key: 'draft', text: tn('overview.attention.drafts', counts.DRAFT), to: '/campaigns?status=DRAFT', cta: t('overview.cta.continue') },
    can('account.manage') && summary.account.high_risk && !['BUSINESS_VERIFIED', 'ENTERPRISE_VERIFIED'].includes(summary.account.verification_level) && !summary.pending_verification
      && { key: 'verify', text: t('overview.attention.verify'), to: '/verification', cta: t('overview.cta.verify') },
  ].filter(Boolean) as Array<{ key: string; text: string; to: string; cta: string }>;

  return (
    <>
      <PageHeader
        title={t('nav.overview')}
        description={<>{summary.account.name} · {canReports ? rangeLabel(Number(range)) : t('overview.accountSummary')}</>}
        actions={(
          <>
            {canReports && <Segmented<Range> label={t('common.dateRange')} options={rangeOptions(RANGE_DAYS)} value={range} onChange={setRange} />}
            {can('campaigns.write') && <Link to="/campaigns/new" className="ads-btn-primary" data-guide="ads-create-campaign"><Plus className="h-4 w-4" aria-hidden="true" />{t('campaigns.create')}</Link>}
          </>
        )}
      />
      {!!bootstrap?.invitations.length && <div className="mb-4"><Invitations /></div>}
      <div className="mb-4"><DeliveryNotice /></div>

      <section aria-label={t('overview.keyResults')} className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
        {canReports && (
          <>
            <MetricCard label={t('metric.amountSpent')} value={formatMoney(totals.spend, currency)} />
            <MetricCard label={t('metric.impressions')} value={formatNumber(totals.impressions)} />
            <MetricCard label={t('metric.clicks')} value={formatNumber(totals.clicks)} />
            <MetricCard label={t('metric.ctr')} value={formatPercent(totals.clicks, totals.impressions)} />
            <MetricCard label={t('metric.avgCpc')} value={costPer(totals.spend, totals.clicks, 1, currency)} />
          </>
        )}
        <MetricCard label={t('overview.activeCampaigns')} value={active} hint={tn('overview.inReview', counts.PENDING_REVIEW ?? 0)} />
      </section>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        {canReports && (
          <Card className="xl:col-span-2" title={t('overview.performance')} actions={<Segmented<ChartMetric> label={t('overview.chartMetric')} options={CHART_METRICS} value={metric} onChange={setMetric} />}>
            <ErrorNote message={series.error} onRetry={series.reload} />
            {series.loading && !series.data ? <Spinner /> : !hasDelivery ? (
              <EmptyState title={t('overview.noDeliveryTitle')} body={t('overview.noDeliveryBody')} />
            ) : (
              <Suspense fallback={<Spinner label={t('overview.loadingChart')} />}>
                <OverviewChart series={series.data ?? []} metric={metric} currency={currency} />
              </Suspense>
            )}
          </Card>
        )}
        <div className={`flex min-w-0 flex-col gap-4 ${canReports ? '' : 'xl:col-span-3'}`}>
          {summary.ledger && (
            <Card title={t('balance.title')} actions={can('billing.read') ? <Link to="/billing" className="text-sm font-semibold text-ads-accent-text hover:underline">{t('nav.billing')}</Link> : undefined}>
              <dl className="divide-y divide-ads-border text-sm">
                {([
                  ['available', summary.ledger.available_cents],
                  ['reserved', summary.ledger.reserved_cents],
                  ['spentThisMonth', summary.ledger.spent_this_month_cents],
                ] as const).map(([key, cents]) => (
                  <div key={key} className="flex items-baseline justify-between gap-3 py-2 first:pt-0 last:pb-0">
                    <dt className="text-ads-muted">{t(`balance.${key}`)}</dt>
                    <dd className="font-bold tabular-nums text-ads-text">{formatMoney(cents, currency)}</dd>
                  </div>
                ))}
              </dl>
            </Card>
          )}
          <Card title={t('overview.needsAttention')} className="flex-1">
            {attention.length === 0 ? <p className="text-sm text-ads-muted">{t('overview.nothingNeeded')}</p> : (
              <ul className="divide-y divide-ads-border">
                {attention.map((item) => (
                  <li key={item.key} className="ads-action-row py-2.5 first:pt-0 last:pb-0">
                    <span className="ads-action-row-main text-sm text-ads-text-2">{item.text}</span>
                    <div className="ads-action-row-actions">
                      <Link to={item.to} className="inline-flex items-center gap-1 text-sm font-semibold text-ads-accent-text hover:underline">
                        {item.cta}<ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      {canReports && <Card className="mt-4" title={t('overview.recent')} flush actions={<Link to="/campaigns" className="text-sm font-semibold text-ads-accent-text hover:underline">{t('common.viewAll')}</Link>}>
        {recent.loading && !recent.data ? <Spinner /> : !recent.data?.items.length ? (
          <EmptyState title={t('campaigns.emptyTitle')} body={t('campaigns.emptyBody')}
            action={can('campaigns.write') ? <Link to="/campaigns/new" className="ads-btn-primary">{t('campaigns.create')}</Link> : undefined} />
        ) : (
          <div className="overflow-x-auto">
            <table className="ads-table">
              <caption className="sr-only">{t('overview.recentCaption')}</caption>
              <thead><tr><th>{t('col.status')}</th><th>{t('col.campaign')}</th><th className="num">{t('col.spent')}</th><th className="num">{t('metric.impressions')}</th><th className="num">{t('metric.clicks')}</th><th>{t('col.schedule')}</th></tr></thead>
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
      </Card>}
    </>
  );
}
