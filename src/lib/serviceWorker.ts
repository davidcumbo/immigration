/**
 * Service Worker registration and update lifecycle.
 *
 * FAILS OPEN, ALWAYS (Phase 7 §19): registration runs after `window.load` so
 * it can never delay first paint, and every failure path here is caught and
 * silently ignored — a browser with no Service Worker support, a registration
 * that throws, an update check that fails, all leave the app exactly as
 * usable as it is today. This module NEVER blocks or gates React rendering.
 *
 * UPDATE LIFECYCLE (Phase 7 §16-17): a new Service Worker is intentionally
 * NOT activated automatically. `self.skipWaiting()` only runs inside sw.js
 * in response to the `SKIP_WAITING` message this module posts from
 * `applyUpdate()`, which nothing calls until the user acts on the "new
 * version available" prompt. This is the direct, deliberate answer to this
 * app's existing stale-chunk recovery system: an update swaps in only at a
 * moment the app chose (right before the one reload that follows), never in
 * the middle of an open tab's in-flight work.
 */

type UpdateListener = (available: boolean) => void;

let updateAvailable = false;
const listeners = new Set<UpdateListener>();
let waitingWorker: ServiceWorker | null = null;

function setUpdateAvailable(worker: ServiceWorker | null): void {
  waitingWorker = worker;
  const next = worker !== null;
  if (next === updateAvailable) return;
  updateAvailable = next;
  listeners.forEach((listener) => listener(updateAvailable));
}

function watchRegistration(registration: ServiceWorkerRegistration): void {
  // A worker may already be sitting in `waiting` if it finished installing
  // while this tab was in the background.
  if (registration.waiting) setUpdateAvailable(registration.waiting);

  registration.addEventListener('updatefound', () => {
    const installing = registration.installing;
    if (!installing) return;
    installing.addEventListener('statechange', () => {
      // 'installed' + an existing controller means this is an UPDATE to an
      // already-active Service Worker, not the very first install — only
      // the update case has anything to prompt the user about.
      if (installing.state === 'installed' && navigator.serviceWorker.controller) {
        setUpdateAvailable(installing);
      }
    });
  });
}

export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then(watchRegistration)
      .catch(() => { /* fail open — see module docstring */ });
  });
}

export function isUpdateAvailable(): boolean {
  return updateAvailable;
}

export function subscribeToUpdateAvailable(listener: UpdateListener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Tells the waiting worker to activate, then reloads once it actually takes
 * control. The reload is anchored to `controllerchange`, not fired
 * immediately after posting the message — posting only starts activation
 * asynchronously, and reloading before the new worker is truly in control
 * would just have the OLD worker serve the reloaded page, right back where
 * this started.
 */
export function applyUpdate(): void {
  if (!waitingWorker) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    window.location.reload();
  }, { once: true });
  waitingWorker.postMessage({ type: 'SKIP_WAITING' });
}
