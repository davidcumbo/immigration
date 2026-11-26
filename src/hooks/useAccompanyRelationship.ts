/**
 * "Acompanhar" — the shared relationship hook every accompany button/card reads from.
 *
 * One hook, reused everywhere a follow decision makes sense (§11/§12 of the accompany
 * brief) — a specialist included, since their page is their profile (2026-10-23) — instead
 * of each card independently querying and mutating relationship state. Optimistic: the
 * button reacts immediately and rolls back on failure, matching the UserActionMenu
 * convention already established on this codebase.
 */

import { useCallback, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { queryKeys } from '../lib/queryKeys';
import { sensitiveQueryOptions } from '../lib/queryOptions';
import { QUERY_TIMING } from '../lib/queryPolicy';
import { supabase } from '../lib/supabase';
import {
  fetchAccompanyStatus,
  fetchAccompanyStatusBatch,
  followUser,
  seedAccompanyStatuses,
  unfollowUser,
  type AccompanyStatus,
} from '../lib/recommendations/accompany';
import { recordRecEvent } from '../lib/recommendations/signals';
import { isDiscoverySurface, recordDiscoveryEngagement } from '../lib/discovery/sessionState';
import { openSimilarAfterAccompany } from '../lib/similarAfterAccompany';

interface ProfileCounts {
  companions_count: number | null;
  accompanying_count: number | null;
}

export interface UseAccompanyRelationshipResult {
  isAccompanying: boolean;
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

export interface AccompanyRelationshipOptions {
  /** Read the profile's companion counters too (a profile header does; a card does not). */
  includeCounts?: boolean;
  /**
   * True while the list this button sits in is answering every row's status in one request
   * (useAccompanyStatusBatch). The button's own read waits, then finds its answer in the
   * cache — and still asks for itself when the batch did not answer for it.
   */
  awaitingList?: boolean;
  /**
   * What the list this button came from already answered about the relationship (a Shorts
   * row's `viewer_following`). The button shows it and asks the database nothing, but it is
   * never written under the shared key: a row's answer can be older than a follow made
   * elsewhere (the Home and viral rows carry the Worker's cached viewer vector, up to ten
   * minutes old), and the author's profile button or a search row must still ask for itself.
   * An entry that exists — a follow made here or on any other control — wins over the seed.
   */
  seed?: AccompanyStatus;
  /** Optional display name for the post-accompany similar-people carousel title. */
  displayName?: string | null;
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
  { includeCounts = true, awaitingList = false, seed, displayName }: AccompanyRelationshipOptions = {}
): UseAccompanyRelationshipResult {
  const { session } = useAuth();
  const { t } = useLanguage();
  const { addToast } = useToast();
  const viewerId = session?.user?.id;
  const accessToken = session?.access_token;
  const queryClient = useQueryClient();
  const isSelf = Boolean(viewerId && userId && viewerId === userId);
  const enabled = Boolean(viewerId) && Boolean(userId) && !isSelf;
  const [busy, setBusy] = useState(false);

  const statusKey = queryKeys.accompany.status(viewerId, userId ?? '');
  const statusQuery = useQuery({
    ...sensitiveQueryOptions(),
    // Ten minutes: a follow made here is written optimistically and re-read on settle, and a
    // block, mute or unblock invalidates every accompany entry (lib/recommendations/blocking.ts).
    // What it leaves stale is a follow made on another device, for at most this long.
    staleTime: QUERY_TIMING.stableStaleTime,
    // A failure is not asked again by this button: during a brownout a retry (the global policy
    // retries an unrecognised Supabase error twice) or a remount would multiply one status read
    // per button by three, and more. The button keeps its fallback; a reconnect, a follow's
    // settle, a block, or the entry leaving the cache reads it again.
    retry: false,
    retryOnMount: false,
    queryKey: statusKey,
    queryFn: () => fetchAccompanyStatus(userId as string),
    // A seeded button reads the entry only once something wrote it (a follow made here, a
    // list's batch, another control's own read); until then it shows the seed, which is a
    // placeholder and never the entry's value.
    enabled: enabled && !awaitingList && !seed,
    placeholderData: seed,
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

  const status: AccompanyStatus = statusQuery.data ?? { following: false };

  const applyOptimistic = useCallback(
    (nextFollowing: boolean) => {
      queryClient.setQueryData<AccompanyStatus>(statusKey, { following: nextFollowing });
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

  // Keyed by the status they change, so a list's seed can see one in flight (seedAccompanyStatuses).
  const followMutation = useMutation({
    mutationKey: statusKey,
    mutationFn: () => followUser(userId as string),
    onMutate: () => {
      setBusy(true);
      applyOptimistic(true);
    },
    onSuccess: () => {
      recordRecEvent({ type: 'follow', kind: 'profile', id: userId as string }, surface);
      // Taking a suggestion earns more of them (lib/discovery/sessionState.ts).
      if (isDiscoverySurface(surface)) recordDiscoveryEngagement();
      // Toast first; the rail opens only after it has painted (similarAfterAccompany delay).
      const name = (displayName || '').trim();
      const message = name
        ? (t('accompanyStartedNamed') || 'Começaste a acompanhar {{name}}').replace(/\{\{\s*name\s*\}\}/g, name)
        : (t('accompanyStarted') || 'Começaste a acompanhar');
      addToast(message, 'success');
      openSimilarAfterAccompany(
        { id: userId as string, name: displayName },
        { accessToken, viewerId },
      );
    },
    onError: () => applyOptimistic(false),
    onSettled: () => {
      setBusy(false);
      settle();
    },
  });

  const unfollowMutation = useMutation({
    mutationKey: statusKey,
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
    companionCount: countsQuery.data?.companions_count ?? null,
    accompanyingCount: countsQuery.data?.accompanying_count ?? null,
    loading: statusQuery.isLoading,
    busy,
    error: statusQuery.isError,
    accompany,
    unaccompany,
  };
}

/**
 * One status request for a whole list of profiles, seeded into the entries each row's button
 * reads. Returns true while that request is on its way: the rows pass it on as `awaitingList`,
 * so they wait for it instead of asking one by one. A failed batch seeds nothing, and each
 * row then asks for itself.
 */
export function useAccompanyStatusBatch(userIds: readonly string[]): boolean {
  const { session } = useAuth();
  const viewerId = session?.user?.id;
  const queryClient = useQueryClient();
  const ids = useMemo(
    () => Array.from(new Set(userIds)).filter((id) => id !== viewerId),
    [userIds, viewerId]
  );
  const enabled = Boolean(viewerId) && ids.length > 0;
  const batch = useQuery({
    ...sensitiveQueryOptions(),
    staleTime: QUERY_TIMING.stableStaleTime,
    queryKey: queryKeys.accompany.statusBatch(viewerId, ids),
    queryFn: async () => {
      const startedAt = Date.now();
      const statuses = await fetchAccompanyStatusBatch(ids);
      seedAccompanyStatuses(queryClient, viewerId, Object.entries(statuses), startedAt);
      return statuses;
    },
    enabled,
  });
  return enabled && batch.isPending;
}
