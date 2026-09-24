import { useMemo, useState } from 'react';
import { Download } from 'lucide-react';
import { useAds, useRpc } from '../AdsContext';
import { costPer, csvCell, formatCompact, formatMoney, formatPercent, OBJECTIVES } from '../format';
import { Card, EmptyState, ErrorNote, PageHeader, Spinner, StatusBadge, Tabs } from '../ui';

interface ReportRow {
  id: string; name: string; status: string; objective: string | null;
  impressions: number; viewable_impressions: number; clicks: number; conversions: number; spend_cents: number;
}

const RANGES = [{ value: '7', label: 'Last 7 days' }, { value: '30', label: 'Last 30 days' }, { value: '90', label: 'Last 90 days' }] as const;
type Range = typeof RANGES[number]['value'];

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function Reports() {
  const { account } = useAds();
  const [range, setRange] = useState<Range>('30');
  const dates = useMemo(() => {
    const to = new Date();
    const from = new Date(Date.now() - (Number(range) - 1) * 86_400_000);
    return { from: isoDay(from), to: isoDay(to) };
  }, [range]);
  const report = useRpc<ReportRow[]>('ads_campaign_report', account ? { p_account_id: account.id, p_from: dates.from, p_to: dates.to } : null);
  if (!account) return null;
  const rows = report.data ?? [];
  const totals = rows.reduce((t, r) => ({
    impressions: t.impressions + r.impressions, clicks: t.clicks + r.clicks, conversions: t.conversions + r.conversions, spend_cents: t.spend_cents + r.spend_cents,
  }), { impressions: 0, clicks: 0, conversions: 0, spend_cents: 0 });

  function exportCsv() {
    const header = ['Campaign', 'Status', 'Objective', 'Impressions', 'Viewable impressions', 'Clicks', 'CTR', 'Conversions', 'Spend (EUR)'];
    const lines = [header.map(csvCell).join(',')];
    for (const r of rows) {
      lines.push([
        r.name, r.status, r.objective ?? '', r.impressions, r.viewable_impressions, r.clicks,
        r.impressions ? (r.clicks / r.impressions * 100).toFixed(2) : '', r.conversions, (r.spend_cents / 100).toFixed(2),
      ].map(csvCell).join(','));
    }
    const blob = new Blob([lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `himmih-ads-${dates.from}-to-${dates.to}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return (
    <>
      <PageHeader title="Reports" description="Aggregated daily results. Only billable, de-duplicated events count towards spend."
        actions={rows.length ? <button type="button" className="ads-btn" onClick={exportCsv}><Download className="h-4 w-4" aria-hidden="true" />Export CSV</button> : undefined} />
      <Tabs<Range> tabs={RANGES.map((r) => ({ value: r.value, label: r.label }))} value={range} onChange={setRange} />
      <ErrorNote message={report.error} onRetry={report.reload} />
      {report.loading && !report.data ? <Spinner /> : !rows.length ? (
        <Card><EmptyState title="Nothing to report yet" body="Submitted campaigns appear here. Numbers fill in once delivery starts." /></Card>
      ) : (
        <div className="ads-card overflow-x-auto">
          <table className="ads-table">
            <thead>
              <tr><th>Campaign</th><th>Status</th><th className="num">Impressions</th><th className="num">Clicks</th><th className="num">CTR</th>
                <th className="num">CPC</th><th className="num">CPM</th><th className="num">Conversions</th><th className="num">Spend</th></tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td><span className="font-bold text-white">{r.name}</span><span className="block text-xs text-[#818384]">{OBJECTIVES.find((o) => o.code === r.objective)?.label ?? ''}</span></td>
                  <td><StatusBadge status={r.status} /></td>
                  <td className="num">{formatCompact(r.impressions)}</td>
                  <td className="num">{formatCompact(r.clicks)}</td>
                  <td className="num">{formatPercent(r.clicks, r.impressions)}</td>
                  <td className="num">{costPer(r.spend_cents, r.clicks, 1, account.currency)}</td>
                  <td className="num">{costPer(r.spend_cents, r.impressions, 1000, account.currency)}</td>
                  <td className="num">{formatCompact(r.conversions)}</td>
                  <td className="num">{formatMoney(r.spend_cents, account.currency)}</td>
                </tr>
              ))}
              <tr>
                <td className="font-bold text-white">Total</td><td />
                <td className="num font-bold text-white">{formatCompact(totals.impressions)}</td>
                <td className="num font-bold text-white">{formatCompact(totals.clicks)}</td>
                <td className="num font-bold text-white">{formatPercent(totals.clicks, totals.impressions)}</td>
                <td className="num font-bold text-white">{costPer(totals.spend_cents, totals.clicks, 1, account.currency)}</td>
                <td className="num font-bold text-white">{costPer(totals.spend_cents, totals.impressions, 1000, account.currency)}</td>
                <td className="num font-bold text-white">{formatCompact(totals.conversions)}</td>
                <td className="num font-bold text-white">{formatMoney(totals.spend_cents, account.currency)}</td>
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
