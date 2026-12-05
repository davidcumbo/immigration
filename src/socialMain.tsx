/**
 * HIMMIH (social) bootstrap. Loaded by src/main.tsx ONLY on HIMMIH hosts — never on
 * ads.immitrip.com, which loads src/ads/main.tsx instead. Everything below is the social
 * application's startup exactly as it was when it lived in main.tsx.
 */
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { DeployFreshness } from './components/DeployFreshness';
import { SUPPORTED_LANGUAGES, detectBrowserLanguage, resolveInitialLanguage, type Language } from './lib/i18n/language';
import { loadLocale } from './lib/i18n/loadLocale';
import { startWebVitals } from './lib/performance/webVitals';
import { installRequestMetrics } from './lib/performance/requestMetrics';
import { registerServiceWorker } from './lib/serviceWorker';
import { hideBootSplash, removeSeoStatic } from './lib/bootSplash';
import { installScrollLockGuard, installTouchScrollGuard } from './lib/scrollLock';
import { loadEditorialFont } from './lib/editorialFont';
import { loadPlatformFonts } from './lib/platformFonts';
import { nativeBridge } from './lib/nativeBridge';
import { NATIVE_BUILD, isNativeApp } from './lib/platform';
import { applyThemeToDocument, storedTheme } from './lib/themeModes';
import { startVisionPreferences } from './lib/visionPreferences';
import './index.css';
// After index.css on purpose: the surface language refines what the base
// stylesheet sets, and a page opts into it with `ui-page`.
import './components/ui/surface.css';

loadPlatformFonts();

// Note: no QueryClientProvider here. App.tsx wraps its entire tree in
// <QueryProvider> (src/components/QueryProvider.tsx), which is the actual
// client used everywhere (persisted to localStorage, 10min staleTime — see
// src/lib/queryClient.ts). A second, differently-configured QueryClient used
// to be created and provided here too, but since it wrapped <App/> from the
// outside, QueryProvider's inner one always shadowed it for every component
// in the tree — it was created on every load and never actually used by
// anything. Removed rather than left as dead weight.

// Set both the theme attribute and browser chrome before the first paint to
// avoid a flash of the wrong palette.
// public/boot-splash.js already did this for the HTML page; repeated here for any entry that
// skips it. Pink and Preto e branco ride on light/dark (see lib/themeModes.ts).
applyThemeToDocument(storedTheme());
// Settings › Acessibilidade › Visão (text size, reading spacing, high contrast), before the first paint.
startVisionPreferences();

// First-ever visit (no stored preference yet): default to the visitor's browser/
// device language, falling back to English when it isn't one we support. Ensure
// it's set before render so the very first paint is already in the right language.
const storedLanguage = localStorage.getItem('language');
if (!storedLanguage || !SUPPORTED_LANGUAGES.includes(storedLanguage as Language)) {
  localStorage.setItem('language', detectBrowserLanguage());
}

// Phase 7: app-shell/static-asset offline layer. Fails open by design — see
// serviceWorker.ts's docstring — and never blocks or delays the render below.
// Not in the native app: its bundle is on the phone, never stale, and iOS's WebView has no
// Service Worker at all. Updates there come through the stores (src/native/version.ts).
if (!isNativeApp()) registerServiceWorker();

// Web Vitals are collected behind a dynamic import inside startWebVitals, so the
// measurement code never lands in the critical-path chunk it exists to measure.
startWebVitals();

// Installed here rather than from the route probe so the counters are in place
// before the first request. AuthContext's getSession/profile/worker calls fire
// during the app's first render pass — if the wrapper went in from a mount
// effect, a "first load" count would silently exclude them. No-op in production.
installRequestMetrics();

/**
 * The active language's dictionary is fetched BEFORE the first render.
 *
 * It used to be impossible for this to be missing: all four languages were
 * bundled into the entry path. Now that each is its own chunk, rendering before
 * the fetch resolves would paint a screen of empty strings and then repaint —
 * exactly the flash of untranslated content this has to avoid. One extra round
 * trip on a cold load buys back ~150 KB gzip that every visitor previously paid
 * for three languages they cannot read.
 *
 * loadLocale never rejects (it retries, then falls back to English, then to an
 * empty dictionary), so there is no failure path here that could leave the app
 * unmounted — but .catch() is kept so a future change to that contract cannot
 * silently turn a blank screen into the default behaviour.
 */
loadLocale(resolveInitialLanguage())
  .catch(() => { /* loadLocale degrades internally; render regardless */ })
  .finally(() => {
    // The document must always be able to scroll unless a surface holds the lock
    // (lib/scrollLock.ts); this clears anything else that ever freezes it, for the app's lifetime.
    installScrollLockGuard((cleared) => console.warn('scroll_lock_orphan_cleared', cleared.join(',')));
    // A touch never scrolls the page under an open layer (a modal, a sheet, the menu).
    installTouchScrollGuard();
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <ErrorBoundary>
          <BrowserRouter>
            {/* The web watches for a newer deployment; the phone's bundle is never stale (its
                own listeners are mounted by App, inside its providers). */}
            {!NATIVE_BUILD && <DeployFreshness />}
            <App />
          </BrowserRouter>
        </ErrorBoundary>
      </StrictMode>,
    );
    // Double rAF: the first fires once the browser has scheduled a frame after
    // render()'s DOM mutations, the second confirms that frame actually
    // painted — removing index.html's static boot splash (see bootSplash.ts)
    // only once the real app is guaranteed to be on screen underneath it,
    // never before, so the crossfade never dips to a blank frame.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      hideBootSplash();
      // The phone's launch screen goes at the same moment, for the same reason (src/native/ui.ts).
      nativeBridge()?.firstPaint();
      // The static article of /about, /terms, ... (src/lib/staticPages.ts) normally goes when its
      // route has painted; this is the backstop for a route that never does.
      window.setTimeout(removeSeoStatic, 4000);
      // Content typeface (slides, polls, the journey report) — after the first paint.
      loadEditorialFont();
    }));
  });
