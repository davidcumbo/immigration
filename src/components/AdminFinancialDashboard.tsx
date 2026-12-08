import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  DollarSign, TrendingUp, Clock, CheckCircle2, XCircle, Loader2, KeyRound,
  Plus, Landmark, Crown, RefreshCw, ArrowUpCircle, ArrowDownCircle,
  Ban, Wallet, ReceiptText, Pencil, Coins, Megaphone,
} from 'lucide-react';
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { matchesPaymentSearch } from '../lib/paymentReferences';
import { AdminTransferEvidenceLegend, AdminTransferEvidenceRow, useAdminTransferEvidence } from './TransferEvidence';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { SecurityCodeGate } from './console/SecurityCodeGate';
import { CryptoWalletsSection } from './finance/CryptoWalletsSection';
import { DashAvatar, DashCard, DashFigure, DashTabs } from '../dashboard/DashKit';
import '../dashboard/finance.css';
import * as fin from '../lib/financeClient';
import type {
  FinancialCategory, PricingPlan, BankAccount, RevenueSummary,
  CategoryBreakdownRow, RevenueTimeseriesPoint, RevenueByCurrencyRow, RevenueByEmployeeRow,
  PaymentClaim, Currency, FinanceRangeKey, AdsRevenueSummary, AdsRevenueTimeseriesPoint,
} from '../lib/financeClient';

type Section = 'overview' | 'pricing' | 'payments' | 'banks' | 'crypto' | 'employees' | 'settings';

/** The charts are drawn in the dashboard's variables (finance.css, dashboard.css), never in a colour of their own. */
const CHART_AXIS = { stroke: 'var(--dash-muted)', fontSize: 12, tickLine: false, axisLine: false } as const;
const CHART_TOOLTIP = {
  contentStyle: { backgroundColor: 'var(--dash-card)', border: '1px solid var(--dash-border)', borderRadius: '12px', color: 'var(--dash-text)' },
  labelStyle: { color: 'var(--dash-muted)' },
  itemStyle: { fontSize: '12px', fontWeight: 'bold' },
  formatter: (value: unknown) => fin.formatUsd(Number(value)),
} as const;

/** A card's title with its icon. */
const Titled: React.FC<{ icon: React.ElementType; children: React.ReactNode }> = ({ icon: Icon, children }) => (
  <span className="inline-flex items-center gap-2">
    <Icon size={16} aria-hidden="true" />
    {children}
  </span>
);

/** The shapes of what is coming while a section loads (the kit's empty cards, in the section's own grid). */
type Block = { span: 3 | 4 | 6 | 8 | 12; height: number };
const Placeholders: React.FC<{ blocks: ReadonlyArray<Block> }> = ({ blocks }) => (
  <>
    {blocks.map((block, index) => (
      <div
        key={index}
        className={cn('dash-skeleton', `dash-span-${block.span}`, block.span === 3 && 'dash-pair')}
        style={{ height: block.height }}
        aria-hidden="true"
      />
    ))}
  </>
);
const SECTION_PLACEHOLDER: ReadonlyArray<Block> = [{ span: 12, height: 240 }];
const OVERVIEW_PLACEHOLDER: ReadonlyArray<Block> = [
  { span: 3, height: 112 }, { span: 3, height: 112 }, { span: 3, height: 112 }, { span: 3, height: 112 },
  { span: 8, height: 340 }, { span: 4, height: 340 },
  { span: 12, height: 32 },
  { span: 3, height: 112 }, { span: 3, height: 112 }, { span: 3, height: 112 }, { span: 3, height: 112 },
  { span: 8, height: 340 }, { span: 4, height: 220 },
  { span: 6, height: 320 }, { span: 6, height: 320 },
];

/** Labelled figures on the right of a row; every row gives them the same width, so the columns line up. */
const Figures: React.FC<{ items: ReadonlyArray<{ label: string; value: React.ReactNode }> }> = ({ items }) => (
  <dl className="fin-figs">
    {items.map((item) => (
      <div key={item.label}>
        <dt>{item.label}</dt>
        <dd>{item.value}</dd>
      </div>
    ))}
  </dl>
);

/** Debounced name/email search-and-pick control for user-targeted admin actions
 * (e.g. assigning a financial role) — replaces asking the admin to paste a raw
 * user id by hand. */
