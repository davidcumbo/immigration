/**
 * Stale-deploy recovery shared by both entries (src/main.tsx and src/ads/entry.tsx).
 *
 * Owner (2026-12-10): a failed lazy chunk must NOT force a full-page reload.
 * Cancel the rejection so ErrorBoundary does not blank the app, and signal the
 * social shell's update pill via a framework-free CustomEvent + session flag
 * (this module must stay free of deployFreshness / AI imports for Ads/Business).
 */

/** Same key deployFreshness / UpdateAvailableBanner read. */
export const DEPLOY_UPDATE_EVENT = 'himmih:deploy-update';
export const DEPLOY_UPDATE_FLAG = 'himmih:deploy-update';

export function installChunkRecovery(): void {
  const CHUNK_FLAG_KEY = 'vite-chunk-reload-once';
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    try {
      sessionStorage.setItem(CHUNK_FLAG_KEY, '1');
      sessionStorage.setItem(DEPLOY_UPDATE_FLAG, '1');
    } catch {
      /* ignore */
    }
    try {
      window.dispatchEvent(new Event(DEPLOY_UPDATE_EVENT));
    } catch {
      /* ignore */
    }
  });
  window.setTimeout(() => {
    try {
      sessionStorage.removeItem(CHUNK_FLAG_KEY);
    } catch {
      /* ignore */
    }
    (window as any).__clearBootRecovery?.();
  }, 15000);
}
