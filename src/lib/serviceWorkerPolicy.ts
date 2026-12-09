/**
 * Pure request-classification logic for the Service Worker (src/sw.ts).
 *
 * Kept as a plain module with zero `self`/`caches`/`ServiceWorkerGlobalScope`
 * dependency so it can be unit-tested directly under vitest, the same way
 * every other piece of load-bearing decision logic in this codebase is
 * (queryRetry.ts's classifyQueryError, storyExpiry.ts's isStoryActive, etc.)
 * — a Service Worker itself cannot be exercised in this test environment at
 * all (no `ServiceWorkerGlobalScope`), so the actual DECISIONS it makes are
 * pulled out here where they can be, rather than left completely untested.
 *
 * sw.ts imports this module directly and is bundled with esbuild (see the
 * "build:sw" step in package.json) into dist/sw.js — the same pattern this
 * repo already uses for server.ts, not a new one invented for this file.
 *
 * ONE CACHE OWNER PER RESPONSIBILITY (Phase 7's architectural rule): this
 * module decides which requests the Service Worker touches AT ALL. Anything
 * that is application server-state (React Query + IndexedDB's job, Phase 6)
 * or backend data (Redis/Supabase's job) must resolve to "bypass" here —
 * the Service Worker owns the app shell, hashed static JS/CSS, and a small
 * offline navigation fallback, nothing else.
 */

/**
 * Path prefixes routed to the Worker (see public/_routes.json) — anything
 * touching auth, private data, payments, media delivery or admin state.
 * These bypass the Service Worker's cache entirely: request passes straight
 * through to the network exactly as if no Service Worker were installed at
 * all. This is what makes "never cache /api/*" true by construction rather
 * than by a runtime check that could be bypassed by a routing mistake.
 */
const WORKER_ROUTED_PREFIXES = ['/api/', '/media/', '/private/', '/shorts-media/'] as const;

