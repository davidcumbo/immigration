/**
 * After the viewer starts accompanying someone, open a horizontal carousel of
 * profiles similar to that seed (Worker: GET /api/rec/similar-to).
 *
 * One module bus so every accompany control (AccompanyButton, profile avatar)
 * shares the same host without each surface re-implementing the rail.
 */

import { platformUrl } from './platform';
import { normalizePeopleSuggestions, type SuggestedPerson } from './peopleSuggestions';
import type { RecItem } from './recommendations/types';

export const SIMILAR_AFTER_LIMIT = 12;

export type SimilarAfterSeed = {
  id: string;
  name?: string | null;
};

type Listener = (seed: SimilarAfterSeed) => void;

const listeners = new Set<Listener>();

export function openSimilarAfterAccompany(seed: SimilarAfterSeed): void {
  if (!seed?.id) return;
  listeners.forEach((listen) => {
    try { listen(seed); } catch { /* A broken host must not break accompany. */ }
  });
}

export function subscribeSimilarAfterAccompany(listen: Listener): () => void {
  listeners.add(listen);
  return () => { listeners.delete(listen); };
}

function isRecItem(value: unknown): value is RecItem {
  return (
    typeof value === 'object'
    && value !== null
    && typeof (value as RecItem).id === 'string'
    && typeof (value as RecItem).reason === 'string'
  );
}

export async function fetchSimilarToSeed(
  seedId: string,
  accessToken: string,
  viewerId: string,
  limit = SIMILAR_AFTER_LIMIT,
): Promise<SuggestedPerson[]> {
  try {
    const response = await fetch(
      platformUrl(`/api/rec/similar-to?seed=${encodeURIComponent(seedId)}&limit=${limit}`),
      { headers: { Authorization: `Bearer ${accessToken}` } },
    );
    if (!response.ok) return [];
    const payload = await response.json() as { items?: unknown };
    const items = Array.isArray(payload.items) ? payload.items.filter(isRecItem) : [];
    return normalizePeopleSuggestions(items, viewerId);
  } catch {
    return [];
  }
}
