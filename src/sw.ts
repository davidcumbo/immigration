/// <reference lib="webworker" />
/**
 * IMMIH Service Worker — app shell, hashed static assets, offline navigation
 * fallback. Nothing else. See serviceWorkerPolicy.ts for the full rationale
 * and the "one cache owner per responsibility" rule this file exists under.
 *
 * Bundled by esbuild (see package.json's "build:sw" script — the same
 * pattern this repo already uses for server.ts, not a new one) into
 * dist/sw.js, a single self-contained IIFE with no external imports at
 * runtime. Deliberately NOT built via a Service-Worker framework
 * (Workbox/vite-plugin-pwa): the caching rules here are small and
 * security-sensitive enough (this app already has an elaborate, incident-
 * driven stale-chunk recovery system — see the "EXISTING RECOVERY" note
 * below) that writing them out directly, in one auditable file, was judged
 * safer than trusting a generated precache manifest to get "shell vs. lazy
 * route chunk" right on its own.
 *
 * EXISTING RECOVERY (do not reintroduce the problem this already solves)
 * ------------------------------------------------------------------------
 * public/boot-recovery.js and main.tsx's `vite:preloadError` handler already
 * recover from a stale index.html requesting a hashed chunk that no longer
 * exists (Cloudflare Pages answers a missing asset path with the SPA
 * fallback — index.html, HTTP 200 — which a `<script type=module>` refuses
 * to execute). This file must never make that MORE likely:
 *   - Navigation requests are network-first (see handleNavigation), so an
 *     online visitor always gets the CURRENT deploy's index.html, which only
 *     ever references THAT SAME deploy's hashed asset filenames — the two
 *     can't drift apart for an online request.
 *   - Hashed assets are cache-first but ALWAYS fall through to network on a
 *     cache miss (handleHashedAsset) — a chunk the runtime cache has never
 *     seen (new deploy, first visit to a route) is fetched live, not treated
 *     as missing.
 *   - This Service Worker is never installed with `skipWaiting()` called
 *     automatically (see the `message` handler) — an update only takes over
 *     when the app explicitly asks it to, right before the reload that
 *     follows, so an old tab never has its in-flight module graph yanked out
 *     from under it by a surprise activation.
 */

import {
  isBypassedPath,
  isHashedAssetPath,
  isObsoleteOwnedCache,
  isSpaFallbackForAsset,
  keysToEvict,
  PRECACHE_PATHS,
  runtimeCacheName,
  shellCacheName,
} from './lib/serviceWorkerPolicy';

declare const self: ServiceWorkerGlobalScope;

const SHELL_CACHE = shellCacheName();
const RUNTIME_CACHE = runtimeCacheName();
const SHELL_URL = '/index.html';
const OFFLINE_URL = '/offline.html';

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      // Dropped at INSTALL, not just at activate. Cache Storage is shared per
      // origin, so deleting a superseded cache here takes effect while this
      // worker is still only waiting — the OLD worker, still controlling every
      // open tab, then misses on its next lookup and refetches from the
      // network. That is what frees a tab already stuck serving a poisoned
      // entry (see isSpaFallbackForAsset); waiting for activate would not,
      // since activation needs every tab closed or an explicit update tap.
      const stale = (await caches.keys()).filter((name) => isObsoleteOwnedCache(name));
      await Promise.all(stale.map((name) => caches.delete(name)));

      const cache = await caches.open(SHELL_CACHE);
      // {cache: 'reload'} bypasses the browser HTTP cache for this fetch —
      // otherwise a freshly-deployed offline.html could be masked by an
      // intermediate cache's copy of the PREVIOUS deploy's version during
      // install, defeating the point of precaching it at all.
      await cache.addAll(PRECACHE_PATHS.map((path) => new Request(path, { cache: 'reload' })));

      // Also seed the shell entry itself from the page that's installing
      // this worker right now — otherwise a device that goes offline before
      // ever completing one more online navigation has no cached shell yet,
      // only the plain offline fallback. Best-effort: if this single fetch
      // fails, install still succeeds on the strength of PRECACHE_PATHS
      // above, and the offline fallback covers the gap regardless.
      try {
        const shell = await fetch('/', { cache: 'reload' });
        if (shell.ok) await cache.put(SHELL_URL, shell);
      } catch {
        /* handleNavigation's offline.html fallback covers this until the first successful online navigation */
      }
    })(),
  );
  // No self.skipWaiting() here — see the module comment. A newly installed
  // worker waits until the app explicitly asks it to take over.
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const names = await caches.keys();
      await Promise.all(
        names.filter((name) => isObsoleteOwnedCache(name)).map((name) => caches.delete(name)),
      );
      // Safe here specifically because activation only ever happens on first
      // install (no previous controller to disturb) or right after the user
      // has explicitly asked to update (a reload follows immediately) — see
      // the module comment's EXISTING RECOVERY section.
      await self.clients.claim();
    })(),
  );
});

