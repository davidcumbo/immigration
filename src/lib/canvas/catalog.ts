/**
 * Fetches and caches the static Canvas catalog (public/canvas/manifest.json + per-
 * category shards). This is the ONLY place the app talks to the Canvas library —
 * every call here is a plain same-origin GET against a static, CDN-cacheable file.
 * There is no Supabase query, no RPC, no Worker route: opening the picker or
 * switching category never touches the database. See docs in the build script
 * (scripts/canvas-build.mjs) for how these files are produced.
 *
 * Speed (owner, 2026-11-15): quality stays at preview/full — Cloudflare already
 * serves `/canvas/img/*` as immutable edge cache. We make paint instant by
 * (1) force-caching catalog shards, (2) hydrating shards from sessionStorage on
 * repeat visits, and (3) prefetching the display-tier image bytes into the
 * browser HTTP cache so <img>/<picture> hits memory/disk, not a cold network.
 */
import type { CanvasBackground, CanvasCategoryShard, CanvasManifest, CanvasVariant, CanvasVariantTier } from './types';
import { CANVAS_ID_PATTERN } from './constants';
import { mediaSrc, platformUrl } from '../platform';

const MANIFEST_URL = '/canvas/manifest.json';
const SESSION_VERSION_KEY = 'himmih:canvas:version';
const sessionShardKey = (version: string, category: string) => `himmih:canvas:shard:${version}:${category}`;

/** The only thing ever trusted from a client-supplied background_id. Everything else
 *  resolves through the static catalog below — never a client-sent URL. */
export function isValidCanvasId(id: string | null | undefined): id is string {
  return typeof id === 'string' && CANVAS_ID_PATTERN.test(id);
}

let manifestPromise: Promise<CanvasManifest> | null = null;
const shardPromises = new Map<string, Promise<CanvasCategoryShard>>();
// Populated once shards load, so a background can be resolved to its full entry
// (URLs, dimensions, textTheme) synchronously from anywhere in the app.
const entryCache = new Map<string, CanvasBackground>();
const prefetchedUrls = new Set<string>();

async function fetchJson<T>(url: string, cache: RequestCache = 'default'): Promise<T> {
  const res = await fetch(platformUrl(url), { cache });
  if (!res.ok) throw new Error(`Canvas catalog fetch failed (${res.status}): ${url}`);
  return res.json() as Promise<T>;
}

