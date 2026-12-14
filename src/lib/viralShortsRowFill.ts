import { fetchBrowseFeed, fetchViralShorts, type ShortFeedItem } from './shortsClient';

/**
 * Home Shorts strip loader: viral ranking first, then browse-catalogue backfill
 * so the rail can show up to `limit` posters when the viral window is thin
 * (owner: up to 10 Shorts on the feed strip).
 */
export async function loadViralShortsRow(
  limit: number,
  exclude: readonly string[] = [],
): Promise<ShortFeedItem[]> {
  const cap = Math.max(1, Math.min(30, Math.trunc(limit) || 1));
  const viral = await fetchViralShorts(cap, [...exclude]);
  if (viral.length >= cap) return viral.slice(0, cap);

  const have = new Set<string>(exclude);
  for (const short of viral) have.add(short.id);

  // Browse is newest-first catalogue (no viral window). Pull enough to fill after dedupe.
  const browse = await fetchBrowseFeed(cap + have.size, null);
  const out = [...viral];
  for (const short of browse) {
    if (have.has(short.id)) continue;
    have.add(short.id);
    out.push(short);
    if (out.length >= cap) break;
  }
  return out;
}

/**
 * How thin an aggregator seed must be before we refuse to overwrite a fuller
 * strip already painted (matches ViralShortsRow's browse backfill gate).
 * A near-full page seed (e.g. 9 after one author is blocked) still replaces
 * the strip's own viral fetch so Home stays one coherent catalogue.
 */
export const THIN_VIRAL_SEED_MAX = 3;

/**
 * Aggregator seed must not wipe a fuller strip already on screen (10 → 2).
 * Only refuse clearly thin incoming lists; otherwise take the page seed.
 * Previous may be ShortFeedItem[] (strip fetch) while incoming is HomeShortRow[]
 * (aggregator seed) — both only need `id` for the length guard.
 */
export function preferFullerViralShortsSeed<T extends { id: string }>(
  previous: readonly { id: string }[] | undefined | null,
  incoming: readonly T[],
): readonly T[] | readonly { id: string }[] {
  const held = Array.isArray(previous) ? previous : [];
  const next = Array.isArray(incoming) ? incoming : [];
  if (next.length === 0 && held.length > 0) return held;
  if (held.length === 0) return next;
  if (next.length <= THIN_VIRAL_SEED_MAX && held.length > next.length) return held;
  return next;
}

