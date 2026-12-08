import { describe, expect, it } from 'vitest';
import type { BookingItem } from '../../lib/bookings';
import {
  REASON_RULES, bookingStatusKey, messageHref, reasonAction, reasonTooShort, trimmedReason, writtenReason,
} from './bookingCardModel';

/** A booking as the server returns it, with every flag off unless a test turns it on. */
function booking(overrides: Partial<BookingItem> = {}): BookingItem {
  return {
    id: 'b-1',
    status: 'approved',
    mode: 'standard',
    startsAt: '2026-10-21T09:30:00.000Z',
    endsAt: '2026-10-21T10:30:00.000Z',
    timeZone: 'Europe/Lisbon',
    customerTimeZone: null,
    zoneAssumed: false,
    durationMinutes: 60,
    price: null,
    currency: null,
    customerNote: null,
    decisionReason: null,
    cancelReason: null,
    cancelledBy: null,
    createdAt: '2026-10-10T10:00:00.000Z',
    decidedAt: '2026-10-11T10:00:00.000Z',
    completionDueAt: null,
    completionConfirmedAt: null,
    notCompletedReason: null,
    viewerRole: 'customer',
    service: { id: 'svc-1', title: 'Consulta' },
    panfilo: null,
    business: { id: 'biz-1', name: 'Ana Silva', logoUrl: null, ownerId: 'owner-1' },
    customer: null,
    can: { cancel: false, approve: false, reject: false, calendar: false, message: false, bookAgain: false },
    ...overrides,
  };
}

describe('bookingStatusKey', () => {
  it('names each live status', () => {
    expect(bookingStatusKey(booking({ status: 'pending' }))).toBe('bookingStatusPending');
    expect(bookingStatusKey(booking({ status: 'approved' }))).toBe('bookingStatusApproved');
    expect(bookingStatusKey(booking({ status: 'rejected' }))).toBe('bookingStatusRejected');
    expect(bookingStatusKey(booking({ status: 'completed' }))).toBe('bookingStatusCompleted');
  });

  it('says who cancelled, from the viewer side', () => {
    const cancelled = (cancelledBy: BookingItem['cancelledBy'], viewerRole: BookingItem['viewerRole']) =>
      bookingStatusKey(booking({ status: 'cancelled', cancelledBy, viewerRole }));
    expect(cancelled('customer', 'customer')).toBe('bookingStatusCancelledBySelf');
    expect(cancelled('specialist', 'specialist')).toBe('bookingStatusCancelledBySelf');
    expect(cancelled('specialist', 'customer')).toBe('bookingStatusCancelledBySpecialist');
    expect(cancelled('customer', 'specialist')).toBe('bookingStatusCancelledByCustomer');
  });

  it('words the two system codes and never returns them raw', () => {
    const system = (cancelReason: string) =>
      bookingStatusKey(booking({ status: 'cancelled', cancelledBy: 'system', cancelReason }));
    expect(system('expired')).toBe('bookingStatusExpired');
    expect(system('specialist_unavailable')).toBe('bookingStatusSpecialistUnavailable');
    expect(system('something_else')).toBe('bookingStatusCancelled');
  });
});

describe('writtenReason', () => {
  it('returns the written decline and the written cancellation', () => {
    expect(writtenReason(booking({ status: 'rejected', decisionReason: 'Sem vaga' }))).toBe('Sem vaga');
    expect(writtenReason(booking({ status: 'cancelled', cancelledBy: 'customer', cancelReason: 'Mudou de planos' })))
      .toBe('Mudou de planos');
  });

  it('never returns a system code as a reason', () => {
    expect(writtenReason(booking({ status: 'cancelled', cancelledBy: 'system', cancelReason: 'expired' }))).toBeNull();
  });

  it('returns nothing for a live booking', () => {
    expect(writtenReason(booking({ status: 'approved' }))).toBeNull();
  });
});

describe('messageHref', () => {
  it('sends a customer to the business owner', () => {
    const item = booking({ can: { ...booking().can, message: true } });
    expect(messageHref(item)).toBe('/messages?type=user&id=owner-1');
  });

  it('sends a specialist to the customer', () => {
    const item = booking({
      viewerRole: 'specialist',
      customer: { id: 'cust-9', name: 'Bruno', avatarUrl: null },
      can: { ...booking().can, message: true },
    });
    expect(messageHref(item)).toBe('/messages?type=user&id=cust-9');
  });

  it('offers no link the server does not allow, or whose counterpart is missing', () => {
    expect(messageHref(booking())).toBeNull();
    expect(messageHref(booking({ business: { id: 'biz-1', name: null, logoUrl: null, ownerId: null }, can: { ...booking().can, message: true } })))
      .toBeNull();
  });
});

describe('reason rules', () => {
  it('requires a reason only from a specialist cancelling', () => {
    expect(REASON_RULES.cancel_specialist.required).toBe(true);
    expect(REASON_RULES.reject.required).toBe(false);
    expect(REASON_RULES.cancel_customer.required).toBe(false);
  });

  it('counts a required reason in characters, after trimming', () => {
    expect(trimmedReason('   ')).toBeNull();
    expect(trimmedReason('  ab  ')).toBe('ab');
    expect(reasonTooShort(null, true)).toBe(true);
    expect(reasonTooShort('ab', true)).toBe(true);
    expect(reasonTooShort('abc', true)).toBe(false);
    expect(reasonTooShort(null, false)).toBe(false);
    // Two emoji are two characters for the server, though four UTF-16 units for JavaScript.
    expect(reasonTooShort('😀😀', true)).toBe(true);
    expect(reasonTooShort('😀😀😀', true)).toBe(false);
  });

  it('turns a dialog answer into the action the card sends', () => {
    expect(reasonAction('reject', null)).toEqual({ kind: 'reject', reason: null });
    expect(reasonAction('cancel_customer', 'Imprevisto')).toEqual({ kind: 'cancel', reason: 'Imprevisto' });
    expect(reasonAction('cancel_specialist', 'Doença')).toEqual({ kind: 'cancel', reason: 'Doença' });
  });
});