function readSessionShard(version: string, category: string): CanvasCategoryShard | null {
  if (typeof sessionStorage === 'undefined') return null;
  try {
    if (sessionStorage.getItem(SESSION_VERSION_KEY) !== version) return null;
    const raw = sessionStorage.getItem(sessionShardKey(version, category));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CanvasCategoryShard;
    if (!parsed || parsed.category !== category || !Array.isArray(parsed.entries)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function writeSessionShard(version: string, category: string, shard: CanvasCategoryShard): void {
  if (typeof sessionStorage === 'undefined') return;
  try {
    const prev = sessionStorage.getItem(SESSION_VERSION_KEY);
    if (prev && prev !== version) {
      // Drop shards from a previous deploy so a stale URL never paints.
      const doomed: string[] = [];
      for (let i = 0; i < sessionStorage.length; i++) {
        const key = sessionStorage.key(i);
        if (key && key.startsWith('himmih:canvas:shard:')) doomed.push(key);
      }
      for (const key of doomed) sessionStorage.removeItem(key);
    }
    sessionStorage.setItem(SESSION_VERSION_KEY, version);
    sessionStorage.setItem(sessionShardKey(version, category), JSON.stringify(shard));
  } catch {
    // Quota or private mode — memory cache still works for this session.
  }
}

function rememberEntries(entries: readonly CanvasBackground[]): void {
  for (const entry of entries) entryCache.set(entry.id, entry);
}

export function getCanvasManifest(): Promise<CanvasManifest> {
  if (!manifestPromise) {
    manifestPromise = fetchJson<CanvasManifest>(MANIFEST_URL, 'default').catch((err) => {
      manifestPromise = null; // let a later call retry instead of caching the failure forever
      throw err;
    });
  }
  return manifestPromise;
}

/** Loads one category's full shard on demand — never fetched until that category is opened. */
export async function getCanvasCategory(category: string): Promise<CanvasBackground[]> {
  let promise = shardPromises.get(category);
  if (!promise) {
    promise = (async () => {
      const manifest = await getCanvasManifest();
      const fromSession = readSessionShard(manifest.version, category);
      if (fromSession) {
        rememberEntries(fromSession.entries);
        // Immutable on CDN between deploys — still revalidate in the background so a
        // hard refresh of the tip replaces session without blocking first paint.
        void fetchAndStoreShard(manifest, category).catch(() => { /* keep session copy */ });
        return fromSession;
      }
      return fetchAndStoreShard(manifest, category);
    })().catch((err) => {
      shardPromises.delete(category); // don't poison future retries on a transient failure
      throw err;
    });
    shardPromises.set(category, promise);
  }
  const shard = await promise;
  rememberEntries(shard.entries);
  return shard.entries;
}

async function fetchAndStoreShard(manifest: CanvasManifest, category: string): Promise<CanvasCategoryShard> {
  const shardPath = manifest.shards[category];
  if (!shardPath) {
    return { version: manifest.version, category, entries: [] };
  }
  // Shards are content-hashed + Cache-Control: immutable — prefer the browser/CDN cache.
  const shard = await fetchJson<CanvasCategoryShard>(`/${shardPath}`, 'force-cache');
  rememberEntries(shard.entries);
  writeSessionShard(manifest.version, category, shard);
  return shard;
}

/** Resolves a background_id to its full catalog entry, loading that category's shard
 *  first if needed. Returns null for an id the catalog doesn't recognise (retired
 *  photo, corrupted client data, etc.) — callers must degrade gracefully, never throw. */
export async function resolveCanvasEntry(id: string): Promise<CanvasBackground | null> {
  if (!isValidCanvasId(id)) return null;
  const cached = entryCache.get(id);
  if (cached) return cached;
  const manifest = await getCanvasManifest();
  for (const category of manifest.categories) {
    if (!id.startsWith(`${category.id}-`)) continue;
    const entries = await getCanvasCategory(category.id);
    const found = entries.find((e) => e.id === id);
    if (found) return found;
  }
  // Fallback: category couldn't be inferred from the id prefix (shouldn't normally
  // happen since ids are always `${category}-${slug}`) — scan every shard.
  for (const category of manifest.categories) {
    const entries = await getCanvasCategory(category.id);
    const found = entries.find((e) => e.id === id);
    if (found) return found;
  }
  return null;
}

/** Synchronous resolve for an entry already known to be loaded (e.g. the picker just
 *  rendered it). Prefer resolveCanvasEntry when you can't guarantee that. */
export function getCachedCanvasEntry(id: string): CanvasBackground | null {
  return entryCache.get(id) ?? null;
}

// A real decode probe, not canvas.toDataURL('image/avif') — that tests the browser's
// AVIF *encoder*, which several browsers lack even though they decode/display AVIF
// fine, so it under-reports support. This loads one tiny (a few dozen bytes) known-
// valid AVIF image and checks it actually decoded. Resolved once, cached; every
// caller before it settles gets the safe WebP default, which is a fine image either way.
const TINY_AVIF =
  'data:image/avif;base64,AAAAIGZ0eXBhdmlmAAAAAGF2aWZtaWYxbWlhZk1BMUIAAADybWV0YQAAAAAAAAAoaGRscgAAAAAAAAAAcGljdAAAAAAAAAAAAAAAAGxpYmF2aWYAAAAADnBpdG0AAAAAAAEAAAAeaWxvYwAAAABEAAABAAEAAAABAAABGgAAAB0AAAAoaWluZgAAAAAAAQAAABppbmZlAgAAAAABAABhdjAxQ29sb3IAAAAAamlwcnAAAABLaXBjbwAAABRpc3BlAAAAAAAAAAIAAAACAAAAEHBpeGkAAAAAAwgICAAAAAxhdjFDgQAMAAAAABNjb2xybmNseAACAAIABoAAAAAXaXBtYQAAAAAAAAABAAEEAQKDBAAAACBtZGF0EgAKCBgABogQEDQgMgkQAAAAB8dSLfI=';
let avifSupported: boolean | null = null;
const avifProbe: Promise<boolean> =
  typeof Image === 'undefined'
    ? Promise.resolve(false)
    : new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img.width > 0 && img.height > 0);
        img.onerror = () => resolve(false);
        img.src = TINY_AVIF;
      });
