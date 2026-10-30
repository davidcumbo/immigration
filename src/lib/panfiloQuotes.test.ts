import { describe, expect, it, vi } from 'vitest';

vi.mock('./supabase', () => ({ supabase: { rpc: vi.fn(), from: vi.fn() } }));

import {
  activeQuotes,
  compareQuotes,
  parsePanfiloRequestsPayload,
  requestProgress,
  type PanfiloQuote,
  type PanfiloRecipient,
} from './panfiloQuotes';

const QUOTE_WIRE = {
  id: 'q1', version: 1, status: 'active', price: 80, currency: 'EUR', price_includes_taxes: true, duration_minutes: 45, mode: 'standard',
  panfilo_may_book: false, proposed_times: ['2026-11-03T10:00:00+00:00', '2026-11-04T10:00:00+00:00'], time_zone: 'Europe/Lisbon',
  turnaround_value: null, turnaround_unit: null, note: 'Trago o modelo do requerimento.', valid_until: '2026-11-02T10:00:00+00:00', booking_id: null,
  created_at: '2026-10-30T10:00:00+00:00',
};

const RECIPIENT_WIRE = {
  id: 'r1', business_id: 'b1', business_name: 'Ana Advogada', owner_id: 'o1', verified: true, rank: 1, reasons: ['exact_kind', 'verified'], status: 'quoted',
  seen_at: '2026-10-30T09:00:00+00:00', answer_due_at: '2026-11-01T08:00:00+00:00', adj_target_price: null, adj_target_minutes: null, adj_other_times: null,
  adj_requested_at: null, adj_answer: null, quotes: [QUOTE_WIRE],
};

const REQUEST_WIRE = {
  id: 'req1', ref: 'P-7KQ2AB', status: 'open', title: 'Visto D7 com rendimentos mistos', brief: 'Tenho rendimentos de duas fontes e preciso de saber se chegam.',
  case_type: 'legal_review', help_kind: 'lawyer', country_code: 'PT', language: 'pt', mode_wanted: 'any', time_window: 'two_weeks', strategy: 'compare',
  sensitive: false, created_at: '2026-10-30T08:00:00+00:00', expires_at: '2026-11-13T08:00:00+00:00', closed_at: null,
  recipients: [RECIPIENT_WIRE, { ...RECIPIENT_WIRE, id: 'r2', business_id: 'b2', business_name: 'Silva & Associados', owner_id: null, verified: false, rank: 2, reasons: null, status: 'seen', quotes: [] }],
};

const quote = (overrides: Partial<PanfiloQuote>): PanfiloQuote => ({
  id: 'q', version: 1, status: 'active', price: 80, currency: 'EUR', priceIncludesTaxes: true, durationMinutes: 45, mode: 'standard', panfiloMayBook: false,
  proposedTimes: ['2026-11-03T10:00:00+00:00'], timeZone: 'Europe/Lisbon', turnaroundValue: null, turnaroundUnit: null, note: null, validUntil: '2026-11-02T10:00:00+00:00',
  bookingId: null, createdAt: '2026-10-30T10:00:00+00:00', ...overrides,
});

const recipient = (status: PanfiloRecipient['status'], quotes: PanfiloQuote[] = []): PanfiloRecipient => ({
  id: `r-${status}`, businessId: 'b', businessName: 'x', ownerId: null, verified: false, rank: 1, reasons: [], status, seenAt: null, answerDueAt: '2026-11-01T08:00:00+00:00',
  adjTargetPrice: null, adjTargetMinutes: null, adjOtherTimes: null, adjRequestedAt: null, adjAnswer: null, quotes,
});

describe('parsePanfiloRequestsPayload — the member\'s requests as the server sends them', () => {
  it('reads every field into the app\'s names, and an absent list of reasons as none', () => {
    const payload = parsePanfiloRequestsPayload({ requests: [REQUEST_WIRE], open_count: 1 });
    expect(payload.openCount).toBe(1);
    const request = payload.requests[0];
    expect(request).toMatchObject({
      id: 'req1', ref: 'P-7KQ2AB', status: 'open', title: 'Visto D7 com rendimentos mistos', caseType: 'legal_review', helpKind: 'lawyer', countryCode: 'PT',
      language: 'pt', modeWanted: 'any', timeWindow: 'two_weeks', strategy: 'compare', sensitive: false, closedAt: null,
    });
    expect(request.recipients[0]).toMatchObject({ id: 'r1', businessId: 'b1', businessName: 'Ana Advogada', ownerId: 'o1', verified: true, rank: 1, reasons: ['exact_kind', 'verified'], status: 'quoted', adjAnswer: null });
    expect(request.recipients[0].quotes[0]).toEqual({
      id: 'q1', version: 1, status: 'active', price: 80, currency: 'EUR', priceIncludesTaxes: true, durationMinutes: 45, mode: 'standard', panfiloMayBook: false,
      proposedTimes: ['2026-11-03T10:00:00+00:00', '2026-11-04T10:00:00+00:00'], timeZone: 'Europe/Lisbon', turnaroundValue: null, turnaroundUnit: null,
      note: 'Trago o modelo do requerimento.', validUntil: '2026-11-02T10:00:00+00:00', bookingId: null, createdAt: '2026-10-30T10:00:00+00:00',
    });
    expect(request.recipients[1]).toMatchObject({ reasons: [], ownerId: null, quotes: [] });
    expect(parsePanfiloRequestsPayload({ requests: [], open_count: 0 })).toEqual({ requests: [], openCount: 0 });
  });

  it('throws on a shape the contract does not promise, naming the key — never half-data', () => {
    expect(() => parsePanfiloRequestsPayload(null)).toThrow('parsePanfiloRequestsPayload: unexpected payload');
    expect(() => parsePanfiloRequestsPayload({ requests: [] })).toThrow('unexpected open_count');
    expect(() => parsePanfiloRequestsPayload({ requests: [{ ...REQUEST_WIRE, ref: 'P-7kq2ab' }], open_count: 1 })).toThrow('unexpected request.ref');
    expect(() => parsePanfiloRequestsPayload({ requests: [{ ...REQUEST_WIRE, help_kind: 'plumber' }], open_count: 1 })).toThrow('unexpected request.help_kind');
    const { expires_at: _gone, ...noExpiry } = REQUEST_WIRE;
    expect(() => parsePanfiloRequestsPayload({ requests: [noExpiry], open_count: 1 })).toThrow('unexpected request.expires_at');
    expect(() => parsePanfiloRequestsPayload({ requests: [{ ...REQUEST_WIRE, recipients: [{ ...RECIPIENT_WIRE, status: 'maybe' }] }], open_count: 1 })).toThrow('unexpected recipient.status');
    expect(() => parsePanfiloRequestsPayload({ requests: [{ ...REQUEST_WIRE, recipients: [{ ...RECIPIENT_WIRE, quotes: [{ ...QUOTE_WIRE, price: '80' }] }] }], open_count: 1 })).toThrow('unexpected quote.price');
    expect(() => parsePanfiloRequestsPayload({ requests: [{ ...REQUEST_WIRE, recipients: [{ ...RECIPIENT_WIRE, quotes: [{ ...QUOTE_WIRE, turnaround_unit: 'hours' }] }] }], open_count: 1 })).toThrow('unexpected quote.turnaround_unit');
    expect(() => parsePanfiloRequestsPayload({ requests: [{ ...REQUEST_WIRE, recipients: [{ ...RECIPIENT_WIRE, quotes: [{ ...QUOTE_WIRE, proposed_times: ['not a time'] }] }] }], open_count: 1 })).toThrow('unexpected quote.proposed_times');
  });
});

