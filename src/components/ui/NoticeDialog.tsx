import { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { useLanguage } from '../../lib/LanguageContext';

/**
 * Blocking glass notice (rate limits, hard failures). Centered above comment/share
 * sheets and below the welcome stamp. One dismiss — Facebook-style.
 */
export function NoticeDialog({
  open,
  title,
  message,
  dismissLabel,
  onDismiss,
}: {
  open: boolean;
  title: string;
  message: string;
  dismissLabel?: string;
  onDismiss: () => void;
}) {
  const { t } = useLanguage();
  const titleId = useId();
  const dismissRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return undefined;
    dismissRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onDismiss();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onDismiss]);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[10900] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onDismiss}
            className="absolute inset-0 bg-black/70 backdrop-blur-sm"
          />
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby={titleId}
            className="ui-card ui-card--flush ui-card--padded ui-liquid-dialog ui-liquid--dark relative w-full max-w-sm text-center"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 id={titleId} className="ui-section-label mb-2">
              {title}
            </h3>
            <p className="ui-row-desc mb-5 whitespace-pre-wrap">{message}</p>
            <button
              ref={dismissRef}
              type="button"
              onClick={onDismiss}
              className="ui-pill ui-pill--keep-label w-full"
            >
              {dismissLabel ?? (t('close') || 'Fechar')}
            </button>
          </motion.div>
        </div>
      )}
    </AnimatePresence>,
    document.body,
  );
}

export default NoticeDialog;