/** True for any request this Service Worker must not intercept or cache at all. */
export function isBypassedPath(pathname: string): boolean {
  return WORKER_ROUTED_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

/**
 * Vite's content-hashed, immutable build output. A given filename never
 * changes what it contains — `/assets/foo-a1b2c3.js` is either exactly
 * right forever or does not exist — so this is the one class of request
 * that is genuinely safe to serve cache-first with no revalidation.
 */
export function isHashedAssetPath(pathname: string): boolean {
  return pathname.startsWith('/assets/') && (pathname.endsWith('.js') || pathname.endsWith('.css'));
}

/**
 * True when a response to a hashed-asset request is really Cloudflare Pages'
 * SPA fallback rather than the asset itself.
 *
 * Pages does not 404 an unknown path under /assets/ — it answers index.html
 * with HTTP **200** (verified against production: `/assets/index-OLDHASH0.js`
 * returns `200 text/html`). So `response.ok` is true for a chunk that does not
 * exist, and a cache-first store that trusts `ok` will happily write a page of
 * HTML under a .js URL and serve it back forever after. That is not a
 * hypothetical: it is what put a desktop browser into a permanent reload loop
 * on 2026-09-10 while the same account's phone, whose cache had never been
 * poisoned, was completely fine.
 *
 * The content type is the only reliable signal here — the status code is 200
 * and the body is a valid HTML document either way.
 */
export function isSpaFallbackForAsset(pathname: string, contentType: string | null): boolean {
  if (!isHashedAssetPath(pathname)) return false;
  return (contentType ?? '').toLowerCase().includes('text/html');
}

/**
 * Small, stable-path, unhashed files this Service Worker is allowed to
 * precache at install time — everything it needs to render the offline
 * fallback shell. Deliberately NOT the app's hashed JS/CSS (see
 * isHashedAssetPath — those are runtime-cached on first real use instead,
 * precisely so installing the Service Worker never downloads route chunks
 * nobody has visited yet).
 */
export const PRECACHE_PATHS = ['/offline.html', '/offline.js', '/favicon.png', '/manifest.webmanifest'] as const;

export interface CacheVersions {
  /** Bumped when the PRECACHE_PATHS list or the offline fallback content changes. */
  shell: string;
  /** Bumped when the runtime-caching STRATEGY for hashed assets changes — not on every deploy, since immutable-hash filenames never collide across builds. */
  runtime: string;
}

/**
 * Cache name versioning — deliberately NOT tied to APP_BUILD_VERSION
 * (queryClient.ts's per-deploy buster). That value changes on every single
 * production build; coupling the Service Worker's cache names to it would
 * throw away every runtime-cached hashed asset and force a full re-download
 * of the shell on every deploy, which is exactly the "route chunks should
 * normally load/cache when actually used" benefit this phase exists to keep.
 * A hashed asset's filename already changes if and only if its content
 * does — the cache STORE it lives in only needs a new version when this
 * file's own caching logic changes in a way that makes the old store
 * unsafe to keep (a new field expected on cached responses, a changed
 * precache list, etc.), which is a deliberate, manual, rare bump.
 */
export const CACHE_VERSIONS: CacheVersions = {
  // v1 -> v2 (2026-09-10): platform-wide cache flush requested by the owner.
  // Nothing is wrong with the precached shell — this is a deliberate discard, so
  // every device refetches the offline fallback and app shell rather than
  // serving whatever it happened to install.
  // v2 -> v3 (2026-12-09): reinforce live footer glass tip — drop shells that
  // still hold the pre-#616 UI so phones stop serving the old separate FAB /
  // scroll-jump build from Cache Storage.
  shell: 'v3',
  // v1 -> v2: a v1 store can contain SPA-fallback HTML written under a .js/.css
  // URL (see isSpaFallbackForAsset), which is exactly the "old store is no
  // longer safe to keep" case this field exists for. Bumping it makes every
  // poisoned entry unreachable in one step instead of hoping each bad key is
  // individually re-fetched.
  // v2 -> v3: the same platform-wide flush as `shell` above.
  // v3 -> v4 (2026-12-09): paired with shell v3 — discard hashed chunks from
  // the pre-footer-glass tip still sitting in the runtime store.
  runtime: 'v4',
};

export function shellCacheName(versions: CacheVersions = CACHE_VERSIONS): string {
  return `immitrip-shell-${versions.shell}`;
}

export function runtimeCacheName(versions: CacheVersions = CACHE_VERSIONS): string {
  return `immitrip-runtime-${versions.runtime}`;
}

/** Every cache name this Service Worker owns — used to filter `activate`'s cleanup so it only ever deletes ITS OWN obsolete caches, never another origin-scoped cache (e.g. a future unrelated feature) or the browser's own storage. */
export function ownedCacheNames(versions: CacheVersions = CACHE_VERSIONS): string[] {
  return [shellCacheName(versions), runtimeCacheName(versions)];
}

/** True for a cache name this Service Worker owns but which is NOT the current version — safe to delete on activate. */
export function isObsoleteOwnedCache(cacheName: string, versions: CacheVersions = CACHE_VERSIONS): boolean {
  const isOwnedPrefix = cacheName.startsWith('immitrip-shell-') || cacheName.startsWith('immitrip-runtime-');
  if (!isOwnedPrefix) return false;
  return !ownedCacheNames(versions).includes(cacheName);
}

/**
 * Ceiling on how many hashed assets the runtime cache holds at once (Phase 7
 * §26 — the browser Cache API can grow just like anything else). Every
 * IMMIH deploy mints entirely new hashed filenames for every changed chunk,
 * so without a cap, a device that stays installed across many deploys would
 * accumulate one copy of every route chunk from every version it ever
 * visited, forever. 60 is generous for a single deploy's worth of routes
 * (this app has ~60 route chunks per the route audit) while still bounding
 * growth across deploys.
 */
export const MAX_RUNTIME_CACHE_ENTRIES = 60;

/**
 * Given the cache's current keys in insertion order (oldest first — Cache API
 * iterates `keys()` in insertion order) and the key about to be added, returns
 * which existing keys must be evicted to stay at or under the cap. Pure: the
 * caller performs the actual `cache.delete()` calls.
 */
export function keysToEvict(
  existingKeysOldestFirst: readonly string[],
  maxEntries: number = MAX_RUNTIME_CACHE_ENTRIES,
): string[] {
  const overBy = existingKeysOldestFirst.length + 1 - maxEntries;
  if (overBy <= 0) return [];
  return existingKeysOldestFirst.slice(0, overBy);
}
