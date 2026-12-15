/**
 * Global Shorts swipe queue for surfaces that open a single Short but must
 * continue into the platform catalogue (Home viral rail, profile, search,
 * notification deep link) — not stay stuck on a 5–10 poster carousel.
 *
 * Chain: optional seed (rail) → viral → for_you → browse. Dedupes by id.
 * Does not remove seen items from the current session queue; callers pass
 * excludeIds for server-side dedup of *future* pages only.
 */

import {
  fetchBrowseFeed,
  fetchForYouFeed,
  fetchViralShorts,
  type ShortFeedItem,
} from './shortsClient';
import { SHORTS_PLAYBACK } from './shortsConfig';

export type ShortsLoadPage = (cursor: {
  excludeIds: string[];
  before: string | null;
}) => Promise<ShortFeedItem[]>;

export interface ChainedShortsLoaderOptions {
  /** Posters already on the opening surface (e.g. Home viral rail), excluding the opened id. */
  seed?: ShortFeedItem[];
  pageSize?: number;
}

/**
 * Builds a loadPage that drains `seed` first, then viral, then For You, then browse.
 * Empty only when every source returns nothing new for this exclude set.
 */
export function createChainedShortsLoader(options: ChainedShortsLoaderOptions = {}): ShortsLoadPage {
  let seed = (options.seed ?? []).slice();
  let viralExhausted = false;
  let forYouExhausted = false;
  let softRetried = false;
  const pageSize = options.pageSize ?? SHORTS_PLAYBACK.feedPageSize;

  async function pullChain(excludeIds: string[], before: string | null): Promise<ShortFeedItem[]> {
    const exclude = new Set(excludeIds);

    if (seed.length > 0) {
      const next = seed.filter((item) => !exclude.has(item.id));
      seed = [];
      if (next.length > 0) return dedupeById(next);
    }

    if (!viralExhausted) {
      const viral = await fetchViralShorts(pageSize, excludeIds);
      const fresh = viral.filter((item) => !exclude.has(item.id));
      if (fresh.length > 0) return dedupeById(fresh);
      viralExhausted = true;
    }

    if (!forYouExhausted) {
      const fyp = await fetchForYouFeed(pageSize, excludeIds);
      const fresh = fyp.filter((item) => !exclude.has(item.id));
      if (fresh.length > 0) return dedupeById(fresh);
      forYouExhausted = true;
    }

    const browse = await fetchBrowseFeed(pageSize, before);
    return dedupeById(browse.filter((item) => !exclude.has(item.id)));
  }

  return async ({ excludeIds, before }) => {
    const page = await pullChain(excludeIds, before);
    if (page.length > 0) return page;
    // Soft retry once: transient empty viral/fyp windows should not end the
    // swipe queue on the rail alone (BUG B residual).
    if (!softRetried) {
      softRetried = true;
      viralExhausted = false;
      forYouExhausted = false;
      return pullChain(excludeIds, null);
    }
    return page;
  };
}

/** Stable open order: selected first, then the rest of the rail, deduped. */
export function seedQueueFromRail(
  rail: readonly ShortFeedItem[],
  selectedId: string,
): ShortFeedItem[] {
  const selected = rail.find((item) => item.id === selectedId);
  const rest = rail.filter((item) => item.id !== selectedId);
  return dedupeById(selected ? [selected, ...rest] : [...rest]);
}

function dedupeById(items: ShortFeedItem[]): ShortFeedItem[] {
  const seen = new Set<string>();
  const out: ShortFeedItem[] = [];
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    out.push(item);
  }
  return out;
}