const UserPicker: React.FC<{
  selected: fin.UserSearchResult | null;
  onSelect: (user: fin.UserSearchResult | null) => void;
  placeholder: string;
}> = ({ selected, onSelect, placeholder }) => {
  const { t } = useLanguage();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<fin.UserSearchResult[]>([]);
  const [open, setOpen] = useState(false);
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    if (!query.trim() || selected) { setResults([]); return; }
    setSearching(true);
    const handle = setTimeout(() => {
      fin.searchUsers(query).then(setResults).finally(() => setSearching(false));
    }, 300);
    return () => clearTimeout(handle);
  }, [query, selected]);

  if (selected) {
    return (
      <div className="fin-picked">
        <span className="dash-row-title">{selected.full_name || selected.email}</span>
        <span className="dash-row-desc">{selected.email}</span>
        <button
          type="button"
          onClick={() => { onSelect(null); setQuery(''); }}
          className="dash-icon-btn ml-auto"
          aria-label={t('cancel') || 'Cancelar'}
        >
          <XCircle size={14} aria-hidden="true" />
        </button>
      </div>
    );
  }

  return (
    <div className="fin-picker">
      <input
        className="dash-input"
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder}
        aria-label={placeholder}
      />
      {open && query.trim() && (
        <div className="fin-picker-menu">
          {searching ? (
            <div className="fin-picker-note"><Loader2 size={14} className="animate-spin" aria-hidden="true" /></div>
          ) : results.length === 0 ? (
            <div className="fin-picker-note">{t('noResultsFound') || 'Nenhum utilizador encontrado.'}</div>
          ) : (
            results.map((u) => (
              <button
                key={u.id}
                type="button"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { onSelect(u); setQuery(''); setOpen(false); }}
                className="fin-picker-item"
              >
                <span className="dash-row-title">{u.full_name || t('anonymous') || 'Anónimo'}</span>
                <span className="dash-row-desc">{u.email}</span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
};

/**
 * HIMMIH financial dashboard — pricing, revenue, bank accounts, payment claims,
 * employee performance and the sensitive-action security settings, all in one
 * admin tab. Every write action here calls a SECURITY DEFINER RPC that
 * re-checks authorization server-side; this component only renders whatever
 * fin_can_view()/fin_can_manage()/fin_is_ceo() the database already told it.
 *
 * One 12-column grid (the dashboard kit's): the section tabs are its first row and each section
 * contributes the cards that follow, so every card lines up with the same gutters.
 */
export const AdminFinancialDashboard: React.FC = () => {
  const { t } = useLanguage();

  const [access, setAccess] = useState<{ canView: boolean; canManage: boolean; isCeo: boolean } | null>(null);
  const [section, setSection] = useState<Section>('overview');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fin.getMyFinancialAccess().then((a) => { setAccess(a); setLoading(false); }).catch(() => setLoading(false));
  }, []);

  if (loading) {
    return (
      <div className="dash-grid fin" aria-busy="true">
        <Placeholders blocks={[{ span: 12, height: 48 }, ...OVERVIEW_PLACEHOLDER]} />
      </div>
    );
  }

  if (!access?.canView) {
    return (
      <div className="dash-grid fin">
        <DashCard span={12} className="fin-denied">
          <Ban size={28} aria-hidden="true" />
          <p className="dash-row-title">{t('finNoAccess') || 'Sem acesso ao módulo financeiro'}</p>
          <p className="dash-card-desc">{t('finNoAccessDesc') || 'Fala com o CEO/Fundador para receberes um perfil financeiro.'}</p>
        </DashCard>
      </div>
    );
  }

  const sections: { id: Section; label: string; icon: React.ElementType }[] = [
    { id: 'overview', label: t('finOverview') || 'Visão Geral', icon: TrendingUp },
    { id: 'pricing', label: t('finPricing') || 'Preços', icon: ReceiptText },
    { id: 'payments', label: t('finPayments') || 'Pagamentos', icon: Wallet },
    { id: 'banks', label: t('finBanks') || 'Contas Bancárias', icon: Landmark },
    { id: 'crypto', label: t('finCrypto') || 'Criptomoedas', icon: Coins },
    { id: 'employees', label: t('finRolesSection') || 'Perfis', icon: Crown },
    { id: 'settings', label: t('finSettings') || 'Definições', icon: KeyRound },
  ];

  return (
    <div className="dash-grid fin">
      <div className="dash-span-12">
        <DashTabs label={t('finTab') || 'Financeiro'} role="tablist">
          {sections.map((s) => (
            <button key={s.id} type="button" role="tab" className="dash-tab" aria-selected={section === s.id} onClick={() => setSection(s.id)}>
              <s.icon size={14} aria-hidden="true" />
              {s.label}
            </button>
          ))}
        </DashTabs>
      </div>

      {section === 'overview' && <OverviewSection />}
      {section === 'pricing' && <PricingSection canManage={access.canManage} />}
      {/* The HIMMIH Business and HIMMIH Ads transfer queue moved to the console's "HIMMIH Business" section. */}
      {section === 'payments' && <PaymentsSection canManage={access.canManage} />}
      {section === 'banks' && <BanksSection canManage={access.canManage} />}
      {section === 'crypto' && <CryptoWalletsSection canManage={access.canManage} />}
      {section === 'employees' && <EmployeesSection isCeo={access.isCeo} />}
      {section === 'settings' && <SettingsSection canManage={access.canManage} isCeo={access.isCeo} />}
    </div>
  );
};

// ── Overview ──────────────────────────────────────────────────────────────────────────────

const OverviewSection: React.FC = () => {
  const { t } = useLanguage();
  const [range, setRange] = useState<FinanceRangeKey>('month');
  const [summary, setSummary] = useState<RevenueSummary | null>(null);
  const [categories, setCategories] = useState<CategoryBreakdownRow[]>([]);
  const [timeseries, setTimeseries] = useState<RevenueTimeseriesPoint[]>([]);
  const [byCurrency, setByCurrency] = useState<RevenueByCurrencyRow[]>([]);
  const [byEmployee, setByEmployee] = useState<RevenueByEmployeeRow[]>([]);
  const [adsSummary, setAdsSummary] = useState<AdsRevenueSummary | null>(null);
  const [adsTimeseries, setAdsTimeseries] = useState<AdsRevenueTimeseriesPoint[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { from, to } = fin.financeRangeToDates(range);
      const seriesFrom = from ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const seriesTo = to ?? new Date();
      const [s, c, ts, cur, emp, ads, adsTs] = await Promise.all([
        fin.getRevenueSummary(from, to),
        fin.getCategoryBreakdown(from, to),
        fin.getRevenueTimeseries(seriesFrom, seriesTo, 'day'),
        fin.getRevenueByCurrency(from, to),
        fin.getRevenueByEmployee(from, to, 10),
        fin.getAdsRevenueSummary(from, to),
        fin.getAdsRevenueTimeseries(seriesFrom, seriesTo, 'day'),
      ]);
      setSummary(s); setCategories(c); setTimeseries(ts); setByCurrency(cur); setByEmployee(emp);
      setAdsSummary(ads); setAdsTimeseries(adsTs);
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => { load(); }, [load]);

  const chartData = useMemo(() => timeseries.map((p) => ({
    date: new Date(p.bucket).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' }),
    gross: p.gross_usd, confirmed: p.confirmed_usd,
  })), [timeseries]);

  const adsChartData = useMemo(() => adsTimeseries.map((p) => ({
    date: new Date(p.bucket).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' }),
    spend: p.spend_usd,
  })), [adsTimeseries]);

  const ranges = [['today', t('finRangeToday') || 'Hoje'], ['week', t('finRangeWeek') || 'Esta semana'], ['month', t('finRangeMonth') || 'Este mês'], ['all', t('finRangeAll') || 'Tudo']] as [FinanceRangeKey, string][];
  const rangeLabel = ranges.find(([key]) => key === range)?.[1];

  // The first card (the gross revenue) is the video's orange one: the main figure.
  const stats = [
    { key: 'gross', icon: DollarSign, label: t('finGrossRevenue') || 'Receita Bruta', value: summary?.gross_usd ?? 0 },
    { key: 'confirmed', icon: CheckCircle2, label: t('finConfirmed') || 'Confirmado', value: summary?.confirmed_usd ?? 0 },
    { key: 'pending', icon: Clock, label: t('finPending') || 'Pendente', value: summary?.pending_usd ?? 0 },
    { key: 'reversed', icon: XCircle, label: t('finReversed') || 'Revertido', value: summary?.reversed_usd ?? 0 },
  ];

  const adsStats = [
    { key: 'daily', label: t('finAdsRevenueDaily') || 'Hoje', value: adsSummary?.daily_usd ?? 0 },
    { key: 'weekly', label: t('finAdsRevenueWeekly') || 'Esta semana', value: adsSummary?.weekly_usd ?? 0 },
    { key: 'monthly', label: t('finAdsRevenueMonthly') || 'Este mês', value: adsSummary?.monthly_usd ?? 0 },
    { key: 'total', label: t('finAdsRevenueTotal') || 'Total (sempre)', value: adsSummary?.total_usd ?? 0 },
  ];

  return (
    <>
      <div className="dash-span-12">
        <DashTabs label={t('finOverview') || 'Visão Geral'} role="tablist">
          {ranges.map(([key, label]) => (
            <button key={key} type="button" role="tab" className="dash-tab" aria-selected={range === key} onClick={() => setRange(key)}>
              {label}
            </button>
          ))}
        </DashTabs>
      </div>

      {loading ? (
        <Placeholders blocks={OVERVIEW_PLACEHOLDER} />
      ) : (
        <>
          {stats.map((stat, index) => (
            <DashCard
              key={stat.key}
              span={3}
              pair
              index={index}
              tone={index === 0 ? 'accent' : 'default'}
              className="fin-stat"
              title={stat.label}
              action={<stat.icon size={16} className="dash-muted-text" aria-hidden="true" />}
            >
              <DashFigure value={stat.value} format={fin.formatUsd} small />
            </DashCard>
          ))}

          <DashCard
            span={8}
            index={4}
            title={t('finRevenueOverTime') || 'Receita ao longo do tempo'}
            description={range === 'all' ? (t('finLast30Days') || 'Últimos 30 dias') : ranges.find(([key]) => key === range)?.[1]}
          >
            {chartData.length === 0 ? (
              <p className="dash-empty">{t('finNoData') || 'Sem dados'}</p>
            ) : (
              <div className="fin-chart">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <AreaChart data={chartData}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--dash-border)" />
                    <XAxis dataKey="date" {...CHART_AXIS} />
                    <YAxis {...CHART_AXIS} />
                    <Tooltip {...CHART_TOOLTIP} cursor={{ stroke: 'var(--dash-border)' }} />
                    <Area isAnimationActive={false} type="monotone" dataKey="gross" stroke="var(--dash-accent)" fill="var(--dash-accent)" fillOpacity={0.14} strokeWidth={2} name={t('finGrossRevenue') || 'Receita Bruta'} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </DashCard>

          <DashCard span={4} index={5} title={t('finByCurrency') || 'Por moeda'}>
            {byCurrency.length === 0 ? (
              <p className="dash-empty">{t('finNoData') || 'Sem dados'}</p>
            ) : (
              <ul className="dash-rows">
                {byCurrency.map((c) => (
                  <li key={c.currency} className="dash-row fin-row">
                    <div className="dash-row-main">
                      <span className="dash-row-title">{c.currency}</span>
                    </div>
                    <Figures items={[
                      { label: t('finOriginalAmount') || 'Valor Original', value: fin.formatMoney(c.gross_original, c.currency) },
                      { label: t('finUsdEquivalent') || 'Equiv. USD', value: fin.formatUsd(c.gross_usd) },
                    ]} />
                  </li>
                ))}
              </ul>
            )}
          </DashCard>

          <div className="dash-span-12 fin-section-head">
            <h3 className="fin-section-title">
              <Titled icon={Megaphone}>{t('finAdsRevenueTitle') || 'Receita publicitária (pré-pago)'}</Titled>
            </h3>
            <p className="dash-card-desc">{t('finAdsRevenueHint') || 'Entregas faturadas no livro do HIMMIH Ads (movimentos SPEND). Os totais diário, semanal e mensal são janelas fixas; o gráfico segue o período em cima.'}</p>
          </div>

          {adsStats.map((stat, index) => (
            <DashCard
              key={stat.key}
              span={3}
              pair
              index={8 + index}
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
            index={12}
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
                    <Area isAnimationActive={false} type="monotone" dataKey="spend" stroke="var(--dash-accent)" fill="var(--dash-accent)" fillOpacity={0.14} strokeWidth={2} name={t('finAdsRevenueDelivered') || 'Entregue'} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            )}
          </DashCard>

          <DashCard span={4} index={13} title={t('finAdsRevenueSummary') || 'Resumo do período'}>
            <div className="fin-ads-summary-figs">
            <Figures items={[
              { label: t('finAdsRevenueInRange') || 'No período', value: fin.formatUsd(adsSummary?.spend_usd ?? 0) },
              { label: t('finAdsSpendEvents') || 'Movimentos SPEND', value: adsSummary?.spend_count ?? 0 },
              { label: t('finAdsAccounts') || 'Contas', value: adsSummary?.account_count ?? 0 },
              { label: t('finAdsCampaigns') || 'Campanhas', value: adsSummary?.campaign_count ?? 0 },
            ]} />
            </div>
          </DashCard>

          <DashCard span={6} index={14} title={t('finByCategory') || 'Por categoria'}>
            {categories.length === 0 ? (
              <p className="dash-empty">{t('finNoData') || 'Sem dados'}</p>
            ) : (
              <ul className="dash-rows">
                {categories.map((c) => (
                  <li key={c.category_code} className="dash-row fin-row">
                    <div className="dash-row-main">
                      <span className="dash-row-title fin-wrap-text">{c.category_name_pt}</span>
                    </div>
                    <Figures items={[
                      { label: t('finCount') || 'Nº', value: c.charge_count },
                      { label: t('finGross') || 'Bruto', value: fin.formatUsd(c.gross_usd) },
                      { label: t('finConfirmed') || 'Confirmado', value: fin.formatUsd(c.confirmed_usd) },
                    ]} />
                  </li>
                ))}
              </ul>
            )}
          </DashCard>

          <DashCard span={6} index={15} title={t('finTopEmployees') || 'Receita por colaborador'}>
            {byEmployee.length === 0 ? (
              <p className="dash-empty">{t('finNoData') || 'Sem dados'}</p>
            ) : (
              <div className="fin-chart">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart data={byEmployee.map((e) => ({ name: e.full_name?.split(' ')[0] || '—', revenue: e.revenue_usd }))}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--dash-border)" />
                    <XAxis dataKey="name" {...CHART_AXIS} />
                    <YAxis {...CHART_AXIS} />
                    <Tooltip {...CHART_TOOLTIP} cursor={{ fill: 'var(--dash-tile)' }} />
                    <Bar isAnimationActive={false} dataKey="revenue" fill="var(--dash-accent)" radius={[6, 6, 0, 0]} barSize={20} name={t('finGrossRevenue') || 'Receita'} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </DashCard>
        </>
      )}
    </>
  );
};

// ── Pricing ───────────────────────────────────────────────────────────────────────────────

const BILLING_INTERVALS: PricingPlan['billing_interval'][] = ['one_time', 'monthly', 'quarterly', 'semiannual', 'annual'];

const PricingSection: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [categories, setCategories] = useState<FinancialCategory[]>([]);
  const [plans, setPlans] = useState<PricingPlan[]>([]);
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [loading, setLoading] = useState(true);
  const [form, setForm] = useState({ categoryCode: '', name: '', amount: '', currency: 'USD', billingInterval: 'one_time' as PricingPlan['billing_interval'], graceDays: '0' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, p, cur] = await Promise.all([fin.getCategories(), fin.getActivePricingPlans(), fin.getCurrencies()]);
      setCategories(c); setPlans(p); setCurrencies(cur);
      if (!form.categoryCode && c[0]) setForm((f) => ({ ...f, categoryCode: c[0].code }));
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => { load(); }, [load]);

  const categoryById = useMemo(() => new Map(categories.map((c) => [c.id, c])), [categories]);

  const submitPrice = async (code: string) => {
    setSaving(true);
    try {
      const result = await fin.setPricingPlan({
        categoryCode: form.categoryCode, name: form.name || t('finDefaultPlanName') || 'Preço padrão',
        amount: Number(form.amount), currency: form.currency, billingInterval: form.billingInterval,
        graceDays: Number(form.graceDays) || 0, securityCode: code,
      });
      if (!result.ok) return result;
      addToast(t('finPriceSaved') || 'Preço guardado com sucesso.', 'success');
      setForm((f) => ({ ...f, name: '', amount: '' }));
      await load();
      return result;
    } finally {
      setSaving(false);
    }
  };

  const deactivate = async (planId: string, code: string) => {
    setSaving(true);
    try {
      const result = await fin.deactivatePricingPlan(planId, code);
      if (result.ok) { addToast(t('finPriceDeactivated') || 'Preço desativado.', 'success'); await load(); }
      return result;
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <Placeholders blocks={SECTION_PLACEHOLDER} />;

  return (
    <>
      <DashCard span={12} index={0} title={t('finActivePrices') || 'Preços ativos'}>
        {plans.length === 0 ? (
          <p className="dash-empty">{t('finNoPrices') || 'Nenhum preço configurado ainda.'}</p>
        ) : (
          <ul className="dash-rows">
            {plans.map((p) => (
              <PriceRow key={p.id} plan={p} categoryName={categoryById.get(p.category_id)?.name_pt || '—'} canManage={canManage} onDeactivate={deactivate} saving={saving} />
            ))}
          </ul>
        )}
      </DashCard>

      {canManage && (
        <DashCard span={12} index={1} title={<Titled icon={Plus}>{t('finNewPrice') || 'Definir novo preço'}</Titled>}>
          <div className="dash-form">
            <label className="dash-field">
              <span className="dash-field-label">{t('finCategory') || 'Categoria'}</span>
              <select value={form.categoryCode} onChange={(e) => setForm((f) => ({ ...f, categoryCode: e.target.value }))} className="dash-input">
                {categories.map((c) => <option key={c.code} value={c.code}>{c.name_pt}</option>)}
              </select>
            </label>
            <label className="dash-field">
              <span className="dash-field-label">{t('finPlanName') || 'Nome do plano (opcional)'}</span>
              <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className="dash-input" />
            </label>
            <label className="dash-field">
              <span className="dash-field-label">{t('finAmount') || 'Valor'}</span>
              <input type="number" min="0" step="0.01" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} className="dash-input" />
            </label>
            <label className="dash-field">
              <span className="dash-field-label">{t('finCurrency') || 'Moeda'}</span>
              <select value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))} className="dash-input">
                {currencies.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
              </select>
            </label>
            <label className="dash-field">
              <span className="dash-field-label">{t('finBillingInterval') || 'Ciclo'}</span>
              <select value={form.billingInterval} onChange={(e) => setForm((f) => ({ ...f, billingInterval: e.target.value as PricingPlan['billing_interval'] }))} className="dash-input">
                {BILLING_INTERVALS.map((i) => <option key={i} value={i}>{t(`finInterval_${i}`) || i}</option>)}
              </select>
            </label>
            <label className="dash-field">
              <span className="dash-field-label">{t('finGraceDays') || 'Dias de carência'}</span>
              <input type="number" min="0" value={form.graceDays} onChange={(e) => setForm((f) => ({ ...f, graceDays: e.target.value }))} className="dash-input" />
            </label>
            <div className="dash-field dash-field--wide">
              <p className="dash-card-desc">{t('finPricingChangeCodeHint') || 'Esta é uma ação financeira sensível — vais precisar do código de segurança "Preços" para confirmar.'}</p>
              <SecurityCodeGate securityKey="financial_pricing" confirmLabel={t('finSavePrice') || 'Guardar preço'} busy={saving}
                onConfirm={(code) => submitPrice(code)} />
            </div>
          </div>
        </DashCard>
      )}
    </>
  );
};

const PriceRow: React.FC<{ plan: PricingPlan; categoryName: string; canManage: boolean; saving: boolean; onDeactivate: (id: string, code: string) => Promise<fin.SecureActionResult> }> = ({ plan, categoryName, canManage, saving, onDeactivate }) => {
  const { t } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  return (
    <li>
      <div className="dash-row fin-row">
        <div className="dash-row-main">
          <span className="dash-row-title">{categoryName}</span>
          <span className="dash-row-desc">{plan.name} · v{plan.version} · {t(`finInterval_${plan.billing_interval}`) || plan.billing_interval}</span>
        </div>
        <span className="dash-row-value">{fin.formatMoney(plan.amount, plan.currency)}</span>
        {canManage && (
          <span className="dash-row-actions">
            <button type="button" onClick={() => setConfirming((v) => !v)} aria-expanded={confirming} className="dash-btn">
              {t('finDeactivate') || 'Desativar'}
            </button>
          </span>
        )}
      </div>
      {confirming && (
        <div className="fin-row-gate">
          <SecurityCodeGate securityKey="financial_pricing" confirmLabel={t('finConfirmDeactivate') || 'Confirmar desativação'} busy={saving}
            onConfirm={async (code) => { const r = await onDeactivate(plan.id, code); if (r.ok) setConfirming(false); return r; }} />
        </div>
      )}
    </li>
  );
};

// ── Payments (claims queue) ──────────────────────────────────────────────────────────────

const PaymentsSection: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [claims, setClaims] = useState<(PaymentClaim & { user?: { full_name: string; email: string } })[]>([]);
  const [categories, setCategories] = useState<FinancialCategory[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [categoryChoice, setCategoryChoice] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [c, cats] = await Promise.all([fin.getPendingPaymentClaims(), fin.getCategories()]);
      setClaims(c); setCategories(cats);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const verify = async (claim: PaymentClaim) => {
    const categoryCode = categoryChoice[claim.id] || categories[0]?.code;
    if (!categoryCode) { addToast(t('finPickCategory') || 'Escolhe uma categoria primeiro.', 'error'); return; }
    // Verifying writes the payment into the ledger, which only a refund undoes: ask first.
    if (!confirm(t('finConfirmVerify') || `Registar este pagamento de ${fin.formatMoney(claim.amount_claimed, claim.currency)} no livro-razão?`)) return;
    setBusyId(claim.id);
    try {
      const result = await fin.verifyPaymentClaim({ claimId: claim.id, categoryCode });
      if (!result.ok) { addToast(t('finClaimNotPending') || 'Este pedido já foi processado.', 'error'); return; }
      addToast(t('finPaymentVerified') || 'Pagamento verificado e registado no livro-razão.', 'success');
      setClaims((prev) => prev.filter((c) => c.id !== claim.id));
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao processar.', 'error');
    } finally { setBusyId(null); }
  };

  const reject = async (claim: PaymentClaim) => {
    if (!confirm(t('finConfirmReject') || 'Rejeitar este pedido de pagamento?')) return;
    setBusyId(claim.id);
    try {
      await fin.rejectPaymentClaim(claim.id);
      addToast(t('finPaymentRejected') || 'Pedido de pagamento rejeitado.', 'success');
      setClaims((prev) => prev.filter((c) => c.id !== claim.id));
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao processar.', 'error');
    } finally { setBusyId(null); }
  };

  // Part of the reference the member paid with (as on the bank statement), a name or an e-mail.
  const shownClaims = claims.filter((claim) => matchesPaymentSearch(search, claim.reference, claim.user?.full_name, claim.user?.email));
  // The bank-transfer evidence of the references paid with (date, time, place, selfie).
  const transferEvidence = useAdminTransferEvidence(shownClaims.map((claim) => claim.reference));

  if (loading) return <Placeholders blocks={SECTION_PLACEHOLDER} />;

  return (
    <DashCard
      span={12}
      index={0}
      title={t('finPendingClaims') || 'Pagamentos por confirmar'}
      description={`${claims.length} ${t('finPendingClaimsCount') || 'à espera de verificação'}`}
    >
      {claims.length === 0 ? (
        <p className="dash-empty">{t('finNoClaims') || 'Nenhum pagamento pendente.'}</p>
      ) : (
        <>
        <input
          type="search"
          className="dash-input"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder={t('finSearchByReference')}
          aria-label={t('finSearchByReference')}
        />
        {!shownClaims.length ? <p className="dash-empty">{t('finNoReferenceMatch')}</p> : (
        <>
        <AdminTransferEvidenceLegend />
        <ul className="dash-rows">
          {shownClaims.map((claim) => (
            <AdminTransferEvidenceRow key={claim.id} reference={claim.reference} state={transferEvidence.stateOf(claim.reference)} onChanged={transferEvidence.reload}
              mark={<DashAvatar name={claim.user?.full_name || claim.user?.email || '?'} />} head={<>
                <span className="dash-row-title">{claim.user?.full_name || claim.user_id}</span>
                <span className="dash-row-desc">{claim.user?.email}</span>
                <span className="dash-row-value">{fin.formatMoney(claim.amount_claimed, claim.currency)}</span>
                {claim.note && <span className="dash-row-desc fin-wrap-text">"{claim.note}"</span>}
              </>} actions={canManage && (
                <>
                  <select
                    value={categoryChoice[claim.id] || categories[0]?.code || ''}
                    onChange={(e) => setCategoryChoice((prev) => ({ ...prev, [claim.id]: e.target.value }))}
                    aria-label={t('finCategory') || 'Categoria'}
                    className="dash-input fin-select"
                  >
                    {categories.map((c) => <option key={c.code} value={c.code}>{c.name_pt}</option>)}
                  </select>
                  <button type="button" onClick={() => reject(claim)} disabled={busyId === claim.id} className="dash-btn">
                    {t('finReject') || 'Rejeitar'}
                  </button>
                  <button type="button" onClick={() => verify(claim)} disabled={busyId === claim.id} className="dash-btn dash-btn--ink">
                    {busyId === claim.id ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : <CheckCircle2 size={14} aria-hidden="true" />}
                    {t('finVerify') || 'Verificar'}
                  </button>
                </>
              )} />
          ))}
        </ul>
        </>
        )}
        </>
      )}
    </DashCard>
  );
};

// ── Bank Accounts ─────────────────────────────────────────────────────────────────────────

const BanksSection: React.FC<{ canManage: boolean }> = ({ canManage }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [banks, setBanks] = useState<BankAccount[]>([]);
  const [currencies, setCurrencies] = useState<Currency[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<BankAccount | null>(null);
  const [form, setForm] = useState({ bankName: '', accountNumber: '', accountHolder: '', currency: 'USD', country: '', instructions: '' });
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [b, c] = await Promise.all([fin.getBankAccounts(), fin.getCurrencies()]);
      setBanks(b); setCurrencies(c);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const startEdit = (bank: BankAccount | null) => {
    setEditing(bank);
    setForm(bank
      ? { bankName: bank.bank_name, accountNumber: bank.account_number, accountHolder: bank.account_holder, currency: bank.currency, country: bank.country || '', instructions: bank.instructions || '' }
      : { bankName: '', accountNumber: '', accountHolder: '', currency: 'USD', country: '', instructions: '' });
    setShowForm(true);
  };

  const submit = async (code: string) => {
    setSaving(true);
    try {
      const result = await fin.upsertBankAccount({
        id: editing?.id ?? null, bankName: form.bankName, accountNumber: form.accountNumber,
        accountHolder: form.accountHolder, currency: form.currency, country: form.country || null,
        instructions: form.instructions || null, securityCode: code,
      });
      if (!result.ok) return result;
      addToast(t('finBankSaved') || 'Conta bancária guardada.', 'success');
      setShowForm(false); setEditing(null);
      await load();
      return result;
    } finally { setSaving(false); }
  };

  const toggleActive = async (bank: BankAccount, code: string) => {
    setSaving(true);
    try {
      const result = await fin.setBankAccountActive(bank.id, !bank.is_active, code);
      if (result.ok) { addToast(bank.is_active ? (t('finBankDeactivated') || 'Conta desativada.') : (t('finBankActivated') || 'Conta ativada.'), 'success'); await load(); }
      return result;
    } finally { setSaving(false); }
  };

  if (loading) return <Placeholders blocks={SECTION_PLACEHOLDER} />;

  return (
    <>
      <DashCard
        span={12}
        index={0}
        className="fin-head-wrap"
        title={t('finBanks') || 'Contas Bancárias'}
        action={canManage && (
          <button type="button" onClick={() => startEdit(null)} className="dash-btn dash-btn--ink">
            <Plus size={14} aria-hidden="true" /> {t('finAddBank') || 'Adicionar conta bancária'}
          </button>
        )}
      >
        {banks.length === 0 ? (
          <p className="dash-empty">{t('finNoBanks') || 'Nenhuma conta bancária configurada.'}</p>
        ) : (
          <ul className="dash-rows">
            {banks.map((bank) => (
              <BankRow key={bank.id} bank={bank} canManage={canManage} saving={saving} onEdit={startEdit} onToggle={toggleActive} />
            ))}
          </ul>
        )}
      </DashCard>

      {showForm && canManage && (
        <DashCard span={12} index={1} title={editing ? (t('finEditBank') || 'Editar conta bancária') : (t('finNewBank') || 'Nova conta bancária')}>
          <div className="dash-form">
            <label className="dash-field">
              <span className="dash-field-label">{t('finBankName') || 'Nome do banco'}</span>
              <input value={form.bankName} onChange={(e) => setForm((f) => ({ ...f, bankName: e.target.value }))} className="dash-input" />
            </label>
            <label className="dash-field">
              <span className="dash-field-label">{t('finAccountHolder') || 'Titular da conta'}</span>
              <input value={form.accountHolder} onChange={(e) => setForm((f) => ({ ...f, accountHolder: e.target.value }))} className="dash-input" />
            </label>
            <label className="dash-field dash-field--wide">
              <span className="dash-field-label">{t('finIban') || 'IBAN / Número de conta'}</span>
              <input value={form.accountNumber} onChange={(e) => setForm((f) => ({ ...f, accountNumber: e.target.value }))} className="dash-input" />
            </label>
            <label className="dash-field">
              <span className="dash-field-label">{t('finCurrency') || 'Moeda'}</span>
              <select value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))} className="dash-input">
                {currencies.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
              </select>
            </label>
            <label className="dash-field">
              <span className="dash-field-label">{t('finCountry') || 'País'}</span>
              <input value={form.country} onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))} className="dash-input" />
            </label>
            <label className="dash-field dash-field--wide">
              <span className="dash-field-label">{t('finInstructions') || 'Instruções de pagamento / aviso'}</span>
              <textarea value={form.instructions} onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))} rows={2} className="dash-textarea" />
            </label>
            <div className="dash-field dash-field--wide">
              <SecurityCodeGate securityKey="financial_bank_accounts" confirmLabel={t('finSaveBank') || 'Guardar conta'} busy={saving} onConfirm={submit} />
            </div>
            <div className="dash-dialog-actions">
              <button type="button" onClick={() => { setShowForm(false); setEditing(null); }} className="dash-btn">{t('cancel') || 'Cancelar'}</button>
            </div>
          </div>
        </DashCard>
      )}
    </>
  );
};

