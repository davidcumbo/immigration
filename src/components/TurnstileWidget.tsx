import React, { useEffect, useRef } from 'react';

// Vanilla script integration rather than a new npm dependency — Turnstile's own JS API is small
// and stable, so this avoids pulling in a wrapper package for one component.
declare global {
  interface Window {
    turnstile?: {
      render: (container: string | HTMLElement, options: Record<string, unknown>) => string;
      execute: (widget: string | HTMLElement) => void;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
      isExpired?: (widgetId?: string) => boolean;
    };
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      // Not cached as a failure: the next attempt (a later submit) tries again.
      scriptPromise = null;
      reject(new Error('turnstile_script_unavailable'));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

/** Tokens live 300 s at Cloudflare; one older than this is fetched again rather than risked. */
const TOKEN_MAX_AGE_MS = 270_000;
/** Covers a person ticking the box; a silent check finishes in about a second. */
const TOKEN_WAIT_MS = 120_000;

export interface TurnstileWidgetHandle {
  /**
   * A token for ONE request: the one the check on screen already earned, or the next one it
   * earns — after the visitor ticks the box, when Cloudflare asks for that.
   */
  getToken: () => Promise<string>;
  /** The last token was spent by the server: forget it and run the check again. */
  reset: () => void;
}

interface TurnstileWidgetProps {
  /** What the token may be used for. The Worker refuses a token minted for another action. */
  action: 'signin' | 'signup' | 'recover';
  /** 'flexible' fills the container's width (min 300px) instead of the fixed 300px box. */
  size?: 'normal' | 'flexible' | 'compact';
  /** The page's own theme — Turnstile's 'auto' reads the OS setting, not the in-app toggle. */
  theme?: 'light' | 'dark' | 'auto';
  /** Two-letter language for the widget's words, so they follow the page's. */
  language?: string;
}

interface Pending {
  resolve: (token: string) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

/**
 * Cloudflare Turnstile, in sight on the form from the moment it opens. The check starts at once;
 * Managed mode (configured on the widget) decides per visitor whether a tick on the box is needed,
 * and the widget shows that box when it is. The token proves nothing by itself — the Worker
 * verifies it with the secret, its hostname and its action, and spends it.
 *
 * Renders nothing if VITE_TURNSTILE_SITE_KEY isn't set; getToken() then resolves to '' and the
 * Worker refuses the request, so a build without a key fails closed.
 */
export const TurnstileWidget = React.forwardRef<TurnstileWidgetHandle, TurnstileWidgetProps>(
  ({ action, size, theme, language }, ref) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const widgetIdRef = useRef<string | null>(null);
    const tokenRef = useRef<{ value: string; at: number } | null>(null);
    const pendingRef = useRef<Pending | null>(null);
    // The check's last word was an error; the next request runs it again instead of waiting.
    const failedRef = useRef(false);
    const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;

    const settle = (outcome: { token: string } | { error: Error }) => {
      const pending = pendingRef.current;
      if (!pending) return false;
      pendingRef.current = null;
      clearTimeout(pending.timer);
      if ('token' in outcome) pending.resolve(outcome.token);
      else pending.reject(outcome.error);
      return true;
    };

    /** Puts the widget in its container, once; its check runs straight away. */
    const renderWidget = () => {
      if (widgetIdRef.current || !containerRef.current || !window.turnstile) return;
      failedRef.current = false;
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        action,
        appearance: 'always',
        execution: 'render',
        'refresh-expired': 'auto',
        'refresh-timeout': 'auto',
        retry: 'auto',
        'retry-interval': 8000,
        callback: (token: string) => {
          failedRef.current = false;
          // Handed straight to a waiting submit, or kept for the next one.
          if (!settle({ token })) tokenRef.current = { value: token, at: Date.now() };
        },
        'expired-callback': () => {
          tokenRef.current = null;
        },
        'error-callback': (code: string) => {
          failedRef.current = true;
          tokenRef.current = null;
          settle({ error: new Error(`turnstile_${code || 'error'}`) });
          // Handled here; Turnstile's own retry ('retry: auto') still runs.
          return true;
        },
        'unsupported-callback': () => {
          failedRef.current = true;
          settle({ error: new Error('turnstile_unsupported') });
        },
        ...(size ? { size } : {}),
        ...(theme ? { theme } : {}),
        ...(language ? { language } : {}),
      });
    };

    /** Forgets the token and runs the check again, on screen. */
    const restart = () => {
      tokenRef.current = null;
      failedRef.current = false;
      if (widgetIdRef.current && window.turnstile) window.turnstile.reset(widgetIdRef.current);
    };

    useEffect(() => {
      if (!siteKey) return;
      let cancelled = false;

      loadTurnstileScript().then(
        () => {
          if (!cancelled) renderWidget();
        },
        (error: Error) => {
          settle({ error });
        },
      );

      return () => {
        cancelled = true;
        tokenRef.current = null;
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.remove(widgetIdRef.current);
        }
        widgetIdRef.current = null;
      };
      // Re-rendered when the action, theme or language changes; the new widget earns its own token.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [siteKey, action, size, theme, language]);

    // A submit still waiting when the page unmounts must not hang.
    useEffect(() => () => {
      settle({ error: new Error('turnstile_unmounted') });
    }, []);

    React.useImperativeHandle(ref, () => ({
      getToken: () => {
        if (!siteKey) return Promise.resolve('');
        const ready = tokenRef.current;
        tokenRef.current = null; // single use
        if (ready && Date.now() - ready.at < TOKEN_MAX_AGE_MS) return Promise.resolve(ready.value);
        settle({ error: new Error('turnstile_superseded') });
        return new Promise<string>((resolve, reject) => {
          const timer = setTimeout(() => settle({ error: new Error('turnstile_timeout') }), TOKEN_WAIT_MS);
          pendingRef.current = { resolve, reject, timer };
          if (!widgetIdRef.current) {
            // The script had not loaded (or failed to): try again and put the widget up.
            loadTurnstileScript().then(renderWidget, (error: Error) => settle({ error }));
          } else if (ready || failedRef.current) {
            // A token too old to trust, or a check that ended in an error: run it again now.
            restart();
          }
          // Otherwise the check is still running, or waiting for the tick; its callback answers.
        });
      },
      reset: restart,
    }));

    if (!siteKey) return null;

    return <div ref={containerRef} className={size === 'flexible' ? 'w-full' : 'flex justify-center'} />;
  }
);
TurnstileWidget.displayName = 'TurnstileWidget';
