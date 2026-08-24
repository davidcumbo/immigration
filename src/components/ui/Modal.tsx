import React, { useEffect } from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';

/**
 * Shared modal shell: fixed inset, blurred backdrop, bottom sheet on mobile /
 * centered on desktop, `rounded-sm` surface. Used platform-wide so every
 * dialog — Community Management's, calendar export, anything future — looks
 * and behaves the same way.
 */
export function Modal({
  title,
  onClose,
  children,
  footer,
  wide,
}: {
  title: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKeyDown);
    document.body.style.overflow = 'hidden';
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
    };
  }, [onClose]);

  return (
    // stopPropagation here, not on the backdrop: a click still reaches the
    // backdrop's own onClose below (that fires first, as the actual target —
    // stopping the event afterward only blocks it from going further up). This
    // is what keeps a modal opened from inside a clickable row (a <Link> card,
    // a row with its own onClick) from also triggering that row's own handler,
    // since React re-bubbles through the component tree even out of a portal.
    <div
      className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-6"
      onClick={(e) => e.stopPropagation()}
    >
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/80 backdrop-blur-sm"
      />
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 24 }}
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        className={`relative flex max-h-[94vh] w-full flex-col overflow-hidden border border-border bg-surface shadow-2xl sm:max-h-[90vh] ${wide ? 'sm:max-w-4xl' : 'sm:max-w-xl'} rounded-t-xl sm:rounded-xl`}
      >
        <div className="flex shrink-0 items-center justify-between gap-4 border-b border-border px-5 py-4 sm:px-6 sm:py-5">
          <h3 className="m-0 truncate text-lg font-bold text-foreground">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50"
          >
            <X size={18} />
          </button>
        </div>
        <div className="custom-scrollbar grow overflow-y-auto p-5 sm:p-6">{children}</div>
        {footer && <div className="flex shrink-0 flex-col-reverse gap-3 border-t border-border p-5 sm:flex-row sm:justify-end sm:p-6">{footer}</div>}
      </motion.div>
    </div>
  );
}
