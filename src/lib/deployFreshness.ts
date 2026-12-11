/**
 * Deploy freshness — noticing that a newer version of the app has been published.
 *
 * Owner (2026-12-10): NEVER force `location.reload()` while the member is browsing.
 * Show the non-blocking "Nova versão disponível — Atualizar" pill; reload only when
 * they tap it (with boot-splash suppress), or under the narrow idle auto-reload
 * exception (idle ≥5 min, scrollY=0, no playing video, no modal).
 *
 * Chunk failures mark the same update pill — they do not full-reload the page.
 */

import { hasAnyActiveAiRequest } from './aiRequestCoordinator';
import { reloadWithoutBootSplash, suppressBootSplashOnce } from './bootSplashSession';
import { DEPLOY_UPDATE_EVENT, DEPLOY_UPDATE_FLAG } from './chunkRecovery';

const ENTRY_PATTERN = /assets\/main-[A-Za-z0-9_-]+\.js/;

/** The entry script named in a document's HTML — the identity of a deployment. */
export function entryFromHtml(html: string): string | null {
  return html.match(ENTRY_PATTERN)?.[0] ?? null;
}

/** The entry script THIS page was booted from. */
export function loadedEntry(doc: Document = document): string | null {
  for (const script of Array.from(doc.querySelectorAll('script[src]'))) {
    const match = (script.getAttribute('src') ?? '').match(ENTRY_PATTERN);
    if (match) return match[0];
  }
  return null;
}

/**
 * The entry script of whatever is deployed right now, or null when that cannot be
 * established (offline, a server error, an unexpected document). Null always means "do
 * nothing": an unanswerable question must never be read as "yes, reload".
 */
export async function deployedEntry(timeoutMs = 4000): Promise<string | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(`/index.html?fresh=${Date.now()}`, {
        cache: 'no-store', credentials: 'omit', signal: controller.signal,
      });
      if (!response.ok) return null;
      return entryFromHtml(await response.text());
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return null;
  }
}

/** True only when a DIFFERENT version is positively known to be deployed. */
export async function newerVersionIsDeployed(): Promise<boolean> {
  const loaded = loadedEntry();
  if (!loaded) return false;
  const deployed = await deployedEntry();
  return deployed !== null && deployed !== loaded;
}

// --- The reload budget (idle auto-reload + user-tap only) --------------------------------

const BUDGET_KEY = 'deploy-freshness-reloads';
/** Automatic reloads allowed within the window (idle exception only). */
export const AUTO_RELOAD_LIMIT = 3;
export const AUTO_RELOAD_WINDOW_MS = 10 * 60 * 1000;
export const AUTO_RELOAD_MIN_GAP_MS = 5000;
/** Idle before an automatic upgrade is allowed (owner: ≥5 min). */
export const IDLE_AUTO_RELOAD_MS = 5 * 60 * 1000;

export function mayAutoReload(now: number = Date.now(), storage: Storage | null = safeSessionStorage()): boolean {
  if (!storage) return false;
  let recent: number[] = [];
  try {
    const parsed = JSON.parse(storage.getItem(BUDGET_KEY) ?? '[]');
    if (Array.isArray(parsed)) recent = parsed.filter((t) => typeof t === 'number' && now - t < AUTO_RELOAD_WINDOW_MS);
  } catch {
    recent = [];
  }
  if (recent.length >= AUTO_RELOAD_LIMIT) return false;
  if (recent.length > 0 && now - Math.max(...recent) < AUTO_RELOAD_MIN_GAP_MS) return false;
  try {
    storage.setItem(BUDGET_KEY, JSON.stringify([...recent, now]));
  } catch {
    return false;
  }
  return true;
}

function safeSessionStorage(): Storage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}

/** Indirection so tests can observe a reload without navigating the test runner. */
export const page = {
  reload: () => {
    suppressBootSplashOnce();
    window.location.reload();
  },
};

/** User tapped Atualizar — same URL reload, no airplane splash. */
export function applyDeployUpdate(): void {
  reloadWithoutBootSplash();
}

/**
 * RECOVERY helper for ErrorBoundary: mark update available, do NOT auto-reload.
 * Returns false always so the boundary can show its Atualizar / reload control.
 * (Older callers treated `true` as "reloading now".)
 */
export async function reloadIfNewerVersion(): Promise<boolean> {
  if (!(await newerVersionIsDeployed())) return false;
  markDeployUpdateAvailable();
  return false;
}

