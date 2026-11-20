import React from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { usePlatformReducedMotion } from './ui/PlatformMotion';
import { CheckCircle2, AlertCircle, Info, AlertTriangle, X } from 'lucide-react';
import { Toast, ToastType } from '../lib/ToastContext';
import { cn } from '../lib/utils';
import { motionDurations, motionSprings } from '../lib/motion';

interface ToastContainerProps {
  toasts: Toast[];
  removeToast: (id: string) => void;
}

export const ToastContainer: React.FC<ToastContainerProps> = ({ toasts, removeToast }) => {
  return (
    {/* Success/info only — errors use NoticeDialog above comment sheets. */}
    <div className="fixed bottom-[max(1.5rem,env(safe-area-inset-bottom))] left-3 right-3 z-[10900] flex flex-col gap-3 pointer-events-none sm:left-auto sm:right-6 sm:bottom-6 sm:max-w-md">
      <AnimatePresence mode="popLayout">
        {toasts.map((toast) => (
          <ToastItem key={toast.id} toast={toast} onRemove={() => removeToast(toast.id)} />
        ))}
      </AnimatePresence>
    </div>
  );
};

const ToastItem: React.FC<{ toast: Toast; onRemove: () => void }> = ({ toast, onRemove }) => {
  const reduceMotion = usePlatformReducedMotion();
  const icons = {
    success: <CheckCircle2 className="text-accent" size={20} />,
    error: <AlertCircle className="text-error" size={20} />,
    info: <Info className="text-accent" size={20} />,
    warning: <AlertTriangle className="text-error" size={20} />,
  };

  // Errors and warnings are red (owner's rule, 2026-10-05). On the solid surface, not a tint:
  // red text on a translucent red/blurred backdrop can drop below AA contrast.
  const bgColors = {
    success: 'bg-accent/10 border-accent/20',
    error: 'bg-surface border-error',
    info: 'bg-blue-500/10 border-blue-500/20',
    warning: 'bg-surface border-error',
  };

  const textColors = {
    success: 'font-medium text-foreground',
    error: 'font-semibold text-error',
    info: 'font-medium text-foreground',
    warning: 'font-semibold text-error',
  };

  return (
    <motion.div
      layout={!reduceMotion}
      initial={{ opacity: 0, x: reduceMotion ? 0 : 14, scale: reduceMotion ? 1 : 0.985 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: reduceMotion ? 0 : 8, scale: reduceMotion ? 1 : 0.99, transition: { duration: motionDurations.fast, ease: 'easeIn' } }}
      transition={reduceMotion ? { duration: motionDurations.fast } : { ...motionSprings.control, opacity: { duration: motionDurations.fast }, layout: motionSprings.control }}
      className={cn(
        "pointer-events-auto flex items-center gap-3 px-4 py-3 rounded-xl border backdrop-blur-md min-w-[300px] max-w-md",
        bgColors[toast.type]
      )}
    >
      <div className="flex-shrink-0">{icons[toast.type]}</div>
      <p className={cn('text-sm flex-grow', textColors[toast.type])}>{toast.message}</p>
      <button 
        onClick={onRemove}
        className="flex-shrink-0 p-1 hover:bg-foreground/10 rounded-full transition-colors text-foreground/50 hover:text-foreground"
      >
        <X size={16} />
      </button>
    </motion.div>
  );
};
