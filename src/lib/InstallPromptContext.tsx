import React, { createContext, useCallback, useContext, useEffect, useState, ReactNode } from 'react';
import {
  isIOS,
  isMobilePlatform,
  isStandalone,
  markDismissedThisSession,
  markInstalled,
  wasDismissedThisSession,
  wasMarkedInstalled,
} from './installPrompt';
import { isNativeApp } from './platform';

/** Chrome/Android's install prompt event — not in lib.dom.d.ts yet. */
interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

interface InstallPromptContextType {
  /** Whether InstallPromptSheet should currently render. */
  visible: boolean;
  /** True once installed is known (from this session's own signal or a past one) — sheet never shows again. */
  installed: boolean;
  isIOS: boolean;
  /** True when Android's native install dialog is available to trigger directly. */
  canPromptNatively: boolean;
  /** Android: triggers the native install dialog. No-op (never called) on iOS — see InstallPromptSheet.tsx, which shows manual steps there instead. */
  promptInstall: () => Promise<void>;
  /** "Agora não" / the close button — quiets the sheet for the rest of this browser session only. */
  dismiss: () => void;
  /** Settings' permanent "Install app" entry — bypasses the session dismissal gate. */
  openManually: () => void;
}

const InstallPromptContext = createContext<InstallPromptContextType | undefined>(undefined);

/**
 * One instance for the whole app (mounted once in App.tsx, alongside the
 * other global providers) — captures `beforeinstallprompt` as early as
 * possible and owns the single InstallPromptSheet's visibility.
 *
 * Behavior is a direct product decision, not the more conservative
 * "engagement-gated, don't nag" default this kind of prompt usually gets:
 * show on every fresh mobile browser session that isn't already standalone,
 * a short beat after load (not instantly); dismissing only quiets it for
 * that session (see installPrompt.ts's sessionStorage choice); stop showing
 * it permanently once installed.
 */
export function InstallPromptProvider({ children }: { children: ReactNode }) {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [visible, setVisible] = useState(false);
  // The native app IS the installed app: it never proposes an installation of itself.
  const [installed, setInstalled] = useState(() => isStandalone() || wasMarkedInstalled() || isNativeApp());

  useEffect(() => {
    if (installed || !isMobilePlatform()) return;

    const onBeforeInstallPrompt = (event: Event) => {
      // Stops Chrome's own mini-infobar so this sheet is the only install UI shown.
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      markInstalled();
      setInstalled(true);
      setVisible(false);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstallPrompt);
    window.addEventListener('appinstalled', onAppInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstallPrompt);
      window.removeEventListener('appinstalled', onAppInstalled);
    };
  }, [installed]);

  useEffect(() => {
    if (installed || !isMobilePlatform() || wasDismissedThisSession()) return;
    // A short beat so the sheet slides in after the page has visually
    // settled, rather than slamming in the instant the app mounts.
    const timer = window.setTimeout(() => setVisible(true), 1500);
    return () => window.clearTimeout(timer);
  }, [installed]);

  const promptInstall = useCallback(async () => {
    if (!deferredPrompt) return;
    await deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    // Each captured event is usable exactly once, accepted or not.
    setDeferredPrompt(null);
    if (outcome === 'accepted') {
      markInstalled();
      setInstalled(true);
    }
    setVisible(false);
  }, [deferredPrompt]);

  const dismiss = useCallback(() => {
    markDismissedThisSession();
    setVisible(false);
  }, []);

  const openManually = useCallback(() => {
    if (installed) return;
    setVisible(true);
  }, [installed]);

  return (
    <InstallPromptContext.Provider
      value={{
        visible,
        installed,
        isIOS: isIOS(),
        canPromptNatively: Boolean(deferredPrompt),
        promptInstall,
        dismiss,
        openManually,
      }}
    >
      {children}
    </InstallPromptContext.Provider>
  );
}

export function useInstallPrompt() {
  const context = useContext(InstallPromptContext);
  if (context === undefined) {
    throw new Error('useInstallPrompt must be used within an InstallPromptProvider');
  }
  return context;
}