const BankRow: React.FC<{
  bank: BankAccount;
  canManage: boolean;
  saving: boolean;
  onEdit: (bank: BankAccount) => void;
  onToggle: (bank: BankAccount, code: string) => Promise<fin.SecureActionResult>;
}> = ({ bank, canManage, saving, onEdit, onToggle }) => {
  const { t } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  return (
    <li>
      <div className="dash-row dash-row--wrap fin-row--top">
        <div className={cn('dash-row-main', !bank.is_active && 'fin-off')} style={{ gap: 4 }}>
          <span className="flex min-w-0 flex-wrap items-center gap-2">
            <span className="dash-row-title">{bank.bank_name}</span>
            <span className={cn('dash-chip', bank.is_active && 'dash-chip--good')}>
              {bank.is_active ? (t('active') || 'Ativa') : (t('inactive') || 'Inativa')}
            </span>
          </span>
          <span className="dash-row-desc">{bank.account_holder} · {bank.currency}{bank.country ? ` · ${bank.country}` : ''}</span>
          <span className="fin-mono">{bank.account_number}</span>
          {bank.instructions && <span className="dash-row-desc fin-wrap-text">{bank.instructions}</span>}
        </div>
        {canManage && (
          <span className="dash-row-actions">
            <button type="button" onClick={() => onEdit(bank)} className="dash-btn">
              <Pencil size={14} aria-hidden="true" /> {t('finEdit') || 'Editar'}
            </button>
            <button type="button" onClick={() => setConfirming((v) => !v)} aria-expanded={confirming} className="dash-btn">
              {bank.is_active ? (t('finDeactivate') || 'Desativar') : (t('finActivate') || 'Ativar')}
            </button>
          </span>
        )}
      </div>
      {confirming && (
        <div className="fin-row-gate">
          <SecurityCodeGate securityKey="financial_bank_accounts" confirmLabel={t('confirm') || 'Confirmar'} busy={saving}
            onConfirm={async (code) => { const r = await onToggle(bank, code); if (r.ok) setConfirming(false); return r; }} />
        </div>
      )}
    </li>
  );
};

