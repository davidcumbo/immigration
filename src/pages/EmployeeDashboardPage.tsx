import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowUpRight, Loader2, CheckCircle2, AlertTriangle, Building2, Home, Utensils, FileText } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { fillCopy } from '../lib/bookingTime';
import * as fin from '../lib/financeClient';
import type { EmployeeShift, PendingModuleRow } from '../lib/financeClient';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { PageHeader } from '../components/ui/PageHeader';
import { ShiftCard } from '../components/ShiftCard';
import {
  DashBars, DashCard, DashCluster, DashFigure, DashGreeting, DashGrid, DashMeter, DashPage, dayPart,
} from '../dashboard/DashKit';

const MODULE_META: Record<PendingModuleRow['module'], { label: string; icon: React.ElementType; href: string }> = {
  accommodations: { label: 'Alojamentos', icon: Home, href: '/?tab=postapprovals' },
  businesses: { label: 'Páginas de Negócio', icon: Building2, href: '/?tab=postapprovals' },
  services: { label: 'Serviços', icon: Utensils, href: '/?tab=postapprovals' },
  menus: { label: 'Menus', icon: Utensils, href: '/?tab=postapprovals' },
  posts: { label: 'Publicações', icon: FileText, href: '/?tab=postapprovals' },
};

const GREETING = { morning: 'dashGreetingMorning', afternoon: 'dashGreetingAfternoon', evening: 'dashGreetingEvening' } as const;
const RANGES = ['today', 'week', 'month'] as const;

/**
 * The employee-facing dashboard (§10-13, §29), in the dashboards' look (the reference video the
 * owner chose, 2026-10-24): shift open/close, what waits for approval (orange), this period's
 * performance, approvals per recent shift, the modules with pending approvals and the recent
 * shifts. Deliberately shows only two timestamps for a shift (opened/closed) — no running timer,
 * per spec.
 */
