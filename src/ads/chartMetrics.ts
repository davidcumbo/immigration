/**
 * Chart metric choices. Kept apart from pages/OverviewChart.tsx so pages can render the metric
 * picker without statically importing the chart — which would pull the charting library into
 * the first Ads chunk and defeat its lazy loading.
 */
export type ChartMetric = 'spend_cents' | 'impressions' | 'clicks' | 'ctr' | 'cpc';

export const CHART_METRICS: Array<{ value: ChartMetric; label: string }> = [
  { value: 'spend_cents', label: 'Spend' },
  { value: 'impressions', label: 'Impressions' },
  { value: 'clicks', label: 'Clicks' },
  { value: 'ctr', label: 'CTR' },
  { value: 'cpc', label: 'CPC' },
];
