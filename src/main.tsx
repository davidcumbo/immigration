import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SUPPORTED_LANGUAGES, detectBrowserLanguage, resolveInitialLanguage, type Language } from './lib/i18n/language';
import { loadLocale } from './lib/i18n/loadLocale';
import { startWebVitals } from './lib/performance/webVitals';
import { installRequestMetrics } from './lib/performance/requestMetrics';
import { installTextInputSecurity } from './lib/installTextInputSecurity';
import { registerServiceWorker } from './lib/serviceWorker';
import { hideBootSplash } from './lib/bootSplash';
import { isAdsHost } from './lib/adsHandoff';
import './index.css';
// After index.css on purpose: the surface language refines what the base
// stylesheet sets, and a page opts into it with `ui-page`.
import './components/ui/surface.css';

// Note: no QueryClientProvider here. App.tsx wraps its entire tree in
// <QueryProvider> (src/components/QueryProvider.tsx), which is the actual
// client used everywhere (persisted to localStorage, 10min staleTime — see
// src/lib/queryClient.ts). A second, differently-configured QueryClient used
// to be created and provided here too, but since it wrapped <App/> from the
// outside, QueryProvider's inner one always shadowed it for every component
// in the tree — it was created on every load and never actually used by
// anything. Removed rather than left as dead weight.

// Every deploy (`pages:deploy`) publishes freshly hashed JS chunk filenames. A tab that was
// already open, or a cached index.html, can still ask for a chunk from the PREVIOUS deploy —
// that request 404s, the lazy-loaded route's dynamic import() rejects, and without this handler
// that uncaught rejection propagates up to the single root <ErrorBoundary>, blanking the ENTIRE
// app to "Something went wrong." for what is really just a one-time stale-cache hiccup. Vite
// fires this specific event for exactly that failure; recover with one guarded reload (the
// sessionStorage flag stops a real, persistent failure from reload-looping forever).
const CHUNK_RELOAD_KEY = 'vite-chunk-reload-once';
window.addEventListener('vite:preloadError', (event) => {
  // Cancel the original rejection so it cannot reach React's error boundary
  // while this guarded recovery reload is starting.
  event.preventDefault();
  if (sessionStorage.getItem(CHUNK_RELOAD_KEY)) return; // already retried once this session — don't loop
  sessionStorage.setItem(CHUNK_RELOAD_KEY, '1');
  window.location.reload();
});
// A tab can outlive several deploys. Once this load proves stable, clear the guards so a
// genuinely NEW stale-chunk failure later in the same tab still gets its one free reload
// instead of falling straight through to the error boundary.
//
// public/boot-recovery.js's guard is released on the SAME timer, and that timing is the whole
// point. It used to be cleared at module scope, on the reasoning that reaching that line proves
// the entry bundle loaded — which is true, and still leaves a reload loop wide open: the entry
// bundle loading says nothing about the LAZY chunks and CSS requested afterwards. When one of
// those failed, boot-recovery reloaded, this file ran again and immediately handed back the one
// reload it had just spent, and the tab reloaded forever. That is what flickered on a desktop
// browser on 2026-09-10 (the same account's phone, with an unpoisoned Service Worker cache, was
// fine). Tying the release to 15 seconds of an actually-stable page means a looping tab never
// reaches it: it reloads exactly once, then stays up.
window.setTimeout(() => {
  sessionStorage.removeItem(CHUNK_RELOAD_KEY);
  (window as any).__clearBootRecovery?.();
}, 15000);

// Set both the theme attribute and browser chrome before the first paint to
// avoid a flash of the wrong palette.
const initialTheme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark';
document.documentElement.dataset.theme = initialTheme;
document.querySelector('meta[name="theme-color"]')
  ?.setAttribute('content', initialTheme === 'light' ? '#F5F5F2' : '#000000');

// First-ever visit (no stored preference yet): default to the visitor's browser/
// device language, falling back to English when it isn't one we support. Ensure
// it's set before render so the very first paint is already in the right language.
const storedLanguage = localStorage.getItem('language');
if (!storedLanguage || !SUPPORTED_LANGUAGES.includes(storedLanguage as Language)) {
  localStorage.setItem('language', detectBrowserLanguage());
}

installTextInputSecurity();

/**
 * ads.immitrip.com is served by the same Pages project and the same bundle, but it is a
 * different product: it loads its own chunk (src/ads) and nothing else below runs there — no
 * Service Worker (the offline shell caches HIMMIH, not Ads), no request metrics, no social
 * render. HIMMIH itself is unaffected: the Ads chunk is never requested on its hosts.
 */
const isAdsSurface = isAdsHost(window.location.hostname);
if (isAdsSurface) {
  import('./ads/main')
    .then(({ startAdsApp }) => startAdsApp())
    .catch(() => {
      // vite:preloadError above handles a stale chunk with one guarded reload; anything else
      // leaves index.html's static fallback in place rather than a blank page.
      hideBootSplash();
    });
}

// Phase 7: app-shell/static-asset offline layer. Fails open by design — see
// serviceWorker.ts's docstring — and never blocks or delays the render below.
if (!isAdsSurface) registerServiceWorker();

// Web Vitals are collected behind a dynamic import inside startWebVitals, so the
// measurement code never lands in the critical-path chunk it exists to measure.
if (!isAdsSurface) startWebVitals();

// Installed here rather than from the route probe so the counters are in place
// before the first request. AuthContext's getSession/profile/worker calls fire
// during the app's first render pass — if the wrapper went in from a mount
// effect, a "first load" count would silently exclude them. No-op in production.
if (!isAdsSurface) installRequestMetrics();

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
if (!isAdsSurface) loadLocale(resolveInitialLanguage())
  .catch(() => { /* loadLocale degrades internally; render regardless */ })
  .finally(() => {
    createRoot(document.getElementById('root')!).render(
      <StrictMode>
        <ErrorBoundary>
          <BrowserRouter>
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
    requestAnimationFrame(() => requestAnimationFrame(hideBootSplash));
  });
