/**
 * Cold-start vs mid-session splash gate.
 *
 * `#boot-splash` lives in index.html and paints again on every full document
 * reload. Intentional reloads (user taps "Atualizar", error retry) must set
 * suppress flags first so the airplane splash does not flash mid-session.
 *
 * sessionStorage survives `location.reload()` / F5 in the same tab and is
 * cleared when the app is killed — so splash shows once per cold start only.
 * Never use localStorage here (that would hide splash forever after first open).
 *
 * Keys are duplicated as string literals in `public/boot-splash.js` (no module
 * graph in <head>). Keep the two in lockstep — bootSplash.test.ts asserts both.
 */

/** Value written to {@link BOOT_SPLASH_SESSION_KEY} after the one cold-start show. */
export const BOOT_SPLASH_SESSION_VALUE = 'shown';
export const BOOT_SPLASH_SESSION_KEY = 'bootSplashSession';
export const BOOT_SPLASH_SUPPRESS_ONCE_KEY = 'bootSplashSuppressOnce';

/** @deprecated alias — prefer BOOT_SPLASH_SESSION_KEY */
export const BOOT_SPLASH_SHOWN_KEY = BOOT_SPLASH_SESSION_KEY;

function sessionStore(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** True after the airplane splash has been shown (or suppressed) in this tab. */
export function splashAlreadyShownThisSession(): boolean {
  try {
    return sessionStore()?.getItem(BOOT_SPLASH_SESSION_KEY) === BOOT_SPLASH_SESSION_VALUE;
  } catch {
    return false;
  }
}

/** Persist that this process already had its one splash (or skipped it intentionally). */
export function markBootSplashShown(): void {
  try {
    sessionStore()?.setItem(BOOT_SPLASH_SESSION_KEY, BOOT_SPLASH_SESSION_VALUE);
  } catch {
    /* storage blocked — in-memory guards in bootSplash.ts still hold for this lifetime */
  }
}

/**
 * One-shot token read by `public/boot-splash.js` before the next paint.
 * Also marks shown so a lost token still cannot re-show the marketing splash.
 * Call immediately before any intentional `location.reload()` (Atualizar tap).
 */
export function suppressBootSplashOnce(): void {
  try {
    const store = sessionStore();
    store?.setItem(BOOT_SPLASH_SUPPRESS_ONCE_KEY, '1');
    store?.setItem(BOOT_SPLASH_SESSION_KEY, BOOT_SPLASH_SESSION_VALUE);
  } catch {
    /* ignore */
  }
}

/** Intentional full reload that must not paint `#boot-splash` again. */
export function reloadWithoutBootSplash(): void {
  suppressBootSplashOnce();
  window.location.reload();
}
