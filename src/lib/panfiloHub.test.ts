import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.hoisted(() => vi.fn());
vi.mock('./supabase', () => ({ supabase: { rpc, from: vi.fn() } }));

import {
  PANFILO_REPORT_REASONS, declineOpenPanfiloRequests, declinePanfiloRequest, fetchPanfiloInbox, fetchPanfiloSlots,
  keepPanfiloQuote, openPanfiloRequest, panfiloQuotePayload, panfiloQuoteRefusal, parsePanfiloInboxItem,
  parsePanfiloInboxPage, parsePanfiloOpenedRequest, parsePanfiloSlots, reportPanfiloRequest, sendPanfiloQuote,
  type PanfiloQuoteTerms,
} from './panfiloHub';
import { serverOffset } from './mentoring';

const QUOTE = {
  id: 'q1',
  version: 1,
  status: 'active',
  price: 80,
  currency: 'EUR',
  price_includes_taxes: true,
  duration_minutes: 60,
  mode: 'video',
  proposed_times: ['2026-11-03T10:00:00+00:00', '2026-11-04T15:00:00+00:00'],
  time_zone: 'Europe/Lisbon',
  panfilo_may_book: false,
  validity_hours: 168,
  valid_until: '2026-11-02T10:00:00+00:00',
  turnaround_value: null,
  turnaround_unit: null,
  note: null,
};

const ITEM = {
  recipient_id: 'r1',
  request_ref: 'P-7KQ2AB',
  status: 'sent',
  case_type: 'legal_review',
  help_kind: 'lawyer',
  country_code: 'PT',
  language: 'pt',
  mode_wanted: 'any',
  time_window: 'two_weeks',
  comparison: true,
  sensitive: false,
  title: 'Recurso de visto D7',
  created_at: '2026-10-30T09:00:00+00:00',
  answer_due_at: '2026-11-01T09:00:00+00:00',
  seen_at: null,
  answered_at: null,
  closed_at: null,
  adj: null,
  quote: null,
};

const PAGE = {
  view: 'new',
  items: [ITEM],
  next_cursor: '2026-10-30T09:00:00+00:00|r1',
  counts: { new: 1, answered: 0 },
  capacity: { used: 1, max: 5 },
};

const TERMS: PanfiloQuoteTerms = {
  price: 80,
  currency: 'EUR',
  priceIncludesTaxes: true,
  durationMinutes: 60,
  mode: 'standard',
  proposedTimes: ['2026-11-03T10:00:00.000Z'],
  panfiloMayBook: true,
  validityHours: 72,
  turnaroundValue: null,
  turnaroundUnit: null,
  note: null,
};

beforeEach(() => {
  rpc.mockReset();
});

