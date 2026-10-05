import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { suggestionDay } from '../lib/suggestionDay';
import { fetchDailyCommunityJoinCount } from '../lib/recommendations/communityActivity';
import { canShowCommunitySuggestions, readCommunitySuggestionsSeen } from '../lib/communitySuggestions';

export function useCommunitySuggestionFrequency(viewerId: string | undefined, enabled: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => setNow(Date.now());
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [enabled]);
  const day = suggestionDay(now);
  // Retain the exposure from before this visit. Seeing a rail must not hide it
  // or the later rails while the viewer is scrolling through this same feed.
  const priorExposure = useMemo(() => readCommunitySuggestionsSeen(viewerId), [viewerId, day.start]);
  const activity = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.recommendations.dailyCommunityJoins(viewerId, day.start),
    queryFn: () => fetchDailyCommunityJoinCount(viewerId!, day.start, day.end),
    enabled: enabled && Boolean(viewerId),
    refetchInterval: 5 * 60_000,
  });
  const joinedToday = activity.data ?? null;
  return {
    joinedToday,
    enabled: enabled && activity.isFetched && canShowCommunitySuggestions(viewerId, now, joinedToday, priorExposure),
  };
}
