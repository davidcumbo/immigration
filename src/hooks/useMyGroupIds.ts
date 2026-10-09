import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { supabase } from '../lib/supabase';
import { useAuth } from '../lib/AuthContext';
import { queryKeys } from '../lib/queryKeys';
import { socialQueryOptions } from '../lib/queryOptions';

/** A member belongs to at most 20 groups (trigger check_group_limit); the cap only bounds the read. */
const MY_GROUPS_CAP = 50;

/**
 * The ids of the groups the signed-in person belongs to — so a list of groups can say "Abrir"
 * for theirs and "Entrar no grupo" for the rest.
 *
 * One small read for the whole app: a single column of the person's own membership rows,
 * shared by every list through the query cache (queryKeys.community.myGroups) and refreshed
 * when they join or leave a group (ChatGroupPage invalidates it). Nothing is read per group.
 */
export function useMyGroupIds(): ReadonlySet<string> {
  const { user } = useAuth();
  const viewerId = user?.id ?? null;
  const { data } = useQuery({
    ...socialQueryOptions(),
    queryKey: queryKeys.community.myGroups(viewerId),
    enabled: Boolean(viewerId),
    queryFn: async (): Promise<string[]> => {
      const { data: rows, error } = await supabase
        .from('group_members')
        .select('group_id')
        .eq('user_id', viewerId!)
        .limit(MY_GROUPS_CAP);
      if (error) throw error;
      return (rows ?? []).map((row) => row.group_id as string).filter(Boolean);
    },
  });
  return useMemo(() => new Set(data ?? []), [data]);
}

export default useMyGroupIds;
