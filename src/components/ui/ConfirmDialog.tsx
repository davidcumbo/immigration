import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';

interface ConfirmDialogProps {
  open: boolean;
  title: string;
  /** What happens, in one or two sentences — the consequence, not a question repeated. */
  message: string;
  confirmLabel: string;
  /** What declining does, when "Cancelar" would not say it (e.g. "Manter em aberto"). */
  cancelLabel?: string;
  /** A destructive action (delete, remove, leave): the platform's danger pill. */
  destructive?: boolean;
  /** The action is running: both buttons wait, and the dialog cannot be dismissed. */
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * The platform's confirmation, in place of the browser's `confirm()` — the same glass card as
 * every other dialog, in the reader's language, with the consequence spelled out. Portaled to
 * <body> (a transformed ancestor would otherwise trap the fixed overlay), focuses "Cancelar"
 * so Enter never confirms by accident, and closes on Escape or a tap outside unless busy.
 */
export function ConfirmDialog({
  open, title, message, confirmLabel, cancelLabel, destructive = false, busy = false, onConfirm, onCancel,
}: ConfirmDialogProps) {
  const { t } = useLanguage();
  const titleId = useId();
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    cancelRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && !busy) onCancel(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, busy, onCancel]);

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[10000] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => { if (!busy) onCancel(); }}
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="ui-card ui-card--flush ui-card--padded ui-liquid-dialog relative w-full max-w-sm text-center"
          >
            <h3 id={titleId} className="ui-section-label">{title}</h3>
            <p className="ui-row-desc mb-4">{message}</p>
            <div className="flex gap-3">
              <button
                ref={cancelRef}
                type="button"
                onClick={onCancel}
                disabled={busy}
                className="ui-pill ui-pill--keep-label flex-1 disabled:opacity-50"
              >
                {cancelLabel ?? (t('cancel') || 'Cancelar')}
              </button>
              <button
                type="button"
                onClick={onConfirm}
                disabled={busy}
                className={`ui-pill ${destructive ? 'ui-pill--danger' : 'ui-pill--primary'} ui-pill--keep-label flex-1 disabled:opacity-50`}
              >
                {busy ? <Loader2 size={16} className="animate-spin" /> : confirmLabel}
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export default ConfirmDialog;
