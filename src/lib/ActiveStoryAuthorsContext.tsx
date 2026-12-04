/**
 * Shared map of members with a live story, for Avatar rings across the app.
 *
 * One React Query read (Worker `/api/stories/active-authors`). Avatars pass `userId`
 * and ask `storyRingState(userId)` — never a per-face database call.
 */

import React, { createContext, useContext, useMemo, useSyncExternalStore } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from './AuthContext';
import { queryKeys } from './queryKeys';
import { sensitiveQueryOptions } from './queryOptions';
import { fetchActiveStoryAuthors } from './activeStoryAuthors';
import { getStorySeenEpoch, seenStoryIds, subscribeStorySeen } from './storySeen';

export type StoryRingState = 'none' | 'unseen' | 'seen';

type ActiveStoryAuthorsValue = {
  storyRingState: (userId: string | null | undefined) => StoryRingState;
};

const ActiveStoryAuthorsContext = createContext<ActiveStoryAuthorsValue>({
  storyRingState: () => 'none',
});

export function ActiveStoryAuthorsProvider({ children }: { children: React.ReactNode }) {
  const { session } = useAuth();
  const viewerId = session?.user?.id;
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.feed.activeStoryAuthors(viewerId),
    enabled: Boolean(viewerId),
    staleTime: 45_000,
    queryFn: fetchActiveStoryAuthors,
  });
  // Seen ids live on the device; epoch bumps when StoryLightbox marks a story.
  const seenEpoch = useSyncExternalStore(subscribeStorySeen, getStorySeenEpoch, () => 0);

  const value = useMemo<ActiveStoryAuthorsValue>(() => {
    const byAuthor = new Map<string, string[]>();
    for (const row of query.data ?? []) byAuthor.set(row.id, row.storyIds);
    return {
      storyRingState: (userId) => {
        if (!userId) return 'none';
        const storyIds = byAuthor.get(userId);
        if (!storyIds?.length) return 'none';
        const seen = seenStoryIds();
        return storyIds.every((id) => seen.has(id)) ? 'seen' : 'unseen';
      },
    };
  }, [query.data, seenEpoch]);

  return (
    <ActiveStoryAuthorsContext.Provider value={value}>
      {children}
    </ActiveStoryAuthorsContext.Provider>
  );
}

export function useStoryRingState(userId: string | null | undefined): StoryRingState {
  return useContext(ActiveStoryAuthorsContext).storyRingState(userId);
}
