/**
 * What a booking card says and offers, decided from the server's booking_item and from nothing
 * else: the status words, the reason a party wrote, the conversation with the other party, and
 * the reason dialogs' rules. Pure: no React, no I/O, so these rules are tested without rendering.
 */
import type { BookingItem } from '../../lib/bookings';

/** A written reason is trimmed and 3 to 300 characters, as the server checks it (E12). */
export const REASON_MIN_LENGTH = 3;
export const REASON_MAX_LENGTH = 300;

/** The three things a party can write a reason for. A decline is the specialist's; a cancellation names its side. */
export type ReasonKind = 'reject' | 'cancel_specialist' | 'cancel_customer';

/** The one write a card makes. The server decides whether it is allowed; the card only says what was asked. */
export type BookingAction =
  | { kind: 'approve' }
  | { kind: 'reject'; reason: string | null }
  | { kind: 'cancel'; reason: string | null };

export interface ReasonRule {
  /** A specialist's cancellation must say why; the other two may stay silent. */
  required: boolean;
  titleKey: string;
  consequenceKey: string;
  /** Whom the written reason reaches: the other party, named in the dialog. */
  shownToKey: string;
  confirmKey: string;
}

export const REASON_RULES: Record<ReasonKind, ReasonRule> = {
  reject: {
    required: false,
    titleKey: 'bookingRejectTitle',
    consequenceKey: 'bookingRejectConsequence',
    shownToKey: 'bookingReasonShownToCustomer',
    confirmKey: 'bookingRejectConfirm',
  },
  cancel_specialist: {
    required: true,
    titleKey: 'bookingCancelTitle',
    consequenceKey: 'bookingCancelSpecialistConsequence',
    shownToKey: 'bookingReasonShownToCustomer',
    confirmKey: 'bookingCancelConfirm',
  },
  cancel_customer: {
    required: false,
    titleKey: 'bookingCancelTitle',
    consequenceKey: 'bookingCancelCustomerConsequence',
    shownToKey: 'bookingReasonShownToSpecialist',
    confirmKey: 'bookingCancelConfirm',
  },
};

/** The text the field holds once trimmed, or null when nothing was written (the server stores null). */
export function trimmedReason(text: string): string | null {
  const trimmed = text.trim();
  return trimmed === '' ? null : trimmed;
}

/** Whether a required reason is missing or shorter than the minimum. Counted in characters, as the server counts them. */
export function reasonTooShort(reason: string | null, required: boolean): boolean {
  return required && (reason === null || Array.from(reason).length < REASON_MIN_LENGTH);
}

export function reasonAction(kind: ReasonKind, reason: string | null): BookingAction {
  return kind === 'reject' ? { kind: 'reject', reason } : { kind: 'cancel', reason };
}

/**
 * The status word a card shows. A cancellation names who made it, from the viewer's side: "por si"
 * when the viewer cancelled. The system's two codes get their own words; the codes are never printed.
 */
export function bookingStatusKey(item: BookingItem): string {
  switch (item.status) {
    case 'pending':
      return 'bookingStatusPending';
    case 'approved':
      return 'bookingStatusApproved';
    case 'rejected':
      return 'bookingStatusRejected';
    case 'completed':
      return 'bookingStatusCompleted';
    case 'cancelled':
      return cancelledStatusKey(item);
  }
}

function cancelledStatusKey(item: BookingItem): string {
  if (item.cancelledBy === 'system') {
    if (item.cancelReason === 'expired') return 'bookingStatusExpired';
    if (item.cancelReason === 'specialist_unavailable') return 'bookingStatusSpecialistUnavailable';
    return 'bookingStatusCancelled';
  }
  if (item.cancelledBy === item.viewerRole) return 'bookingStatusCancelledBySelf';
  if (item.cancelledBy === 'customer') return 'bookingStatusCancelledByCustomer';
  if (item.cancelledBy === 'specialist') return 'bookingStatusCancelledBySpecialist';
  return 'bookingStatusCancelled';
}

/**
 * The reason a party wrote, for the history: the decline's, or a cancellation's. System codes are
 * not reasons, so they never appear here; the status word already says what happened.
 */
export function writtenReason(item: BookingItem): string | null {
  if (item.status === 'rejected') return item.decisionReason;
  if (item.status === 'cancelled' && item.cancelledBy !== 'system') return item.cancelReason;
  return null;
}

/**
 * The conversation with the other party, when the server allows one. A customer writes to the
 * business's owner; a specialist writes to the customer. Null when the server withholds messages
 * or the counterpart is missing, so no link is offered that cannot be followed.
 */
export function messageHref(item: BookingItem): string | null {
  if (!item.can.message) return null;
  const counterpartId = item.viewerRole === 'customer' ? item.business.ownerId : (item.customer?.id ?? null);
  return counterpartId ? `/messages?type=user&id=${encodeURIComponent(counterpartId)}` : null;
}
