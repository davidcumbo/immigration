/**
 * After the viewer starts accompanying someone, open a horizontal carousel of
 * profiles similar to that seed (Worker: GET /api/rec/similar-to).
 *
 * The Worker scores against the seed first (real shared signals only). When that
 * set is thin it fills with proximity to the viewer. A general people rail is
 * only the last resort if the Worker is empty or unreachable.
 *
 * One module bus so every accompany control (AccompanyButton, profile avatar)
 * shares the same host without each surface re-implementing the rail.
 *
 * The last seed is buffered: the App host is lazy-loaded, so a fast accompany
 * on a profile can fire before the host has subscribed — without a buffer the
 * open is lost and the carousel never appears.
 */

import { platformUrl } from './platform';
import { supabase } from './supabase';
import { normalizePeopleSuggestions, PEOPLE_SUGGESTIONS_LIMIT, type SuggestedPerson } from './peopleSuggestions';
import { fetchRecommendations } from './recommendations/client';
import type { RecItem } from './recommendations/types';

export const SIMILAR_AFTER_LIMIT = 12;

export type SimilarAfterSeed = {
  id: string;
  name?: string | null;
};

type Listener = (seed: SimilarAfterSeed) => void;

const listeners = new Set<Listener>();
let lastSeed: SimilarAfterSeed | null = null;

export function openSimilarAfterAccompany(seed: SimilarAfterSeed): void {
  if (!seed?.id) return;
  lastSeed = seed;
  listeners.forEach((listen) => {
    try { listen(seed); } catch { /* A broken host must not break accompany. */ }
  });
}

export function subscribeSimilarAfterAccompany(listen: Listener): () => void {
  listeners.add(listen);
  if (lastSeed) {
    try { listen(lastSeed); } catch { /* Same as open: never break accompany. */ }
  }
  return () => { listeners.delete(listen); };
}

/** Cleared when the host closes, so a remount does not reopen a dismissed rail. */
export function clearSimilarAfterAccompany(): void {
  lastSeed = null;
}

function isRecItem(value: unknown): value is RecItem {
  return (
    typeof value === 'object'
    && value !== null
    && typeof (value as RecItem).id === 'string'
    && typeof (value as RecItem).reason === 'string'
  );
}

async function resolveAccessToken(passed?: string | null): Promise<string | null> {
  if (passed) return passed;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

async function fetchSimilarFromWorker(
  seedId: string,
  accessToken: string,
  viewerId: string,
  limit: number,
): Promise<SuggestedPerson[]> {
  const response = await fetch(
    platformUrl(`/api/rec/similar-to?seed=${encodeURIComponent(seedId)}&limit=${limit}`),
    { headers: { Authorization: `Bearer ${accessToken}` } },
  );
  if (!response.ok) return [];
  const payload = await response.json() as { items?: unknown };
  const items = Array.isArray(payload.items) ? payload.items.filter(isRecItem) : [];
  return normalizePeopleSuggestions(items, viewerId);
}

/** General people suggestions, seed removed — used when similar-to is empty or unreachable. */
async function fetchPeopleFallback(
  seedId: string,
  viewerId: string,
  limit: number,
): Promise<SuggestedPerson[]> {
  const result = await fetchRecommendations('people', Math.max(limit, Math.min(PEOPLE_SUGGESTIONS_LIMIT, 40)));
  return normalizePeopleSuggestions(result.items, viewerId)
    .filter((person) => person.id !== seedId)
    .slice(0, limit);
}

export async function fetchSimilarToSeed(
  seedId: string,
  accessToken: string | null | undefined,
  viewerId: string,
  limit = SIMILAR_AFTER_LIMIT,
): Promise<SuggestedPerson[]> {
  const token = await resolveAccessToken(accessToken);
  try {
    if (token) {
      const similar = await fetchSimilarFromWorker(seedId, token, viewerId, limit);
      if (similar.length) return similar;
    }
    return await fetchPeopleFallback(seedId, viewerId, limit);
  } catch {
    try {
      return await fetchPeopleFallback(seedId, viewerId, limit);
    } catch {
      return [];
    }
  }
}