describe('the inbox, as the server sends it', () => {
  it('reads an item in camelCase, the pseudonym included and nothing about the member', () => {
    const item = parsePanfiloInboxItem(ITEM);
    expect(item).toEqual({
      recipientId: 'r1',
      requestRef: 'P-7KQ2AB',
      status: 'sent',
      caseType: 'legal_review',
      helpKind: 'lawyer',
      countryCode: 'PT',
      language: 'pt',
      modeWanted: 'any',
      timeWindow: 'two_weeks',
      comparison: true,
      sensitive: false,
      title: 'Recurso de visto D7',
      translatedFrom: null,
      titleOriginal: null,
      createdAt: '2026-10-30T09:00:00+00:00',
      answerDueAt: '2026-11-01T09:00:00+00:00',
      seenAt: null,
      answeredAt: null,
      closedAt: null,
      adj: null,
      quote: null,
    });
    expect(item).not.toHaveProperty('brief');
  });

  it('reads a translation into the reader\'s language with the original beside it — and an older answer, which translated nothing', () => {
    const translated = parsePanfiloInboxItem({ ...ITEM, title: 'D7 visa appeal', translated_from: 'pt', title_original: 'Recurso de visto D7' });
    expect(translated).toMatchObject({ title: 'D7 visa appeal', translatedFrom: 'pt', titleOriginal: 'Recurso de visto D7' });
    expect(parsePanfiloInboxItem({ ...ITEM, translated_from: null, title_original: null })).toMatchObject({ translatedFrom: null, titleOriginal: null });
    const opened = parsePanfiloOpenedRequest({ ...ITEM, translated_from: 'pt', title_original: 'Recurso', brief: 'My visa was refused.', brief_original: 'O meu visto foi recusado.' });
    expect(opened).toMatchObject({ brief: 'My visa was refused.', briefOriginal: 'O meu visto foi recusado.' });
    expect(parsePanfiloOpenedRequest({ ...ITEM, brief: 'Texto.' }).briefOriginal).toBeNull();
    expect(() => parsePanfiloInboxItem({ ...ITEM, translated_from: 'de' })).toThrow('parsePanfiloInboxItem: unexpected translated_from');
    expect(() => parsePanfiloInboxItem({ ...ITEM, title_original: 7 })).toThrow('parsePanfiloInboxItem: unexpected title_original');
    expect(() => parsePanfiloOpenedRequest({ ...ITEM, brief: 'Texto.', brief_original: ['x'] })).toThrow('parsePanfiloOpenedRequest: unexpected brief_original');
  });

  it('reads the newest quote and the adjustment the member asked for', () => {
    const item = parsePanfiloInboxItem({
      ...ITEM,
      status: 'adjustment_requested',
      quote: QUOTE,
      adj: { target_price: 60, target_minutes: null, other_times: true, requested_at: '2026-10-31T09:00:00+00:00', answer: null },
    });
    expect(item.quote).toMatchObject({ id: 'q1', version: 1, price: 80, currency: 'EUR', priceIncludesTaxes: true, durationMinutes: 60, mode: 'video', panfiloMayBook: false, timeZone: 'Europe/Lisbon', validityHours: 168 });
    expect(item.quote?.proposedTimes).toHaveLength(2);
    expect(item.adj).toEqual({ targetPrice: 60, targetMinutes: null, otherTimes: true, requestedAt: '2026-10-31T09:00:00+00:00', answer: null });
  });

  it('refuses a shape the contract does not promise: an error, never half a request on screen', () => {
    for (const broken of [
      null,
      { ...ITEM, status: 'maybe' },
      { ...ITEM, case_type: 'anything' },
      { ...ITEM, help_kind: 'plumber' },
      { ...ITEM, country_code: 'Portugal' },
      { ...ITEM, language: 'de' },
      { ...ITEM, comparison: 'yes' },
      { ...ITEM, title: 12 },
      { ...ITEM, answer_due_at: 'soon' },
      { ...ITEM, quote: undefined },
      { ...ITEM, adj: undefined },
      { ...ITEM, quote: { ...QUOTE, duration_minutes: 50 } },
      { ...ITEM, quote: { ...QUOTE, price: -1 } },
      { ...ITEM, quote: { ...QUOTE, turnaround_value: 3 } },
      { ...ITEM, quote: { ...QUOTE, proposed_times: ['tomorrow'] } },
      { ...ITEM, quote: { ...QUOTE, validity_hours: 48 } },
      { ...ITEM, quote: { ...QUOTE, validity_hours: undefined } },
      { ...ITEM, adj: { target_price: null, target_minutes: null, other_times: null, requested_at: '2026-10-31T09:00:00+00:00', answer: 'later' } },
    ]) {
      expect(() => parsePanfiloInboxItem(broken), JSON.stringify(broken)).toThrow(/parsePanfiloInboxItem: unexpected/);
    }
  });

  it('reads a page with its cursor, counts and capacity', () => {
    expect(parsePanfiloInboxPage(PAGE)).toMatchObject({
      nextCursor: '2026-10-30T09:00:00+00:00|r1',
      counts: { new: 1, answered: 0 },
      capacity: { used: 1, max: 5 },
    });
    expect(parsePanfiloInboxPage(PAGE).items).toHaveLength(1);
    expect(() => parsePanfiloInboxPage({ ...PAGE, counts: { new: 1 } })).toThrow('parsePanfiloInboxPage: unexpected counts');
    expect(() => parsePanfiloInboxPage({ ...PAGE, capacity: null })).toThrow('parsePanfiloInboxPage: unexpected capacity');
  });

  it('an opened request carries the brief, redacted or not, and nothing else may stand in for it', () => {
    expect(parsePanfiloOpenedRequest({ ...ITEM, status: 'seen', brief: 'O meu visto D7 foi recusado…' })).toMatchObject({ status: 'seen', brief: 'O meu visto D7 foi recusado…' });
    expect(parsePanfiloOpenedRequest({ ...ITEM, brief: null }).brief).toBeNull();
    expect(() => parsePanfiloOpenedRequest(ITEM)).toThrow('parsePanfiloOpenedRequest: unexpected brief');
  });

  it('reads the free times with the page\'s zone and the server\'s clock', () => {
    const raw = { time_zone: 'Europe/Lisbon', session_minutes: 60, slots: ['2026-11-03T10:00:00+00:00'], now: '2026-10-30T10:00:00+00:00' };
    expect(parsePanfiloSlots(raw)).toEqual({ timeZone: 'Europe/Lisbon', sessionMinutes: 60, slots: ['2026-11-03T10:00:00+00:00'], now: '2026-10-30T10:00:00+00:00' });
    expect(() => parsePanfiloSlots({ ...raw, slots: ['noon'] })).toThrow('parsePanfiloSlots: unexpected slots');
    expect(() => parsePanfiloSlots({ ...raw, time_zone: null })).toThrow('parsePanfiloSlots: unexpected time_zone');
  });
});

