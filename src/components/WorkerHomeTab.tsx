import React, { useCallback, useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { LogIn, LogOut, Loader2, CheckCircle2, X } from 'lucide-react';
import { cn } from '../lib/utils';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import * as fin from '../lib/financeClient';
import type { EmployeeShift, WorkerStats } from '../lib/financeClient';
import { ActivityByPermissionCard, SessionHistoryCard } from './WorkerActivityStats';

/**
 * "Início" — the landing tab for any worker inside the restricted admin
 * panel (/admin), always available regardless of which of the four
 * permissions they hold: their name, an open/close shift clock validated
 * server-side (employee_open_shift/close_shift — see
 * 20260813190000_shifts_for_all_workers.sql, widened from financial_role-only
 * to any active worker), and their own activity — same
 * ActivityByPermissionCard/SessionHistoryCard the admin sees when reviewing
 * this same worker from Financeiro > Colaboradores, so the two views can
 * never show different numbers.
 */
export const WorkerHomeTab: React.FC = () => {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const { profile, user } = useAuth();
  const [shift, setShift] = useState<EmployeeShift | null>(null);
  const [stats, setStats] = useState<WorkerStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [closeConfirmText, setCloseConfirmText] = useState('');

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    try {
      const [s, st] = await Promise.all([
        fin.getMyOpenShift(),
        fin.getWorkerStats(user.id),
      ]);
      setShift(s);
      setStats(st);
    } finally {
      setLoading(false);
    }
  }, [user]);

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
      await load();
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
      addToast(t('finShiftClosedToast') || 'Turno fechado com sucesso.', 'success');
      setCloseModalOpen(false);
      setCloseConfirmText('');
      await load();
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao fechar turno.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-background border border-border rounded-sm p-6">
        <h3 className="text-sm font-semibold text-foreground">
          {t('welcomeWorker') || 'Bem-vindo'}, {profile?.full_name || t('worker') || 'Funcionário'}
        </h3>
        <p className="text-xs text-muted-foreground mt-1">{t('workerHomeDesc') || 'O teu turno e a tua atividade nesta plataforma.'}</p>
      </div>

      {/* Shift card — only opened_at/closed_at are ever stored, no running timer */}
      <div className="bg-background border border-border rounded-sm p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-muted-foreground uppercase tracking-wide">{t('finShift') || 'Turno'}</p>
            {loading ? (
              <div className="h-6 w-24 bg-surface-2 rounded-sm animate-pulse mt-1" />
            ) : (
              <>
                <p className={cn("text-lg font-bold mt-1", shift ? "text-accent" : "text-muted-foreground")}>
                  {shift ? (t('finShiftOpen') || 'Aberto') : (t('finShiftClosed') || 'Fechado')}
                </p>
                {shift && <p className="text-xs text-muted-foreground mt-1">{t('finOpenedAt') || 'Aberto às'} {new Date(shift.opened_at).toLocaleString('pt-PT')}</p>}
              </>
            )}
          </div>
          {!loading && (
            shift ? (
              <button onClick={() => setCloseModalOpen(true)} disabled={busy} className="px-5 py-3 bg-surface-2 border border-border text-foreground rounded-sm text-sm font-semibold hover:bg-border transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                <LogOut size={16} /> {t('finCloseShift') || 'Fechar Turno'}
              </button>
            ) : (
              <button onClick={handleOpen} disabled={busy} className="px-5 py-3 bg-accent text-accent-foreground border border-accent rounded-sm text-sm font-semibold hover:opacity-90 transition-all disabled:opacity-50 flex items-center justify-center gap-2">
                {busy ? <Loader2 size={16} className="animate-spin" /> : <LogIn size={16} />} {t('finOpenShift') || 'Abrir Turno'}
              </button>
            )
          )}
        </div>
      </div>

      <ActivityByPermissionCard stats={stats} loading={loading} />
      <SessionHistoryCard stats={stats} loading={loading} />

      {/* Close-shift confirmation modal — requires typing "Close" exactly, matching /employee's pattern */}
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
                className="w-full py-2.5 bg-accent text-accent-foreground border border-accent rounded-sm text-sm font-semibold hover:opacity-90 transition-all disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                {t('finCloseShift') || 'Fechar Turno'}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};
