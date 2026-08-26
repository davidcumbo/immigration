import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SUPPORTED_LANGUAGES, detectBrowserLanguage, type Language } from './lib/LanguageContext';
import { installTextInputSecurity } from './lib/installTextInputSecurity';
import './index.css';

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
// A tab can outlive several deploys. Once this load proves stable, clear the guard so a
// genuinely NEW stale-chunk failure later in the same tab still gets its one free reload
// instead of falling straight through to the error boundary.
window.setTimeout(() => sessionStorage.removeItem(CHUNK_RELOAD_KEY), 15000);

// Reaching this line at all proves the entry bundle loaded, so public/boot-recovery.js can
// release its own guard for this tab. That guard covers the one failure this file cannot:
// a stale index.html whose entry chunk no longer exists, which Pages answers with HTML and a
// 200 — the browser then refuses to run it as a module and nothing in this bundle ever starts.
(window as any).__clearBootRecovery?.();

// Set both the theme attribute and browser chrome before the first paint to
// avoid a flash of the wrong palette.
const initialTheme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark';
document.documentElement.dataset.theme = initialTheme;
document.querySelector('meta[name="theme-color"]')
  ?.setAttribute('content', initialTheme === 'light' ? '#F5F5F2' : '#1A1A1B');

// First-ever visit (no stored preference yet): default to the visitor's browser/
// device language, falling back to English when it isn't one we support. Ensure
// it's set before render so the very first paint is already in the right language.
const storedLanguage = localStorage.getItem('language');
if (!storedLanguage || !SUPPORTED_LANGUAGES.includes(storedLanguage as Language)) {
  localStorage.setItem('language', detectBrowserLanguage());
}

installTextInputSecurity();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </ErrorBoundary>
  </StrictMode>,
);
