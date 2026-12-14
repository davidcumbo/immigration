import { reloadWithoutBootSplash } from './bootSplashSession';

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
/** Last successful registration — used to poll for a waiting worker after a deploy. */
let activeRegistration: ServiceWorkerRegistration | null = null;
let lastUpdateCheckAt = 0;
const UPDATE_CHECK_MIN_GAP_MS = 30_000;

function setUpdateAvailable(worker: ServiceWorker | null): void {
  waitingWorker = worker;
  const next = worker !== null;
  if (next === updateAvailable) return;
  updateAvailable = next;
  listeners.forEach((listener) => listener(updateAvailable));
}

function watchRegistration(registration: ServiceWorkerRegistration): void {
  activeRegistration = registration;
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

/**
 * Ask the browser whether a newer `/sw.js` is waiting. Call after a deploy is
 * noticed (or when the tab returns) so "Nova versão disponível" appears without
 * requiring a full leave/re-enter of the platform. Fail-open, throttled.
 */
export function checkForServiceWorkerUpdate(): void {
  if (!activeRegistration) return;
  const now = Date.now();
  if (now - lastUpdateCheckAt < UPDATE_CHECK_MIN_GAP_MS) return;
  lastUpdateCheckAt = now;
  void activeRegistration.update().catch(() => { /* fail open */ });
  if (activeRegistration.waiting) setUpdateAvailable(activeRegistration.waiting);
}

export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return;

  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register('/sw.js')
      .then((registration) => {
        watchRegistration(registration);
        // Foreground tabs used to keep a post-deploy shell for many minutes:
        // registration.update() only ran on the next full load. Poll when the
        // tab is visible so the update banner can light without leave/re-enter.
        const onVisible = () => {
          if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
            checkForServiceWorkerUpdate();
          }
        };
        document.addEventListener('visibilitychange', onVisible);
        window.setInterval(onVisible, 60_000);
      })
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
 *
 * If nothing is waiting (stale flag, or the worker already activated), fall
 * through to a splash-suppressed reload so Atualizar never looks dead.
 * A 2s timeout covers browsers that swallow controllerchange.
 */
export function applyUpdate(): void {
  const finish = () => reloadWithoutBootSplash();
  if (!waitingWorker || !('serviceWorker' in navigator)) {
    finish();
    return;
  }
  let done = false;
  const once = () => {
    if (done) return;
    done = true;
    window.clearTimeout(timer);
    finish();
  };
  const timer = window.setTimeout(once, 2000);
  navigator.serviceWorker.addEventListener('controllerchange', once, { once: true });
  waitingWorker.postMessage({ type: 'SKIP_WAITING' });
}