describe('compareQuotes — "mais acessível" by code, only on the same basis', () => {
  it('names the lowest price when every active quote shares the currency, the duration and the tax rule', () => {
    const comparison = compareQuotes([quote({ id: 'a', price: 120 }), quote({ id: 'b', price: 80 }), quote({ id: 'c', price: 95 })]);
    expect(comparison).toEqual({ sameBasis: true, cheapestQuoteId: 'b', currenciesDiffer: false, durationsDiffer: false, taxesDiffer: false });
  });

  it('compares nothing with fewer than two active quotes, and names nobody on a tie', () => {
    expect(compareQuotes([quote({ id: 'a' })])).toMatchObject({ sameBasis: false, cheapestQuoteId: null });
    expect(compareQuotes([])).toMatchObject({ sameBasis: false, cheapestQuoteId: null });
    expect(compareQuotes([quote({ id: 'a', price: 80 }), quote({ id: 'b', price: 80 })])).toMatchObject({ sameBasis: true, cheapestQuoteId: null });
    // A replaced or expired quote is no offer: alone, the active one has nothing to be compared with.
    expect(compareQuotes([quote({ id: 'a', price: 50, status: 'superseded' }), quote({ id: 'b', price: 80 })])).toMatchObject({ sameBasis: false, cheapestQuoteId: null });
  });

  it('never converts: other currencies, durations or tax rules say what differs and name no cheapest', () => {
    expect(compareQuotes([quote({ id: 'a', currency: 'EUR' }), quote({ id: 'b', currency: 'BRL', price: 300 })]))
      .toEqual({ sameBasis: false, cheapestQuoteId: null, currenciesDiffer: true, durationsDiffer: false, taxesDiffer: false });
    expect(compareQuotes([quote({ id: 'a', durationMinutes: 30 }), quote({ id: 'b', durationMinutes: 60 })])).toMatchObject({ sameBasis: false, durationsDiffer: true });
    expect(compareQuotes([quote({ id: 'a', priceIncludesTaxes: true }), quote({ id: 'b', priceIncludesTaxes: false })])).toMatchObject({ sameBasis: false, taxesDiffer: true });
    // Free and paid are not one basis; two free quotes are.
    expect(compareQuotes([quote({ id: 'a', price: 0, currency: null }), quote({ id: 'b', price: 80 })])).toMatchObject({ sameBasis: false, currenciesDiffer: true });
    expect(compareQuotes([quote({ id: 'a', price: 0, currency: null }), quote({ id: 'b', price: 0, currency: null })])).toMatchObject({ sameBasis: true, cheapestQuoteId: null });
  });

  it('reads the active quotes of every recipient, one offer each', () => {
    const recipients = [
      recipient('quoted', [quote({ id: 'old', status: 'superseded' }), quote({ id: 'new', version: 2 })]),
      recipient('declined', [quote({ id: 'withdrawn', status: 'withdrawn' })]),
      recipient('sent'),
    ];
    expect(activeQuotes(recipients).map((q) => q.id)).toEqual(['new']);
  });
});

describe('requestProgress — who still owes an answer', () => {
  it('counts the specialists who may still answer as pending, the rest as answered', () => {
    expect(requestProgress([recipient('sent'), recipient('seen'), recipient('quoted'), recipient('declined'), recipient('adjustment_requested')]))
      .toEqual({ answered: 2, pending: 3, allAnswered: false });
    expect(requestProgress([recipient('quoted'), recipient('expired'), recipient('not_chosen')])).toEqual({ answered: 3, pending: 0, allAnswered: true });
    expect(requestProgress([])).toEqual({ answered: 0, pending: 0, allAnswered: false });
  });
});
