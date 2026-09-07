import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { FEED_QUERY_KEY } from './feedQuery';
import { queryKeys, type ViewerId } from './queryKeys';

/**
 * Poll voting.
 *
 * The viewer's own selection is per-viewer, mutable, and must never sit inside
 * the shared/cached feed pages — same reasoning `feedInteractionMutations.ts`
 * documents for stamps/reposts/saves. Unlike those three (which are fetched in
 * one batched query per feed page), a poll's own-vote lookup is a small query
 * per poll id: most posts have no poll at all, so a page-wide batch would add
 * machinery for a rare case. React Query dedupes/caches each poll id on its own.
 */

export function useMyPollVote(pollId: string | undefined, viewerId: ViewerId) {
  return useQuery({
    queryKey: queryKeys.polls.myVote(viewerId, pollId || ''),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('poll_votes')
        .select('option_id')
        .eq('poll_id', pollId as string)
        .eq('voter_id', viewerId as string);
      if (error) throw error;
      return (data || []).map((row) => row.option_id as string);
    },
    enabled: !!pollId && !!viewerId,
    staleTime: 1000 * 30,
  });
}

interface VotePollVariables {
  pollId: string;
  postId?: string;
  optionIds: string[];
}

interface VotePollResponse {
  ok: boolean;
  myOptionIds: string[];
  options: { id: string; votesCount: number }[];
}

/** Patches a poll's option vote counts inside the feed's infinite-query pages,
 *  the same shape `adjustFeedCounter` uses for likes/reposts. */
function patchFeedPollCounts(queryClient: ReturnType<typeof useQueryClient>, postId: string | undefined, options: { id: string; votesCount: number }[]) {
  if (!postId) return;
  const countById = new Map(options.map((o) => [o.id, o.votesCount]));
  queryClient.setQueryData(FEED_QUERY_KEY, (old: any) => {
    if (!old?.pages) return old;
    return {
      ...old,
      pages: old.pages.map((page: any) => ({
        ...page,
        items: (page.items ?? []).map((item: any) => {
          if (item?.type !== 'post' || item.id !== postId || !item.poll) return item;
          return {
            ...item,
            poll: {
              ...item.poll,
              options: item.poll.options.map((o: any) =>
                countById.has(o.id) ? { ...o, votesCount: countById.get(o.id) } : o,
              ),
            },
          };
        }),
      })),
    };
  });
}

export function useVotePoll() {
  const queryClient = useQueryClient();
  return useMutation<VotePollResponse, Error, VotePollVariables>({
    mutationFn: async ({ pollId, optionIds }) => {
      const { data, error } = await supabase.rpc('vote_poll', {
        p_poll_id: pollId,
        p_option_ids: optionIds,
      });
      if (error) throw error;
      return data as unknown as VotePollResponse;
    },
    onSuccess: (data, { pollId, postId }) => {
      // Only the current viewer's own myVote(viewerId, pollId) query is ever
      // mounted, so invalidating every entry prefixed by this poll id is
      // simplest and exactly as precise in practice.
      queryClient.invalidateQueries({ queryKey: ['polls', 'my-vote', pollId], exact: false });
      if (data?.options) patchFeedPollCounts(queryClient, postId, data.options);
    },
  });
}
