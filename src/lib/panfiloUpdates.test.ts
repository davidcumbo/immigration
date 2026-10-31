import { describe, expect, it } from 'vitest';
import type { PanfiloQuote, PanfiloRecipient, PanfiloRequest } from './panfiloQuotes';
import { PANFILO_UPDATE_MARKER, isPanfiloUpdateMessage, panfiloUpdateFacts, panfiloUpdateId } from './panfiloUpdates';

const quote = (overrides: Partial<PanfiloQuote> = {}): PanfiloQuote => ({
  id: 'q-1', version: 1, status: 'active', price: 120, currency: 'EUR', priceIncludesTaxes: true, durationMinutes: 45, mode: 'video',
  panfiloMayBook: true, proposedTimes: ['2027-02-02T10:00:00.000Z'], timeZone: 'Europe/Lisbon', turnaroundValue: null, turnaroundUnit: null,
  note: null, validUntil: '2027-01-30T10:00:00.000Z', bookingId: null, createdAt: '2027-01-27T10:00:00.000Z',
  ...overrides,
});
const recipient = (overrides: Partial<PanfiloRecipient> = {}): PanfiloRecipient => ({
  id: 'aaaaaaaa-0000-4000-8000-000000000001', businessId: 'biz-1', businessName: 'Ana Advogada', ownerId: 'owner-1', verified: true, rank: 1,
  reasons: [], status: 'quoted', seenAt: null, answerDueAt: '2027-01-29T08:00:00.000Z', adjTargetPrice: null, adjTargetMinutes: null,
  adjOtherTimes: null, adjRequestedAt: null, adjAnswer: null, quotes: [quote()],
  ...overrides,
});
const request = (overrides: Partial<PanfiloRequest> = {}): PanfiloRequest => ({
  id: 'req-1', ref: 'P-7KQ2AB', status: 'open', title: 'Visto D7', brief: null, caseType: 'legal_review', helpKind: 'lawyer', countryCode: 'PT',
  language: 'pt', modeWanted: 'any', timeWindow: 'flexible', strategy: 'compare', sensitive: false, createdAt: '2027-01-27T08:00:00.000Z',
  expiresAt: '2027-02-10T08:00:00.000Z', closedAt: null, recipients: [recipient()],
  ...overrides,
});
const USER = 'bbbbbbbb-0000-4000-8000-000000000002';

describe('a specialist\'s answer in the panel chat', () => {
  it('explains each answer of an open request — a proposal (and its version), a refusal, a deadline missed, a kept or lapsed adjustment — and nothing the member did', () => {
    const facts = panfiloUpdateFacts([
      request({
        recipients: [
          recipient(),
          recipient({ id: 'r-2', status: 'quoted', adjAnswer: 'kept', quotes: [quote({ version: 1 })] }),
          recipient({ id: 'r-3', status: 'quoted', adjAnswer: 'revised', quotes: [quote({ version: 1, status: 'superseded' }), quote({ id: 'q-2', version: 2 })] }),
          recipient({ id: 'r-4', status: 'declined', quotes: [] }),
          recipient({ id: 'r-5', status: 'expired', quotes: [] }),
          recipient({ id: 'r-6', status: 'sent', quotes: [] }),
          recipient({ id: 'r-7', status: 'adjustment_requested' }),
          recipient({ id: 'r-8', status: 'quoted', quotes: [quote({ status: 'expired' })] }),
        ],
      }),
      request({ id: 'req-2', status: 'booked', recipients: [recipient({ id: 'r-9' })] }),
    ]);
    expect(facts).toEqual([
      { requestId: 'req-1', recipientId: 'aaaaaaaa-0000-4000-8000-000000000001', status: 'quoted', version: 1, adjAnswer: null },
      { requestId: 'req-1', recipientId: 'r-2', status: 'quoted', version: 1, adjAnswer: 'kept' },
      { requestId: 'req-1', recipientId: 'r-3', status: 'quoted', version: 2, adjAnswer: null },
      { requestId: 'req-1', recipientId: 'r-4', status: 'declined', version: 0, adjAnswer: null },
      { requestId: 'req-1', recipientId: 'r-5', status: 'expired', version: 0, adjAnswer: null },
    ]);
  });

  it('stores each explanation under an id derived from who and which answer: the same answer, the same id; a new state, a new id', async () => {
    const [first] = panfiloUpdateFacts([request()]);
    const id = await panfiloUpdateId(USER, first);
    expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-8[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(await panfiloUpdateId(USER.toUpperCase(), { ...first, recipientId: first.recipientId.toUpperCase() })).toBe(id);
    const others = await Promise.all([
      panfiloUpdateId(USER, { ...first, version: 2 }),
      panfiloUpdateId(USER, { ...first, adjAnswer: 'kept' }),
      panfiloUpdateId(USER, { ...first, status: 'declined', version: 0 }),
      panfiloUpdateId('cccccccc-0000-4000-8000-000000000003', first),
    ]);
    expect(new Set([id, ...others]).size).toBe(5);
  });

  it('knows the hidden question by its marker', () => {
    expect(isPanfiloUpdateMessage(`${PANFILO_UPDATE_MARKER} {"news":{}}`)).toBe(true);
    expect(isPanfiloUpdateMessage('O meu visto foi recusado [PANFILO_UPDATE]')).toBe(false);
  });
});
