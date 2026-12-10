/**
 * Deploy freshness — noticing that a newer version of the app has been published, and
 * getting onto it without the person ever seeing an error screen.
 *
 * WHY THIS EXISTS. Every deploy publishes freshly hashed chunk filenames, and Cloudflare
 * Pages serves only the current deployment's files: a request for a chunk from the previous
 * deploy is answered with index.html. A tab that was already open therefore breaks the next
 * time it lazy-loads a route. `chunkRecovery.ts` already turns that into one silent reload —
 * but exactly one per session, on the reasoning that a second failure must be a real fault.
 * On 2026-10-05 four deploys went out within the hour; a phone that had already spent its
 * one reload hit the next deploy and landed on "Something went wrong", with the app
 * perfectly healthy and one reload away.
 *
 * The missing piece was the ability to tell "the app is broken" apart from "the app is old".
 * That is a factual question with a cheap answer: fetch index.html and see whether it names
 * the same entry script this page was booted from. If it does not, a newer version exists
 * and reloading is not a retry of something that failed — it is the fix.
 *
 * Two uses, both conservative:
 *   - RECOVERY: when an error reaches the root boundary (or a chunk fails after the one free
 *     reload is spent), reload if — and only if — a newer version is deployed.
 *   - PREVENTION: while the app is open, check now and then; if a newer version is out, the
 *     NEXT in-app navigation becomes a full page load. Never a spontaneous reload: that
 *     could discard something the person was in the middle of writing.
 *
 * Nothing here can loop: automatic reloads are budgeted per session (see `mayAutoReload`).
 */

import { hasAnyActiveAiRequest } from './aiRequestCoordinator';
import { suppressBootSplashOnce } from './bootSplashSession';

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
 *
 * `/index.html` with a throwaway query string and `no-store`: the Service Worker only
 * intercepts navigations and hashed assets, so this goes straight to the network, and no
 * HTTP cache in between can answer it with a stale copy.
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

// --- The reload budget ------------------------------------------------------------------

const BUDGET_KEY = 'deploy-freshness-reloads';
/** Automatic reloads allowed within the window. More than this is a fault, not staleness. */
export const AUTO_RELOAD_LIMIT = 3;
export const AUTO_RELOAD_WINDOW_MS = 10 * 60 * 1000;
/** Two reloads closer together than this are a loop, whatever the count says. */
export const AUTO_RELOAD_MIN_GAP_MS = 5000;

/**
 * Whether one more automatic reload is allowed, recording it if so.
 *
 * This is the loop guard for everything in this file. A deployment whose index.html keeps
 * naming a different entry than the one that loads (a split edge, a broken build) must end
 * on a visible error with a button, not in a tab that reloads for ever.
 */
export function mayAutoReload(now: number = Date.now(), storage: Storage | null = safeSessionStorage()): boolean {
  if (!storage) return false; // no storage means no guard, and no guard means no auto-reload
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
    // Mid-session deploy upgrade must not re-paint the cold-start airplane splash.
    suppressBootSplashOnce();
    window.location.reload();
  },
};

/**
 * RECOVERY. Reloads onto the new version if one is deployed and the budget allows.
 * Resolves true when a reload was started — the caller should then render nothing rather
 * than an error it is about to navigate away from.
 */
export async function reloadIfNewerVersion(): Promise<boolean> {
  if (!(await newerVersionIsDeployed())) return false;
  if (!mayAutoReload()) return false;
  page.reload();
  return true;
}

// --- Prevention -------------------------------------------------------------------------

/** The flag chunkRecovery.ts sets when it has spent its one unconditional reload. */
const CHUNK_RELOAD_KEY = 'vite-chunk-reload-once';

let staleKnown = false;
let lastCheck = 0;
/** How soon a foreground tab may re-ask index.html after a deploy (was 2 min). */
export const CHECK_MIN_GAP_MS = 30_000;
/** Periodic check while the tab stays visible (was 10 min — phones kept the old shell). */
export const CHECK_INTERVAL_MS = 60_000;

/** Set once a newer version has been seen; the next in-app navigation acts on it. */
export function newerVersionKnown(): boolean {
  return staleKnown;
}

async function check(): Promise<void> {
  if (staleKnown || typeof document === 'undefined' || document.hidden) return;
  const now = Date.now();
  if (now - lastCheck < CHECK_MIN_GAP_MS) return;
  lastCheck = now;
  if (await newerVersionIsDeployed()) staleKnown = true;
  // Service Worker update polling lives in registerServiceWorker (visibility +
  // ~60s) — never import serviceWorker from here: deployFreshness is reachable
  // from the staff console, and that module is console-forbidden.
}

/**
 * Starts watching for a newer deployment: when the tab comes back to the foreground, and
 * about once a minute while it stays there. One small request each time, never more often
 * than CHECK_MIN_GAP_MS, and none at all once the answer is known.
 */
export function watchForNewerVersion(): () => void {
  if (typeof document === 'undefined') return () => {};
  const onVisible = () => { if (!document.hidden) void check(); };
  document.addEventListener('visibilitychange', onVisible);
  const interval = window.setInterval(() => void check(), CHECK_INTERVAL_MS);

  // A lazy chunk failed to load. chunkRecovery.ts answers the FIRST such failure of a session
  // with one unconditional reload and then stands down, on the reasoning that a second
  // failure must be a real fault. A second DEPLOY inside the same session produces exactly
  // the same failure, though — so when that one reload is already spent, ask the factual
  // question instead and reload only if a newer version really is out.
  //
  // Registered here rather than inside chunkRecovery.ts because that file is also loaded by
  // the Ads and Business shells, which are kept to a fixed list of shared modules.
  // Capture phase, so the flag is read before chunkRecovery's own listener sets it.
  const onPreloadError = () => {
    if (!safeSessionStorage()?.getItem(CHUNK_RELOAD_KEY)) return; // the free reload is about to handle this one
    void reloadIfNewerVersion().catch(() => false);
  };
  window.addEventListener('vite:preloadError', onPreloadError, true);

  return () => {
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('vite:preloadError', onPreloadError, true);
    window.clearInterval(interval);
  };
}

/**
 * PREVENTION. Call on every in-app route change. If a newer version is known to be out,
 * the navigation that just happened is completed as a full page load — the address is
 * already the new one, so the person lands where they were going, on the new version,
 * instead of on a route whose chunk no longer exists.
 *
 * Never while an AI answer is on its way (aiRequestCoordinator): a reload would lose it, and
 * the navigation after it settles upgrades just the same.
 */
export function completeNavigationOnNewVersion(): boolean {
  if (!staleKnown) return false;
  if (hasAnyActiveAiRequest()) return false;
  if (!mayAutoReload()) return false;
  page.reload();
  return true;
}

/** Test seam. */
export function resetDeployFreshnessForTests(): void {
  staleKnown = false;
  lastCheck = 0;
}
