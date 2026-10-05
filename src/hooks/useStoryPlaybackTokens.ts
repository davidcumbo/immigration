import { useCallback, useMemo, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { fetchStoryPlaybackTokens, type StoryPlaybackToken } from '../lib/storyVideoUpload';

/** The one field this hook needs; callers pass their own richer row types. */
interface StoryMediaFields {
  id: string;
  media_type?: string | null;
}

/**
 * Playback tokens for every video story in a list.
 *
 * ONE mint for the whole list rather than one per story opened. A token is ~100 bytes and
 * the viewer is about to scroll through these anyway, so batching turns N requests into
 * one — the same reasoning as the Shorts feed's own token window.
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
export function useStoryPlaybackTokens(stories: StoryMediaFields[]) {
  const videoIds = useMemo(
    () => stories.filter((s) => s.media_type === 'video').map((s) => s.id),
    [stories]
  );

  const query = useQuery({
    // Keyed on the ids themselves: a story appearing or expiring out of the list should
    // mint a fresh set rather than reuse a map that no longer covers it.
    queryKey: ['turismo-story-playback-tokens', videoIds.join(',')],
    queryFn: () => fetchStoryPlaybackTokens(videoIds),
    enabled: videoIds.length > 0,
    // Tokens live 90 minutes server-side. Going stale at 45 means a token in use always has
    // at least 45 minutes left — more than the longest story (30 minutes) — so a video never
    // runs out of authorization part-way through.
    staleTime: 45 * 60 * 1000,
    gcTime: 60 * 60 * 1000,
  });

  const retried = useRef<Set<string>>(new Set());
  const { refetch } = query;
  const retryOnError = useCallback(
    (storyId: string) => {
      if (retried.current.has(storyId)) return;
      retried.current.add(storyId);
      void refetch();
    },
    [refetch]
  );

  return { tokens: (query.data ?? {}) as Record<string, StoryPlaybackToken>, retryOnError };
}
