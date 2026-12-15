/**
 * Home feed Shorts rail order — dynamic, not a fixed ranking dump.
 *
 * The discovery mix decides WHERE the Shorts strip lands; this decides WHICH
 * poster is first / middle / last in the rail. Order is stable within a short
 * time bucket so React re-renders do not reshuffle under the thumb, then
 * rotates so the strip is not the same sequence every visit / every few minutes.
 */

const BUCKET_MS = 3 * 60 * 1000;

function hashSeed(parts: readonly string[], bucket: number): number {
  let h = (bucket * 2654435761) >>> 0;
  for (const part of parts) {
    for (let i = 0; i < part.length; i += 1) {
      h = Math.imul(h ^ part.charCodeAt(i), 16777619);
    }
    h = Math.imul(h ^ 0x9e3779b9, 16777619);
  }
  return h >>> 0;
}

/** Fisher–Yates with a deterministic seed (mulberry32). */
function shuffleWithSeed<T>(items: readonly T[], seed: number): T[] {
  const out = items.slice();
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(next() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/**
 * Order Short posters for the feed rail. Same ids + same time bucket → same
 * order; a later bucket (or a different set of ids) yields a different order.
 */
export function orderViralShortsRail<T extends { id: string }>(
  shorts: readonly T[],
  nowMs: number = Date.now(),
): T[] {
  if (!Array.isArray(shorts) || shorts.length <= 1) {
    return Array.isArray(shorts) ? shorts.slice() : [];
  }
  const ids = shorts.map((row) => String(row?.id ?? '')).filter(Boolean);
  if (ids.length <= 1) return shorts.slice();
  const bucket = Math.floor(nowMs / BUCKET_MS);
  const seed = hashSeed(ids, bucket);
  return shuffleWithSeed(shorts, seed);
}

/** Exposed for tests — bucket length in ms. */
export const SHORTS_FEED_ORDER_BUCKET_MS = BUCKET_MS;

/**
 * How thin a live list must be before we refuse to replace a fuller painted
 * rail (same ceiling as preferFullerViralShortsSeed / browse backfill).
 */
const THIN_RAIL_MAX = 3;

/**
 * Once the Home Shorts strip has painted a solid rail, lock it for the
 * generation (BUG A / PROOF B: same position, same videos until PTR).
 *
 * - Empty live list → keep freeze.
 * - Thin shrink (e.g. 10 → 2) → keep freeze.
 * - Grow from a thin first paint (≤ THIN_RAIL_MAX) → allow fuller list once.
 * - After a solid paint (> THIN_RAIL_MAX) → never replace with another catalogue.
 */
export function freezeViralShortsRail<T>(
  ordered: readonly T[],
  previousFrozen: readonly T[] | null,
): { rail: T[]; nextFrozen: T[] | null } {
  if (ordered.length === 0) {
    if (previousFrozen && previousFrozen.length > 0) {
      return { rail: previousFrozen.slice(), nextFrozen: previousFrozen.slice() };
    }
    return { rail: [], nextFrozen: previousFrozen ? previousFrozen.slice() : null };
  }
  if (!previousFrozen || previousFrozen.length === 0) {
    const snapshot = ordered.slice();
    return { rail: snapshot, nextFrozen: snapshot };
  }
  // Solid paint already on screen — lock (same videos until refresh resets freeze).
  if (previousFrozen.length > THIN_RAIL_MAX) {
    return { rail: previousFrozen.slice(), nextFrozen: previousFrozen.slice() };
  }
  if (ordered.length <= THIN_RAIL_MAX && previousFrozen.length > ordered.length) {
    return { rail: previousFrozen.slice(), nextFrozen: previousFrozen.slice() };
  }
  // Thin first paint may grow once to a fuller backfill.
  const snapshot = ordered.slice();
  return { rail: snapshot, nextFrozen: snapshot };
}
