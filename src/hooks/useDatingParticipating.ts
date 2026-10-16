import { useCallback } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useAuth } from '../lib/AuthContext';
import { queryKeys } from '../lib/queryKeys';
import { supabase } from '../lib/supabase';

/**
 * Whether the signed-in person is discoverable in Namoro & Amizade (dating_profiles.participating).
 *
 * One viewer-scoped query for the three places that need it: the platform menu (its "Namoro &
 * Amizade" tile only shows once it is true), Settings' Relationship Mode switch and the
 * Relationships page. The menu asks only while it is open — and warms it on the menu button's
 * pointerdown — instead of on every launch. Never persisted ('dating' is a private root) and
 * purged at sign-out with the rest of the cache. A save writes the answer in place
 * (`setDatingParticipating`), so nothing re-reads it.
 */
const PARTICIPATING_FRESH_MS = 30 * 60_000;

function participatingQuery(viewerId: string) {
  return {
    queryKey: queryKeys.dating.participating(viewerId),
    queryFn: async (): Promise<boolean> => {
      const { data, error } = await supabase
        .from('dating_profiles')
        .select('participating')
        .eq('user_id', viewerId)
        .maybeSingle();
      if (error) throw error;
      return data?.participating ?? false;
    },
    staleTime: PARTICIPATING_FRESH_MS,
    gcTime: PARTICIPATING_FRESH_MS,
  };
}

/** The answer, or undefined until it arrives; nothing is asked while `enabled` is false or signed out. */
export function useDatingParticipating(enabled: boolean): boolean | undefined {
  const { user } = useAuth();
  const viewerId = user?.id ?? '';
  return useQuery({ ...participatingQuery(viewerId), enabled: enabled && !!viewerId }).data;
}

/** A pointerdown handler that starts the read before the menu has opened. */
export function usePrefetchDatingParticipating(): () => void {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const viewerId = user?.id;
  return useCallback(() => {
    if (viewerId) void queryClient.prefetchQuery(participatingQuery(viewerId));
  }, [queryClient, viewerId]);
}

/** After a save (or a read of the whole row): the menu and Settings see it without asking. */
export function setDatingParticipating(queryClient: QueryClient, viewerId: string, participating: boolean): void {
  queryClient.setQueryData(queryKeys.dating.participating(viewerId), participating);
}
