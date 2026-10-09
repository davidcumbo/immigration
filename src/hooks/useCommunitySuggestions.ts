import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { supabase } from '../lib/supabase';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { fetchRecommendations, markNotInterested } from '../lib/recommendations/client';
import { recordRecEvent } from '../lib/recommendations/signals';
import { recordDiscoveryDismissal, recordDiscoveryEngagement } from '../lib/discovery/sessionState';
import { COMMUNITY_SUGGESTIONS_LIMIT, normalizeCommunitySuggestions, type CommunitySuggestionsResult } from '../lib/communitySuggestions';

export function useCommunitySuggestions(enabled = true, surface = 'communities') {
  const { session } = useAuth();
  const viewerId = session?.user.id;
  const { t } = useLanguage();
  const { addToast } = useToast();
  const client = useQueryClient();
  const key = queryKeys.recommendations.surface(viewerId, 'communities', COMMUNITY_SUGGESTIONS_LIMIT);
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: key,
    enabled: enabled && Boolean(viewerId),
    queryFn: async (): Promise<CommunitySuggestionsResult> => {
      const [result, memberships] = await Promise.all([
        fetchRecommendations('communities', COMMUNITY_SUGGESTIONS_LIMIT),
        supabase.from('group_members').select('group_id', { count: 'exact' }).eq('user_id', viewerId!).limit(100),
      ]);
      // Ranking, exclusions and personalization remain owned by rec_recommend.
      // The membership read only controls frequency and removes recently joined rows.
      const joined = new Set(memberships.error ? [] : (memberships.data ?? []).map((row) => row.group_id));
      return {
        ...result,
        joinedCount: memberships.error ? null : memberships.count,
        items: result.items.filter((item) => !joined.has(item.id)),
      };
    },
  });
  const removeSuggestion = async (id: string) => {
    await client.cancelQueries({ queryKey: key });
    client.setQueryData<CommunitySuggestionsResult>(key, (previous) => previous && ({
      ...previous, items: previous.items.filter((item) => item.id !== id),
    }));
  };
  const dismiss = useMutation({
    mutationFn: (id: string) => markNotInterested('entity', id, 'community'),
    onSuccess: async (_, id) => {
      await removeSuggestion(id);
      recordRecEvent({ type: 'suggestion_dismiss', kind: 'community', id }, surface);
      recordDiscoveryDismissal();
    },
    onError: () => addToast(t('communityDismissFailed'), 'error'),
  });
  const join = useMutation({
    mutationFn: async (id: string) => {
      if (!viewerId) throw new Error('Authentication required');
      // Same membership write as ChatGroupPage, with its RLS and group limit intact.
      const { error } = await supabase.from('group_members').insert({ group_id: id, user_id: viewerId });
      if (error) throw error;
    },
    onSuccess: async (_, id) => {
      await removeSuggestion(id);
      recordRecEvent({ type: 'community_join', kind: 'community', id }, surface);
      // Taking a suggestion earns more of them, for this visit and for the week.
      recordDiscoveryEngagement();
      addToast(t('communitySuggestionJoined'), 'success');
      void client.invalidateQueries({ queryKey: queryKeys.recommendations.all });
      void client.invalidateQueries({ queryKey: queryKeys.community.all });
      void client.invalidateQueries({ queryKey: ['my-groups', viewerId] });
      void client.invalidateQueries({ queryKey: queryKeys.profiles.joinedGroups(viewerId) });
    },
    onError: () => addToast(t('toastErrJoinGroup'), 'error'),
  });
  return {
    communities: useMemo(() => viewerId ? normalizeCommunitySuggestions(query.data?.items ?? []) : [], [query.data, viewerId]),
    joinedCount: query.data?.joinedCount ?? null,
    loading: query.isLoading,
    isError: query.isError,
    retry: query.refetch,
    dismiss: dismiss.mutate,
    join: join.mutate,
    busy: dismiss.isPending || join.isPending,
    dismissingId: dismiss.isPending ? dismiss.variables : undefined,
    joiningId: join.isPending ? join.variables : undefined,
  };
}
