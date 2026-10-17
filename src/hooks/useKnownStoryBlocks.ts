import { useCallback, useMemo, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { LAST_CLEARANCE_MAX_AGE_MS, knownStoryBlocks } from '../lib/homeStrips';

const NO_ACCOUNTS: ReadonlySet<string> = new Set();

/**
 * Whoever a stories-strip block answer names (lib/homeStrips.ts knownStoryBlocks), for every
 * surface the Home draws from an answer held in memory: the stories strip
 * (components/StoriesCoverflow.tsx) and the Shorts row (components/shorts/ViralShortsRow.tsx).
 * Counted: every answer given in the last LAST_CLEARANCE_MAX_AGE_MS, and every one given at or
 * after `since` — the moment the caller's own answer was given (Infinity: it holds none), since
 * that answer cannot know of a block named after it.
 *
 * Read through the query cache's own events, so the caller is drawn again the moment such an
 * answer lands; reading it asks for nothing.
 */
export function useKnownStoryBlocks(viewerId: string | null | undefined, since: number): ReadonlySet<string> {
  const queryClient = useQueryClient();
  const subscribe = useCallback(
    (onChange: () => void) => queryClient.getQueryCache().subscribe(onChange),
    [queryClient],
  );
  const list = useSyncExternalStore(subscribe, () =>
    knownStoryBlocks(
      queryClient.getQueryCache(),
      viewerId,
      Math.min(Date.now() - LAST_CLEARANCE_MAX_AGE_MS, since),
    ).join(','));
  return useMemo<ReadonlySet<string>>(() => (list === '' ? NO_ACCOUNTS : new Set(list.split(','))), [list]);
}
