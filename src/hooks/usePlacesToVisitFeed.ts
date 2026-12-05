import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import {
  fetchPlacesToVisitFeed,
  PLACES_TO_VISIT_FEED_LIMIT,
  type PlacesToVisitCountry,
} from '../lib/placesToVisitFeed';

export function usePlacesToVisitFeed(enabled = true) {
  const { session } = useAuth();
  const viewerId = session?.user.id;
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.feed.placesToVisit(viewerId, PLACES_TO_VISIT_FEED_LIMIT),
    enabled: enabled && Boolean(viewerId),
    queryFn: () => fetchPlacesToVisitFeed(viewerId, PLACES_TO_VISIT_FEED_LIMIT),
  });
  return {
    countries: useMemo<PlacesToVisitCountry[]>(
      () => (viewerId ? (query.data ?? []) : []),
      [query.data, viewerId],
    ),
    loading: query.isLoading || query.isFetching,
    isError: query.isError,
    retry: query.refetch,
  };
}
