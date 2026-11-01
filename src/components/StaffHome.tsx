import React, { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { motion, AnimatePresence } from 'motion/react';
import { ArrowUpRight, Building2, CheckCircle2, FileText, Home, Utensils } from 'lucide-react';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { fillCopy } from '../lib/bookingTime';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import * as fin from '../lib/financeClient';
import type { EmployeeShift, PendingModuleRow, WorkerStats } from '../lib/financeClient';
import { workerActivityRows } from './WorkerActivityStats';
import { ShiftCard } from './ShiftCard';
import { CardPaymentsAttention } from './AdminCardPayments';
import {
  DashBars, DashCard, DashCluster, DashFigure, DashGreeting, DashGrid, DashMeter, DashPage, dayPart,
} from '../dashboard/DashKit';

const MODULE_META: Record<PendingModuleRow['module'], { label: string; icon: React.ElementType }> = {
  accommodations: { label: 'Alojamentos', icon: Home },
  businesses: { label: 'Páginas de Negócio', icon: Building2 },
  services: { label: 'Serviços', icon: Utensils },
  menus: { label: 'Menus', icon: Utensils },
  posts: { label: 'Publicações', icon: FileText },
};
const GREETING = { morning: 'dashGreetingMorning', afternoon: 'dashGreetingAfternoon', evening: 'dashGreetingEvening' } as const;
const RANGES = ['today', 'week', 'month'] as const;
type Performance = Record<typeof RANGES[number], { approvals_count: number; revenue_usd: number }>;

interface StaffHomeData {
  shift: EmployeeShift | null;
  /** Workers only: what they did under each permission and when they signed in. */
  stats: WorkerStats | null;
  /** Whoever may moderate (fin_can_moderate): the queues, their performance and their shifts. */
  work: { performance: Performance; pendingModules: PendingModuleRow[]; recentShifts: EmployeeShift[] } | null;
}

async function loadStaffHome(userId: string, isWorker: boolean): Promise<StaffHomeData> {
  const [access, shift, stats] = await Promise.all([
    fin.getMyFinancialAccess(),
    fin.getMyOpenShift(),
    isWorker ? fin.getWorkerStats(userId) : Promise.resolve(null),
  ]);
  if (!access.canModerate) return { shift, stats, work: null };
  const now = new Date();
  const startOfDay = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  // Weeks start on Monday, as the employee roster counts them (date_trunc('week')).
  const startOfWeek = new Date(startOfDay); startOfWeek.setDate(startOfDay.getDate() - ((startOfDay.getDay() + 6) % 7));
  const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
  const [recentShifts, today, week, month, modules] = await Promise.all([
    fin.getMyRecentShifts(5), fin.getMyPerformance(startOfDay), fin.getMyPerformance(startOfWeek),
    fin.getMyPerformance(startOfMonth), fin.getPendingApprovalModules(),
  ]);
  return {
    shift,
    stats,
    work: {
      performance: { today, week, month },
      pendingModules: modules.filter((m) => m.pending_count > 0).sort((a, b) => b.pending_count - a.pending_count),
      recentShifts,
    },
  };
}

/**
 * Every staff member's home, one page for what used to be two (the owner, 2026-10-25: "as páginas
 * e funcionalidades repetidas devem ser unificadas"): the worker's "Início" in the console and the
 * employee panel (/employee). The shift clock for everyone; the approval queues, performance and
 * recent shifts for whoever may moderate; the activity per permission and the sign-ins for a worker
 * — read once, in one cache entry. Nothing here grants anything: every number comes from functions
 * that check the caller themselves.
 */
export const StaffHome: React.FC<{ approvalsHref: string; cardPaymentsHref?: string }> = ({ approvalsHref, cardPaymentsHref = '/?tab=credits' }) => {
  const { t, language } = useLanguage();
  const { profile, user, worker } = useAuth();
  const queryClient = useQueryClient();
  const userId = user?.id;
  const isWorker = Boolean(worker);
  const key = queryKeys.admin.employeeDashboard(userId);
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: key,
    queryFn: () => loadStaffHome(userId ?? '', isWorker),
    enabled: Boolean(userId),
  });
  const [closeSummary, setCloseSummary] = useState<EmployeeShift['summary'] | null>(null);
  const data = query.data;
  const loading = !data;

  const number = (value: number) => new Intl.NumberFormat(language).format(Math.round(value));
  const firstName = (profile?.full_name ?? '').trim().split(/\s+/)[0] || t('worker') || 'Funcionário';
  const rows = workerActivityRows(data?.stats ?? null);
  const work = data?.work ?? null;
  const pendingTotal = work ? work.pendingModules.reduce((sum, m) => sum + m.pending_count, 0) : 0;
  const pendingMax = work ? Math.max(0, ...work.pendingModules.map((m) => m.pending_count)) : 0;
  const rangeLabel = (range: typeof RANGES[number]) =>
    range === 'today' ? (t('finRangeToday') || 'Hoje') : range === 'week' ? (t('finRangeWeek') || 'Esta semana') : (t('finRangeMonth') || 'Este mês');
  // Oldest first, so the bars read left to right like a calendar.
  const shiftBars = work ? [...work.recentShifts].reverse().map((s) => ({
    key: s.id,
    label: new Date(s.opened_at).toLocaleDateString(language, { day: 'numeric', month: 'short' }),
    value: s.summary?.total_approvals ?? 0,
  })) : [];
  const activityBars = rows.map((row) => ({ key: row.key, label: t(row.labelKey) || row.fallback, value: row.total }));
  const approvals = rows.find((row) => row.outcomes)?.outcomes;
  const sessions = data?.stats?.recent_logins ?? [];
  let order = 1;
  const next = () => order++;

  const workerFigures = [
    { key: 'actions', label: t('dashActions'), value: rows.reduce((sum, row) => sum + row.total, 0) },
    { key: 'approved', label: t('dashApproved'), value: approvals?.approved ?? 0 },
    { key: 'rejected', label: t('dashRejected'), value: approvals?.rejected ?? 0 },
    { key: 'sessions', label: t('dashSignIns'), value: sessions.length },
  ];

  const activityCard = (span: 4 | 6) => (
    <DashCard key="activity" span={span} index={next()} title={t('activityByPermission') || 'Atividade por permissão'}>
      {loading ? <div className="dash-skeleton" style={{ height: 170 }} />
        : activityBars.length === 0 ? <p className="dash-empty">{t('noActivityYet') || 'Ainda sem atividade registada.'}</p>
          : <DashBars label={t('activityByPermission') || 'Atividade por permissão'} format={number} data={activityBars} />}
    </DashCard>
  );

  if (data && !work && !isWorker) {
    return (
      <DashPage testId="staff-home">
        <p className="dash-empty">{t('finNoEmployeeAccess') || 'Este painel é apenas para colaboradores'}</p>
      </DashPage>
    );
  }

  return (
    <DashPage testId="staff-home">
      <DashGreeting text={fillCopy(t(GREETING[dayPart()]), { name: firstName })}
        subtitle={t('workerHomeDesc') || 'O teu turno e a tua atividade nesta plataforma.'} />
      <DashGrid>
        {/* Whoever may moderate sees a card payment that needs a person here, in red; the card says nothing otherwise. */}
        {work && <CardPaymentsAttention href={cardPaymentsHref} />}
        <ShiftCard shift={data?.shift ?? null} loading={loading} index={0}
          onChanged={async (summary) => {
            if (summary) setCloseSummary(summary);
            await queryClient.invalidateQueries({ queryKey: key });
          }} />

        <DashCluster span={4}>
          {work ? (
            <>
              <DashCard index={next()} lift tone="accent" title={t('dashPendingTotal')}
                action={(
                  <Link to={approvalsHref} className="dash-icon-btn" aria-label={fillCopy(t('dashOpen'), { name: t('dashPendingTotal') })}>
                    <ArrowUpRight size={16} aria-hidden="true" />
                  </Link>
                )}>
                <DashFigure value={pendingTotal} format={number} small />
              </DashCard>
              {RANGES.map((range) => (
                <DashCard key={range} index={next()} lift title={rangeLabel(range)}>
                  <DashFigure value={work.performance[range].approvals_count} format={number} small />
                  <p className="dash-card-desc">{t('finApprovals') || 'aprovações'} · {fin.formatUsd(work.performance[range].revenue_usd)}</p>
                </DashCard>
              ))}
            </>
          ) : workerFigures.map((figure, index) => (
            <DashCard key={figure.key} index={next()} lift tone={index === 0 ? 'accent' : 'default'} title={figure.label}>
              {loading ? <div className="dash-skeleton" style={{ height: 28 }} /> : <DashFigure value={figure.value} format={number} small />}
            </DashCard>
          ))}
        </DashCluster>

        {work ? (
          <DashCard span={4} index={next()} title={t('dashApprovalsByShift')}>
            {shiftBars.length === 0 ? <p className="dash-empty">{t('adminDashNoData')}</p>
              : <DashBars label={t('dashApprovalsByShift')} format={number} data={shiftBars} />}
          </DashCard>
        ) : activityCard(4)}

        {work && (
          <>
            <DashCard span={6} index={next()} title={t('finPendingModules') || 'Módulos com aprovações pendentes'}>
              {work.pendingModules.length === 0 ? <p className="dash-empty">{t('dashNothingPending')}</p> : (
                <ul className="dash-rows">
                  {work.pendingModules.map((m) => {
                    const meta = MODULE_META[m.module];
                    return (
                      <li key={m.module}>
                        <Link to={approvalsHref} className="dash-row" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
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
            <DashCard span={6} index={next()} title={t('finRecentShifts') || 'Turnos recentes'}>
              {work.recentShifts.length === 0 ? <p className="dash-empty">{t('adminDashNoData')}</p> : (
                <ul className="dash-rows">
                  {work.recentShifts.map((s) => (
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
          </>
        )}

        {isWorker && work && activityCard(6)}
        {isWorker && (
          <DashCard span={work ? 6 : 12} index={next()} title={t('sessionHistory') || 'Histórico de Sessões'}>
            {loading ? <div className="dash-skeleton" style={{ height: 120 }} />
              : sessions.length === 0 ? <p className="dash-empty">{t('neverLoggedIn') || 'Nunca iniciou sessão.'}</p> : (
                <ul className="dash-rows">
                  {sessions.map((session, index) => (
                    <li key={index} className="dash-row">
                      <span className="dash-row-main">
                        <span className="dash-row-title">{new Date(session.logged_in_at).toLocaleString(language)}</span>
                        {session.user_agent && <span className="dash-row-desc">{session.user_agent}</span>}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
          </DashCard>
        )}
      </DashGrid>

      {/* The work summary when a shift closes (§29). */}
      <AnimatePresence>
        {closeSummary && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setCloseSummary(null)}>
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} role="dialog" aria-modal="true"
              aria-label={t('finShiftSummaryTitle') || 'Resumo do turno'} className="dash-dialog ui-liquid-dialog w-full max-w-sm space-y-4 p-6 text-center sm:p-8" onClick={(e) => e.stopPropagation()}>
              <CheckCircle2 className="dash-good-text mx-auto" size={32} aria-hidden="true" />
              <h3 className="dash-dialog-title" style={{ margin: 0, padding: 0 }}>{t('finShiftSummaryTitle') || 'Resumo do turno'}</h3>
              <div className="grid grid-cols-2 gap-3 text-left">
                <div className="dash-tile">
                  <span className="dash-tile-label">{t('finApprovals') || 'Aprovações'}</span>
                  <span className="dash-tile-value dash-tile-value--lg">{closeSummary.total_approvals}</span>
                </div>
                <div className="dash-tile">
                  <span className="dash-tile-label">{t('finGrossRevenue') || 'Receita'}</span>
                  <span className="dash-tile-value dash-tile-value--lg">{fin.formatUsd(closeSummary.revenue_generated_usd)}</span>
                </div>
              </div>
              <button type="button" onClick={() => setCloseSummary(null)} className="dash-btn dash-btn--ink w-full">
                {t('close') || 'Fechar'}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </DashPage>
  );
};
