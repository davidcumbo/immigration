/**
 * Pure, dependency-free helpers for the Canvas build pipeline (scripts/canvas-build.mjs).
 *
 * Kept separate from the orchestrator (which does real filesystem/Sharp work) so the
 * id/manifest/category logic can be unit-tested without touching disk or images — see
 * scripts/canvas/lib.test.ts.
 */
import crypto from 'node:crypto';

/** Same character set the DB regex enforces (posts.background_id, turismo_posts.background_id). */
export const CANVAS_ID_PATTERN = /^[a-z0-9-]{1,40}$/;

export function isValidCanvasId(id) {
  return typeof id === 'string' && CANVAS_ID_PATTERN.test(id);
}

/** ASCII-only, lowercase, hyphen-separated. Never trusts input as already safe. */
export function slugify(input) {
  return String(input)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '') // strip combining accents (after NFD decomposition)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/**
 * Deterministic id from a category + a stable per-image slug. Truncated to fit the DB's
 * 40-char regex (shared by posts.background_id and the pre-existing turismo_posts one) —
 * never positional, so removing/reordering images can't silently rename another one's id.
 */
export function deterministicId(category, slug) {
  const base = `${slugify(category)}-${slugify(slug)}`.replace(/-+/g, '-');
  const trimmed = base.length <= 40 ? base : base.slice(0, 40).replace(/-+$/g, '');
  return trimmed;
}

/** Resolves a collision by appending -2, -3, â€¦ Mutates `used`. */
export function uniqueId(candidate, used) {
  if (!used.has(candidate)) {
    used.add(candidate);
    return candidate;
  }
  let n = 2;
  // Leave room for the numeric suffix so the result still satisfies CANVAS_ID_PATTERN.
  const room = 40 - String(n).length - 1;
  let next = `${candidate.slice(0, room)}-${n}`;
  while (used.has(next)) {
    n++;
    const room2 = 40 - String(n).length - 1;
    next = `${candidate.slice(0, room2)}-${n}`;
  }
  used.add(next);
  return next;
}

/** Any path segment starting with `_` or `.` is excluded from the source scan (e.g. CANVAS/_rejected). */
export function isScannableSegment(segment) {
  return segment.length > 0 && !segment.startsWith('_') && !segment.startsWith('.');
}

export function shortHash(bufferOrString) {
  const hash = crypto.createHash('sha1').update(bufferOrString).digest('hex');
  return hash.slice(0, 10);
}

/**
 * Build-time luminance -> presentation metadata. `mean` is a 0-255 greyscale average
 * (see sharp().stats() in the orchestrator). Kept as pure data-in/data-out so it's
 * unit-testable without image I/O.
 */
export function textThemeFromLuminance(mean) {
  const textTheme = mean < 128 ? 'light' : 'dark';
  // A mid-band mean means the photo doesn't give reliable contrast either way — add a
  // subtle scrim rather than leaving text to chance. Photos confidently dark or
  // confidently bright get no overlay, keeping the library visually premium.
  const overlay = mean >= 95 && mean <= 165 ? 'subtle-dark' : 'none';
  return { textTheme, overlay };
}

/** Orientation-preserving resize target (long edge) per tier. */
export const TIERS = {
  thumb: { longEdge: 320, webp: { quality: 72 }, avif: { quality: 55 } },
  preview: { longEdge: 960, webp: { quality: 78 }, avif: { quality: 60 } },
  full: { longEdge: 1600, webp: { quality: 82 }, avif: { quality: 65 } },
};

/**
 * Given a manifest's full accepted-entry list, produces the small unhashed pointer
 * object (manifest.json) and one shard per category. `popular` is a round-robin sample
 * across categories so the first screen isn't dominated by whichever category has the
 * most photos.
 */
export function buildCatalog(entries, { version, popularLimit = 24 } = {}) {
  const byCategory = new Map();
  for (const entry of entries) {
    if (!byCategory.has(entry.category)) byCategory.set(entry.category, []);
    byCategory.get(entry.category).push(entry);
  }

  const categories = [...byCategory.keys()].sort().map((category) => ({
    id: category,
    count: byCategory.get(category).length,
  }));

  const popular = [];
  const cursors = new Map([...byCategory.keys()].map((c) => [c, 0]));
  outer: while (popular.length < popularLimit) {
    let addedAny = false;
    for (const category of byCategory.keys()) {
      if (popular.length >= popularLimit) break outer;
      const list = byCategory.get(category);
      const cursor = cursors.get(category);
      if (cursor < list.length) {
        popular.push(toPopularEntry(list[cursor]));
        cursors.set(category, cursor + 1);
        addedAny = true;
      }
    }
    if (!addedAny) break;
  }

  const manifest = { version, categories, popular };
  const shards = {};
  for (const [category, list] of byCategory) {
    shards[category] = { version, category, entries: list.map(toFullEntry) };
  }
  return { manifest, shards };
}

function toPopularEntry(e) {
  return {
    id: e.id,
    category: e.category,
    width: e.width,
    height: e.height,
    textTheme: e.textTheme,
    thumb: e.thumb,
  };
}

function toFullEntry(e) {
  return {
    id: e.id,
    category: e.category,
    width: e.width,
    height: e.height,
    textTheme: e.textTheme,
    overlay: e.overlay,
    position: e.position,
    thumb: e.thumb,
    preview: e.preview,
    full: e.full,
  };
}