export function EmployeeDashboardPage() {
  const { t, language } = useLanguage();
  const { profile } = useAuth();
  const queryClient = useQueryClient();
  // Memoised: the key is a dependency of `load` below, which the mount effect
  // depends on. A fresh array per render would re-create `load` per render and
  // re-run that effect on every render (a fetch per render).
  const dashboardKey = useMemo(
    () => queryKeys.admin.employeeDashboard(profile?.id),
    [profile?.id],
  );
  const cached = queryClient.getQueryData<any>(dashboardKey);

  const [access, setAccess] = useState(() => cached?.access || false);
  const [loading, setLoading] = useState(() => !cached);
  const [shift, setShift] = useState<EmployeeShift | null>(() => cached?.shift || null);
  const [recentShifts, setRecentShifts] = useState<EmployeeShift[]>(() => cached?.recentShifts || []);
  const [performance, setPerformance] = useState<{ today: { approvals_count: number; revenue_usd: number }; week: { approvals_count: number; revenue_usd: number }; month: { approvals_count: number; revenue_usd: number } } | null>(() => cached?.performance || null);
  const [pendingModules, setPendingModules] = useState<PendingModuleRow[]>(() => cached?.pendingModules || []);
  const [closeSummary, setCloseSummary] = useState<EmployeeShift['summary'] | null>(null);

  const load = useCallback(async (force = false) => {
    setLoading(!queryClient.getQueryData(dashboardKey));
    try {
      if (force) await queryClient.invalidateQueries({ queryKey: dashboardKey });
      const snapshot = await queryClient.fetchQuery({
        ...sensitiveQueryOptions(),
        queryKey: dashboardKey,
        queryFn: async () => {
          const canModerate = (await fin.getMyFinancialAccess()).canModerate;
          if (!canModerate) return { access: false, shift: null, recentShifts: [], performance: null, pendingModules: [] };
          const now = new Date();
          const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          const startOfWeek = new Date(now); startOfWeek.setDate(now.getDate() - now.getDay()); startOfWeek.setHours(0, 0, 0, 0);
          const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
          const [s, recents, today, week, month, modules] = await Promise.all([
            fin.getMyOpenShift(), fin.getMyRecentShifts(5), fin.getMyPerformance(startOfDay),
            fin.getMyPerformance(startOfWeek), fin.getMyPerformance(startOfMonth), fin.getPendingApprovalModules(),
          ]);
          return {
            access: true, shift: s, recentShifts: recents,
            performance: { today, week, month },
            pendingModules: modules.filter((m) => m.pending_count > 0).sort((a, b) => b.pending_count - a.pending_count),
          };
        },
      });
      setAccess(snapshot.access);
      setShift(snapshot.shift);
      setRecentShifts(snapshot.recentShifts);
      setPerformance(snapshot.performance);
      setPendingModules(snapshot.pendingModules);
    } finally {
      setLoading(false);
    }
  }, [dashboardKey, queryClient]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return <div className="min-h-screen flex items-center justify-center bg-background"><Loader2 className="animate-spin text-accent" size={28} /></div>;
  }

  if (!access) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background p-6">
        <div className="text-center max-w-sm">
          <AlertTriangle className="mx-auto mb-3 text-muted-foreground" size={28} />
          <p className="text-sm font-semibold text-foreground">{t('finNoEmployeeAccess') || 'Este painel é apenas para colaboradores'}</p>
          <p className="text-xs text-muted-foreground mt-1">{t('finNoEmployeeAccessDesc') || 'Fala com a administração se precisares de acesso.'}</p>
        </div>
      </div>
    );
  }

  const number = (value: number) => new Intl.NumberFormat(language).format(Math.round(value));
  const firstName = (profile?.full_name ?? '').trim().split(/\s+/)[0] || t('worker') || 'Funcionário';
  const pendingTotal = pendingModules.reduce((sum, m) => sum + m.pending_count, 0);
  const pendingMax = Math.max(0, ...pendingModules.map((m) => m.pending_count));
  const rangeLabel = (key: typeof RANGES[number]) =>
    key === 'today' ? (t('finRangeToday') || 'Hoje') : key === 'week' ? (t('finRangeWeek') || 'Esta semana') : (t('finRangeMonth') || 'Este mês');
  // Oldest first, so the bars read left to right like a calendar.
  const shiftBars = [...recentShifts].reverse().map((s) => ({
    key: s.id,
    label: new Date(s.opened_at).toLocaleDateString(language, { day: 'numeric', month: 'short' }),
    value: s.summary?.total_approvals ?? 0,
  }));

  return (
    <div className="ui-page dash dash-canvas min-h-screen px-4 pb-8 sm:px-6 lg:px-8">
      <div className="max-w-6xl mx-auto">
        <PageHeader backTo="/" title={t('employeeDashboard') || 'Painel do Colaborador'} />
        <DashPage testId="employee-dashboard">
          <DashGreeting text={fillCopy(t(GREETING[dayPart()]), { name: firstName })} subtitle={t('employeeDashboard') || 'Painel do Colaborador'} />
          <DashGrid>
            <ShiftCard shift={shift} loading={false} index={0}
              onChanged={async (summary) => { if (summary) setCloseSummary(summary); await load(true); }} />

            <DashCluster span={4}>
              <DashCard index={1} lift tone="accent" title={t('dashPendingTotal')}
                action={(
                  <Link to="/?tab=postapprovals" className="dash-icon-btn" aria-label={fillCopy(t('dashOpen'), { name: t('dashPendingTotal') })}>
                    <ArrowUpRight size={16} aria-hidden="true" />
                  </Link>
                )}>
                <DashFigure value={pendingTotal} format={number} small />
              </DashCard>
              {RANGES.map((key, index) => (
                <DashCard key={key} index={index + 2} lift title={rangeLabel(key)}>
                  <DashFigure value={performance?.[key].approvals_count ?? 0} format={number} small />
                  <p className="dash-card-desc">{t('finApprovals') || 'aprovações'} · {fin.formatUsd(performance?.[key].revenue_usd ?? 0)}</p>
                </DashCard>
              ))}
            </DashCluster>

            <DashCard span={4} index={5} title={t('dashApprovalsByShift')}>
              {shiftBars.length === 0 ? <p className="dash-empty">{t('adminDashNoData')}</p>
                : <DashBars label={t('dashApprovalsByShift')} format={number} data={shiftBars} />}
            </DashCard>

            <DashCard span={6} index={6} title={t('finPendingModules') || 'Módulos com aprovações pendentes'}>
              {pendingModules.length === 0 ? <p className="dash-empty">{t('dashNothingPending')}</p> : (
                <ul className="dash-rows">
                  {pendingModules.map((m) => {
                    const meta = MODULE_META[m.module];
                    return (
                      <li key={m.module}>
                        <Link to={meta.href} className="dash-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
                          <span className="flex items-center justify-between gap-3">
                            <span className="dash-row-title flex items-center gap-2"><meta.icon size={15} aria-hidden="true" /> {meta.label}</span>
                            <span className="dash-row-value">{number(m.pending_count)} {t('finPendingSuffix') || 'pendentes'}</span>
                          </span>
                          <DashMeter value={m.pending_count} max={pendingMax} label={meta.label} />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </DashCard>

            <DashCard span={6} index={7} title={t('finRecentShifts') || 'Turnos recentes'}>
              {recentShifts.length === 0 ? <p className="dash-empty">{t('adminDashNoData')}</p> : (
                <ul className="dash-rows">
                  {recentShifts.map((s) => (
                    <li key={s.id} className="dash-row">
                      <span className="dash-row-main">
                        <span className="dash-row-title">{new Date(s.opened_at).toLocaleDateString(language)}</span>
                        <span className="dash-row-desc">
                          {new Date(s.opened_at).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })}
                          {s.closed_at && ` – ${new Date(s.closed_at).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })}`}
                        </span>
                      </span>
                      {s.summary && (
                        <span className="text-right">
                          <span className="dash-row-value block">{number(s.summary.total_approvals)} {t('finApprovals') || 'aprovações'}</span>
                          <span className="dash-row-meta block">{fin.formatUsd(s.summary.revenue_generated_usd)}</span>
                        </span>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </DashCard>
          </DashGrid>
        </DashPage>
      </div>

      {/* Post-close work summary (§29) */}
      <AnimatePresence>
        {closeSummary && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setCloseSummary(null)}>
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} className="ui-liquid-dialog w-full max-w-sm p-6 space-y-4 text-center" onClick={(e) => e.stopPropagation()}>
              <CheckCircle2 className="mx-auto text-accent" size={32} />
              <h3 className="text-sm font-semibold text-foreground">{t('finShiftSummaryTitle') || 'Resumo do turno'}</h3>
              <div className="grid grid-cols-2 gap-3 text-left">
                <div className="bg-surface-2 border border-border rounded-sm p-3">
                  <p className="text-xs text-muted-foreground">{t('finApprovals') || 'Aprovações'}</p>
                  <p className="text-lg font-bold text-foreground">{closeSummary.total_approvals}</p>
                </div>
                <div className="bg-surface-2 border border-border rounded-sm p-3">
                  <p className="text-xs text-muted-foreground">{t('finGrossRevenue') || 'Receita'}</p>
                  <p className="text-lg font-bold text-accent">{fin.formatUsd(closeSummary.revenue_generated_usd)}</p>
                </div>
              </div>
              <button onClick={() => setCloseSummary(null)} className="w-full py-2.5 bg-surface-2 border border-border text-foreground rounded-sm text-sm font-semibold hover:bg-border transition-all">
                {t('close') || 'Fechar'}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
