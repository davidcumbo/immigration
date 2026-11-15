/**
 * Fetches and caches the static Canvas catalog (public/canvas/manifest.json + per-
 * category shards). This is the ONLY place the app talks to the Canvas library —
 * every call here is a plain same-origin GET against a static, CDN-cacheable file.
 * There is no Supabase query, no RPC, no Worker route: opening the picker or
 * switching category never touches the database. See docs in the build script
 * (scripts/canvas-build.mjs) for how these files are produced.
 */
import type { CanvasBackground, CanvasCategoryShard, CanvasManifest, CanvasVariant, CanvasVariantTier } from './types';
import { CANVAS_ID_PATTERN } from './constants';
import { mediaSrc, platformUrl } from '../platform';

const MANIFEST_URL = '/canvas/manifest.json';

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

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(platformUrl(url));
  if (!res.ok) throw new Error(`Canvas catalog fetch failed (${res.status}): ${url}`);
  return res.json() as Promise<T>;
}

export function getCanvasManifest(): Promise<CanvasManifest> {
  if (!manifestPromise) {
    manifestPromise = fetchJson<CanvasManifest>(MANIFEST_URL).catch((err) => {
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
      const shardPath = manifest.shards[category];
      if (!shardPath) return { version: manifest.version, category, entries: [] };
      return fetchJson<CanvasCategoryShard>(`/${shardPath}`);
    })().catch((err) => {
      shardPromises.delete(category); // don't poison future retries on a transient failure
      throw err;
    });
    shardPromises.set(category, promise);
  }
  const shard = await promise;
  for (const entry of shard.entries) entryCache.set(entry.id, entry);
  return shard.entries;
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
 * Feed covers and profile cartazes use the thumb tier (~10 KB avg, 320 long-edge) so the
 * list and profile header stay light on 2G and reuse the immutable Cloudflare cache.
 * Preview (~70 KB, 960) is for composers and the opened full post — never the scrolling
 * feed or the profile cartaz (owner, 2026-11-15).
 */
export const FEED_CANVAS_TIER: CanvasVariantTier = 'thumb';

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

/** Warm the category shards for a set of background ids (feed first paint). One shard
 *  per category, in parallel — never one request per post. Safe to call repeatedly. */
export function warmCanvasEntries(ids: readonly (string | null | undefined)[]): void {
  const wanted = new Set<string>();
  for (const id of ids) {
    if (!isValidCanvasId(id) || entryCache.has(id)) continue;
    wanted.add(id);
  }
  if (wanted.size === 0) return;
  void getCanvasManifest().then((manifest) => {
    const categories = new Set<string>();
    for (const id of wanted) {
      for (const category of manifest.categories) {
        if (id.startsWith(`${category.id}-`)) {
          categories.add(category.id);
          break;
        }
      }
    }
    for (const category of categories) void getCanvasCategory(category);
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
