import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CheckCircle2, Loader2, LogIn, LogOut, X } from 'lucide-react';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import * as fin from '../lib/financeClient';
import type { EmployeeShift } from '../lib/financeClient';
import { DashCard } from '../dashboard/DashKit';

/**
 * The shift clock of the staff dashboards (the worker's home tab and the employee panel): open or
 * closed, when it opened, and the one button. The server validates both moves
 * (employee_open_shift / employee_close_shift); only opened_at and closed_at are ever stored, so
 * there is no running timer. Closing asks to type "Close" exactly, the employee panel's rule.
 */
export const ShiftCard: React.FC<{
  shift: EmployeeShift | null;
  loading: boolean;
  index: number;
  /** After a shift opens or closes; a close hands over the shift's work summary. */
  onChanged: (summary?: EmployeeShift['summary'] | null) => void | Promise<void>;
}> = ({ shift, loading, index, onChanged }) => {
  const { t, language } = useLanguage();
  const { addToast } = useToast();
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [confirmText, setConfirmText] = useState('');

  const open = async () => {
    setBusy(true);
    try {
      const result = await fin.openShift();
      if (!result.ok) {
        addToast(t('finShiftAlreadyOpen') || 'Já tens um turno aberto.', 'error');
        return;
      }
      addToast(t('finShiftOpenedToast') || 'Turno aberto com sucesso.', 'success');
      await onChanged();
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao abrir turno.', 'error');
    } finally {
      setBusy(false);
    }
  };

  const close = async () => {
    setBusy(true);
    try {
      const result = await fin.closeShift();
      if (!result.ok) {
        addToast(t('finNoOpenShift') || 'Não tens nenhum turno aberto.', 'error');
        setConfirming(false);
        return;
      }
      addToast(t('finShiftClosedToast') || 'Turno fechado com sucesso.', 'success');
      setConfirming(false);
      setConfirmText('');
      await onChanged(result.summary ?? null);
    } catch (err: any) {
      addToast(err?.message || t('finGenericError') || 'Erro ao fechar turno.', 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <DashCard span={4} index={index} lift title={t('finShift') || 'Turno'}
        action={!loading && (
          <span className={shift ? 'dash-chip dash-chip--good' : 'dash-chip'}>
            {shift ? (t('finShiftOpen') || 'Aberto') : (t('finShiftClosed') || 'Fechado')}
          </span>
        )}>
        {loading ? <div className="dash-skeleton" style={{ height: 96 }} /> : (
          <>
            <p className="dash-figure">
              {shift ? new Date(shift.opened_at).toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' }) : '—'}
            </p>
            <p className="dash-card-desc">
              {shift
                ? `${t('finOpenedAt') || 'Aberto às'} ${new Date(shift.opened_at).toLocaleString(language)}`
                : (t('finShiftClosed') || 'Fechado')}
            </p>
            <div className="dash-actions">
              {shift ? (
                <button type="button" className="dash-btn" onClick={() => setConfirming(true)} disabled={busy}>
                  <LogOut size={16} aria-hidden="true" /> {t('finCloseShift') || 'Fechar Turno'}
                </button>
              ) : (
                <button type="button" className="dash-btn dash-btn--ink" onClick={() => void open()} disabled={busy}>
                  {busy ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <LogIn size={16} aria-hidden="true" />} {t('finOpenShift') || 'Abrir Turno'}
                </button>
              )}
            </div>
          </>
        )}
      </DashCard>

      <AnimatePresence>
        {confirming && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[10000] bg-black/60 backdrop-blur-sm flex items-center justify-center p-4" onClick={() => setConfirming(false)}>
            <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} className="ui-liquid-dialog w-full max-w-sm p-6 space-y-4" onClick={(e) => e.stopPropagation()}>
              <div className="flex items-center justify-between">
                <h3 className="ui-section-label">{t('finCloseShiftConfirmTitle') || 'Confirmar fecho de turno'}</h3>
                <button type="button" onClick={() => setConfirming(false)} className="p-1.5 hover:bg-surface-2 rounded-sm text-muted-foreground" aria-label={t('close') || 'Fechar'}><X size={16} /></button>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                {t('finCloseShiftConfirmDesc') || 'Escreve exatamente'} <span className="font-bold text-foreground">Close</span> {t('finCloseShiftConfirmDesc2') || 'para confirmar.'}
              </p>
              <input
                value={confirmText} onChange={(e) => setConfirmText(e.target.value)}
                placeholder="Close"
                className="w-full bg-surface border border-border rounded-sm px-3 py-2 text-sm outline-none focus:border-accent"
              />
              <button
                type="button"
                onClick={() => void close()}
                disabled={confirmText !== 'Close' || busy}
                className="w-full py-2.5 bg-cta text-cta-foreground border border-cta rounded-sm text-sm font-semibold hover:opacity-90 transition-all disabled:opacity-40 flex items-center justify-center gap-2"
              >
                {busy ? <Loader2 size={14} className="animate-spin" /> : <CheckCircle2 size={14} />}
                {t('finCloseShift') || 'Fechar Turno'}
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};
