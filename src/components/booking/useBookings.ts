import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '../../lib/AuthContext';
import { queryKeys } from '../../lib/queryKeys';
import { sensitiveQueryOptions } from '../../lib/queryOptions';
import { INFINITE_QUERY_MAX_PAGES } from '../../lib/queryPolicy';
import {
  cancelBooking, decideBooking, invalidateScheduling, listBookings,
  type BookingItem, type BookingListQuery,
} from '../../lib/bookings';
import type { BookingAction } from './bookingCardModel';

/** The cursor of the next page, or none once the list holds as many pages as it may keep. */
export function nextBookingCursor(cursor: string | null | undefined, heldPages: number): string | undefined {
  return heldPages < INFINITE_QUERY_MAX_PAGES.bookings ? cursor ?? undefined : undefined;
}

/**
 * One booking list, page by page. Every consumer of a list shares its cache entry, so they all ask
 * for the same page size (the server's default) and a page means the same thing everywhere.
 * The lists page forward only: were `maxPages` left to trim, a further page would drop the first
 * one — the soonest bookings — with no way back. So there is no next page once the ceiling is held,
 * and `maxPages` never has anything to trim.
 */
export function useBookingPages(query: BookingListQuery, options: { enabled?: boolean } = {}) {
  const { user } = useAuth();
  const viewerId = user?.id;
  return useInfiniteQuery({
    ...sensitiveQueryOptions(),
    queryKey: 'counterpart' in query
      ? queryKeys.bookings.withCounterpart(viewerId, query.counterpart)
      : queryKeys.bookings.list(viewerId, query.as, query.scope),
    queryFn: ({ pageParam }) => listBookings(query, { cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (last, pages) => nextBookingCursor(last.nextCursor, pages.length),
    maxPages: INFINITE_QUERY_MAX_PAGES.bookings,
    enabled: !!viewerId && (options.enabled ?? true),
  });
}

function runBookingAction(bookingId: string, action: BookingAction): Promise<BookingItem> {
  if (action.kind === 'approve') return decideBooking(bookingId, 'approve');
  if (action.kind === 'reject') return decideBooking(bookingId, 'reject', action.reason);
  return cancelBooking(bookingId, action.reason);
}

/**
 * A card's write. Nothing is written optimistically: the button waits for the server, and then every
 * mounted schedule view is brought up to date from what the server now says.
 */
export function useBookingAction(bookingId: string) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: BookingAction) => runBookingAction(bookingId, action),
    onSuccess: () => invalidateScheduling(queryClient, user?.id ?? ''),
  });
}
