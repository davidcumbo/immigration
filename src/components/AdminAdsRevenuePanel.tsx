import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Megaphone } from 'lucide-react';
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { DashCard, DashFigure, DashTabs } from '../dashboard/DashKit';
import '../dashboard/finance.css';
import { useLanguage } from '../lib/LanguageContext';
import * as fin from '../lib/financeClient';
import type { AdsRevenueSummary, AdsRevenueTimeseriesPoint, FinanceRangeKey } from '../lib/financeClient';

const CHART_AXIS = { stroke: 'var(--dash-muted)', fontSize: 12, tickLine: false, axisLine: false } as const;
const CHART_TOOLTIP = {
  contentStyle: { backgroundColor: 'var(--dash-card)', border: '1px solid var(--dash-border)', borderRadius: '12px', color: 'var(--dash-text)' },
  labelStyle: { color: 'var(--dash-muted)' },
  itemStyle: { fontSize: '12px', fontWeight: 'bold' },
  formatter: (value: unknown) => fin.formatUsd(Number(value)),
} as const;

function Figures({ items }: { items: ReadonlyArray<{ label: string; value: React.ReactNode }> }) {
  return (
    <dl className="fin-figs">
      {items.map((item) => (
        <div key={item.label}>
          <dt>{item.label}</dt>
          <dd>{item.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/**
 * Prepaid ads delivery revenue (ad_ledger SPEND) for Financeiro and HIMMIH Business › Finanças.
 * Loads through the Worker so the browser direct-DB ceiling does not rise.
 */
export function AdminAdsRevenuePanel({
  range: controlledRange,
  showRangeTabs = true,
  startIndex = 0,
}: {
  range?: FinanceRangeKey;
  showRangeTabs?: boolean;
  /** DashCard animation index offset when nested in a larger grid. */
  startIndex?: number;
}) {
  const { t } = useLanguage();
  const [localRange, setLocalRange] = useState<FinanceRangeKey>('month');
  const range = controlledRange ?? localRange;
  const [adsSummary, setAdsSummary] = useState<AdsRevenueSummary | null>(null);
  const [adsTimeseries, setAdsTimeseries] = useState<AdsRevenueTimeseriesPoint[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { from, to } = fin.financeRangeToDates(range);
      const seriesFrom = from ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const seriesTo = to ?? new Date();
      const ads = await fin.getAdsRevenueDashboard(from, to, seriesFrom, seriesTo, 'day');
      setAdsSummary(ads.summary);
      setAdsTimeseries(ads.timeseries);
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => { void load(); }, [load]);

  const adsChartData = useMemo(() => adsTimeseries.map((p) => ({
    date: new Date(p.bucket).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' }),
    spend: p.spend_usd,
  })), [adsTimeseries]);

  const ranges = [
    ['today', t('finRangeToday') || 'Hoje'],
    ['week', t('finRangeWeek') || 'Esta semana'],
    ['month', t('finRangeMonth') || 'Este mês'],
    ['all', t('finRangeAll') || 'Tudo'],
  ] as [FinanceRangeKey, string][];
  const rangeLabel = ranges.find(([key]) => key === range)?.[1];

  const adsStats = [
    { key: 'daily', label: t('finAdsRevenueDaily') || 'Hoje', value: adsSummary?.daily_usd ?? 0 },
    { key: 'weekly', label: t('finAdsRevenueWeekly') || 'Esta semana', value: adsSummary?.weekly_usd ?? 0 },
    { key: 'monthly', label: t('finAdsRevenueMonthly') || 'Este mês', value: adsSummary?.monthly_usd ?? 0 },
    { key: 'total', label: t('finAdsRevenueTotal') || 'Total (sempre)', value: adsSummary?.total_usd ?? 0 },
  ];

  return (
    <>
      {showRangeTabs && controlledRange === undefined && (
        <div className="dash-span-12">
          <DashTabs label={t('finAdsRevenueTitle') || 'Receita publicitária'} role="tablist">
            {ranges.map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                className="dash-tab"
                aria-selected={range === key}
                onClick={() => setLocalRange(key)}
              >
                {label}
              </button>
            ))}
          </DashTabs>
        </div>
      )}

      <div className="dash-span-12 fin-section-head">
        <h3 className="fin-section-title">
          <span className="inline-flex items-center gap-2">
            <Megaphone size={16} aria-hidden="true" />
            {t('finAdsRevenueTitle') || 'Receita publicitária (pré-pago)'}
          </span>
        </h3>
        <p className="dash-card-desc">
          {t('finAdsRevenueHint')
            || 'Entregas faturadas no livro do HIMMIH Ads (movimentos SPEND). Os totais diário, semanal e mensal são janelas fixas; o gráfico segue o período em cima.'}
        </p>
      </div>

      {loading ? (
        [3, 3, 3, 3].map((span, index) => (
          <div
            key={index}
            className={`dash-span-${span} dash-card dash-card--placeholder`}
            style={{ minHeight: 96 }}
            aria-hidden="true"
          />
        ))
      ) : (
        <>
          {adsStats.map((stat, index) => (
            <DashCard
              key={stat.key}
              span={3}
              pair
              index={startIndex + index}
              tone={stat.key === 'total' ? 'accent' : 'default'}
              className="fin-stat"
              title={stat.label}
              action={<Megaphone size={16} className="dash-muted-text" aria-hidden="true" />}
            >
              <DashFigure value={stat.value} format={fin.formatUsd} small />
            </DashCard>
          ))}

          <DashCard
            span={8}
            index={startIndex + 4}
            title={t('finAdsRevenueOverTime') || 'Entrega publicitária ao longo do tempo'}
            description={range === 'all' ? (t('finLast30Days') || 'Últimos 30 dias') : rangeLabel}
          >
            {adsChartData.length === 0 ? (
              <p className="dash-empty">{t('finNoData') || 'Sem dados'}</p>
            ) : (
              <div className="fin-chart">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <AreaChart data={adsChartData}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--dash-border)" />
                    <XAxis dataKey="date" {...CHART_AXIS} />
                    <YAxis {...CHART_AXIS} />
                    <Tooltip {...CHART_TOOLTIP} cursor={{ stroke: 'var(--dash-border)' }} />
                    <Area
                      isAnimationActive={false}
                      type="monotone"
                      dataKey="spend"
                      stroke="var(--dash-accent)"
                      fill="var(--dash-accent)"
                      fillOpacity={0.14}
                      strokeWidth={2}
                      name={t('finAdsRevenueDelivered') || 'Entregue'}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </DashCard>

          <DashCard span={4} index={startIndex + 5} title={t('finAdsRevenueSummary') || 'Resumo do período'}>
            <div className="fin-ads-summary-figs">
              <Figures items={[
                { label: t('finAdsRevenueInRange') || 'No período', value: fin.formatUsd(adsSummary?.spend_usd ?? 0) },
                { label: t('finAdsSpendEvents') || 'Movimentos SPEND', value: adsSummary?.spend_count ?? 0 },
                { label: t('finAdsAccounts') || 'Contas', value: adsSummary?.account_count ?? 0 },
                { label: t('finAdsCampaigns') || 'Campanhas', value: adsSummary?.campaign_count ?? 0 },
              ]} />
            </div>
          </DashCard>
        </>
      )}
    </>
  );
}
