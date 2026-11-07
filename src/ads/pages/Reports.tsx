import { lazy, Suspense, useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { useCrumb } from '../AdsManagerShell';
import { costPer, csvCell, formatMoney, formatNumber, formatPercent, OBJECTIVES, placementLabel } from '../format';
import { Card, EmptyState, ErrorNote, Field, MetricCard, PageHeader, Segmented, Spinner, StatusBadge } from '../ui';
import { CHART_METRICS, type ChartMetric } from '../chartMetrics';
import { DeliveryNotice, rangeOptions } from './Overview';
import { useAdsT } from '../i18n';
import type { CampaignListItem, ReportData } from '../types';

const OverviewChart = lazy(() => import('./OverviewChart'));

const isoDay = (date: Date) => date.toISOString().slice(0, 10);
const daysAgo = (n: number) => isoDay(new Date(Date.now() - n * 86_400_000));

export function Reports() {
  useCrumb(null);
  const { account, bootstrap, can } = useAds();
  const { t } = useAdsT();
  const [from, setFrom] = useState(daysAgo(29));
  const [to, setTo] = useState(isoDay(new Date()));
  const [campaign, setCampaign] = useState('');
  const [placement, setPlacement] = useState('');
  const [metric, setMetric] = useState<ChartMetric>('spend_cents');
  const canReports = can('reports.read');
  const campaigns = useRpc<{ items: CampaignListItem[] }>('ads_list_campaigns', account && canReports ? { p_account_id: account.id, p_limit: 100 } : null);
  const validRange = from <= to;
  const report = useRpc<ReportData>('ads_report', account && canReports && validRange ? {
    p_account_id: account.id, p_from: from, p_to: to, p_campaign_id: campaign || null, p_placement: placement || null,
  } : null);
  const currency = account?.currency ?? 'USD';
  const presetDays = useMemo(() => {
    if (to !== isoDay(new Date())) return 'custom';
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000) + 1;
    return [7, 30, 90].includes(days) ? String(days) : 'custom';
  }, [from, to]);

  if (!account) return null;
  if (!canReports) {
    return (<><PageHeader title={t('nav.reports')} /><Card><p className="text-sm text-ads-text-2">{t('reports.noAccess')}</p></Card></>);
  }
  const totals = report.data?.totals;
  const rows = report.data?.rows ?? [];
  const hasDelivery = Boolean(totals && totals.impressions > 0);

  function exportCsv() {
    // Headers follow the reader's language; the numbers stay machine-readable (dot decimals).
    const header = [
      t('col.campaign'), t('col.status'), t('col.objective'), t('metric.impressions'), t('reports.viewableImpressions'), t('metric.clicks'),
      `${t('metric.ctr')} %`, `${t('metric.cpc')} (EUR)`, `${t('metric.cpm')} (EUR)`, t('reports.conversions'), `${t('metric.spend')} (EUR)`,
    ];
    const lines = [header.map(csvCell).join(',')];
    for (const r of rows) {
      lines.push([
        r.name, r.status, r.objective ?? '', r.impressions, r.viewable_impressions, r.clicks,
        r.impressions ? (r.clicks / r.impressions * 100).toFixed(2) : '',
        r.clicks ? (r.spend_cents / r.clicks / 100).toFixed(2) : '',
        r.impressions ? (r.spend_cents * 1000 / r.impressions / 100).toFixed(2) : '',
        r.conversions, (r.spend_cents / 100).toFixed(2),
      ].map(csvCell).join(','));
    }
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `himmih-ads-${from}-to-${to}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <PageHeader title={t('nav.reports')} description={t('reports.description')}
        actions={rows.length ? <button type="button" className="ads-btn" onClick={exportCsv}><Download className="h-4 w-4" aria-hidden="true" />{t('reports.exportCsv')}</button> : undefined} />
      <div className="mb-4"><DeliveryNotice /></div>

      <Card className="mb-4">
        <div className="flex flex-wrap items-end gap-3">
          <div data-guide="ads-report-range">
            <p className="ads-label">{t('common.dateRange')}</p>
            <Segmented<'7' | '30' | '90' | 'custom'> label={t('reports.rangePreset')} value={presetDays as '7' | '30' | '90' | 'custom'} onChange={(v) => { if (v !== 'custom') { setFrom(daysAgo(Number(v) - 1)); setTo(isoDay(new Date())); } }}
              options={[...rangeOptions(['7', '30', '90'] as const), { value: 'custom', label: t('reports.custom') }]} />
          </div>
          <Field label={t('reports.from')} htmlFor="r-from"><input id="r-from" type="date" className="ads-input w-40" value={from} max={to} onChange={(e) => setFrom(e.target.value)} /></Field>
          <Field label={t('reports.to')} htmlFor="r-to"><input id="r-to" type="date" className="ads-input w-40" value={to} min={from} max={isoDay(new Date())} onChange={(e) => setTo(e.target.value)} /></Field>
          <Field label={t('col.campaign')} htmlFor="r-campaign">
            <select id="r-campaign" className="ads-select w-56" value={campaign} onChange={(e) => setCampaign(e.target.value)}>
              <option value="">{t('reports.allCampaigns')}</option>
              {(campaigns.data?.items ?? []).filter((c) => c.status !== 'DRAFT').map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
          <Field label={t('landing.preview.placement')} htmlFor="r-placement">
            <select id="r-placement" className="ads-select w-44" value={placement} onChange={(e) => setPlacement(e.target.value)}>
              <option value="">{t('reports.allPlacements')}</option>
              {(bootstrap?.config.placements ?? []).map((p) => <option key={p.code} value={p.code}>{placementLabel(p.code, p.label)}</option>)}
            </select>
          </Field>
        </div>
        {!validRange && <p className="ads-hint">{t('reports.badRange')}</p>}
      </Card>

      <ErrorNote message={report.error} onRetry={report.reload} />
      {report.loading && !report.data ? <Spinner /> : report.data && (
        <>
          <section aria-label={t('reports.totals')} className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
            <MetricCard label={t('metric.spend')} value={formatMoney(totals!.spend_cents, currency)} />
            <MetricCard label={t('metric.impressions')} value={formatNumber(totals!.impressions)} />
            <MetricCard label={t('metric.clicks')} value={formatNumber(totals!.clicks)} />
            <MetricCard label={t('metric.ctr')} value={formatPercent(totals!.clicks, totals!.impressions)} />
            <MetricCard label={t('metric.cpc')} value={costPer(totals!.spend_cents, totals!.clicks, 1, currency)} />
            <MetricCard label={t('metric.cpm')} value={costPer(totals!.spend_cents, totals!.impressions, 1000, currency)} />
          </section>

          <Card className="mt-4" title={t('reports.trend')} actions={<Segmented<ChartMetric> label={t('overview.chartMetric')} options={CHART_METRICS} value={metric} onChange={setMetric} />}>
            {!hasDelivery ? <EmptyState title={t('reports.noDeliveryTitle')} body={t('reports.noDeliveryBody')} /> : (
              <Suspense fallback={<Spinner label={t('overview.loadingChart')} />}><OverviewChart series={report.data.series} metric={metric} currency={currency} /></Suspense>
            )}
          </Card>

          <Card className="mt-4" title={t('reports.byCampaign')} flush>
            {!rows.length ? <EmptyState title={t('reports.nothingTitle')} body={t('reports.nothingBody')} /> : (
              <div className="overflow-x-auto">
                <table className="ads-table">
                  <caption className="sr-only">{t('reports.tableCaption')}</caption>
                  <thead>
                    <tr><th>{t('col.campaign')}</th><th>{t('col.status')}</th><th className="num">{t('metric.spend')}</th><th className="num">{t('metric.impressions')}</th><th className="num">{t('metric.clicks')}</th>
                      <th className="num">{t('metric.ctr')}</th><th className="num">{t('metric.cpc')}</th><th className="num">{t('metric.cpm')}</th><th className="num">{t('reports.conversions')}</th></tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.id}>
                        <td><span className="block max-w-[18rem] truncate font-semibold text-ads-text">{r.name}</span><span className="block text-xs text-ads-muted">{OBJECTIVES.find((o) => o.code === r.objective)?.label ?? ''}</span></td>
                        <td><StatusBadge status={r.status} /></td>
                        <td className="num">{formatMoney(r.spend_cents, currency)}</td>
                        <td className="num">{formatNumber(r.impressions)}</td>
                        <td className="num">{formatNumber(r.clicks)}</td>
                        <td className="num">{formatPercent(r.clicks, r.impressions)}</td>
                        <td className="num">{costPer(r.spend_cents, r.clicks, 1, currency)}</td>
                        <td className="num">{costPer(r.spend_cents, r.impressions, 1000, currency)}</td>
                        <td className="num">{formatNumber(r.conversions)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </>
  );
}
