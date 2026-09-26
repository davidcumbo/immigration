import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCompact, formatMoney } from '../format';
import type { SeriesPoint } from '../types';
import { CHART_METRICS, type ChartMetric } from '../chartMetrics';

/**
 * Loaded lazily so the charting library is its own chunk, fetched only after the numbers are on
 * screen. One series, one accent colour, no gradient (brand rules); colours come from the Ads
 * theme tokens so it works in light and dark.
 */
export default function OverviewChart({ series, metric, currency }: { series: SeriesPoint[]; metric: ChartMetric; currency: string }) {
  const data = series.map((p) => ({
    day: p.day,
    value: metric === 'ctr' ? (p.impressions ? (p.clicks / p.impressions) * 100 : 0)
      : metric === 'cpc' ? (p.clicks ? p.spend_cents / p.clicks : 0)
        : p[metric],
  }));
  const format = (value: number) => (
    metric === 'spend_cents' || metric === 'cpc' ? formatMoney(Math.round(value), currency)
      : metric === 'ctr' ? `${value.toFixed(2)}%`
        : formatCompact(value)
  );
  const label = CHART_METRICS.find((m) => m.value === metric)?.label ?? '';
  return (
    <div className="h-64 w-full" role="img" aria-label={`${label} per day`}>
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="var(--ads-border)" vertical={false} />
          <XAxis dataKey="day" tick={{ fill: 'var(--ads-muted)', fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={28}
            tickFormatter={(d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} />
          <YAxis tick={{ fill: 'var(--ads-muted)', fontSize: 11 }} tickLine={false} axisLine={false} width={60} tickFormatter={format} />
          <Tooltip
            contentStyle={{ background: 'var(--ads-surface)', border: '1px solid var(--ads-border)', borderRadius: 8, color: 'var(--ads-text)', fontSize: 12 }}
            labelStyle={{ color: 'var(--ads-text-2)' }}
            labelFormatter={(d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { dateStyle: 'medium' })}
            formatter={(value: number) => [format(value), label]}
          />
          <Area type="monotone" dataKey="value" stroke="var(--ads-accent)" strokeWidth={2} fill="var(--ads-accent)" fillOpacity={0.1} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
