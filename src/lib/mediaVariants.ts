/**
 * Derived media URLs next to a canonical `/media/…` object.
 *
 * Upload (Worker) writes siblings when IMAGES is available:
 *   uuid.ext → uuid.w150|w400|w800|w1080 .avif (or .webp), uuid.blurhash
 *
 * Clients never invent a second DB column: they rewrite the path. Missing siblings
 * 404 — do **not** put speculative URLs in `<picture><source>`: Chromium picks the
 * first supported type, and a 404 there errors the element without trying `<img src>`
 * (avatars/feed photos went blank, 2026-12-14). Prefer the canonical URL in `<img>`,
 * or only emit a `<source>` when that sibling is known to exist.
 */
import { mediaSrc } from './platform';

const MEDIA_PREFIX = '/media/';

function mediaPath(url: string | null | undefined): string | null {
  if (!url) return null;
  const resolved = mediaSrc(url);
  if (!resolved) return null;
  try {
    if (resolved.startsWith(MEDIA_PREFIX)) return resolved;
    const parsed = new URL(resolved, 'https://immitrip.com');
    if (parsed.pathname.startsWith(MEDIA_PREFIX)) return parsed.pathname + parsed.search;
  } catch {
    /* ignore */
  }
  return null;
}

function sibling(path: string, suffix: string): string {
  return path.replace(/\.[a-z0-9]+$/i, suffix);
}

/** Tiny feed / avatar thumb (~150px). Prefer AVIF; callers may also try WebP. */
export function mediaThumbAvifUrl(url: string | null | undefined): string | null {
  const path = mediaPath(url);
  return path ? mediaSrc(sibling(path, '.w150.avif')) ?? null : null;
}

export function mediaThumbWebpUrl(url: string | null | undefined): string | null {
  const path = mediaPath(url);
  return path ? mediaSrc(sibling(path, '.w150.webp')) ?? null : null;
}

/** Thumb (~400px) for data-saver feed photos. */
export function mediaCardAvifUrl(url: string | null | undefined): string | null {
  const path = mediaPath(url);
  return path ? mediaSrc(sibling(path, '.w400.avif')) ?? null : null;
}

export function mediaCardWebpUrl(url: string | null | undefined): string | null {
  const path = mediaPath(url);
  return path ? mediaSrc(sibling(path, '.w400.webp')) ?? null : null;
}

/** Feed display (~1080px). */
export function mediaFeedAvifUrl(url: string | null | undefined): string | null {
  const path = mediaPath(url);
  return path ? mediaSrc(sibling(path, '.w1080.avif')) ?? null : null;
}

export function mediaFeedWebpUrl(url: string | null | undefined): string | null {
  const path = mediaPath(url);
  return path ? mediaSrc(sibling(path, '.w1080.webp')) ?? null : null;
}

/** Medium display (~800px) for feed cards. */
export function mediaMediumAvifUrl(url: string | null | undefined): string | null {
  const path = mediaPath(url);
  return path ? mediaSrc(sibling(path, '.w800.avif')) ?? null : null;
}

export function mediaMediumWebpUrl(url: string | null | undefined): string | null {
  const path = mediaPath(url);
  return path ? mediaSrc(sibling(path, '.w800.webp')) ?? null : null;
}

/** Plain-text BlurHash sidecar (`uuid.blurhash`). */
export function mediaBlurhashUrl(url: string | null | undefined): string | null {
  const path = mediaPath(url);
  return path ? mediaSrc(sibling(path, '.blurhash')) ?? null : null;
}

/** Whether this URL is one of our `/media/` objects that can have siblings. */
export function isVariantCapableMedia(url: string | null | undefined): boolean {
  return mediaPath(url) !== null;
}