// ── Financial profiles ────────────────────────────────────────────────────────────────────
// The team itself (shifts, results, permissions) is the console's Funcionários tab: one roster for
// the people, instead of one here and one there. What stays is finance's own: who holds a financial role.

const EmployeesSection: React.FC<{ isCeo: boolean }> = ({ isCeo }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [assignId, setAssignId] = useState('');
  const [assignUser, setAssignUser] = useState<fin.UserSearchResult | null>(null);
  const [assignRole, setAssignRole] = useState<'employee' | 'finance_admin' | 'ceo'>('employee');
  const [assigning, setAssigning] = useState(false);

  const assign = async () => {
    if (!assignId.trim()) { addToast(t('finEnterUserId') || 'Introduz o ID do utilizador.', 'error'); return; }
    setAssigning(true);
    try {
      await fin.setEmployeeFinancialRole(assignId.trim(), assignRole);
      addToast(t('finRoleAssigned') || 'Perfil financeiro atribuído.', 'success');
      setAssignId('');
      setAssignUser(null);
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao atribuir perfil.', 'error');
    } finally { setAssigning(false); }
  };

  return (
    <DashCard
      span={12}
      index={0}
      title={<Titled icon={Crown}>{t('finAssignRole') || 'Atribuir perfil financeiro'}</Titled>}
      description={t('finAssignRoleDescSearch') || 'Pesquisa por nome ou email e escolhe o nível de acesso financeiro.'}
      action={<Link to="/?tab=employees" className="dash-btn">{t('employeesSeeTeam') || 'Ver a equipa →'}</Link>}
    >
      <div className="dash-toolbar">
        <UserPicker
          selected={assignUser}
          onSelect={(u) => { setAssignUser(u); setAssignId(u?.id || ''); }}
          placeholder={t('searchByNameOrEmail') || 'Pesquisar por nome ou email'}
        />
        <select
          value={assignRole}
          onChange={(e) => setAssignRole(e.target.value as any)}
          aria-label={t('finRole') || 'Perfil'}
          className="dash-input fin-select"
        >
          <option value="employee">{t('finRoleEmployee') || 'Colaborador'}</option>
          <option value="finance_admin">{t('finRoleFinanceAdmin') || 'Administrador Financeiro'}</option>
          {isCeo && <option value="ceo">{t('finRoleCeo') || 'CEO/Fundador'}</option>}
        </select>
        <button type="button" onClick={assign} disabled={assigning || !assignId} className="dash-btn dash-btn--ink">
          {assigning ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : (t('finAssign') || 'Atribuir')}
        </button>
      </div>
    </DashCard>
  );
};

