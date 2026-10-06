import React, { useEffect, useRef } from 'react';

// Vanilla script integration rather than a new npm dependency — Turnstile's
// own JS API is small and stable, so this avoids pulling in a wrapper package
// for what's a ~40-line component.
declare global {
  interface Window {
    turnstile?: {
      render: (container: string | HTMLElement, options: Record<string, unknown>) => string;
      reset: (widgetId?: string) => void;
      remove: (widgetId?: string) => void;
    };
  }
}

const SCRIPT_SRC = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Failed to load Turnstile script'));
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export interface TurnstileWidgetHandle {
  reset: () => void;
}

interface TurnstileWidgetProps {
  onToken: (token: string) => void;
  /** 'flexible' fills the container's width (min 300px) instead of the fixed 300px box. */
  size?: 'normal' | 'flexible' | 'compact';
  /** The page's own theme — Turnstile's 'auto' reads the OS setting, not the in-app toggle. */
  theme?: 'light' | 'dark' | 'auto';
  /** Two-letter language for the widget's words ("Success!"), so they follow the page's. */
  language?: string;
}

// Renders nothing if VITE_TURNSTILE_SITE_KEY isn't set, so a missing key
// degrades to "no widget" locally rather than crashing the auth form.
export const TurnstileWidget = React.forwardRef<TurnstileWidgetHandle, TurnstileWidgetProps>(
  ({ onToken, size, theme, language }, ref) => {
    const containerRef = useRef<HTMLDivElement>(null);
    const widgetIdRef = useRef<string | null>(null);
    const siteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY as string | undefined;

    useEffect(() => {
      if (!siteKey || !containerRef.current) return;
      let cancelled = false;

      loadTurnstileScript()
        .then(() => {
          if (cancelled || !containerRef.current || !window.turnstile) return;
          widgetIdRef.current = window.turnstile.render(containerRef.current, {
            sitekey: siteKey,
            callback: (token: string) => onToken(token),
            'expired-callback': () => onToken(''),
            'error-callback': () => onToken(''),
            ...(size ? { size } : {}),
            ...(theme ? { theme } : {}),
            ...(language ? { language } : {}),
          });
        })
        .catch((err) => console.error(err));

      return () => {
        cancelled = true;
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.remove(widgetIdRef.current);
          widgetIdRef.current = null;
        }
      };
      // Re-rendered when the page's theme or language changes, so the widget never shows the
      // other theme or language; the new widget issues its own token.
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [siteKey, size, theme, language]);

    React.useImperativeHandle(ref, () => ({
      // Tokens are single-use — the caller must reset after every submit
      // attempt (success or failure) before the widget can issue a new one.
      reset: () => {
        if (widgetIdRef.current && window.turnstile) {
          window.turnstile.reset(widgetIdRef.current);
        }
        onToken('');
      },
    }));

    if (!siteKey) return null;

    return <div ref={containerRef} className={size === 'flexible' ? 'w-full' : 'flex justify-center'} />;
  }
);
TurnstileWidget.displayName = 'TurnstileWidget';
