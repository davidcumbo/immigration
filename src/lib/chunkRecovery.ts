/**
 * Stale-deploy recovery shared by both entries (src/main.tsx and src/ads/entry.tsx).
 *
 * Owner (2026-12-10): a failed lazy chunk must NOT force a full-page reload.
 * Cancel the rejection so ErrorBoundary does not blank the app, try one
 * dynamic re-import of that chunk, and only then surface the social shell's
 * "Nova versão — Atualizar" pill (CustomEvent + session flag). Reload only
 * after the member taps Atualizar.
 *
 * Framework-free: no deployFreshness / AI imports (Ads/Business isolation).
 */

/** Same key deployFreshness / UpdateAvailableBanner read. */
export const DEPLOY_UPDATE_EVENT = 'himmih:deploy-update';
export const DEPLOY_UPDATE_FLAG = 'himmih:deploy-update';

const retriedModuleUrls = new Set<string>();

/** Pull a failed module URL out of Vite's preload error message, if present. */
export function moduleUrlFromPreloadError(error: unknown): string | null {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  const match = msg.match(/https?:\/\/[^\s'"<>]+\.js(?:\?[^\s'"<>]*)?/i);
  return match?.[0] ?? null;
}

export function signalDeployUpdateAvailable(): void {
  try {
    sessionStorage.setItem(DEPLOY_UPDATE_FLAG, '1');
  } catch {
    /* ignore */
  }
  try {
    window.dispatchEvent(new Event(DEPLOY_UPDATE_EVENT));
  } catch {
    /* ignore */
  }
}

/** Test seam. */
export function resetChunkRecoveryForTests(): void {
  retriedModuleUrls.clear();
}

/**
 * One lazy retry of the failed chunk URL. Returns true when a retry was started
 * (caller must not surface the update pill yet). Returns false when there is
 * nothing left to retry — surface the pill instead.
 */
export function tryLazyRetryChunk(error: unknown): boolean {
  const url = moduleUrlFromPreloadError(error);
  if (!url || retriedModuleUrls.has(url)) return false;
  retriedModuleUrls.add(url);
  void import(/* @vite-ignore */ url).catch(() => {
    signalDeployUpdateAvailable();
  });
  return true;
}

export function installChunkRecovery(): void {
  const CHUNK_FLAG_KEY = 'vite-chunk-reload-once';
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    try {
      sessionStorage.setItem(CHUNK_FLAG_KEY, '1');
    } catch {
      /* ignore */
    }
    const payload = (event as Event & { payload?: unknown }).payload;
    // First failure for this URL: re-import once. Do not full-reload.
    if (tryLazyRetryChunk(payload)) return;
    signalDeployUpdateAvailable();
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
