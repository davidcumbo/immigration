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
      className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4 lg:p-6"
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
        className={`relative flex max-h-[100dvh] w-full min-w-0 flex-col overflow-hidden rounded-t-sm border border-b-0 border-border bg-surface sm:max-h-[calc(100dvh-2rem)] sm:border-b ${wide ? 'sm:max-w-4xl' : 'sm:max-w-xl'} sm:rounded-sm`}
      >
        <div className="flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-3 py-2 sm:min-h-14 sm:px-5 sm:py-3">
          <h3 className="m-0 min-w-0 truncate text-sm font-bold text-foreground sm:text-base">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-sm border border-border text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50 sm:h-9 sm:w-9"
          >
            <X size={17} />
          </button>
        </div>
        <div className="custom-scrollbar min-h-0 grow overflow-y-auto p-3 sm:p-5 lg:p-6">{children}</div>
        {footer && (
          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-border p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] [&>button]:min-h-9 [&>button]:px-3 [&>button]:text-xs sm:flex-row sm:justify-end sm:p-4 sm:[&>button]:text-sm">
            {footer}
          </div>
        )}
      </motion.div>
    </div>
  );
}
