/**
 * Session freeze for the Home Shorts strip posters.
 *
 * Survives ViralShortsRow remounts (compose briefly dropping then re-inserting
 * the slot). Cleared only on explicit feed refresh / new generation adopt —
 * never mid-scroll. Design of the rail is unchanged; this is identity only.
 */

import type { ShortFeedItem } from './shortsClient';

let frozen: ShortFeedItem[] | null = null;
let frozenGeneration: number | null = null;

/** Posters locked for this feed generation (null = not painted yet). */
export function readHomeShortsRailFreeze(generation: number | null | undefined): ShortFeedItem[] | null {
  if (frozen === null || frozen.length === 0) return null;
  if (generation != null && frozenGeneration != null && generation !== frozenGeneration) {
    return null;
  }
  return frozen.slice();
}

/** Latch posters for the current generation once the strip has painted. */
export function writeHomeShortsRailFreeze(
  generation: number | null | undefined,
  rail: readonly ShortFeedItem[],
): void {
  if (!Array.isArray(rail) || rail.length === 0) return;
  frozen = rail.slice();
  frozenGeneration = generation ?? frozenGeneration;
}

/** Pull-to-refresh / adoptFreshHead — allow a new catalogue for the new generation. */
export function resetHomeShortsRailFreeze(nextGeneration?: number | null): void {
  frozen = null;
  frozenGeneration = nextGeneration ?? null;
}
