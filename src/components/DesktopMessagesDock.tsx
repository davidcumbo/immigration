import React, { lazy, Suspense, useEffect, useState } from 'react';
import { ChevronDown, Maximize2, MessageSquare, X } from 'lucide-react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import {
  DESKTOP_MESSAGES_EVENT,
  getSameOriginMessagesTarget,
  type DesktopMessagesRequest,
} from '../lib/desktopMessages';
import { cn } from '../lib/utils';

const DockMessagesPage = lazy(() => import('../pages/MessagesPage').then((module) => ({
  default: module.MessagesPage,
})));

/** Reuses the inbox in a Reddit-style desktop dock without changing mobile routing. */
export function DesktopMessagesDock() {
  const { session } = useAuth();
  const { t } = useLanguage();
  const location = useLocation();
  const navigate = useNavigate();
  const [target, setTarget] = useState('/messages');
  const [instance, setInstance] = useState(0);
  const [open, setOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);

  useEffect(() => {
    if (!session || location.pathname === '/messages') {
      setOpen(false);
      return;
    }

    const show = (nextTarget: string) => {
      setTarget(nextTarget);
      setInstance((value) => value + 1);
      setMinimized(false);
      setOpen(true);
    };
    const onRequest = (event: Event) => {
      const detail = (event as CustomEvent<DesktopMessagesRequest>).detail;
      show(detail?.target || '/messages');
    };
    const onDocumentClick = (event: MouseEvent) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const element = event.target instanceof Element ? event.target : null;
      const anchor = element?.closest<HTMLAnchorElement>('a[href]');
      if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
      if (!(window.matchMedia?.('(min-width: 768px)').matches ?? window.innerWidth >= 768)) return;
      const nextTarget = getSameOriginMessagesTarget(anchor.href, window.location.origin);
      if (!nextTarget) return;
      event.preventDefault();
      show(nextTarget);
    };

    window.addEventListener(DESKTOP_MESSAGES_EVENT, onRequest);
    document.addEventListener('click', onDocumentClick, true);
    return () => {
      window.removeEventListener(DESKTOP_MESSAGES_EVENT, onRequest);
      document.removeEventListener('click', onDocumentClick, true);
    };
  }, [location.pathname, session]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!session || !open || location.pathname === '/messages') return null;
  const search = target.includes('?') ? target.slice(target.indexOf('?')) : '';

  return (
    <aside
      role="dialog"
      aria-modal="false"
      aria-label={t('messages') || 'Mensagens'}
      className={cn(
        'fixed bottom-0 right-4 z-[80] hidden w-[min(440px,calc(100vw-32px))] flex-col overflow-hidden rounded-t-xl border border-border bg-background shadow-[0_18px_60px_rgba(0,0,0,0.48)] md:flex',
        minimized ? 'h-12' : 'h-[min(680px,calc(100dvh-56px))]',
      )}
    >
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-border bg-surface px-3">
        <MessageSquare size={17} className="shrink-0 text-accent" />
        <h2 className="min-w-0 flex-1 truncate text-sm font-black text-foreground">
          {t('messages') || 'Mensagens'}
        </h2>
        <button
          type="button"
          onClick={() => setMinimized((value) => !value)}
          className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
          aria-label={minimized ? (t('open') || 'Abrir') : (t('minimize') || 'Minimizar')}
        >
          <ChevronDown size={17} className={cn('transition-transform', minimized && 'rotate-180')} />
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            navigate(target);
          }}
          className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
          aria-label={t('openFullPage') || 'Abrir em página inteira'}
        >
          <Maximize2 size={16} />
        </button>
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="grid h-8 w-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-surface-2 hover:text-foreground"
          aria-label={t('close') || 'Fechar'}
        >
          <X size={18} />
        </button>
      </header>
      {!minimized && (
        <div className="min-h-0 flex-1 bg-background">
          <Suspense fallback={
            <div className="flex h-full items-center justify-center text-xs font-bold text-muted-foreground">
              {t('loading') || 'A carregar...'}
            </div>
          }>
            <DockMessagesPage key={instance} presentation="dock" initialSearch={search} />
          </Suspense>
        </div>
      )}
    </aside>
  );
}