describe('what the Hub asks the server', () => {
  it('asks for a view page by page, the cursor passed back as given', async () => {
    rpc.mockResolvedValue({ data: PAGE, error: null });
    await fetchPanfiloInbox('new', null);
    expect(rpc).toHaveBeenCalledWith('panfilo_inbox', { p_view: 'new', p_limit: 30, p_cursor: null });
    await fetchPanfiloInbox('archive', '2026-10-30T09:00:00+00:00|r1');
    expect(rpc).toHaveBeenLastCalledWith('panfilo_inbox', { p_view: 'archive', p_limit: 30, p_cursor: '2026-10-30T09:00:00+00:00|r1' });
  });

  it('opens a request by its recipient id only, and reads the brief back', async () => {
    rpc.mockResolvedValue({ data: { ...ITEM, status: 'seen', seen_at: '2026-10-30T10:00:00+00:00', brief: 'texto' }, error: null });
    const opened = await openPanfiloRequest('r1');
    expect(rpc).toHaveBeenCalledWith('panfilo_request_open', { p_recipient_id: 'r1' });
    expect(opened).toMatchObject({ status: 'seen', brief: 'texto' });
  });

  it('asks for the free times of a session length and learns the server\'s clock from the answer', async () => {
    const now = new Date(Date.now() + 90_000).toISOString();
    rpc.mockResolvedValue({ data: { time_zone: 'Europe/Lisbon', session_minutes: 45, slots: [], now }, error: null });
    await fetchPanfiloSlots(45, '2026-11-02T00:00:00.000Z', '2026-11-09T00:00:00.000Z');
    expect(rpc).toHaveBeenCalledWith('panfilo_slots', { p_minutes: 45, p_from: '2026-11-02T00:00:00.000Z', p_to: '2026-11-09T00:00:00.000Z' });
    expect(serverOffset()).toBeGreaterThan(60_000);
  });

  it('sends every term under the server\'s own names, nulls included, and says whether it answers an adjustment', async () => {
    rpc.mockResolvedValue({ data: { ...ITEM, status: 'quoted', quote: QUOTE }, error: null });
    const item = await sendPanfiloQuote('r1', TERMS, false);
    expect(rpc).toHaveBeenCalledWith('panfilo_quote_send', {
      p_recipient_id: 'r1',
      p_terms: {
        price: 80,
        currency: 'EUR',
        price_includes_taxes: true,
        duration_minutes: 60,
        mode: 'standard',
        proposed_times: ['2026-11-03T10:00:00.000Z'],
        panfilo_may_book: true,
        validity_hours: 72,
        turnaround_value: null,
        turnaround_unit: null,
        note: null,
        answers_adjustment: false,
      },
    });
    expect(item.status).toBe('quoted');
    expect(Object.keys(panfiloQuotePayload({ ...TERMS, price: 0, currency: null }))).toHaveLength(11);
    await sendPanfiloQuote('r1', TERMS, true);
    expect(rpc).toHaveBeenLastCalledWith('panfilo_quote_send', { p_recipient_id: 'r1', p_terms: expect.objectContaining({ price: 80, answers_adjustment: true }) });
  });

  it('declines with a reason code and the block choice, keeps a quote, and reports by code', async () => {
    rpc.mockResolvedValue({ data: { ...ITEM, status: 'declined' }, error: null });
    await declinePanfiloRequest('r1', 'no_availability', true);
    expect(rpc).toHaveBeenCalledWith('panfilo_recipient_decline', { p_recipient_id: 'r1', p_reason: 'no_availability', p_block: true });

    rpc.mockResolvedValue({ data: { ...ITEM, status: 'quoted', quote: QUOTE, adj: { target_price: 60, target_minutes: null, other_times: null, requested_at: '2026-10-31T09:00:00+00:00', answer: 'kept' } }, error: null });
    const kept = await keepPanfiloQuote('r1');
    expect(rpc).toHaveBeenCalledWith('panfilo_adjustment_keep', { p_recipient_id: 'r1' });
    expect(kept.adj?.answer).toBe('kept');

    rpc.mockResolvedValue({ data: null, error: null });
    await reportPanfiloRequest('r1', 'spam');
    expect(rpc).toHaveBeenCalledWith('panfilo_request_report', { p_recipient_id: 'r1', p_reason: 'spam' });
  });

  it('declines everything still open after the switch goes off, and answers the count the server gave', async () => {
    rpc.mockResolvedValue({ data: 2, error: null });
    await expect(declineOpenPanfiloRequests()).resolves.toBe(2);
    expect(rpc).toHaveBeenCalledWith('panfilo_recipients_decline_open');
    rpc.mockResolvedValue({ data: 'two', error: null });
    await expect(declineOpenPanfiloRequests()).rejects.toThrow('declineOpenPanfiloRequests: unexpected count');
  });

  it('throws the server\'s refusal as it came, so the screen maps the hint', async () => {
    const refusal = { code: '409', hint: 'panfilo_request_closed', details: null, message: 'closed' };
    rpc.mockResolvedValue({ data: null, error: refusal });
    await expect(sendPanfiloQuote('r1', TERMS, false)).rejects.toBe(refusal);
  });

  it('offers only the closed report codes: no "other", no typed text', () => {
    expect(PANFILO_REPORT_REASONS.length).toBeGreaterThan(5);
    expect(PANFILO_REPORT_REASONS.some((reason) => reason.code === 'other')).toBe(false);
    expect(PANFILO_REPORT_REASONS.every((reason) => reason.translationKey.startsWith('reportReason'))).toBe(true);
  });
});