avifProbe.then((supported) => {
  avifSupported = supported;
});

/**
 * Display covers use the preview tier (~960 long-edge). Thumb stays for pickers/grids only.
 * Delivery compression is Cloudflare's job — do not downshift feed/cartaz/story viewers to
 * thumb (owner, 2026-11-15: restore Canvas sharpness; edge already optimizes).
 */
export const FEED_CANVAS_TIER: CanvasVariantTier = 'preview';

/** Best-format URL for a given tier — AVIF where supported, WebP otherwise. Prefer
 *  <picture> with both sources when you control the markup (the picker does); this
 *  synchronous resolver exists only for call sites stuck with a plain `src` string —
 *  legacy shared components (PostCoverView/Editor) and the canvas
 *  drawImage source used to rasterize a text story. Before the one-time AVIF probe
 *  settles it safely defaults to WebP, never to a stale/wrong guess. */
export function resolveCanvasUrl(entry: CanvasBackground, tier: 'thumb' | 'preview' | 'full'): string {
  const variant = entry[tier];
  return mediaSrc(`/${avifSupported ? variant.avif : variant.webp}`);
}

/**
 * Pull the display-tier bytes into the browser cache (Cloudflare already holds them
 * at the edge). Safe to call repeatedly; never changes which tier is shown.
 */
export function prefetchCanvasImages(
  entry: CanvasBackground,
  tier: CanvasVariantTier = FEED_CANVAS_TIER,
): void {
  if (typeof Image === 'undefined') return;
  const urls = resolveCanvasUrls(entry, tier);
  for (const url of [urls.avif, urls.webp]) {
    if (prefetchedUrls.has(url)) continue;
    prefetchedUrls.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
  }
}

/** Warm the category shards for a set of background ids (feed first paint). One shard
 *  per category, in parallel — never one request per post. Then prefetch the display
 *  tier image so the next <img> paint hits the local HTTP cache. Safe to call repeatedly. */
export function warmCanvasEntries(
  ids: readonly (string | null | undefined)[],
  options?: { tier?: CanvasVariantTier },
): void {
  const tier = options?.tier ?? FEED_CANVAS_TIER;
  const wanted = new Set<string>();
  for (const id of ids) {
    if (!isValidCanvasId(id)) continue;
    wanted.add(id);
  }
  if (wanted.size === 0) return;

  // Already-known entries: prefetch images immediately (no shard wait).
  for (const id of wanted) {
    const cached = entryCache.get(id);
    if (cached) prefetchCanvasImages(cached, tier);
  }

  const stillNeed = [...wanted].filter((id) => !entryCache.has(id));
  if (stillNeed.length === 0) return;

  void getCanvasManifest().then(async (manifest) => {
    const categories = new Set<string>();
    for (const id of stillNeed) {
      for (const category of manifest.categories) {
        if (id.startsWith(`${category.id}-`)) {
          categories.add(category.id);
          break;
        }
      }
    }
    await Promise.all([...categories].map((category) => getCanvasCategory(category)));
    for (const id of stillNeed) {
      const entry = entryCache.get(id);
      if (entry) prefetchCanvasImages(entry, tier);
    }
  });
}

export function resolveCanvasUrls(entry: CanvasBackground, tier: 'thumb' | 'preview' | 'full') {
  return resolveVariantUrls(entry[tier]);
}

/** Same as resolveCanvasUrls but takes a variant directly — usable for the lighter
 *  CanvasPopularEntry shape (manifest.json's "popular" list), which only ever
 *  carries a `thumb` variant, not the full entry. */
export function resolveVariantUrls(variant: CanvasVariant) {
  return { avif: mediaSrc(`/${variant.avif}`), webp: mediaSrc(`/${variant.webp}`) };
}

/** Test-only: drop in-memory catalog state between vitest cases. */
export function __resetCanvasCatalogForTests(): void {
  manifestPromise = null;
  shardPromises.clear();
  entryCache.clear();
  prefetchedUrls.clear();
}
