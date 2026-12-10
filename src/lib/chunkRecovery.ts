import { reloadWithoutBootSplash } from './bootSplashSession';

/**
 * Stale-deploy recovery shared by both entries (src/main.tsx and src/ads/entry.tsx).
 */
export function installChunkRecovery(): void {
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
    reloadWithoutBootSplash();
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
}