self.addEventListener('message', (event) => {
  if (event.data?.type === 'SKIP_WAITING') {
    void self.skipWaiting();
  }
});

/** Adds `response` to the runtime cache under `request`, trimming the oldest entries first if this would push the cache over its cap. */
async function putWithEviction(cache: Cache, request: Request, response: Response): Promise<void> {
  const existing = await cache.keys();
  const doomed = keysToEvict(existing.map((r) => r.url));
  await Promise.all(doomed.map((url) => cache.delete(url)));
  await cache.put(request, response);
}

/**
 * Network-first navigation. An online visitor always gets the current
 * deploy's shell; offline (or a genuine network failure) falls back to the
 * last successfully-served shell, or the precached offline page if this
 * device has never completed a navigation at all.
 */
async function handleNavigation(request: Request): Promise<Response> {
  try {
    const fresh = await fetch(request);
    // Opportunistically keep the cached shell reasonably current so a LATER
    // offline session sees roughly what this device last actually loaded,
    // not whatever happened to be installed at Service-Worker-install time.
    if (fresh.ok) {
      const cache = await caches.open(SHELL_CACHE);
      void cache.put(SHELL_URL, fresh.clone());
    }
    return fresh;
  } catch {
    const cachedShell = await caches.match(SHELL_URL, { cacheName: SHELL_CACHE });
    if (cachedShell) return cachedShell;
    const offline = await caches.match(OFFLINE_URL, { cacheName: SHELL_CACHE });
    if (offline) return offline;
    // Precache install is asserted to always succeed before this Service
    // Worker can be active at all, so this is unreachable in practice — kept
    // only so a request can never come back as an unhandled rejection.
    return new Response('Offline', { status: 503, statusText: 'Offline' });
  }
}

/** Cache-first for immutable, content-hashed JS/CSS — see isHashedAssetPath. */
async function handleHashedAsset(request: Request, pathname: string): Promise<Response> {
  const cache = await caches.open(RUNTIME_CACHE);
  const cached = await cache.match(request);
  // A cached entry that is really the SPA fallback was written by an older
  // version of this file, which trusted `response.ok` on a 200 that carried
  // index.html. Serving it back is what makes the poisoning permanent, so drop
  // it and go to the network instead of returning it.
  if (cached && !isSpaFallbackForAsset(pathname, cached.headers.get('content-type'))) return cached;
  if (cached) await cache.delete(request);

  const response = await fetch(request);
  // Only a real asset is cacheable. Pages answers a chunk that does not exist
  // with index.html and HTTP 200, so `ok` alone would store HTML under a .js
  // URL and, being cache-first, keep serving it long after the real file is
  // back. Such a response is still returned unchanged — main.tsx's
  // vite:preloadError handler and public/boot-recovery.js own the recovery —
  // it is only kept out of the cache.
  if (response.ok && !isSpaFallbackForAsset(pathname, response.headers.get('content-type'))) {
    void putWithEviction(cache, request, response.clone());
  }
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return; // never intercept writes — those are Query mutations' job, not this file's

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return; // cross-origin (Supabase, R2, fonts, maps) — untouched, not this file's responsibility
  if (isBypassedPath(url.pathname)) return; // /api, /media, /private, /shorts-media — straight to network, never cached here

  if (request.mode === 'navigate') {
    event.respondWith(handleNavigation(request));
    return;
  }

  if (isHashedAssetPath(url.pathname)) {
    event.respondWith(handleHashedAsset(request, url.pathname));
    return;
  }

  // Everything else (images, fonts, covers, the manifest, favicons) is left
  // completely alone — the browser's own HTTP cache and Cloudflare's edge
  // already own that, and duplicating it into the Cache API here is exactly
  // the "one cache owner per responsibility" rule this file is scoped under.
});
