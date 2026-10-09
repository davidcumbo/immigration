/**
 * "Acompanhar" — the shared relationship hook every accompany button/card reads from.
 *
 * One hook, reused everywhere a follow decision makes sense (§11/§12 of the accompany
 * brief), instead of each card independently querying and mutating relationship state.
 * Optimistic: the button reacts immediately and rolls back on failure, matching the
 * FollowBusinessButton/UserActionMenu convention already established on this codebase.
 */

import { useCallback, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { supabase } from '../lib/supabase';
import {
  fetchAccompanyStatus,
  followUser,
  unfollowUser,
  type AccompanyStatus,
} from '../lib/recommendations/accompany';
import { recordRecEvent } from '../lib/recommendations/signals';
import { isDiscoverySurface, recordDiscoveryEngagement } from '../lib/discovery/sessionState';

interface ProfileCounts {
  companions_count: number | null;
  accompanying_count: number | null;
}

export interface UseAccompanyRelationshipResult {
  isAccompanying: boolean;
  /** Whether this profile accompanies the viewer back. */
  isAccompaniedBy: boolean;
  /** Companheiros — how many accounts accompany this profile. Null while unresolved. */
  companionCount: number | null;
  /** Acompanhando — how many accounts this profile accompanies. Null while unresolved. */
  accompanyingCount: number | null;
  loading: boolean;
  busy: boolean;
  error: boolean;
  accompany: () => Promise<void>;
  unaccompany: () => Promise<void>;
}

/**
 * @param userId The profile being looked at. `null`/`undefined` while unresolved is safe —
 *   every query stays disabled.
 * @param surface Where the action happened, for the recommendation event (e.g. 'profile',
 *   'search', 'people_discovery'). Matches the `surface` convention used across the rest of
 *   the recommendation client.
 */
export function useAccompanyRelationship(
  userId: string | null | undefined,
  surface?: string,
  includeCounts = true
): UseAccompanyRelationshipResult {
  const { session } = useAuth();
  const viewerId = session?.user?.id;
  const queryClient = useQueryClient();
  const isSelf = Boolean(viewerId && userId && viewerId === userId);
  const enabled = Boolean(viewerId) && Boolean(userId) && !isSelf;
  const [busy, setBusy] = useState(false);

  const statusKey = queryKeys.accompany.status(viewerId, userId ?? '');
  const statusQuery = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: statusKey,
    queryFn: () => fetchAccompanyStatus(userId as string),
    enabled,
  });

  const countsKey = queryKeys.accompany.counts(userId ?? '');
  const countsQuery = useQuery({
    queryKey: countsKey,
    queryFn: async (): Promise<ProfileCounts> => {
      const { data } = await supabase
        .from('profiles')
        .select('companions_count, accompanying_count')
        .eq('id', userId as string)
        .maybeSingle();
      return {
        companions_count: data?.companions_count ?? null,
        accompanying_count: data?.accompanying_count ?? null,
      };
    },
    enabled: includeCounts && Boolean(userId),
    staleTime: 60_000,
  });

  const status: AccompanyStatus = statusQuery.data ?? { following: false, followedBy: false };

  const applyOptimistic = useCallback(
    (nextFollowing: boolean) => {
      queryClient.setQueryData<AccompanyStatus>(statusKey, (prev) => ({
        following: nextFollowing,
        followedBy: prev?.followedBy ?? false,
      }));
      queryClient.setQueryData<ProfileCounts>(countsKey, (prev) => ({
        companions_count:
          prev?.companions_count == null
            ? prev?.companions_count ?? null
            : Math.max(0, prev.companions_count + (nextFollowing ? 1 : -1)),
        accompanying_count: prev?.accompanying_count ?? null,
      }));
    },
    [queryClient, statusKey, countsKey]
  );

  const settle = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: statusKey });
    queryClient.invalidateQueries({ queryKey: countsKey });
    // Broad, matching UserActionMenu's own invalidation: ranking on several surfaces
    // depends on the accompany graph now (feed/stories/people), not just this one status.
    queryClient.invalidateQueries({ queryKey: queryKeys.recommendations.all });
  }, [queryClient, statusKey, countsKey]);

  const followMutation = useMutation({
    mutationFn: () => followUser(userId as string),
    onMutate: () => {
      setBusy(true);
      applyOptimistic(true);
    },
    onSuccess: () => {
      recordRecEvent({ type: 'follow', kind: 'profile', id: userId as string }, surface);
      // Taking a suggestion earns more of them (lib/discovery/sessionState.ts).
      if (isDiscoverySurface(surface)) recordDiscoveryEngagement();
    },
    onError: () => applyOptimistic(false),
    onSettled: () => {
      setBusy(false);
      settle();
    },
  });

  const unfollowMutation = useMutation({
    mutationFn: () => unfollowUser(userId as string),
    onMutate: () => {
      setBusy(true);
      applyOptimistic(false);
    },
    onSuccess: () => {
      recordRecEvent({ type: 'unfollow', kind: 'profile', id: userId as string }, surface);
    },
    onError: () => applyOptimistic(true),
    onSettled: () => {
      setBusy(false);
      settle();
    },
  });

  const accompany = useCallback(async () => {
    if (!enabled || busy) return;
    await followMutation.mutateAsync();
  }, [enabled, busy, followMutation]);

  const unaccompany = useCallback(async () => {
    if (!enabled || busy) return;
    await unfollowMutation.mutateAsync();
  }, [enabled, busy, unfollowMutation]);

  return {
    isAccompanying: status.following,
    isAccompaniedBy: status.followedBy,
    companionCount: countsQuery.data?.companions_count ?? null,
    accompanyingCount: countsQuery.data?.accompanying_count ?? null,
    loading: statusQuery.isLoading,
    busy,
    error: statusQuery.isError,
    accompany,
    unaccompany,
  };
}
