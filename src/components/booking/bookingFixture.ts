import type { BookingItem } from '../../lib/bookings';

/** The fixture's flags: every action off, so a test turns on only the ones it names. */
export const NO_ACTIONS: BookingItem['can'] = {
  cancel: false,
  approve: false,
  reject: false,
  calendar: false,
  message: false,
  bookAgain: false,
};

/**
 * A booking as the server returns it, for the component and screen tests. Only the test files import
 * it, so it never reaches the app bundle.
 */
export function bookingFixture(overrides: Partial<BookingItem> = {}): BookingItem {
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
    can: NO_ACTIONS,
    ...overrides,
  };
}
