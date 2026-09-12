/**
 * Platform/installability detection + local dismissal state for the install
 * recommendation sheet (InstallPromptSheet.tsx / InstallPromptContext.tsx).
 *
 * These are UI/runtime signals only, same as the rest of this PWA hardening
 * pass — never used for any authorization or security decision. They decide
 * what to SHOW, nothing about what the app will DO.
 */

export function isStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (window.navigator as unknown as { standalone?: boolean }).standalone === true // legacy iOS Safari flag
  );
}

export function isIOS(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  // iPadOS 13+ reports its UA as "Macintosh", indistinguishable from a real Mac
  // except that only a touch device has more than one touch point.
  const isIPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  return /iPhone|iPad|iPod/.test(ua) || isIPadOS;
}

export function isAndroid(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/.test(navigator.userAgent);
}

/** The install sheet only ever targets phones/tablets — see InstallPromptContext.tsx. */
export function isMobilePlatform(): boolean {
  return isIOS() || isAndroid();
}

const INSTALLED_FLAG_KEY = 'himmih-pwa-installed';
const DISMISSED_SESSION_KEY = 'himmih-install-prompt-dismissed';

/**
 * Set once, permanently, the moment there's a reliable install signal —
 * Android's `appinstalled` event or an accepted beforeinstallprompt choice
 * (see InstallPromptContext.tsx). iOS has no equivalent event: "Add to Home
 * Screen" completing never fires anything a page can observe, so this can
 * only ever be set from the Android path. A visitor who installs on iOS and
 * later opens the plain Safari tab again (not the home-screen icon) will
 * still see the sheet there — a real platform limitation, not a bug here.
 */
export function markInstalled(): void {
  try { localStorage.setItem(INSTALLED_FLAG_KEY, '1'); } catch { /* best-effort */ }
}

export function wasMarkedInstalled(): boolean {
  try { return localStorage.getItem(INSTALLED_FLAG_KEY) === '1'; } catch { return false; }
}

/**
 * sessionStorage, deliberately not localStorage: the owner asked for this to
 * reappear "every time the user opens the browser" — dismissing it should
 * only quiet it for the rest of THIS browser session, not for days/weeks.
 * sessionStorage clears itself when the tab/browser session ends, which is
 * exactly that boundary.
 */
export function markDismissedThisSession(): void {
  try { sessionStorage.setItem(DISMISSED_SESSION_KEY, '1'); } catch { /* best-effort */ }
}

export function wasDismissedThisSession(): boolean {
  try { return sessionStorage.getItem(DISMISSED_SESSION_KEY) === '1'; } catch { return false; }
}
