import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchDailyAccompanyCount } from '../lib/recommendations/accompany';
import { canShowPeopleSuggestions, peopleSuggestionDay, readPeopleSuggestionsSeen } from '../lib/peopleSuggestions';

export function usePeopleSuggestionFrequency(viewerId: string | undefined, accompanyingCount: number | null | undefined, enabled: boolean) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => setNow(Date.now());
    refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => { window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [enabled]);
  const day = peopleSuggestionDay(now);
  // Capture prior exposure once per visit/day. Marking a rail visible must not
  // immediately remove it (or the later rails) from the current feed.
  const priorExposure = useMemo(() => readPeopleSuggestionsSeen(viewerId), [viewerId, day.start]);
  const activity = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.recommendations.dailyAccompany(viewerId, day.start),
    queryFn: () => fetchDailyAccompanyCount(viewerId!, day.start, day.end),
    enabled: enabled && Boolean(viewerId),
    refetchInterval: 5 * 60_000,
  });
  const addedToday = activity.data ?? null;
  return {
    addedToday,
    enabled: enabled && activity.isFetched && canShowPeopleSuggestions(viewerId, accompanyingCount, now, addedToday, priorExposure),
  };
}
