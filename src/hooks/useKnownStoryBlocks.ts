import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { knownBlockedAt, knownBlocks, subscribeSessionBlocks } from '../lib/recommendations/blocking';
import { useBefore } from './useBefore';

const NO_ACCOUNTS: ReadonlySet<string> = new Set();

/**
 * Whoever this page lifetime knows is blocked with the viewer (lib/recommendations/blocking.ts
 * knownBlocks) and still counts for a caller drawing from an answer given at `since` (Infinity: it
 * draws from none) — for every surface the Home draws from an answer held in memory: the stories
 * strip (components/StoriesCoverflow.tsx) and the Shorts row (components/shorts/ViralShortsRow.tsx).
 *
 * The caller is drawn again the moment an entry is noted, and the moment one stops counting
 * (knownBlockedAt's window); reading it asks for nothing.
 */
export function useKnownStoryBlocks(viewerId: string | null | undefined, since: number): ReadonlySet<string> {
  const getKnown = useCallback(() => knownBlocks(viewerId), [viewerId]);
  const known = useSyncExternalStore(subscribeSessionBlocks, getKnown, getKnown);
  const { blocked, lapsesAt } = knownBlockedAt(known, since, Date.now());
  useBefore(lapsesAt ?? 0);
  const list = blocked.join(',');
  return useMemo<ReadonlySet<string>>(() => (list === '' ? NO_ACCOUNTS : new Set(list.split(','))), [list]);
}
