import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchRecommendations, markNotInterested } from '../lib/recommendations/client';
import { recordRecEvent } from '../lib/recommendations/signals';
import { recordDiscoveryDismissal } from '../lib/discovery/sessionState';
import type { RecResult } from '../lib/recommendations/types';
import {
  normalizeSpecialistSuggestions,
  SPECIALIST_SUGGESTIONS_LIMIT,
} from '../lib/specialistSuggestions';

export function useSpecialistSuggestions(enabled = true, surface = 'home_feed_specialists') {
  const { session } = useAuth();
  const viewerId = session?.user.id;
  const { t } = useLanguage();
  const { addToast } = useToast();
  const client = useQueryClient();
  const key = queryKeys.recommendations.surface(viewerId, 'specialists', SPECIALIST_SUGGESTIONS_LIMIT);
  const specialistFallback = t('specialist') || 'Especialista';
  const bookedProofLabel = (count: number) => {
    const template = t('recProofBooked') || '{count} people booked this specialist';
    return template.replace(/\{count\}/g, String(count));
  };
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: key,
    queryFn: () => fetchRecommendations('specialists', SPECIALIST_SUGGESTIONS_LIMIT),
    enabled: enabled && Boolean(viewerId),
  });
  const dismissal = useMutation({
    // Business id — matches rec_surface_specialists / suppressedEntities.
    mutationFn: (businessId: string) => markNotInterested('entity', businessId, 'specialist'),
    onSuccess: (_, businessId) => {
      client.setQueryData<RecResult>(key, (previous) => previous && ({
        ...previous,
        items: previous.items.filter((item) => item.id !== businessId),
      }));
      recordRecEvent({ type: 'suggestion_dismiss', kind: 'specialist', id: businessId }, surface);
      recordDiscoveryDismissal();
    },
    onError: () => addToast(t('peopleDismissFailed'), 'error'),
  });
  return {
    specialists: viewerId
      ? normalizeSpecialistSuggestions(
        query.data?.items ?? [],
        viewerId,
        bookedProofLabel,
        specialistFallback,
      )
      : [],
    loading: query.isLoading || query.isFetching,
    dismiss: dismissal.mutate,
    dismissingId: dismissal.isPending ? dismissal.variables : undefined,
  };
}
