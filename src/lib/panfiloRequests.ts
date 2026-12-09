import { useEffect } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { supabase } from './supabase';
import { useAuth } from './AuthContext';
import { panfiloErrorKey } from './panfiloHints';
import { parsePanfiloRequestsPayload, type PanfiloRequestsPayload } from './panfiloQuotes';
import { queryKeys } from './queryKeys';
import { sensitiveQueryOptions } from './queryOptions';
import { rpcRefusal } from './rpcFallback';
import { sharedSchedulingErrorKey } from './serviceCatalog';
import { useUnreadCountsState } from './unreadCounts';

/**
 * Modo PANFILO.ai for the member: the requests Panfilo.ai sent for them and the quotes that came back
 * (panfilo_requests_mine, supabase/migrations/20261030100000_panfilo_negotiation.sql). This is the
 * feature's ONE direct read from the browser: the chat's tracker and the Propostas tab share this
 * query. Every change — choosing a quote, asking an adjustment, withdrawing — goes through the
 * Worker's tools (relocationClient.ts), which run only after the member confirms a card. The server
 * lists the caller's own requests and nothing else; the browser sends no id.
 */

/** As many requests as the server pages: a member holds at most two open at a time, so this is the whole history that matters. */
export const PANFILO_REQUESTS_PAGE = 20;

export async function fetchPanfiloRequests(): Promise<PanfiloRequestsPayload> {
  const { data, error } = await supabase.rpc('panfilo_requests_mine', { p_request_id: null, p_limit: PANFILO_REQUESTS_PAGE });
  if (error) throw error;
  return parsePanfiloRequestsPayload(data);
}

/**
 * What the tracker says when its read failed: a refusal the server chose — a gate every scheduling
 * RPC shares, or one of this feature's hints — reads as its own sentence; anything else (the network,
 * a broken answer) could not be loaded.
 */
export function panfiloRequestsErrorKey(error: unknown): string {
  const chosen = sharedSchedulingErrorKey(error) !== null || rpcRefusal(error) !== null;
  return chosen ? panfiloErrorKey(error) : 'hubLoadError';
}

/**
 * The member's requests, kept current without Realtime: the sensitive-data options (a minute's
 * staleTime, a refetch on mount and on reconnect), a refetch when the session pulse says a
 * notification arrived — a quote, a decline, an expiry are all notifications — and
 * invalidateScheduling after every write of the member's own. `hasOpen` is what the chat and the ads
 * read: a request still waiting for answers.
 */
export function usePanfiloRequests() {
  const { user } = useAuth();
  const viewerId = user?.id;
  const queryClient = useQueryClient();
  const hasUnreadNotifications = useUnreadCountsState().notifications > 0;
  const query = useQuery({
    ...sensitiveQueryOptions(),
    queryKey: queryKeys.bookings.panfiloRequests(viewerId),
    queryFn: fetchPanfiloRequests,
    enabled: !!viewerId,
  });
  useEffect(() => {
    if (hasUnreadNotifications && viewerId) void queryClient.invalidateQueries({ queryKey: queryKeys.bookings.panfiloRequests(viewerId) });
  }, [hasUnreadNotifications, viewerId, queryClient]);
  const hasOpen = query.data?.requests.some((request) => request.status === 'open') ?? false;
  return { data: query.data, isPending: query.isPending, isError: query.isError, error: query.error, hasOpen };
}
