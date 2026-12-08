import type { BookingItem } from './bookings';

/** When the customer still owes the post-session step (confirm or no-show acknowledgement). */
export function sessionClosePromptForCustomer(
  item: BookingItem,
  nowMs: number = Date.now(),
): { presenceOk: boolean } | null {
  if (item.viewerRole !== 'customer' || item.mode !== 'video' || item.completionConfirmedAt) return null;
  if (item.status === 'not_completed' && item.notCompletedReason === 'specialist_no_show') {
    return { presenceOk: false };
  }
  if (item.status === 'approved' && item.completionDueAt && Date.parse(item.endsAt) <= nowMs) {
    return { presenceOk: true };
  }
  return null;
}

/** Paid session ended but close_after_session may not have run yet (client left before timeUp). */
export function sessionCloseNeedsHousekeeping(
  item: BookingItem,
  nowMs: number = Date.now(),
): boolean {
  if (item.viewerRole !== 'customer' || item.mode !== 'video' || item.completionConfirmedAt) return false;
  return item.status === 'approved'
    && (item.price ?? 0) > 0
    && Date.parse(item.endsAt) <= nowMs
    && !item.completionDueAt;
}