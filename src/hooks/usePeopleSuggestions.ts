import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchRecommendations, markNotInterested } from '../lib/recommendations/client';
import { seedAccompanyStatuses } from '../lib/recommendations/accompany';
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
      const startedAt = Date.now();
      const result = await fetchRecommendations('people', PEOPLE_SUGGESTIONS_LIMIT);
      // rec_surface_people never offers an account the viewer already accompanies (its
      // candidate pool leaves out their user_follows), so every card starts at "Acompanhar"
      // without asking. The buttons keep their optimistic follow/unfollow.
      const people = normalizePeopleSuggestions(result.items, viewerId ?? '');
      seedAccompanyStatuses(client, viewerId, people.map((person) => [person.id, { following: false }]), startedAt);
      return result;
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
    // isFetching covers the first load and a refetch after accompany invalidation —
    // isLoading alone goes false while a refetch still has empty placeholder data.
    loading: query.isLoading || query.isFetching,
    dismiss: dismissal.mutate,
    dismissingId: dismissal.isPending ? dismissal.variables : undefined,
  };
}