// --- Update-available signal (banner) ----------------------------------------------------

type UpdateListener = (available: boolean) => void;
const updateListeners = new Set<UpdateListener>();
let staleKnown = false;
let lastCheck = 0;
let lastActivityAt = typeof Date !== 'undefined' ? Date.now() : 0;

export const CHECK_MIN_GAP_MS = 30_000;
export const CHECK_INTERVAL_MS = 60_000;

export function newerVersionKnown(): boolean {
  return staleKnown;
}

export function isDeployUpdateAvailable(): boolean {
  return staleKnown;
}

export function subscribeToDeployUpdate(listener: UpdateListener): () => void {
  updateListeners.add(listener);
  return () => updateListeners.delete(listener);
}

function notifyUpdateListeners(): void {
  for (const listener of updateListeners) listener(staleKnown);
}

export function markDeployUpdateAvailable(): void {
  if (staleKnown) return;
  staleKnown = true;
  notifyUpdateListeners();
}

function noteActivity(): void {
  lastActivityAt = Date.now();
}

/** Idle ≥5 min, at feed/page top, no modal, no playing video, no AI turn. */
export function mayIdleAutoReloadNow(now: number = Date.now()): boolean {
  if (!staleKnown) return false;
  if (now - lastActivityAt < IDLE_AUTO_RELOAD_MS) return false;
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (window.scrollY > 0) return false;
  if (hasAnyActiveAiRequest()) return false;
  if (document.querySelector('[aria-modal="true"], [role="dialog"]')) return false;
  const videos = document.querySelectorAll('video');
  for (let i = 0; i < videos.length; i += 1) {
    const video = videos[i]!;
    if (!video.paused && !video.ended) return false;
  }
  return true;
}

async function check(): Promise<void> {
  if (staleKnown || typeof document === 'undefined' || document.hidden) return;
  const now = Date.now();
  if (now - lastCheck < CHECK_MIN_GAP_MS) return;
  lastCheck = now;
  if (await newerVersionIsDeployed()) markDeployUpdateAvailable();
}

/**
 * Starts watching for a newer deployment. Marks the update pill when found.
 * Never reloads on route change. Idle auto-reload is the only automatic path.
 */
export function watchForNewerVersion(): () => void {
  if (typeof document === 'undefined') return () => {};
  const onVisible = () => { if (!document.hidden) void check(); };
  document.addEventListener('visibilitychange', onVisible);
  const interval = window.setInterval(() => void check(), CHECK_INTERVAL_MS);

  const activityEvents = ['pointerdown', 'keydown', 'touchstart', 'scroll', 'wheel'] as const;
  for (const name of activityEvents) {
    window.addEventListener(name, noteActivity, { passive: true, capture: true });
  }
  lastActivityAt = Date.now();

  const idleInterval = window.setInterval(() => {
    if (!mayIdleAutoReloadNow()) return;
    if (!mayAutoReload()) return;
    page.reload();
  }, 30_000);

  // Chunk load failure (chunkRecovery): surface the update pill — do NOT full-reload.
  const onChunkSignal = () => {
    markDeployUpdateAvailable();
  };
  window.addEventListener(DEPLOY_UPDATE_EVENT, onChunkSignal);
  try {
    if (safeSessionStorage()?.getItem(DEPLOY_UPDATE_FLAG) === '1') markDeployUpdateAvailable();
  } catch {
    /* ignore */
  }

  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener(DEPLOY_UPDATE_EVENT, onChunkSignal);
    window.clearInterval(interval);
    window.clearInterval(idleInterval);
    for (const name of activityEvents) {
      window.removeEventListener(name, noteActivity, true);
    }
  };
}

/**
 * PREVENTION on route change: NEVER auto-reload while browsing.
 * Only ensures the update pill is visible when a newer version is known.
 * Returns true when an update is pending (banner should show), not when reloading.
 */
export function completeNavigationOnNewVersion(): boolean {
  if (!staleKnown) return false;
  // Keep the pill visible; never reload mid-navigation.
  notifyUpdateListeners();
  return true;
}

/** Test seam. */
export function resetDeployFreshnessForTests(): void {
  staleKnown = false;
  lastCheck = 0;
  lastActivityAt = Date.now();
  notifyUpdateListeners();
}

/** Test seam — simulate idle clock. */
export function setLastActivityForTests(at: number): void {
  lastActivityAt = at;
}
