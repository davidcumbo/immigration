import { describe, expect, it, vi } from 'vitest';
import { PANFILO_UPDATE_MARKER, panfiloUpdateId } from '../../src/lib/panfiloUpdates';
import { panfiloUpdateTurn, readPanfiloEvent } from './panfiloUpdate';

const USER = 'bbbbbbbb-0000-4000-8000-000000000002';
const RECIPIENT = 'aaaaaaaa-0000-4000-8000-000000000001';
const REQUEST = 'dddddddd-0000-4000-8000-000000000004';

/** panfilo_requests_mine as the database answers it: one open request, one specialist who quoted. */
const wire = (recipientStatus = 'quoted', requestStatus = 'open') => ({
  open_count: 1,
  requests: [{
    id: REQUEST, ref: 'P-7KQ2AB', status: requestStatus, title: 'Visto D7', brief: null, case_type: 'legal_review', help_kind: 'lawyer',
    country_code: 'PT', language: 'pt', mode_wanted: 'any', time_window: 'flexible', strategy: 'single', sensitive: false,
    created_at: '2027-01-27T08:00:00+00:00', expires_at: '2027-02-10T08:00:00+00:00', closed_at: null,
    recipients: [{
      id: RECIPIENT, business_id: 'eeeeeeee-0000-4000-8000-000000000005', business_name: 'Ana Advogada', owner_id: 'ffffffff-0000-4000-8000-000000000006',
      verified: true, rank: 1, reasons: ['verified'], status: recipientStatus, seen_at: null, answer_due_at: '2027-01-29T08:00:00+00:00',
      adj_target_price: null, adj_target_minutes: null, adj_other_times: null, adj_requested_at: null, adj_answer: null,
      quotes: recipientStatus === 'quoted' ? [{
        id: '99999999-0000-4000-8000-000000000009', version: 1, status: 'active', price: 80, currency: 'EUR', price_includes_taxes: true,
        duration_minutes: 45, mode: 'standard', panfilo_may_book: false, proposed_times: ['2027-02-02T10:00:00+00:00'], time_zone: 'Europe/Lisbon',
        turnaround_value: null, turnaround_unit: null, note: 'Liga-me para 912 345 678', valid_until: '2027-01-30T10:00:00+00:00', booking_id: null,
        created_at: '2027-01-27T10:00:00+00:00',
      }] : [],
    }],
  }],
});

describe('Panfilo\'s own word on a specialist\'s answer', () => {
  it('takes from the page only a well-formed event naming a specialist\'s row', () => {
    expect(readPanfiloEvent({ kind: 'panfilo_update', recipientId: RECIPIENT.toUpperCase() })).toEqual({ recipientId: RECIPIENT });
    for (const bad of [null, 'panfilo_update', [], { kind: 'other', recipientId: RECIPIENT }, { kind: 'panfilo_update', recipientId: 'x' }, { kind: 'panfilo_update' }]) {
      expect(readPanfiloEvent(bad), JSON.stringify(bad)).toBeNull();
    }
  });

  it('writes the hidden question from the database as the member — the model\'s view, never the specialist\'s note — under the id derived from the answer', async () => {
    const readForModel = vi.fn(async () => ({ requests: [{ id: REQUEST, recipients: [{ specialist: 'Ana Advogada', quotes: [{ price: 80, has_note: true }] }] }] }));
    const turn = await panfiloUpdateTurn(USER, RECIPIENT, { readRequests: async () => wire(), readForModel });
    expect(turn).not.toBeNull();
    expect(readForModel).toHaveBeenCalledWith(REQUEST);
    expect(turn!.message.startsWith(`${PANFILO_UPDATE_MARKER} `)).toBe(true);
    const body = JSON.parse(turn!.message.slice(PANFILO_UPDATE_MARKER.length + 1));
    expect(body.news).toEqual({ request_id: REQUEST, recipient_id: RECIPIENT, status: 'quoted', version: 1, adjustment_answer: null });
    expect(turn!.message).not.toContain('912 345 678');
    expect(turn!.questionId).toBe(await panfiloUpdateId(USER, { requestId: REQUEST, recipientId: RECIPIENT, status: 'quoted', version: 1, adjAnswer: null }));
  });

  it('runs nothing when the row has no answer to explain, the request closed, or the requests cannot be read', async () => {
    const readForModel = vi.fn(async () => ({}));
    expect(await panfiloUpdateTurn(USER, RECIPIENT, { readRequests: async () => wire('sent'), readForModel })).toBeNull();
    expect(await panfiloUpdateTurn(USER, RECIPIENT, { readRequests: async () => wire('quoted', 'booked'), readForModel })).toBeNull();
    expect(await panfiloUpdateTurn(USER, 'aaaaaaaa-0000-4000-8000-0000000000ff', { readRequests: async () => wire(), readForModel })).toBeNull();
    expect(await panfiloUpdateTurn(USER, RECIPIENT, { readRequests: async () => null, readForModel })).toBeNull();
    expect(await panfiloUpdateTurn(USER, RECIPIENT, { readRequests: async () => ({ requests: [{ id: REQUEST }] }), readForModel })).toBeNull();
    expect(readForModel).not.toHaveBeenCalled();
    expect(await panfiloUpdateTurn(USER, RECIPIENT, { readRequests: async () => wire(), readForModel: async () => null })).toBeNull();
  });
});
