import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { formatCompact, formatMoney } from '../format';

export interface SeriesPoint { day: string; impressions: number; clicks: number; spend_cents: number; conversions: number }

/**
 * Loaded lazily from Overview so the charting library is its own chunk, fetched only after the
 * numbers above it are on screen. Single accent color, no gradients (brand rules).
 */
export default function OverviewChart({ series, metric, currency }: { series: SeriesPoint[]; metric: 'impressions' | 'clicks' | 'spend_cents'; currency: string }) {
  const format = (value: number) => (metric === 'spend_cents' ? formatMoney(value, currency) : formatCompact(value));
  return (
    <div className="h-64 w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={series} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <CartesianGrid stroke="#343536" vertical={false} />
          <XAxis dataKey="day" tick={{ fill: '#818384', fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24}
            tickFormatter={(d: string) => new Date(`${d}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })} />
          <YAxis tick={{ fill: '#818384', fontSize: 11 }} tickLine={false} axisLine={false} width={56} tickFormatter={format} />
          <Tooltip
            contentStyle={{ background: '#272729', border: '1px solid #343536', borderRadius: 8, color: '#ffffff' }}
            labelStyle={{ color: '#d7dadc' }}
            formatter={(value: number) => [format(value), metric === 'spend_cents' ? 'Spend' : metric === 'clicks' ? 'Clicks' : 'Impressions']}
          />
          <Area type="monotone" dataKey={metric} stroke="#1d9bf0" strokeWidth={2} fill="#1d9bf0" fillOpacity={0.12} isAnimationActive={false} />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}
