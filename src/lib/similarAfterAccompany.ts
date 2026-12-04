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
 * Reveal is delayed so the “Começaste a acompanhar …” toast paints first
 * (owner 2026-11-26). Prefetch runs during that delay so the rail can open
 * with cards ready instead of a spinner fighting the toast.
 *
 * The last *revealed* seed is buffered: the App host is lazy-loaded, so a fast
 * accompany on a profile can fire before the host has subscribed — without a
 * buffer the open is lost and the carousel never appears.
 */

import { platformUrl } from './platform';
import { freshAccessToken } from './freshAccessToken';
import { normalizePeopleSuggestions, PEOPLE_SUGGESTIONS_LIMIT, type SuggestedPerson } from './peopleSuggestions';
import { fetchRecommendations } from './recommendations/client';
import type { RecItem } from './recommendations/types';

export const SIMILAR_AFTER_LIMIT = 12;

/** Wait for the accompany success toast to appear before revealing the rail. */
export const SIMILAR_AFTER_REVEAL_MS = 720;

export type SimilarAfterSeed = {
  id: string;
  name?: string | null;
};

export type OpenSimilarAfterOptions = {
  accessToken?: string | null;
  viewerId?: string | null;
  /** Skip the toast delay (tests). */
  immediate?: boolean;
};

type Listener = (seed: SimilarAfterSeed) => void;

const listeners = new Set<Listener>();
/** Only set after the toast delay — late subscribers must not skip the toast beat. */
let lastSeed: SimilarAfterSeed | null = null;
let pendingSeed: SimilarAfterSeed | null = null;
let revealTimer: ReturnType<typeof setTimeout> | null = null;
let prefetch: { seedId: string; promise: Promise<SuggestedPerson[]> } | null = null;

function publishSeed(seed: SimilarAfterSeed): void {
  lastSeed = seed;
  listeners.forEach((listen) => {
    try { listen(seed); } catch { /* A broken host must not break accompany. */ }
  });
}

export function openSimilarAfterAccompany(
  seed: SimilarAfterSeed,
  opts: OpenSimilarAfterOptions = {},
): void {
  if (!seed?.id) return;
  pendingSeed = seed;
  if (revealTimer) {
    clearTimeout(revealTimer);
    revealTimer = null;
  }

  if (opts.viewerId) {
    prefetch = {
      seedId: seed.id,
      promise: loadSimilarToSeed(seed.id, opts.accessToken, opts.viewerId),
    };
  }

  const reveal = () => {
    revealTimer = null;
    const next = pendingSeed;
    if (!next?.id) return;
    publishSeed(next);
  };

  if (opts.immediate) {
    reveal();
    return;
  }

  revealTimer = setTimeout(reveal, SIMILAR_AFTER_REVEAL_MS);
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
  pendingSeed = null;
  prefetch = null;
  if (revealTimer) {
    clearTimeout(revealTimer);
    revealTimer = null;
  }
}

function isRecItem(value: unknown): value is RecItem {
  return (
    typeof value === 'object'
    && value !== null
    && typeof (value as RecItem).id === 'string'
    && typeof (value as RecItem).reason === 'string'
  );
}

async function resolveAccessToken(passed?: string | null, viewerId?: string | null): Promise<string | null> {
  if (passed) return passed;
  try {
    return await freshAccessToken(viewerId ?? undefined);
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

async function loadSimilarToSeed(
  seedId: string,
  accessToken: string | null | undefined,
  viewerId: string,
  limit = SIMILAR_AFTER_LIMIT,
): Promise<SuggestedPerson[]> {
  const token = await resolveAccessToken(accessToken, viewerId);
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

export async function fetchSimilarToSeed(
  seedId: string,
  accessToken: string | null | undefined,
  viewerId: string,
  limit = SIMILAR_AFTER_LIMIT,
): Promise<SuggestedPerson[]> {
  if (prefetch && prefetch.seedId === seedId) {
    const hit = prefetch.promise;
    prefetch = null;
    return hit;
  }
  return loadSimilarToSeed(seedId, accessToken, viewerId, limit);
}
