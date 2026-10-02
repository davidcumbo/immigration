import { t } from './i18n/runtime';

/**
 * Chart metric choices. Kept apart from pages/OverviewChart.tsx so pages can render the metric
 * picker without statically importing the chart — which would pull the charting library into
 * the first Ads chunk and defeat its lazy loading.
 *
 * `label` is a getter, read at render, so the picker follows a language switch.
 */
export type ChartMetric = 'spend_cents' | 'impressions' | 'clicks' | 'ctr' | 'cpc';

const metric = (value: ChartMetric, key: string) => ({ value, get label() { return t(`metric.${key}`); } });

export const CHART_METRICS: ReadonlyArray<{ value: ChartMetric; readonly label: string }> = [
  metric('spend_cents', 'spend'),
  metric('impressions', 'impressions'),
  metric('clicks', 'clicks'),
  metric('ctr', 'ctr'),
  metric('cpc', 'cpc'),
];
