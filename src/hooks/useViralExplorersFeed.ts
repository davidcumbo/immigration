import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import {
  fetchViralExplorersFeed,
  VIRAL_EXPLORERS_FEED_LIMIT,
  type ViralExplorer,
} from '../lib/viralExplorersFeed';

export function useViralExplorersFeed(enabled = true) {
  const { session } = useAuth();
  const viewerId = session?.user.id;
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.feed.viralExplorers(viewerId ?? null),
    queryFn: () => fetchViralExplorersFeed(viewerId, VIRAL_EXPLORERS_FEED_LIMIT),
    enabled: Boolean(enabled && viewerId),
  });
  return {
    people: useMemo<ViralExplorer[]>(() => query.data ?? [], [query.data]),
    isLoading: query.isLoading,
    isError: query.isError,
  };
}
