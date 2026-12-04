import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import {
  fetchGroupTopicFeed,
  GROUP_TOPIC_FEED_LIMIT,
  type GroupTopicFeedCard,
} from '../lib/groupTopicFeed';

export function useGroupTopicFeed(enabled = true) {
  const { session } = useAuth();
  const viewerId = session?.user.id;
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.feed.groupTopics(viewerId, GROUP_TOPIC_FEED_LIMIT),
    enabled: enabled && Boolean(viewerId),
    queryFn: () => fetchGroupTopicFeed(viewerId, GROUP_TOPIC_FEED_LIMIT),
  });
  return {
    topics: useMemo<GroupTopicFeedCard[]>(
      () => (viewerId ? (query.data ?? []) : []),
      [query.data, viewerId],
    ),
    loading: query.isLoading || query.isFetching,
    isError: query.isError,
    retry: query.refetch,
  };
}