// ── Settings ──────────────────────────────────────────────────────────────────────────────

const SettingsSection: React.FC<{ canManage: boolean; isCeo: boolean }> = ({ canManage, isCeo }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [noticesEnabled, setNoticesEnabled] = useState(false);
  const [period, setPeriod] = useState<{ id: string; name: string; starts_at: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingNotices, setSavingNotices] = useState(false);
  const [savingReset, setSavingReset] = useState(false);
  const [newPeriodName, setNewPeriodName] = useState('');
  const [showReset, setShowReset] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [n, p] = await Promise.all([fin.getRealPaymentNoticesEnabled(), fin.getCurrentReportingPeriod()]);
      setNoticesEnabled(n); setPeriod(p);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const toggleNotices = async (code: string) => {
    setSavingNotices(true);
    try {
      const result = await fin.setRealPaymentNoticesEnabled(!noticesEnabled, code);
      if (result.ok) {
        setNoticesEnabled(!noticesEnabled);
        addToast(!noticesEnabled ? (t('finNoticesOn') || 'Avisos de pagamento ativados.') : (t('finNoticesOff') || 'Avisos de pagamento desativados.'), 'success');
      }
      return result;
    } finally { setSavingNotices(false); }
  };

  const doReset = async (code: string) => {
    setSavingReset(true);
    try {
      const result = await fin.resetReportingPeriod(code, newPeriodName || undefined);
      if (result.ok) {
        addToast(t('finPeriodReset') || 'Período financeiro fechado e um novo foi aberto.', 'success');
        setShowReset(false); setNewPeriodName('');
        await load();
      }
      return result;
    } finally { setSavingReset(false); }
  };

  if (loading) return <Placeholders blocks={SECTION_PLACEHOLDER} />;

  // Side by side when the person may do both; the one card takes the whole row otherwise.
  const span = canManage && isCeo ? 6 : 12;

  return (
    <>
      {canManage && (
        <DashCard
          span={span}
          index={0}
          className="fin-head-wrap"
          title={<Titled icon={noticesEnabled ? ArrowUpCircle : ArrowDownCircle}>{t('finRealPaymentNotices') || 'Ativar Avisos de Pagamento Real'}</Titled>}
          description={t('finRealPaymentNoticesDesc') || 'Quando ativo, submissões de serviços monetizados mostram um aviso do preço antes de submeter.'}
          action={<span className={cn('dash-chip', noticesEnabled && 'dash-chip--good')}>{noticesEnabled ? (t('active') || 'Ativo') : (t('inactive') || 'Inativo')}</span>}
        >
          <SecurityCodeGate securityKey="real_payment_notices_enabled" confirmLabel={noticesEnabled ? (t('finDisable') || 'Desativar') : (t('finEnable') || 'Ativar')} busy={savingNotices} onConfirm={toggleNotices} />
        </DashCard>
      )}

      {isCeo && (
        <DashCard
          span={span}
          index={1}
          className="fin-head-wrap"
          title={<Titled icon={RefreshCw}>{t('finResetPeriod') || 'Reiniciar Período Atual'}</Titled>}
          description={t('finResetPeriodDesc') || 'Fecha o período de relatório atual e abre um novo. Nenhuma transação é apagada — o histórico continua acessível.'}
          action={period && <span className="dash-chip dash-chip--accent">{t('finCurrentPeriod') || 'Período atual'}: {period.name}</span>}
        >
          {!showReset ? (
            <div className="dash-actions">
              <button type="button" onClick={() => setShowReset(true)} className="dash-btn">
                {t('finResetPeriod') || 'Reiniciar Período Atual'}
              </button>
            </div>
          ) : (
            <div className="dash-form dash-form--one">
              <label className="dash-field">
                <span className="dash-field-label">{t('finNewPeriodName') || 'Nome do novo período (opcional)'}</span>
                <input value={newPeriodName} onChange={(e) => setNewPeriodName(e.target.value)} className="dash-input" />
              </label>
              <SecurityCodeGate securityKey="financial_reset" confirmLabel={t('finConfirmReset') || 'Confirmar reinício'} busy={savingReset} onConfirm={doReset} />
              <div className="dash-dialog-actions">
                <button type="button" onClick={() => setShowReset(false)} className="dash-btn">{t('cancel') || 'Cancelar'}</button>
              </div>
            </div>
          )}
        </DashCard>
      )}
    </>
  );
};
