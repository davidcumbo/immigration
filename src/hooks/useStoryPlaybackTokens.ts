import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchStoryPlaybackTokens, type StoryPlaybackToken } from '../lib/storyVideoUpload';
import { storyPlaybackWindow } from '../lib/storyPlaybackWindow';

/** The one field this hook needs; callers pass their own richer row types. */
interface StoryMediaFields {
  id: string;
  media_type?: string | null;
}

/**
 * Playback tokens for a small window around the open story.
 *
 * An overlapping batch covers several swipes per request, like the Shorts token window.
 * A closed viewer does no work; a long tray never mints tokens for the entire catalogue.
 *
 * An id that is expired, still a draft, or was just deleted comes back WITHOUT a token, and
 * the video simply does not play. That is the property that makes deleting a story take
 * effect immediately even though its bytes sit in R2 until the lifecycle rule collects them
 * (see docs/story-media-lifecycle.md) — the bucket is never directly addressable.
 *
 * `retryOnError` exists because a token can expire while a viewer sits on the page: the
 * media route answers 403 and a <video> reports that as a bare `error` event with no status.
 * It re-mints ONCE per story so a genuinely broken object cannot become a refetch loop.
 */
export function useStoryPlaybackTokens(stories: StoryMediaFields[], activeId: string | null) {
  const retried = useRef<Set<string>>(new Set());
  const playing = useRef<{ id: string; token: StoryPlaybackToken } | null>(null);
  const videoIds = useMemo(
    () => storyPlaybackWindow(stories, activeId).filter((s) => s.media_type === 'video').map((s) => s.id),
    [stories, activeId]
  );

  const query = useQuery({
    // Keyed on the ids themselves: a story appearing or expiring out of the list should
    // mint a fresh set rather than reuse a map that no longer covers it.
    queryKey: ['turismo-story-playback-tokens', videoIds.join(',')],
    queryFn: () => fetchStoryPlaybackTokens(videoIds),
    enabled: videoIds.length > 0,
    // Overlapping slides already have permission to play while the next batch loads.
    // A resolved refusal replaces this placeholder; expired tokens are never reused.
    placeholderData: (previous) => previous && Object.fromEntries(
      Object.entries(previous).filter(([id, token]) => videoIds.includes(id) && token.exp > Date.now() / 1000 + 60),
    ),
    // Tokens live 90 minutes server-side. Going stale at 45 means a token in use always has
    // at least 45 minutes left — more than the longest story (30 minutes) — so a video never
    // runs out of authorization part-way through.
    staleTime: 45 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
  });

  const tokens: Record<string, StoryPlaybackToken> = { ...query.data };
  const held = playing.current;
  // A successful overlapping batch may refresh signatures. Keep the active video's
  // URL stable, but only while the server still returns that id and enough lifetime
  // remains for the longest story. Explicit playback retries must use the fresh token.
  if (held && held.id === activeId && tokens[held.id] && !retried.current.has(held.id)
    && held.token.exp > Date.now() / 1000 + 30 * 60) tokens[held.id] = held.token;
  const activeToken = activeId ? tokens[activeId] : undefined;
  useEffect(() => {
    playing.current = activeId && activeToken ? { id: activeId, token: activeToken } : null;
  }, [activeId, activeToken]);
  const { refetch } = query;
  const retryOnError = useCallback(
    (storyId: string) => {
      if (retried.current.has(storyId)) return;
      retried.current.add(storyId);
      void refetch();
    },
    [refetch]
  );

  return { tokens, retryOnError };
}
