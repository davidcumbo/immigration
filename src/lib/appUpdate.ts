/**
 * One professional "Atualizar" path for the version pill and error screens.
 * Clears stale signals, asks a waiting Service Worker to take over, drops our
 * owned caches so the next load cannot keep a poisoned shell, then reloads
 * without the airplane splash. The banner disappears because in-memory flags
 * reset on the fresh boot.
 */

import { DEPLOY_UPDATE_FLAG } from './chunkRecovery';
import { reloadWithoutBootSplash } from './bootSplashSession';
import { applyUpdate, isUpdateAvailable, subscribeToUpdateAvailable } from './serviceWorker';
import { isDeployUpdateAvailable, subscribeToDeployUpdate } from './deployFreshness';

export function subscribeAppUpdate(onStoreChange: () => void): () => void {
  const offSw = subscribeToUpdateAvailable(onStoreChange);
  const offDeploy = subscribeToDeployUpdate(onStoreChange);
  return () => {
    offSw();
    offDeploy();
  };
}

export function isAppUpdateAvailable(): boolean {
  return isUpdateAvailable() || isDeployUpdateAvailable();
}

/** Drop every immitrip shell/runtime cache so the next load cannot keep a poisoned shell. */
export async function clearOwnedUpdateCaches(): Promise<void> {
  if (typeof caches === 'undefined') return;
  try {
    const names = await caches.keys();
    await Promise.all(
      names
        .filter((name) => name.startsWith('immitrip-shell-') || name.startsWith('immitrip-runtime-'))
        .map((name) => caches.delete(name).catch(() => false)),
    );
  } catch {
    /* fail open — reload still runs */
  }
}

export function clearUpdateSessionFlags(): void {
  try {
    sessionStorage.removeItem(DEPLOY_UPDATE_FLAG);
  } catch {
    /* ignore */
  }
}

/**
 * Member tapped Atualizar (banner or error CTA). Always ends in a reload.
 * Prefer activating a waiting worker; never return without navigating.
 */
export async function performAppUpdate(): Promise<void> {
  clearUpdateSessionFlags();
  await clearOwnedUpdateCaches();

  if (isUpdateAvailable()) {
    // applyUpdate posts SKIP_WAITING and reloads on controllerchange (or 2s timeout).
    applyUpdate();
    return;
  }

  reloadWithoutBootSplash();
}
