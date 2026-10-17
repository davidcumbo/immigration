import { useSyncExternalStore } from 'react';
import { sessionBlocks, subscribeSessionBlocks } from '../lib/recommendations/blocking';

/**
 * The accounts the viewer blocked or muted in this session (lib/recommendations/blocking.ts):
 * whatever draws an answer the server gave before such a block leaves them out, and re-renders
 * the moment one is made.
 */
export function useSessionBlocks(): ReadonlySet<string> {
  return useSyncExternalStore(subscribeSessionBlocks, sessionBlocks, sessionBlocks);
}
