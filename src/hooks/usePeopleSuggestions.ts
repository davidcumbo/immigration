import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchRecommendations, markNotInterested } from '../lib/recommendations/client';
import { fetchAccompanyStatusBatch } from '../lib/recommendations/accompany';
import { recordRecEvent } from '../lib/recommendations/signals';
import { recordDiscoveryDismissal } from '../lib/discovery/sessionState';
import type { RecResult } from '../lib/recommendations/types';
import { normalizePeopleSuggestions, PEOPLE_SUGGESTIONS_LIMIT } from '../lib/peopleSuggestions';

export function usePeopleSuggestions(enabled = true, surface = 'people') {
  const { session } = useAuth();
  const viewerId = session?.user.id;
  const { t } = useLanguage();
  const { addToast } = useToast();
  const client = useQueryClient();
  const key = queryKeys.recommendations.surface(viewerId, 'people', PEOPLE_SUGGESTIONS_LIMIT);
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: key,
    queryFn: async () => {
      const result = await fetchRecommendations('people', PEOPLE_SUGGESTIONS_LIMIT);
      const ids = normalizePeopleSuggestions(result.items, viewerId ?? '').map((person) => person.id);
      const statuses = await fetchAccompanyStatusBatch(ids);
      // Seed the shared relationship cache in one request, before cards mount.
      // Buttons keep using the existing optimistic follow/unfollow mutations.
      for (const id of ids) {
        if (statuses[id]) client.setQueryData(queryKeys.accompany.status(viewerId, id), statuses[id]);
      }
      return { ...result, items: result.items.filter((item) => !statuses[item.id]?.following) };
    },
    enabled: enabled && Boolean(viewerId),
  });
  const dismissal = useMutation({
    mutationFn: (id: string) => markNotInterested('entity', id, 'profile'),
    onSuccess: (_, id) => {
      client.setQueryData<RecResult>(key, (previous) => previous && ({
        ...previous, items: previous.items.filter((item) => item.id !== id),
      }));
      recordRecEvent({ type: 'suggestion_dismiss', kind: 'profile', id }, surface);
      // The cadence has to react to this before the next visit (lib/discovery/).
      recordDiscoveryDismissal();
    },
    onError: () => addToast(t('peopleDismissFailed'), 'error'),
  });
  return {
    people: viewerId ? normalizePeopleSuggestions(query.data?.items ?? [], viewerId) : [],
    loading: query.isLoading,
    dismiss: dismissal.mutate,
    dismissingId: dismissal.isPending ? dismissal.variables : undefined,
  };
}
