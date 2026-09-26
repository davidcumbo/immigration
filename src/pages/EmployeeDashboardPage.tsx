import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { motion, AnimatePresence } from 'motion/react';
import {
  Loader2, Clock, TrendingUp, CheckCircle2, AlertTriangle, LogIn, LogOut, X,
  Building2, Home, Utensils, FileText, Bell,
} from 'lucide-react';
import { cn } from '../lib/utils';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { Avatar } from '../components/Avatar';
import * as fin from '../lib/financeClient';
import type { EmployeeShift, PendingModuleRow } from '../lib/financeClient';
import { useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { PageHeader } from '../components/ui/PageHeader';

const MODULE_META: Record<PendingModuleRow['module'], { label: string; icon: React.ElementType; href: string }> = {
  accommodations: { label: 'Alojamentos', icon: Home, href: '/admin?tab=postapprovals' },
  businesses: { label: 'Páginas de Negócio', icon: Building2, href: '/admin?tab=postapprovals' },
  services: { label: 'Serviços', icon: Utensils, href: '/admin?tab=postapprovals' },
  menus: { label: 'Menus', icon: Utensils, href: '/admin?tab=postapprovals' },
  posts: { label: 'Publicações', icon: FileText, href: '/admin?tab=postapprovals' },
};

/**
 * The employee-facing dashboard (§10-13, §29): shift open/close, this
 * period's performance, recently approved items, and a priority list of
 * modules with pending approvals. Deliberately shows only two timestamps for
 * a shift (opened/closed) — no running timer, per spec.
 */
export function EmployeeDashboardPage() {
  const { t } = useLanguage();
  const { addToast } = useToast();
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
  const [busy, setBusy] = useState(false);
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [closeConfirmText, setCloseConfirmText] = useState('');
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

  const handleOpen = async () => {
    setBusy(true);
    try {
      const result = await fin.openShift();
      if (!result.ok) {
        addToast(t('finShiftAlreadyOpen') || 'Já tens um turno aberto.', 'error');
        return;
      }
      addToast(t('finShiftOpenedToast') || 'Turno aberto com sucesso.', 'success');
      await load(true);
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao abrir turno.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleClose = async () => {
    setBusy(true);
    try {
      const result = await fin.closeShift();
      if (!result.ok) {
        addToast(t('finNoOpenShift') || 'Não tens nenhum turno aberto.', 'error');
        setCloseModalOpen(false);
        return;
      }
      setCloseSummary(result.summary ?? null);
      addToast(t('finShiftClosedToast') || 'Turno fechado com sucesso.', 'success');
      setCloseModalOpen(false);
      setCloseConfirmText('');
      await load(true);
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao fechar turno.', 'error');
    } finally {
      setBusy(false);
    }
  };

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

  return (
    <div className="ui-page min-h-screen bg-background px-4 pb-8 sm:px-6 lg:px-8">
      <div className="max-w-4xl mx-auto space-y-6">
        <PageHeader backTo="/" title={t('employeeDashboard') || 'Painel do Colaborador'} />
        <div className="flex items-center gap-4">
          <div className="w-14 h-14 rounded-sm overflow-hidden border border-border shrink-0">
            <Avatar src={profile?.avatar_url} className="w-full h-full object-cover" />
          </div>
          <div>
            <h1 className="text-lg font-bold text-foreground">{profile?.full_name || t('employeeDashboard') || 'Painel do Colaborador'}</h1>
          </div>
        </div>

        {/* Shift card */}
        <div className="bg-surface border border-border rounded-sm p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t('finShift') || 'Turno'}</p>
              <p className={cn("text-lg font-bold mt-1", shift ? "text-accent" : "text-muted-foreground")}>
                {shift ? (t('finShiftOpen') || 'Aberto') : (t('finShiftClosed') || 'Fechado')}
              </p>
              {shift && <p className="text-xs text-muted-foreground mt-1">{t('finOpenedAt') || 'Aberto às'} {new Date(shift.opened_at).toLocaleString('pt-PT')}</p>}
            </div>
            {shift ? (
              <button onClick={() => setCloseModalOpen(true)} disabled={busy} className="px-5 py-3 bg-surface-2 border border-border text-foreground rounded-sm text-sm font-semibold hover:bg-border transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                <LogOut size={16} /> {t('finCloseShift') || 'Fechar Turno'}
              </button>
            ) : (
              <button onClick={handleOpen} disabled={busy} className="px-5 py-3 bg-cta text-cta-foreground border border-cta rounded-sm text-sm font-semibold hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                {busy ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />} {t('finOpenShift') || 'Abrir Turno'}
              </button>
            )}
          </div>
        </div>

        {/* Priority modules */}
        {pendingModules.length > 0 && (
          <div className="bg-surface border border-border rounded-sm p-6">
            <h2 className="text-sm font-semibold text-foreground mb-4 flex items-center gap-2"><Bell size={15} className="text-accent" /> {t('finPendingModules') || 'Módulos com aprovações pendentes'}</h2>
            <div className="grid sm:grid-cols-2 gap-3">
              {pendingModules.map((m) => {
                const meta = MODULE_META[m.module];
                return (
                  <Link key={m.module} to={meta.href} className="flex items-center justify-between p-3 bg-red-500/10 border border-red-500/30 rounded-sm hover:bg-red-500/15 transition-colors">
                    <span className="flex items-center gap-2 text-xs font-semibold text-foreground"><meta.icon size={14} className="text-red-400" /> {meta.label}</span>
                    <span className="text-sm font-bold text-red-400">{m.pending_count} {t('finPendingSuffix') || 'pendentes'}</span>
                  </Link>
                );
              })}
            </div>
          </div>
        )}

        {/* Performance */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {(['today', 'week', 'month'] as const).map((key) => (
            <div key={key} className="bg-surface border border-border rounded-sm p-5">
              <div className="flex items-center gap-2 mb-3 text-muted-foreground">
                <TrendingUp size={14} />
                <span className="text-xs font-semibold">
                  {key === 'today' ? (t('finRangeToday') || 'Hoje') : key === 'week' ? (t('finRangeWeek') || 'Esta semana') : (t('finRangeMonth') || 'Este mês')}
                </span>
              </div>
              <p className="text-xl font-bold text-foreground">{performance?.[key].approvals_count ?? 0}</p>
              <p className="text-xs text-muted-foreground">{t('finApprovals') || 'aprovações'}</p>
              <p className="text-sm font-bold text-accent mt-2">{fin.formatUsd(performance?.[key].revenue_usd ?? 0)}</p>
            </div>
          ))}
        </div>

        {/* Recent shifts */}
        {recentShifts.length > 0 && (
          <div className="bg-surface border border-border rounded-sm overflow-hidden">
            <div className="p-5 border-b border-border"><h2 className="text-sm font-semibold text-foreground">{t('finRecentShifts') || 'Turnos recentes'}</h2></div>
            <div className="divide-y divide-border">
              {recentShifts.map((s) => (
                <div key={s.id} className="p-4 flex items-center justify-between text-xs">
                  <div>
                    <p className="font-semibold text-foreground">{new Date(s.opened_at).toLocaleDateString('pt-PT')}</p>
                    <p className="text-muted-foreground">
                      {new Date(s.opened_at).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}
                      {s.closed_at && ` – ${new Date(s.closed_at).toLocaleTimeString('pt-PT', { hour: '2-digit', minute: '2-digit' })}`}
                    </p>
                  </div>
                  {s.summary && (
                    <div className="text-right">
                      <p className="font-bold text-foreground">{s.summary.total_approvals} {t('finApprovals') || 'aprovações'}</p>
                      <p className="text-accent font-semibold">{fin.formatUsd(s.summary.revenue_generated_usd)}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Close-shift confirmation modal — requires typing "Close" exactly, per spec */}
      <AnimatePresence>
        {closeModalOpen && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setCloseModalOpen(false)}>
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} className="bg-background border border-border rounded-sm w-full max-w-sm p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-foreground">{t('finCloseShiftConfirmTitle') || 'Confirmar fecho de turno'}</h3>
                <button onClick={() => setCloseModalOpen(false)} className="p-1.5 hover:bg-surface-2 rounded-sm text-muted-foreground"><X size={16} /></button>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {t('finCloseShiftConfirmDesc') || 'Escreve exatamente'} <span className="font-bold text-foreground">Close</span> {t('finCloseShiftConfirmDesc2') || 'para confirmar.'}
              </p>
              <input
                value={closeConfirmText} onChange={(e) => setCloseConfirmText(e.target.value)}
                placeholder="Close"
                className="w-full bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent"
              />
              <button
                onClick={handleClose}
                disabled={closeConfirmText !== 'Close' || busy}
                className="w-full py-2.5 bg-cta text-cta-foreground border border-cta rounded-sm text-sm font-semibold hover:opacity-90 transition-all disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                {t('finCloseShift') || 'Fechar Turno'}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Post-close work summary (§29) */}
      <AnimatePresence>
        {closeSummary && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setCloseSummary(null)}>
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} className="bg-background border border-border rounded-sm w-full max-w-sm p-6 space-y-4 text-center" onClick={(e) => e.stopPropagation()}>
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
