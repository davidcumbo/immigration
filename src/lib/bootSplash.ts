/**
 * index.html's static #boot-splash (standalone / native launch only).
 *
 * On HIMMIH social cold start the splash stays up with four thick bouncing
 * dots under the logo until the Home feed has painted at least two items
 * (or settled empty / error / a non-home route), so the member does not land
 * on a skeleton and wait. The dots run for the whole processing wait
 * (`data-boot-waiting`).
 * Ads / Business still dismiss on first paint via hideBootSplash().
 *
 * Safe when the element was never present (plain browser tab) or already
 * removed by the long safety ceiling in public/boot-splash.js (20s — only if
 * Home never reports; must not preempt the two-post wait).
 */

import { nativeBridge } from './nativeBridge';
import {
  markBootSplashShown,
  splashAlreadyShownThisSession,
} from './bootSplashSession';

/** Visible feed cards required before the splash may leave (owner: first + second). */
export const BOOT_SPLASH_MIN_FEED_ITEMS = 2;

let holdArmed = false;
let released = false;
let nativePainted = false;
/** In-memory latch: splash must never mount / arm twice in one JS lifetime. */
const hasShownSplashRef = { current: false };

function paintNativeOnce(): void {
  if (nativePainted) return;
  nativePainted = true;
  nativeBridge()?.firstPaint();
}

function noteSplashConsumed(): void {
  hasShownSplashRef.current = true;
  markBootSplashShown();
}

/** True when this process already showed (or intentionally skipped) the splash. */
export function bootSplashAlreadyConsumed(): boolean {
  return hasShownSplashRef.current || splashAlreadyShownThisSession() || released;
}

/**
 * Removes the splash (fade then DOM remove). Idempotent.
 * Also drops the native Capacitor launch screen on the same beat.
 */
/** Clears the splash canvas paint on html/body (set by public/boot-splash.js). */
function clearSplashCanvasPaint(): void {
  try {
    document.documentElement.style.backgroundColor = '';
    document.body.style.backgroundColor = '';
  } catch {
    /* ignore */
  }
}

export function hideBootSplash(): void {
  noteSplashConsumed();
  if (released) {
    paintNativeOnce();
    return;
  }
  released = true;
  holdArmed = false;
  clearSplashCanvasPaint();
  const el = document.getElementById('boot-splash');
  if (el) {
    el.classList.add('boot-splash-hidden');
    el.removeAttribute('data-boot-waiting');
    window.setTimeout(() => el.remove(), 250);
  }
  paintNativeOnce();
}

/**
 * Keep the splash after React's first paint and show the bouncing dots for
 * the processing wait. No-op when there is no splash (browser tab), it was
 * already released, or this is a mid-session reload (splash already shown /
 * `data-standalone-boot` never set because suppress/shown flags skipped it).
 */
export function armBootSplashUntilHomeReady(): void {
  if (released || hasShownSplashRef.current || splashAlreadyShownThisSession()) {
    // Mid-session / already consumed — never re-arm; release native chrome if needed.
    hideBootSplash();
    return;
  }
  if (!document.documentElement.hasAttribute('data-standalone-boot')) {
    // Plain browser tab, or boot-splash.js skipped the marketing splash.
    paintNativeOnce();
    noteSplashConsumed();
    return;
  }
  const el = document.getElementById('boot-splash');
  if (!el) {
    // No splash to hold — still release the native launch screen on first paint.
    paintNativeOnce();
    noteSplashConsumed();
    return;
  }
  holdArmed = true;
  el.setAttribute('data-boot-waiting', '1');
}

/** True while social is waiting on the first Home feed paint. */
export function bootSplashHoldArmed(): boolean {
  return holdArmed && !released;
}

/**
 * Home feed has at least two drawn items — dismiss after the browser paints them.
 * Call from Feed once `status === 'ready'` and `items.length >= BOOT_SPLASH_MIN_FEED_ITEMS`.
 */
export function reportHomeFeedBootReady(visibleCount: number): void {
  if (!holdArmed || released) return;
  if (visibleCount < BOOT_SPLASH_MIN_FEED_ITEMS) return;
  // Mark released immediately so feed churn cannot queue another double-rAF hide
  // while the first fade is still scheduled (splash thrash on open).
  released = true;
  holdArmed = false;
  noteSplashConsumed();
  clearSplashCanvasPaint();
  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      const el = document.getElementById('boot-splash');
      if (el) {
        el.classList.add('boot-splash-hidden');
        el.removeAttribute('data-boot-waiting');
        window.setTimeout(() => el.remove(), 250);
      }
      paintNativeOnce();
    });
  });
}

/**
 * Home settled without two items (empty, error, anonymous landing) or the
 * member opened a non-home route — do not leave them behind the splash.
 */
export function releaseBootSplashHold(): void {
  if (!holdArmed || released) return;
  hideBootSplash();
}

/**
 * Removes the static article (#seo-static) that dist/about.html, terms.html, privacy.html,
 * cookies.html and accessibility.html carry above the empty #root (src/lib/staticPages.ts: the
 * page's whole text for crawlers that do not run JavaScript, and for the first paint).
 *
 * Called by the route that draws the same page once it has painted (SitePageRoute), by App on any
 * other route, and by socialMain a few seconds after the first render whatever happens — so a slow or
 * failed page chunk can never leave a frozen article over a working app. If the app never starts,
 * nothing calls it: the article stays, which is the right fallback. Safe to call when it is not there.
 */
export function removeSeoStatic(): void {
  document.getElementById('seo-static')?.remove();
}
