/**
 * Global Shorts swipe queue hook — same chain for Home rail, Profile, Search/Explore,
 * and any surface that opens ShortViewerModal with a single Short.
 *
 * Not a Zustand store: the platform already keeps queue state inside ShortsFeed
 * (`items` + loadMore). This hook memoises the chained loader + seed so every
 * entry point shares one contract.
 */

import { useMemo } from 'react';
import type { ShortFeedItem } from '../lib/shortsClient';
import {
  createChainedShortsLoader,
  seedQueueFromRail,
  type ShortsLoadPage,
} from '../lib/shortsGlobalQueue';

export interface ShortsQueueOpen {
  /** Short the member tapped. */
  selected: ShortFeedItem | null;
  /** Visible posters on that surface (rail / grid), may be empty. */
  rail?: readonly ShortFeedItem[];
}

export interface ShortsQueue {
  loadPage: ShortsLoadPage;
  initialItems: ShortFeedItem[];
  recycleWhenEmpty: false;
}

/** Build the open payload for ShortViewerModal from a selected Short + surface rail. */
export function useShortsQueue({ selected, rail = [] }: ShortsQueueOpen): ShortsQueue {
  const initialItems = useMemo(
    () => (selected ? seedQueueFromRail(rail, selected.id) : []),
    [selected, rail],
  );
  const loadPage = useMemo(
    () => createChainedShortsLoader({
      seed: selected
        ? seedQueueFromRail(rail, selected.id).filter((item) => item.id !== selected.id)
        : [...rail],
    }),
    [selected, rail],
  );
  return { loadPage, initialItems, recycleWhenEmpty: false };
}
