import React, { createContext, useContext, useState, useCallback } from 'react';
import { ToastContainer } from '../components/ToastContainer';
import { NoticeDialog } from '../components/ui/NoticeDialog';
import { isDuplicateToast, pruneStaleToastKeys, toastDedupeKey } from './toastDedupe';

export type ToastType = 'success' | 'error' | 'info' | 'warning';

export interface Toast {
  id: string;
  message: string;
  type: ToastType;
  duration?: number;
}

type Notice = { title: string; message: string };

interface ToastContextType {
  /** Success/info stay as bottom toasts. Error/warning open a centered glass notice. */
  addToast: (message: string, type: ToastType, duration?: number, title?: string) => void;
  removeToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextType | undefined>(undefined);

const DEFAULT_NOTICE_TITLE: Record<'error' | 'warning', string> = {
  error: 'Aviso',
  warning: 'Aviso',
};

export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [notice, setNotice] = useState<Notice | null>(null);
  // See toastDedupe.ts for what this suppresses and why.
  const recentRef = React.useRef<Map<string, number>>(new Map());

  const removeToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const addToast = useCallback((message: string, type: ToastType, duration = 5000, title?: string) => {
    const dedupeKey = toastDedupeKey(type, message);
    const now = Date.now();
    if (isDuplicateToast(recentRef.current, dedupeKey, now)) {
      return;
    }
    recentRef.current.set(dedupeKey, now);
    pruneStaleToastKeys(recentRef.current, now);

    if (type === 'error' || type === 'warning') {
      setNotice({
        title: (title && title.trim()) || DEFAULT_NOTICE_TITLE[type],
        message,
      });
      return;
    }

    const id = Math.random().toString(36).substring(2, 9);
    setToasts((prev) => [...prev, { id, message, type, duration }]);

    if (duration !== Infinity) {
      setTimeout(() => {
        removeToast(id);
      }, duration);
    }
  }, [removeToast]);

  return (
    <ToastContext.Provider value={{ addToast, removeToast }}>
      {children}
      <ToastContainer toasts={toasts} removeToast={removeToast} />
      <NoticeDialog
        open={Boolean(notice)}
        title={notice?.title ?? ''}
        message={notice?.message ?? ''}
        onDismiss={() => setNotice(null)}
      />
    </ToastContext.Provider>
  );
};

export const useToast = () => {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToast must be used within a ToastProvider');
  }
  return context;
};
