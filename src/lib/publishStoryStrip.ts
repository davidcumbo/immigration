/**
 * Puts the creator's just-published story into the Home carousel cache at once.
 *
 * No RPC, no feed refetch, no aggregator kick: the strip is often seeded with
 * `mayFetch: false`, so invalidation alone never redraws it. A cache write does.
 */

import type { LightboxStory } from '../components/StoryLightbox';
import { HOME_STRIP_LIMIT } from './homeStrips';

export interface PublishedStorySeed {
  id: string;
  userId: string;
  mediaUrl: string;
  description?: string | null;
  mediaType?: string | null;
  fullName?: string | null;
  avatarUrl?: string | null;
  /** Defaults to now. */
  createdAt?: string;
}

export interface StoryRankingCache {
  surface: string;
  personalized: boolean;
  items: ReadonlyArray<{ id: string; score: number; reason: string }>;
}

const STORY_LIFE_MS = 48 * 60 * 60 * 1000;

/** One strip row from what the publish job already knows. */
export function publishedStoryRow(seed: PublishedStorySeed): LightboxStory {
  const created = seed.createdAt ?? new Date().toISOString();
  const expires = new Date(Date.parse(created) + STORY_LIFE_MS).toISOString();
  return {
    id: seed.id,
    user_id: seed.userId,
    media_url: seed.mediaUrl,
    description: seed.description ?? null,
    created_at: created,
    expires_at: expires,
    reactions_count: 0,
    views_count: 0,
    full_name: seed.fullName ?? null,
    avatar_url: seed.avatarUrl ?? null,
    media_type: seed.mediaType ?? 'image',
  };
}

/** Newest first. Idempotent. Caps at the Home strip limit. */
export function prependStoryToStrip(
  held: readonly LightboxStory[] | undefined,
  story: LightboxStory,
  limit = HOME_STRIP_LIMIT,
): LightboxStory[] {
  const rest = (held ?? []).filter((row) => row.id !== story.id);
  return [story, ...rest].slice(0, Math.max(1, limit));
}

/** Puts the new id first so a ranking filter cannot hide it. */
export function prependStoryToRanking(
  held: StoryRankingCache | undefined,
  storyId: string,
  limit = HOME_STRIP_LIMIT,
): StoryRankingCache {
  const items = (held?.items ?? []).filter((item) => item.id !== storyId);
  return {
    surface: held?.surface ?? 'stories',
    personalized: held?.personalized ?? false,
    items: [{ id: storyId, score: 0, reason: 'popular' }, ...items].slice(0, Math.max(1, limit)),
  };
}

/** Replaces a strip row once the durable lookup answers (blob thumbnail → R2 URL). */
export function replaceStoryInStrip(
  held: readonly LightboxStory[] | undefined,
  story: LightboxStory,
): LightboxStory[] | undefined {
  if (!held || held.length === 0) return held ? [...held] : undefined;
  let found = false;
  const next = held.map((row) => {
    if (row.id !== story.id) return row;
    found = true;
    return story;
  });
  return found ? next : [...held];
}

/**
 * A late Home page must not wipe the member's own stories off the carousel. Keeps every
 * row of theirs that the new list does not already carry, newest first, under the strip cap.
 */
export function keepViewerStoriesInStrip(
  incoming: readonly LightboxStory[],
  previous: readonly LightboxStory[] | undefined,
  viewerId: string,
  limit = HOME_STRIP_LIMIT,
): LightboxStory[] {
  if (!viewerId) return [...incoming];
  const have = new Set(incoming.map((row) => row.id));
  const missing = (previous ?? []).filter((row) => row.user_id === viewerId && !have.has(row.id));
  if (missing.length === 0) return [...incoming];
  return [...missing, ...incoming].slice(0, Math.max(1, limit));
}

/** Same for the ranking ids: own story ids stay first so the draw cannot drop them. */
export function keepViewerStoryIdsInRanking(
  incoming: StoryRankingCache | undefined,
  ownIds: readonly string[],
  limit = HOME_STRIP_LIMIT,
): StoryRankingCache {
  let ranked = incoming ?? { surface: 'stories', personalized: false, items: [] };
  for (let i = ownIds.length - 1; i >= 0; i--) {
    ranked = prependStoryToRanking(ranked, ownIds[i], limit);
  }
  return ranked;
}
