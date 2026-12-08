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
