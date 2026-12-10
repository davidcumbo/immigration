/**
 * Cold-start vs mid-session splash gate.
 *
 * `#boot-splash` lives in index.html and paints again on every full document
 * reload. Deploy freshness, chunk recovery, SW applyUpdate, and error-boundary
 * reloads were therefore flashing the airplane splash mid-navigation.
 *
 * sessionStorage survives `location.reload()` in the same tab/WebView process
 * and is cleared when the app is killed — so "shown this session" ≈ cold start
 * only once, Facebook-style.
 *
 * Keys are duplicated as string literals in `public/boot-splash.js` (no module
 * graph in <head>). Keep the two in lockstep — bootSplash.test.ts asserts both.
 */

export const BOOT_SPLASH_SHOWN_KEY = 'himmih:boot-splash:shown';
export const BOOT_SPLASH_SUPPRESS_ONCE_KEY = 'himmih:boot-splash:suppress-once';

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
    return sessionStore()?.getItem(BOOT_SPLASH_SHOWN_KEY) === '1';
  } catch {
    return false;
  }
}

/** Persist that this process already had its one splash (or skipped it intentionally). */
export function markBootSplashShown(): void {
  try {
    sessionStore()?.setItem(BOOT_SPLASH_SHOWN_KEY, '1');
  } catch {
    /* storage blocked — in-memory guards in bootSplash.ts still hold for this lifetime */
  }
}

/**
 * One-shot token read by `public/boot-splash.js` before the next paint.
 * Also marks shown so a lost token still cannot re-show the marketing splash.
 */
export function suppressBootSplashOnce(): void {
  try {
    const store = sessionStore();
    store?.setItem(BOOT_SPLASH_SUPPRESS_ONCE_KEY, '1');
    store?.setItem(BOOT_SPLASH_SHOWN_KEY, '1');
  } catch {
    /* ignore */
  }
}

/** Intentional full reload that must not paint `#boot-splash` again. */
export function reloadWithoutBootSplash(): void {
  suppressBootSplashOnce();
  window.location.reload();
}
