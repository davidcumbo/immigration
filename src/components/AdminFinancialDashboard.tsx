import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  DollarSign, TrendingUp, Clock, CheckCircle2, XCircle, Loader2, ShieldCheck, KeyRound,
  AlertCircle, Plus, Landmark, Users, Crown, RefreshCw, ArrowUpCircle, ArrowDownCircle,
  Ban, Power, Wallet, ReceiptText, ChevronDown, ChevronUp, Pencil,
} from 'lucide-react';
import { AreaChart, Area, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { cn } from '../lib/utils';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { AdminWorkersPanel } from './AdminWorkersPanel';
import * as fin from '../lib/financeClient';
import type {
  FinancialCategory, PricingPlan, BankAccount, EmployeeRosterRow, RevenueSummary,
  CategoryBreakdownRow, RevenueTimeseriesPoint, RevenueByCurrencyRow, RevenueByEmployeeRow,
  PaymentClaim, Currency,
} from '../lib/financeClient';

type Section = 'overview' | 'pricing' | 'payments' | 'banks' | 'employees' | 'settings';
type RangeKey = 'today' | 'week' | 'month' | 'all';

function rangeToDates(range: RangeKey): { from?: Date; to?: Date } {
  const now = new Date();
  if (range === 'today') return { from: new Date(now.getFullYear(), now.getMonth(), now.getDate()) };
  if (range === 'week') {
    const d = new Date(now);
    d.setDate(d.getDate() - d.getDay());
    d.setHours(0, 0, 0, 0);
    return { from: d };
  }
  if (range === 'month') return { from: new Date(now.getFullYear(), now.getMonth(), 1) };
  return {};
}

/** Small reusable "type the code to confirm" panel — mirrors AdminPostApprovals' kill-switch UI so
 * every sensitive financial action (pricing, banks, reset, real payment notices) behaves identically. */
const SecurityCodeGate: React.FC<{
  securityKey: string;
  onConfirm: (code: string) => Promise<{ ok: boolean; reason?: string }>;
  confirmLabel: string;
  busy: boolean;
}> = ({ securityKey, onConfirm, confirmLabel, busy }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [hasCode, setHasCode] = useState<boolean | null>(null);
  const [code, setCode] = useState('');
  const [newCode, setNewCode] = useState('');
  const [currentCode, setCurrentCode] = useState('');
  const [savingCode, setSavingCode] = useState(false);

  useEffect(() => {
    fin.hasSecurityCode(securityKey).then(setHasCode).catch(() => setHasCode(null));
  }, [securityKey]);

  const errorMessage = (reason?: string) => {
    const messages: Record<string, string> = {
      locked: t('adminCodeLocked') || 'Demasiadas tentativas falhadas. Tente de novo em 15 minutos.',
      no_code: t('adminNoCodeSet') || 'Defina primeiro um código de segurança.',
      invalid_code: t('adminInvalidCode') || 'Código de segurança inválido.',
    };
    return messages[reason || ''] || t('adminModerationError') || 'Não foi possível concluir a operação.';
  };

  const handleConfirm = async () => {
    const result = await onConfirm(code);
    if (!result.ok) {
      addToast(errorMessage(result.reason), 'error');
      return;
    }
    setCode('');
  };

  const saveCode = async () => {
    setSavingCode(true);
    try {
      const result = await fin.setSecurityCode(securityKey, newCode, currentCode || undefined);
      if (!result.ok) {
        const messages: Record<string, string> = {
          too_short: t('adminCodeTooShort') || 'O código deve ter pelo menos 8 caracteres.',
          locked: t('adminCodeLocked') || 'Demasiadas tentativas falhadas. Tente de novo em 15 minutos.',
          invalid_current_code: t('adminInvalidCurrentCode') || 'O código atual está incorreto.',
        };
        addToast(messages[result.reason || ''] || t('adminModerationError') || 'Não foi possível guardar.', 'error');
        return;
      }
      setHasCode(true);
      setNewCode('');
      setCurrentCode('');
      addToast(t('adminCodeSaved') || 'Código de segurança guardado.', 'success');
    } catch (err: any) {
      addToast(err?.message || 'Erro ao guardar o código.', 'error');
    } finally {
      setSavingCode(false);
    }
  };

  if (hasCode === false) {
    return (
      <div className="space-y-3 bg-surface-2 border border-border rounded-sm p-4">
        <div className="flex items-start gap-2 text-xs font-bold text-muted-foreground">
          <AlertCircle size={14} className="shrink-0 mt-0.5 text-accent" />
          <span>{t('adminNoCodeSet') || 'Ainda não existe código de segurança para esta ação. Defina um primeiro.'}</span>
        </div>
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            type="password" value={newCode} onChange={(e) => setNewCode(e.target.value)}
            placeholder={t('adminNewCodePlaceholder') || 'Novo código (mín. 8 caracteres)'} autoComplete="new-password"
            className="flex-1 min-w-0 bg-surface border border-border rounded-sm px-3 py-2 text-sm text-foreground outline-none focus:border-accent transition-colors"
          />
          <button
            onClick={saveCode} disabled={savingCode || newCode.trim().length < 8}
            className="px-4 py-2 bg-accent text-accent-foreground border border-accent rounded-sm font-semibold text-xs hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2"
          >
            {savingCode ? <Loader2 size={14} className="animate-spin" /> : <KeyRound size={14} />}
            {t('adminSaveCode') || 'Guardar código'}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3 bg-surface-2 border border-border rounded-sm p-4">
      <div className="flex flex-col sm:flex-row gap-2">
        <input
          type="password" value={code} onChange={(e) => setCode(e.target.value)}
          placeholder={t('adminSecurityCode') || 'Código de segurança'} autoComplete="off"
          className="flex-1 min-w-0 bg-surface border border-border rounded-sm px-3 py-2 text-sm text-foreground outline-none focus:border-accent transition-colors"
        />
        <button
          onClick={handleConfirm} disabled={busy || !code}
          className="px-4 py-2 bg-accent text-accent-foreground border border-accent rounded-sm font-semibold text-xs hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2 whitespace-nowrap"
        >
          {busy ? <Loader2 size={14} className="animate-spin" /> : <ShieldCheck size={14} />}
          {confirmLabel}
        </button>
      </div>
      <details className="group">
        <summary className="text-xs font-bold text-muted-foreground cursor-pointer hover:text-foreground transition-colors list-none">
          {t('adminRotateCode') || 'Alterar o código de segurança'}
        </summary>
        <div className="flex flex-col sm:flex-row gap-2 mt-3">
          <input
            type="password" value={currentCode} onChange={(e) => setCurrentCode(e.target.value)}
            placeholder={t('adminCurrentCode') || 'Código atual'} autoComplete="off"
            className="flex-1 min-w-0 bg-surface border border-border rounded-sm px-3 py-2 text-sm text-foreground outline-none focus:border-accent transition-colors"
          />
          <input
            type="password" value={newCode} onChange={(e) => setNewCode(e.target.value)}
            placeholder={t('adminNewCodePlaceholder') || 'Novo código (mín. 8 caracteres)'} autoComplete="new-password"
            className="flex-1 min-w-0 bg-surface border border-border rounded-sm px-3 py-2 text-sm text-foreground outline-none focus:border-accent transition-colors"
          />
          <button
            onClick={saveCode} disabled={savingCode || newCode.trim().length < 8}
            className="px-4 py-2 bg-surface-2 text-foreground border border-border rounded-sm font-semibold text-xs hover:bg-border transition-all disabled:opacity-50"
          >
            {t('adminSaveCode') || 'Guardar'}
          </button>
        </div>
      </details>
    </div>
  );
};

const StatCard: React.FC<{ icon: React.ElementType; label: string; value: string; tone?: 'default' | 'accent' | 'warn' }> = ({ icon: Icon, label, value, tone = 'default' }) => (
  <div className="bg-background border border-border rounded-sm p-5">
    <div className="flex items-center gap-3 mb-3">
      <div className={cn(
        "w-9 h-9 rounded-sm flex items-center justify-center border",
        tone === 'accent' ? "bg-accent/10 text-accent border-accent/20"
          : tone === 'warn' ? "bg-amber-500/10 text-amber-500 border-amber-500/20"
          : "bg-surface-2 text-muted-foreground border-border"
      )}>
        <Icon size={16} />
      </div>
      <p className="text-xs font-semibold text-muted-foreground tracking-wide">{label}</p>
    </div>
    <p className="text-xl font-bold text-foreground">{value}</p>
  </div>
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
      <div className="flex-1 min-w-0 flex items-center gap-2 bg-surface border border-accent/30 rounded-sm px-3 py-2">
        <span className="text-sm font-semibold text-foreground truncate">{selected.full_name || selected.email}</span>
        <span className="text-xs text-muted-foreground truncate hidden sm:inline">{selected.email}</span>
        <button
          onClick={() => { onSelect(null); setQuery(''); }}
          className="ml-auto shrink-0 p-1 hover:bg-surface-2 rounded-sm text-muted-foreground hover:text-foreground transition-colors"
        >
          <XCircle size={14} />
        </button>
      </div>
    );
  }

  return (
    <div className="flex-1 min-w-0 relative">
      <input
        value={query}
        onChange={(e) => { setQuery(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        placeholder={placeholder}
        className="w-full bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent"
      />
      {open && query.trim() && (
        <div className="absolute z-10 top-full left-0 right-0 mt-1 bg-surface border border-border rounded-sm shadow-lg max-h-56 overflow-y-auto">
          {searching ? (
            <div className="p-3 flex justify-center"><Loader2 size={14} className="animate-spin text-muted-foreground" /></div>
          ) : results.length === 0 ? (
            <div className="p-3 text-xs text-muted-foreground text-center">{t('noResultsFound') || 'Nenhum utilizador encontrado.'}</div>
          ) : (
            results.map((u) => (
              <button
                key={u.id}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => { onSelect(u); setQuery(''); setOpen(false); }}
                className="w-full text-left px-3 py-2 hover:bg-surface-2 transition-colors flex flex-col"
              >
                <span className="text-xs font-semibold text-foreground truncate">{u.full_name || t('anonymous') || 'Anónimo'}</span>
                <span className="text-xs text-muted-foreground truncate">{u.email}</span>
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
 */
export const AdminFinancialDashboard: React.FC = () => {
  const { t } = useLanguage();
  const { addToast } = useToast();

  const [access, setAccess] = useState<{ canView: boolean; canManage: boolean; isCeo: boolean } | null>(null);
  const [section, setSection] = useState<Section>('overview');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fin.getMyFinancialAccess().then((a) => { setAccess(a); setLoading(false); }).catch(() => setLoading(false));
  }, []);

  if (loading) {
    return <div className="flex items-center justify-center py-24"><Loader2 className="animate-spin text-accent" size={28} /></div>;
  }

  if (!access?.canView) {
    return (
      <div className="bg-background border border-border rounded-sm p-10 text-center">
        <Ban className="mx-auto mb-3 text-muted-foreground" size={28} />
        <p className="text-sm font-semibold text-foreground">{t('finNoAccess') || 'Sem acesso ao módulo financeiro'}</p>
        <p className="text-xs text-muted-foreground mt-1">{t('finNoAccessDesc') || 'Fala com o CEO/Fundador para receberes um perfil financeiro.'}</p>
      </div>
    );
  }

  const sections: { id: Section; label: string; icon: React.ElementType }[] = [
    { id: 'overview', label: t('finOverview') || 'Visão Geral', icon: TrendingUp },
    { id: 'pricing', label: t('finPricing') || 'Preços', icon: ReceiptText },
    { id: 'payments', label: t('finPayments') || 'Pagamentos', icon: Wallet },
    { id: 'banks', label: t('finBanks') || 'Contas Bancárias', icon: Landmark },
    { id: 'employees', label: t('finEmployees') || 'Colaboradores', icon: Users },
    { id: 'settings', label: t('finSettings') || 'Definições', icon: KeyRound },
  ];

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-1 p-1 bg-surface-2 border border-border rounded-sm w-fit overflow-x-auto no-scrollbar max-w-full">
        {sections.map((s) => (
          <button
            key={s.id}
            onClick={() => setSection(s.id)}
            className={cn(
              "px-3 py-2 rounded-sm text-xs font-semibold transition-all whitespace-nowrap flex items-center gap-1.5",
              section === s.id ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"
            )}
          >
            <s.icon size={14} />
            {s.label}
          </button>
        ))}
      </div>

      {section === 'overview' && <OverviewSection />}
      {section === 'pricing' && <PricingSection canManage={access.canManage} />}
      {section === 'payments' && <PaymentsSection canManage={access.canManage} />}
      {section === 'banks' && <BanksSection canManage={access.canManage} />}
      {section === 'employees' && <EmployeesSection isCeo={access.isCeo} />}
      {section === 'settings' && <SettingsSection canManage={access.canManage} isCeo={access.isCeo} />}
    </div>
  );
};

// ── Overview ──────────────────────────────────────────────────────────────────────────────

const OverviewSection: React.FC = () => {
  const { t } = useLanguage();
  const [range, setRange] = useState<RangeKey>('month');
  const [summary, setSummary] = useState<RevenueSummary | null>(null);
  const [categories, setCategories] = useState<CategoryBreakdownRow[]>([]);
  const [timeseries, setTimeseries] = useState<RevenueTimeseriesPoint[]>([]);
  const [byCurrency, setByCurrency] = useState<RevenueByCurrencyRow[]>([]);
  const [byEmployee, setByEmployee] = useState<RevenueByEmployeeRow[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const { from, to } = rangeToDates(range);
      const seriesFrom = from ?? new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
      const [s, c, ts, cur, emp] = await Promise.all([
        fin.getRevenueSummary(from, to),
        fin.getCategoryBreakdown(from, to),
        fin.getRevenueTimeseries(seriesFrom, new Date(), 'day'),
        fin.getRevenueByCurrency(from, to),
        fin.getRevenueByEmployee(from, to, 10),
      ]);
      setSummary(s); setCategories(c); setTimeseries(ts); setByCurrency(cur); setByEmployee(emp);
    } finally {
      setLoading(false);
    }
  }, [range]);

  useEffect(() => { load(); }, [load]);

  const chartData = useMemo(() => timeseries.map((p) => ({
    date: new Date(p.bucket).toLocaleDateString('pt-PT', { day: '2-digit', month: '2-digit' }),
    gross: p.gross_usd, confirmed: p.confirmed_usd,
  })), [timeseries]);

  return (
    <div className="space-y-6">
      <div className="flex items-center gap-1 p-0.5 bg-surface-2 border border-border rounded-sm w-fit">
        {([['today', t('finRangeToday') || 'Hoje'], ['week', t('finRangeWeek') || 'Esta semana'], ['month', t('finRangeMonth') || 'Este mês'], ['all', t('finRangeAll') || 'Tudo']] as [RangeKey, string][]).map(([key, label]) => (
          <button key={key} onClick={() => setRange(key)} className={cn(
            "px-3 py-1.5 rounded-sm text-xs font-semibold transition-all",
            range === key ? "bg-accent text-accent-foreground" : "text-muted-foreground hover:text-foreground"
          )}>{label}</button>
        ))}
      </div>

      {loading ? (
        <div className="flex justify-center py-16"><Loader2 className="animate-spin text-accent" size={24} /></div>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard icon={DollarSign} label={t('finGrossRevenue') || 'Receita Bruta'} value={fin.formatUsd(summary?.gross_usd ?? 0)} tone="accent" />
            <StatCard icon={CheckCircle2} label={t('finConfirmed') || 'Confirmado'} value={fin.formatUsd(summary?.confirmed_usd ?? 0)} />
            <StatCard icon={Clock} label={t('finPending') || 'Pendente'} value={fin.formatUsd(summary?.pending_usd ?? 0)} tone="warn" />
            <StatCard icon={XCircle} label={t('finReversed') || 'Revertido'} value={fin.formatUsd(summary?.reversed_usd ?? 0)} />
          </div>

          <div className="bg-background border border-border rounded-sm p-5 sm:p-6">
            <h3 className="text-sm font-semibold text-foreground mb-4">{t('finRevenueOverTime') || 'Receita ao longo do tempo (últimos 30 dias)'}</h3>
            <div className="h-64">
              <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                <AreaChart data={chartData}>
                  <defs>
                    <linearGradient id="finGrossGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="var(--accent)" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="var(--accent)" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                  <XAxis dataKey="date" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" />
                  <YAxis tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" />
                  <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 4, fontSize: 12 }} />
                  <Area type="monotone" dataKey="gross" stroke="var(--accent)" fill="url(#finGrossGrad)" strokeWidth={2} name={t('finGrossRevenue') || 'Receita Bruta'} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-background border border-border rounded-sm overflow-hidden">
              <div className="p-5 border-b border-border"><h3 className="text-sm font-semibold text-foreground">{t('finByCategory') || 'Por categoria'}</h3></div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-muted-foreground border-b border-border">
                    <th className="text-left font-semibold p-3">{t('finCategory') || 'Categoria'}</th>
                    <th className="text-right font-semibold p-3">{t('finCount') || 'Nº'}</th>
                    <th className="text-right font-semibold p-3">{t('finGross') || 'Bruto'}</th>
                    <th className="text-right font-semibold p-3">{t('finConfirmed') || 'Confirmado'}</th>
                  </tr></thead>
                  <tbody>
                    {categories.map((c) => (
                      <tr key={c.category_code} className="border-b border-border/50 last:border-0">
                        <td className="p-3 font-semibold text-foreground">{c.category_name_pt}</td>
                        <td className="p-3 text-right text-muted-foreground">{c.charge_count}</td>
                        <td className="p-3 text-right font-semibold text-foreground">{fin.formatUsd(c.gross_usd)}</td>
                        <td className="p-3 text-right text-accent font-semibold">{fin.formatUsd(c.confirmed_usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="bg-background border border-border rounded-sm overflow-hidden">
              <div className="p-5 border-b border-border"><h3 className="text-sm font-semibold text-foreground">{t('finByCurrency') || 'Por moeda'}</h3></div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead><tr className="text-muted-foreground border-b border-border">
                    <th className="text-left font-semibold p-3">{t('finCurrency') || 'Moeda'}</th>
                    <th className="text-right font-semibold p-3">{t('finOriginalAmount') || 'Valor Original'}</th>
                    <th className="text-right font-semibold p-3">{t('finUsdEquivalent') || 'Equiv. USD'}</th>
                  </tr></thead>
                  <tbody>
                    {byCurrency.length === 0 && <tr><td colSpan={3} className="p-4 text-center text-muted-foreground">{t('finNoData') || 'Sem dados'}</td></tr>}
                    {byCurrency.map((c) => (
                      <tr key={c.currency} className="border-b border-border/50 last:border-0">
                        <td className="p-3 font-semibold text-foreground">{c.currency}</td>
                        <td className="p-3 text-right text-muted-foreground">{fin.formatMoney(c.gross_original, c.currency)}</td>
                        <td className="p-3 text-right font-semibold text-accent">{fin.formatUsd(c.gross_usd)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          <div className="bg-background border border-border rounded-sm p-5 sm:p-6">
            <h3 className="text-sm font-semibold text-foreground mb-4">{t('finTopEmployees') || 'Receita por colaborador'}</h3>
            {byEmployee.length === 0 ? (
              <p className="text-xs text-muted-foreground">{t('finNoData') || 'Sem dados'}</p>
            ) : (
              <div className="h-64">
                <ResponsiveContainer width="100%" height="100%" minWidth={0}>
                  <BarChart data={byEmployee.map((e) => ({ name: e.full_name?.split(' ')[0] || '—', revenue: e.revenue_usd }))}>
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" />
                    <YAxis tick={{ fontSize: 11 }} stroke="var(--muted-foreground)" />
                    <Tooltip contentStyle={{ background: 'var(--surface)', border: '1px solid var(--border)', borderRadius: 4, fontSize: 12 }} />
                    <Bar dataKey="revenue" fill="var(--accent)" radius={[4, 4, 0, 0]} name={t('finGrossRevenue') || 'Receita'} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </>
      )}
    </div>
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

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-accent" size={24} /></div>;

  return (
    <div className="space-y-6">
      <div className="bg-background border border-border rounded-sm overflow-hidden">
        <div className="p-5 border-b border-border"><h3 className="text-sm font-semibold text-foreground">{t('finActivePrices') || 'Preços ativos'}</h3></div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-muted-foreground border-b border-border">
              <th className="text-left font-semibold p-3">{t('finCategory') || 'Categoria'}</th>
              <th className="text-left font-semibold p-3">{t('finPlan') || 'Plano'}</th>
              <th className="text-right font-semibold p-3">{t('finAmount') || 'Valor'}</th>
              <th className="text-left font-semibold p-3">{t('finBillingInterval') || 'Ciclo'}</th>
              {canManage && <th className="text-right font-semibold p-3">{t('finActions') || 'Ações'}</th>}
            </tr></thead>
            <tbody>
              {plans.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-muted-foreground">{t('finNoPrices') || 'Nenhum preço configurado ainda.'}</td></tr>}
              {plans.map((p) => (
                <PriceRow key={p.id} plan={p} categoryName={categoryById.get(p.category_id)?.name_pt || '—'} canManage={canManage} onDeactivate={deactivate} saving={saving} />
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {canManage && (
        <div className="bg-background border border-border rounded-sm p-5 sm:p-6 space-y-4">
          <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><Plus size={16} className="text-accent" /> {t('finNewPrice') || 'Definir novo preço'}</h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <select value={form.categoryCode} onChange={(e) => setForm((f) => ({ ...f, categoryCode: e.target.value }))} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent">
              {categories.map((c) => <option key={c.code} value={c.code}>{c.name_pt}</option>)}
            </select>
            <input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder={t('finPlanName') || 'Nome do plano (opcional)'} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent" />
            <input type="number" min="0" step="0.01" value={form.amount} onChange={(e) => setForm((f) => ({ ...f, amount: e.target.value }))} placeholder={t('finAmount') || 'Valor'} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent" />
            <select value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent">
              {currencies.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
            </select>
            <select value={form.billingInterval} onChange={(e) => setForm((f) => ({ ...f, billingInterval: e.target.value as PricingPlan['billing_interval'] }))} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent">
              {BILLING_INTERVALS.map((i) => <option key={i} value={i}>{t(`finInterval_${i}`) || i}</option>)}
            </select>
            <input type="number" min="0" value={form.graceDays} onChange={(e) => setForm((f) => ({ ...f, graceDays: e.target.value }))} placeholder={t('finGraceDays') || 'Dias de carência'} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent" />
          </div>
          <p className="text-xs text-muted-foreground">{t('finPricingChangeCodeHint') || 'Esta é uma ação financeira sensível — vais precisar do código de segurança "Preços" para confirmar.'}</p>
          <SecurityCodeGate securityKey="financial_pricing" confirmLabel={t('finSavePrice') || 'Guardar preço'} busy={saving}
            onConfirm={(code) => submitPrice(code)} />
        </div>
      )}
    </div>
  );
};

const PriceRow: React.FC<{ plan: PricingPlan; categoryName: string; canManage: boolean; saving: boolean; onDeactivate: (id: string, code: string) => Promise<any> }> = ({ plan, categoryName, canManage, saving, onDeactivate }) => {
  const { t } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  return (
    <>
      <tr className="border-b border-border/50">
        <td className="p-3 font-semibold text-foreground">{categoryName}</td>
        <td className="p-3 text-muted-foreground">{plan.name} <span className="text-muted-foreground/60">v{plan.version}</span></td>
        <td className="p-3 text-right font-semibold text-accent">{fin.formatMoney(plan.amount, plan.currency)}</td>
        <td className="p-3 text-muted-foreground">{t(`finInterval_${plan.billing_interval}`) || plan.billing_interval}</td>
        {canManage && (
          <td className="p-3 text-right">
            <button onClick={() => setConfirming((v) => !v)} className="text-xs font-semibold text-muted-foreground hover:text-red-400 transition-colors">
              {t('finDeactivate') || 'Desativar'}
            </button>
          </td>
        )}
      </tr>
      {confirming && (
        <tr>
          <td colSpan={5} className="p-3 bg-surface-2">
            <SecurityCodeGate securityKey="financial_pricing" confirmLabel={t('finConfirmDeactivate') || 'Confirmar desativação'} busy={saving}
              onConfirm={async (code) => { const r = await onDeactivate(plan.id, code); if (r.ok) setConfirming(false); return r; }} />
          </td>
        </tr>
      )}
    </>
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
    setBusyId(claim.id);
    try {
      await fin.rejectPaymentClaim(claim.id);
      addToast(t('finPaymentRejected') || 'Pedido de pagamento rejeitado.', 'success');
      setClaims((prev) => prev.filter((c) => c.id !== claim.id));
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao processar.', 'error');
    } finally { setBusyId(null); }
  };

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-accent" size={24} /></div>;

  return (
    <div className="bg-background border border-border rounded-sm overflow-hidden">
      <div className="p-5 border-b border-border">
        <h3 className="text-sm font-semibold text-foreground">{t('finPendingClaims') || 'Pagamentos por confirmar'}</h3>
        <p className="text-xs text-muted-foreground mt-1">{claims.length} {t('finPendingClaimsCount') || 'à espera de verificação'}</p>
      </div>
      {claims.length === 0 ? (
        <div className="p-10 text-center text-muted-foreground text-xs">{t('finNoClaims') || 'Nenhum pagamento pendente.'}</div>
      ) : (
        <div className="divide-y divide-border">
          {claims.map((claim) => (
            <div key={claim.id} className="p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center gap-4 justify-between">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground">{claim.user?.full_name || claim.user_id}</p>
                <p className="text-xs text-muted-foreground">{claim.user?.email}</p>
                <p className="text-xs font-bold text-accent mt-1">{fin.formatMoney(claim.amount_claimed, claim.currency)}</p>
                {claim.note && <p className="text-xs text-muted-foreground mt-1 italic">"{claim.note}"</p>}
              </div>
              {canManage && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <select
                    value={categoryChoice[claim.id] || categories[0]?.code || ''}
                    onChange={(e) => setCategoryChoice((prev) => ({ ...prev, [claim.id]: e.target.value }))}
                    className="bg-surface border border-border rounded-sm px-2 py-1.5 text-xs outline-none focus:border-accent"
                  >
                    {categories.map((c) => <option key={c.code} value={c.code}>{c.name_pt}</option>)}
                  </select>
                  <button onClick={() => reject(claim)} disabled={busyId === claim.id} className="px-3 py-1.5 bg-surface-2 border border-border text-muted-foreground rounded-sm text-xs font-semibold hover:text-red-400 hover:border-red-400/30 transition-all disabled:opacity-50">
                    {t('finReject') || 'Rejeitar'}
                  </button>
                  <button onClick={() => verify(claim)} disabled={busyId === claim.id} className="px-3 py-1.5 bg-accent text-accent-foreground border border-accent rounded-sm text-xs font-semibold hover:opacity-90 transition-all disabled:opacity-50 flex items-center gap-1.5">
                    {busyId === claim.id ? <Loader2 size={12} className="animate-spin" /> : <CheckCircle2 size={12} />}
                    {t('finVerify') || 'Verificar'}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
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

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-accent" size={24} /></div>;

  return (
    <div className="space-y-6">
      <div className="flex justify-end">
        {canManage && (
          <button onClick={() => startEdit(null)} className="px-4 py-2 bg-accent text-accent-foreground border border-accent rounded-sm text-xs font-semibold hover:opacity-90 transition-all flex items-center gap-2">
            <Plus size={14} /> {t('finAddBank') || 'Adicionar conta bancária'}
          </button>
        )}
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        {banks.map((bank) => (
          <div key={bank.id} className={cn("bg-background border rounded-sm p-5", bank.is_active ? "border-border" : "border-border opacity-60")}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold text-foreground truncate">{bank.bank_name}</p>
                <p className="text-xs text-muted-foreground">{bank.account_holder} · {bank.currency}{bank.country ? ` · ${bank.country}` : ''}</p>
                <p className="text-xs font-mono text-muted-foreground/80 mt-1 break-all">{bank.account_number}</p>
                {bank.instructions && <p className="text-xs text-muted-foreground mt-2 italic">{bank.instructions}</p>}
              </div>
              <span className={cn("shrink-0 px-2 py-1 rounded-sm text-xs font-semibold", bank.is_active ? "bg-accent/10 text-accent" : "bg-surface-2 text-muted-foreground")}>
                {bank.is_active ? (t('active') || 'Ativa') : (t('inactive') || 'Inativa')}
              </span>
            </div>
            {canManage && (
              <div className="flex gap-2 mt-4">
                <button onClick={() => startEdit(bank)} className="flex-1 px-3 py-1.5 bg-surface-2 border border-border text-foreground rounded-sm text-xs font-semibold hover:bg-border transition-all flex items-center justify-center gap-1.5">
                  <Pencil size={12} /> {t('finEdit') || 'Editar'}
                </button>
                <BankToggleButton bank={bank} onToggle={toggleActive} saving={saving} />
              </div>
            )}
          </div>
        ))}
        {banks.length === 0 && <p className="text-xs text-muted-foreground col-span-2 text-center py-10">{t('finNoBanks') || 'Nenhuma conta bancária configurada.'}</p>}
      </div>

      {showForm && canManage && (
        <div className="bg-background border border-border rounded-sm p-5 sm:p-6 space-y-4">
          <h3 className="text-sm font-semibold text-foreground">{editing ? (t('finEditBank') || 'Editar conta bancária') : (t('finNewBank') || 'Nova conta bancária')}</h3>
          <div className="grid sm:grid-cols-2 gap-3">
            <input value={form.bankName} onChange={(e) => setForm((f) => ({ ...f, bankName: e.target.value }))} placeholder={t('finBankName') || 'Nome do banco'} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent" />
            <input value={form.accountHolder} onChange={(e) => setForm((f) => ({ ...f, accountHolder: e.target.value }))} placeholder={t('finAccountHolder') || 'Titular da conta'} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent" />
            <input value={form.accountNumber} onChange={(e) => setForm((f) => ({ ...f, accountNumber: e.target.value }))} placeholder={t('finIban') || 'IBAN / Número de conta'} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent sm:col-span-2" />
            <select value={form.currency} onChange={(e) => setForm((f) => ({ ...f, currency: e.target.value }))} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent">
              {currencies.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
            </select>
            <input value={form.country} onChange={(e) => setForm((f) => ({ ...f, country: e.target.value }))} placeholder={t('finCountry') || 'País'} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent" />
            <textarea value={form.instructions} onChange={(e) => setForm((f) => ({ ...f, instructions: e.target.value }))} placeholder={t('finInstructions') || 'Instruções de pagamento / aviso'} rows={2} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent sm:col-span-2" />
          </div>
          <SecurityCodeGate securityKey="financial_bank_accounts" confirmLabel={t('finSaveBank') || 'Guardar conta'} busy={saving} onConfirm={submit} />
          <button onClick={() => { setShowForm(false); setEditing(null); }} className="text-xs text-muted-foreground hover:text-foreground transition-colors">{t('cancel') || 'Cancelar'}</button>
        </div>
      )}
    </div>
  );
};

const BankToggleButton: React.FC<{ bank: BankAccount; saving: boolean; onToggle: (bank: BankAccount, code: string) => Promise<any> }> = ({ bank, saving, onToggle }) => {
  const { t } = useLanguage();
  const [confirming, setConfirming] = useState(false);
  if (!confirming) {
    return (
      <button onClick={() => setConfirming(true)} className="flex-1 px-3 py-1.5 bg-surface-2 border border-border text-foreground rounded-sm text-xs font-semibold hover:bg-border transition-all flex items-center justify-center gap-1.5">
        <Power size={12} /> {bank.is_active ? (t('finDeactivate') || 'Desativar') : (t('finActivate') || 'Ativar')}
      </button>
    );
  }
  return (
    <div className="w-full">
      <SecurityCodeGate securityKey="financial_bank_accounts" confirmLabel={t('confirm') || 'Confirmar'} busy={saving}
        onConfirm={async (code) => { const r = await onToggle(bank, code); if (r.ok) setConfirming(false); return r; }} />
    </div>
  );
};

// ── Employees ─────────────────────────────────────────────────────────────────────────────

const EmployeesSection: React.FC<{ isCeo: boolean }> = ({ isCeo }) => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const [roster, setRoster] = useState<EmployeeRosterRow[]>([]);
  const [pendingModules, setPendingModules] = useState<{ module: string; pending_count: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [assignId, setAssignId] = useState('');
  const [assignUser, setAssignUser] = useState<fin.UserSearchResult | null>(null);
  const [assignRole, setAssignRole] = useState<'employee' | 'finance_admin' | 'ceo'>('employee');
  const [assigning, setAssigning] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [r, p] = await Promise.all([fin.getEmployeeRoster(), fin.getPendingApprovalModules()]);
      setRoster(r); setPendingModules(p);
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  const assign = async () => {
    if (!assignId.trim()) { addToast(t('finEnterUserId') || 'Introduz o ID do utilizador.', 'error'); return; }
    setAssigning(true);
    try {
      await fin.setEmployeeFinancialRole(assignId.trim(), assignRole);
      addToast(t('finRoleAssigned') || 'Perfil financeiro atribuído.', 'success');
      setAssignId('');
      setAssignUser(null);
      await load();
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao atribuir perfil.', 'error');
    } finally { setAssigning(false); }
  };

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-accent" size={24} /></div>;

  return (
    <div className="space-y-6">
      {pendingModules.some((m) => m.pending_count > 0) && (
        <div className="bg-background border border-border rounded-sm p-5">
          <h3 className="text-sm font-semibold text-foreground mb-3">{t('finPendingModules') || 'Módulos com aprovações pendentes'}</h3>
          <div className="grid sm:grid-cols-3 gap-3">
            {pendingModules.filter((m) => m.pending_count > 0).map((m) => (
              <div key={m.module} className="bg-red-500/10 border border-red-500/30 rounded-sm p-3 flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground capitalize">{t(`finModule_${m.module}`) || m.module}</span>
                <span className="text-sm font-bold text-red-400">{m.pending_count}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="bg-background border border-border rounded-sm overflow-hidden">
        <div className="p-5 border-b border-border flex items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-foreground">{t('finEmployeeRoster') || 'Equipa financeira'}</h3>
          <Link to="/employee" className="text-xs font-semibold text-accent hover:underline">{t('finMyDashboard') || 'O meu painel de colaborador →'}</Link>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead><tr className="text-muted-foreground border-b border-border">
              <th className="text-left font-semibold p-3">{t('finName') || 'Nome'}</th>
              <th className="text-left font-semibold p-3">{t('finRole') || 'Perfil'}</th>
              <th className="text-left font-semibold p-3">{t('finShift') || 'Turno'}</th>
              <th className="text-right font-semibold p-3">{t('finRangeToday') || 'Hoje'}</th>
              <th className="text-right font-semibold p-3">{t('finRangeWeek') || 'Semana'}</th>
              <th className="text-right font-semibold p-3">{t('finRangeMonth') || 'Mês'}</th>
            </tr></thead>
            <tbody>
              {roster.length === 0 && <tr><td colSpan={6} className="p-6 text-center text-muted-foreground">{t('finNoEmployees') || 'Nenhum colaborador financeiro ainda.'}</td></tr>}
              {roster.map((r) => (
                <tr key={r.employee_id} className="border-b border-border/50 last:border-0">
                  <td className="p-3 font-semibold text-foreground">{r.full_name}</td>
                  <td className="p-3"><span className="px-2 py-0.5 rounded-sm bg-accent/10 text-accent font-semibold capitalize">{r.financial_role}</span></td>
                  <td className="p-3">
                    <span className={cn("px-2 py-0.5 rounded-sm font-semibold", r.shift_status === 'open' ? "bg-accent/10 text-accent" : "bg-surface-2 text-muted-foreground")}>
                      {r.shift_status === 'open' ? (t('finShiftOpen') || 'Aberto') : (t('finShiftClosed') || 'Fechado')}
                    </span>
                  </td>
                  <td className="p-3 text-right">{r.today_approvals} · {fin.formatUsd(r.today_revenue_usd)}</td>
                  <td className="p-3 text-right">{r.week_approvals} · {fin.formatUsd(r.week_revenue_usd)}</td>
                  <td className="p-3 text-right">{r.month_approvals} · {fin.formatUsd(r.month_revenue_usd)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-background border border-border rounded-sm p-5 sm:p-6 space-y-3">
        <h3 className="text-sm font-semibold text-foreground flex items-center gap-2"><Crown size={16} className="text-accent" /> {t('finAssignRole') || 'Atribuir perfil financeiro'}</h3>
        <p className="text-xs text-muted-foreground">{t('finAssignRoleDescSearch') || 'Pesquisa por nome ou email e escolhe o nível de acesso financeiro.'}</p>
        <div className="flex flex-col sm:flex-row gap-2">
          <UserPicker
            selected={assignUser}
            onSelect={(u) => { setAssignUser(u); setAssignId(u?.id || ''); }}
            placeholder={t('searchByNameOrEmail') || 'Pesquisar por nome ou email'}
          />
          <select value={assignRole} onChange={(e) => setAssignRole(e.target.value as any)} className="bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent">
            <option value="employee">{t('finRoleEmployee') || 'Colaborador'}</option>
            <option value="finance_admin">{t('finRoleFinanceAdmin') || 'Administrador Financeiro'}</option>
            {isCeo && <option value="ceo">{t('finRoleCeo') || 'CEO/Fundador'}</option>}
          </select>
          <button onClick={assign} disabled={assigning || !assignId} className="px-4 py-2 bg-accent text-accent-foreground border border-accent rounded-sm text-xs font-semibold hover:opacity-90 transition-all disabled:opacity-50 whitespace-nowrap">
            {assigning ? <Loader2 size={14} className="animate-spin" /> : (t('finAssign') || 'Atribuir')}
          </button>
        </div>
      </div>

      {/* Funcionários — dashboard-permission RBAC (users/approvals/ai_credits/leadership),
          distinct from the financial_role roster above. Same section, not a separate tab. */}
      <div className="pt-2 border-t border-border" />
      <div>
        <h3 className="text-sm font-semibold text-foreground mb-1">{t('workersManagementTitle') || 'Funcionários (permissões de painel)'}</h3>
        <p className="text-xs text-muted-foreground mb-4">{t('workersManagementDesc') || 'Concede acesso restrito ao painel admin — utilizadores, aprovações, créditos IA ou liderança — sem tornar ninguém administrador.'}</p>
        <AdminWorkersPanel />
      </div>
    </div>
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

  if (loading) return <div className="flex justify-center py-16"><Loader2 className="animate-spin text-accent" size={24} /></div>;

  return (
    <div className="space-y-6">
      {canManage && (
        <div className="bg-background border border-border rounded-sm p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className={cn("w-9 h-9 rounded-sm flex items-center justify-center border shrink-0", noticesEnabled ? "bg-accent/10 text-accent border-accent/20" : "bg-surface-2 text-muted-foreground border-border")}>
              {noticesEnabled ? <ArrowUpCircle size={16} /> : <ArrowDownCircle size={16} />}
            </div>
            <div>
              <h3 className="text-sm font-semibold text-foreground">{t('finRealPaymentNotices') || 'Ativar Avisos de Pagamento Real'}</h3>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                {t('finRealPaymentNoticesDesc') || 'Quando ativo, submissões de serviços monetizados mostram um aviso do preço antes de submeter.'}
              </p>
            </div>
          </div>
          <SecurityCodeGate securityKey="real_payment_notices_enabled" confirmLabel={noticesEnabled ? (t('finDisable') || 'Desativar') : (t('finEnable') || 'Ativar')} busy={savingNotices} onConfirm={toggleNotices} />
        </div>
      )}

      {isCeo && (
        <div className="bg-background border border-border rounded-sm p-5 sm:p-6 space-y-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 rounded-sm flex items-center justify-center border bg-amber-500/10 text-amber-500 border-amber-500/20 shrink-0">
              <RefreshCw size={16} />
            </div>
            <div>
              <h3 className="text-sm font-semibold text-foreground">{t('finResetPeriod') || 'Reiniciar Período Atual'}</h3>
              <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
                {t('finResetPeriodDesc') || 'Fecha o período de relatório atual e abre um novo. Nenhuma transação é apagada — o histórico continua acessível.'}
              </p>
              {period && <p className="text-xs font-semibold text-accent mt-2">{t('finCurrentPeriod') || 'Período atual'}: {period.name}</p>}
            </div>
          </div>
          {!showReset ? (
            <button onClick={() => setShowReset(true)} className="px-4 py-2 bg-surface-2 border border-border text-foreground rounded-sm text-xs font-semibold hover:bg-border transition-all">
              {t('finResetPeriod') || 'Reiniciar Período Atual'}
            </button>
          ) : (
            <div className="space-y-3">
              <input value={newPeriodName} onChange={(e) => setNewPeriodName(e.target.value)} placeholder={t('finNewPeriodName') || 'Nome do novo período (opcional)'} className="w-full bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent" />
              <SecurityCodeGate securityKey="financial_reset" confirmLabel={t('finConfirmReset') || 'Confirmar reinício'} busy={savingReset} onConfirm={doReset} />
              <button onClick={() => setShowReset(false)} className="text-xs text-muted-foreground hover:text-foreground transition-colors">{t('cancel') || 'Cancelar'}</button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
