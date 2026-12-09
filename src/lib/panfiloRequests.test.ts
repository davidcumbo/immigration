// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// The database is stubbed at its edge: every call is recorded and answered from a queue (as bookings.test.ts does).
const state = vi.hoisted(() => ({
  rpcCalls: [] as Array<{ fn: string; args: Record<string, unknown> }>,
  rpcAnswers: [] as Array<{ data?: unknown; error?: unknown }>,
  unread: { messages: 0, notifications: 0 },
}));

vi.mock('./supabase', () => ({
  supabase: {
    rpc: async (fn: string, args: Record<string, unknown>) => {
      state.rpcCalls.push({ fn, args });
      const answer = state.rpcAnswers.shift() ?? { data: null };
      return { data: answer.data ?? null, error: answer.error ?? null, status: 200 };
    },
  },
}));
vi.mock('./AuthContext', () => ({ useAuth: () => ({ user: { id: 'viewer-1' } }) }));
vi.mock('./unreadCounts', () => ({ useUnreadCountsState: () => state.unread }));

import { fetchPanfiloRequests, panfiloRequestsErrorKey, usePanfiloRequests } from './panfiloRequests';

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });

const QUOTE_ROW = {
  id: 'quote-1', version: 1, status: 'active', price: 120, currency: 'EUR', price_includes_taxes: true, duration_minutes: 45, mode: 'video',
  panfilo_may_book: true, proposed_times: ['2027-02-02T10:00:00+00:00'], time_zone: 'Europe/Lisbon', turnaround_value: null, turnaround_unit: null,
  note: null, valid_until: '2027-01-30T10:00:00+00:00', booking_id: null, created_at: '2027-01-27T10:00:00+00:00',
};
const RECIPIENT_ROW = {
  id: 'rec-1', business_id: 'biz-1', business_name: 'Ana Advogada', owner_id: 'owner-1', verified: true, rank: 1, reasons: ['exact_kind'], status: 'quoted',
  seen_at: '2027-01-27T09:00:00+00:00', answer_due_at: '2027-01-29T08:00:00+00:00', adj_target_price: null, adj_target_minutes: null, adj_other_times: null,
  adj_requested_at: null, adj_answer: null, quotes: [QUOTE_ROW],
};
const REQUEST_ROW = {
  id: 'req-1', ref: 'P-7KQ2AB', status: 'open', title: 'Visto D7', brief: 'Quero pedir o visto D7 para Portugal.', case_type: 'legal_review', help_kind: 'lawyer',
  country_code: 'PT', language: 'pt', mode_wanted: 'any', time_window: 'two_weeks', strategy: 'single', sensitive: false,
  created_at: '2027-01-27T08:00:00+00:00', expires_at: '2027-02-10T08:00:00+00:00', closed_at: null, recipients: [RECIPIENT_ROW],
};

beforeEach(() => {
  state.rpcCalls.length = 0;
  state.rpcAnswers.length = 0;
  state.unread = { messages: 0, notifications: 0 };
});

describe('fetchPanfiloRequests', () => {
  it('asks the server for the caller\'s own requests, a page at a time, and reads the answer strictly', async () => {
    state.rpcAnswers.push({ data: { requests: [REQUEST_ROW], open_count: 1 } });
    const payload = await fetchPanfiloRequests();
    expect(state.rpcCalls).toEqual([{ fn: 'panfilo_requests_mine', args: { p_request_id: null, p_limit: 20 } }]);
    expect(payload.openCount).toBe(1);
    expect(payload.requests[0]).toMatchObject({ id: 'req-1', ref: 'P-7KQ2AB', status: 'open', recipients: [{ businessName: 'Ana Advogada', quotes: [{ id: 'quote-1', price: 120 }] }] });
  });

  it('throws the database error as it came, so the screen can map its hint, and a broken shape as a contract error', async () => {
    const error = { code: '422', hint: 'panfilo_request_invalid', message: 'x', details: 'p_limit' };
    state.rpcAnswers.push({ error });
    await expect(fetchPanfiloRequests()).rejects.toBe(error);
    state.rpcAnswers.push({ data: { requests: [{ ...REQUEST_ROW, ref: 'nope' }], open_count: 1 } });
    await expect(fetchPanfiloRequests()).rejects.toThrow('parsePanfiloRequestsPayload: unexpected request.ref');
  });
});

describe('panfiloRequestsErrorKey', () => {
  it('reads a refusal the server chose as its own sentence, and anything else as a failed load', () => {
    expect(panfiloRequestsErrorKey({ code: '401', hint: 'auth_required', message: 'x', details: null })).toBe('schedulingErrorAuth');
    expect(panfiloRequestsErrorKey({ code: '422', hint: 'panfilo_request_invalid', message: 'x', details: 'p_limit' })).toBe('panfiloErrorInvalid');
    expect(panfiloRequestsErrorKey({ code: '53400', message: 'Too many requests.' })).toBe('schedulingRateLimited');
    expect(panfiloRequestsErrorKey(new Error('Failed to fetch'))).toBe('hubLoadError');
    expect(panfiloRequestsErrorKey(new Error('parsePanfiloRequestsPayload: unexpected payload'))).toBe('hubLoadError');
  });
});

describe('usePanfiloRequests', () => {
  let api: ReturnType<typeof usePanfiloRequests>;
  let host: HTMLDivElement;
  let root: ReturnType<typeof createRoot>;
  let client: QueryClient;

  function Probe() {
    api = usePanfiloRequests();
    return null;
  }

  async function render() {
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => root.render(React.createElement(QueryClientProvider, { client }, React.createElement(Probe))));
    for (let turn = 0; turn < 4; turn += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  }

  afterEach(() => {
    act(() => root?.unmount());
    host?.remove();
  });

  it('reads the member\'s requests under the viewer-scoped bookings key and says whether one is still open', async () => {
    state.rpcAnswers.push({ data: { requests: [REQUEST_ROW], open_count: 1 } });
    await render();
    expect(api.isPending).toBe(false);
    expect(api.hasOpen).toBe(true);
    expect(api.data?.requests).toHaveLength(1);
    expect(client.getQueryData(['bookings', 'panfilo-requests', 'viewer', 'viewer-1'])).toEqual(api.data);
  });

  it('says nothing is open when every request closed, and reports a failed read without throwing', async () => {
    state.rpcAnswers.push({ data: { requests: [{ ...REQUEST_ROW, status: 'booked', closed_at: '2027-01-28T08:00:00+00:00' }], open_count: 0 } });
    await render();
    expect(api.hasOpen).toBe(false);
    act(() => root.unmount());
    host.remove();
    state.rpcAnswers.push({ error: new Error('Failed to fetch') });
    await render();
    expect(api.isError).toBe(true);
    expect(api.hasOpen).toBe(false);
  });

  it('reads again when unread notification counters rise — the quotes come as notifications — and uses no Realtime', async () => {
    state.rpcAnswers.push({ data: { requests: [REQUEST_ROW], open_count: 1 } }, { data: { requests: [REQUEST_ROW], open_count: 1 } });
    await render();
    expect(state.rpcCalls).toHaveLength(1);
    state.unread = { messages: 0, notifications: 1 };
    await act(async () => root.render(React.createElement(QueryClientProvider, { client }, React.createElement(Probe))));
    for (let turn = 0; turn < 4; turn += 1) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
    expect(state.rpcCalls).toHaveLength(2);
  });
});
