import React from 'react';
import { motion } from 'motion/react';
import { X } from 'lucide-react';

/** Modal shell for the Community Management dialogs, matching the platform's
 *  existing overlay pattern (fixed inset, blurred backdrop, motion in/out) with
 *  the current `rounded-sm` surface treatment. */
export function CommunityModal({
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
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center sm:p-6">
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
        className={`relative w-full ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'} max-h-[90vh] flex flex-col bg-surface border border-border rounded-t-sm sm:rounded-sm`}
      >
        <div className="flex items-center justify-between gap-4 p-5 border-b border-border shrink-0">
          <h3 className="text-base font-semibold text-foreground truncate">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="w-8 h-8 shrink-0 flex items-center justify-center rounded-sm hover:bg-foreground/5 transition-colors text-muted-foreground hover:text-foreground"
          >
            <X size={18} />
          </button>
        </div>
        <div className="p-5 overflow-y-auto grow">{children}</div>
        {footer && <div className="p-5 border-t border-border shrink-0 flex gap-3">{footer}</div>}
      </motion.div>
    </div>
  );
}