describe('what a refused quote says, and under which field', () => {
  const refusal = (hint: string, details: string | null = null, code = '422') => ({ code, hint, details, message: 'x' });

  it('lands a term the server would not take under its field', () => {
    expect(panfiloQuoteRefusal(refusal('panfilo_quote_invalid', 'price'))).toEqual({ key: 'panfiloErrorQuoteInvalid', field: 'price' });
    expect(panfiloQuoteRefusal(refusal('panfilo_quote_invalid', 'duration_minutes'))).toEqual({ key: 'panfiloErrorQuoteInvalid', field: 'durationMinutes' });
    expect(panfiloQuoteRefusal(refusal('panfilo_quote_invalid', 'validity_hours'))).toEqual({ key: 'panfiloErrorQuoteInvalid', field: 'validityHours' });
    expect(panfiloQuoteRefusal(refusal('panfilo_quote_invalid', 'not_a_term'))).toEqual({ key: 'panfiloErrorQuoteInvalid' });
  });

  it('knows which field each of the named refusals is about', () => {
    expect(panfiloQuoteRefusal(refusal('panfilo_times_invalid'))).toEqual({ key: 'panfiloErrorTimesInvalid', field: 'proposedTimes' });
    expect(panfiloQuoteRefusal(refusal('panfilo_validity_invalid'))).toEqual({ key: 'panfiloErrorValidityInvalid', field: 'validityHours' });
    expect(panfiloQuoteRefusal(refusal('panfilo_note_invalid'))).toEqual({ key: 'panfiloErrorNoteInvalid', field: 'note' });
    expect(panfiloQuoteRefusal(refusal('booking_mode_invalid'))).toEqual({ key: 'panfiloErrorVideoClosed', field: 'mode' });
  });

  it('leaves a refusal about the request as a whole at the top of the form', () => {
    expect(panfiloQuoteRefusal(refusal('panfilo_request_closed', null, '409'))).toEqual({ key: 'panfiloErrorRequestClosed' });
    expect(panfiloQuoteRefusal(refusal('panfilo_already_answered', null, '409'))).toEqual({ key: 'panfiloErrorAlreadyAnswered' });
    expect(panfiloQuoteRefusal(refusal('compliance_pending', null, '423'))).toEqual({ key: 'schedulingErrorCompliance' });
    expect(panfiloQuoteRefusal({ code: '53400', message: 'Too many requests.' })).toEqual({ key: 'schedulingRateLimited' });
    expect(panfiloQuoteRefusal(new Error('offline'))).toEqual({ key: 'panfiloErrorGeneric' });
  });
});
