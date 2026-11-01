import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

const token = vi.hoisted(() => ({ fresh: vi.fn() }));
vi.mock('./freshAccessToken', () => ({ freshAccessToken: token.fresh }));

import { PaymentRequestError } from './paymentsClient';
import {
  getPaymentsAdminState,
  listAdminEvents,
  listAdminPayments,
  recheckPayment,
  refundPayment,
  resolvePayment,
  resolveRefund,
  setCardItems,
  setCardSwitch,
} from './paymentsAdminClient';

const CHECKOUT = '3f2b8c1e-9d4a-4b6e-8f10-2a5c7d9e1b34';
const REFUND = '99999999-8888-4777-8666-555555555555';
const fetchMock = vi.fn();

function lastCall(): { url: string; init: RequestInit & { headers: Record<string, string> } } {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit & { headers: Record<string, string> }];
  return { url, init };
}

/** A fresh Response per call: a body can be read once, and one test may call the client several times. */
function answer(body: unknown, init?: ResponseInit): void {
  fetchMock.mockImplementation(() => Promise.resolve(Response.json(body, init)));
}

async function failureOf(call: Promise<unknown>): Promise<PaymentRequestError> {
  const error = await call.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(PaymentRequestError);
  return error as PaymentRequestError;
}

const state = () => ({
  settings: { card_mode: 'off', card_purposes: ['credit_pack', 'ai_plan'], card_currencies: ['usd'], min_account_age_hours: 24, updated_at: '2026-11-01T09:00:00Z' },
  provider: { status: 'unknown', code: null, webhook_active: null, webhook_consecutive_failures: null, checked_at: null, degraded_until: null, previous_secret_since: null },
  counts: { open: 0, review: 1, failed_events: 0, unmatched_events: 2, unusable_deliveries_24h: 0, pending_tasks: 0, failed_tasks: 0, unknown_refunds: 0 },
  ages: { oldest_paid_unconfirmed_minutes: null, oldest_review_minutes: 90 },
  items: [{ purpose: 'credit_pack', item_id: 'p1', name: '75 credits', amount_minor: 500, currency: 'usd', enabled: false, eligible: true, reason: null }],
  shapes: [{ type: 'payment.completed', shape: ['data.id', 'data.status'] }],
});

const row = (overrides: Record<string, unknown> = {}) => ({
  id: CHECKOUT, purpose: 'credit_pack', user_id: 'u-1', display_name: 'Ana', summary: '75 credits', amount_minor: 500, currency: 'usd', livemode: true,
  status: 'review', review_reason: 'amount_mismatch', failure_code: null, last_provider_status: 'completed', last_provider_payment_status: 'paid', reversed_minor: 0,
  refund_state: null, refund_id: null, superseded_request_id: null, has_verified_claim: null, created_at: '2026-11-01T08:00:00Z', completed_at: null, ...overrides,
});

const event = (overrides: Record<string, unknown> = {}) => ({
  event_id: 'evt_1', type: 'payment.completed', status: 'unmatched', received_at: '2026-11-01T08:00:00Z', attempts: 1, outcome_reason: null, subject: { payment_session_id: 'ps_1' }, ...overrides,
});

beforeEach(() => {
  token.fresh.mockReset();
  token.fresh.mockResolvedValue('staff-bearer');
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('the staff reads', () => {
  it('reads the state with the staff member\'s own token', async () => {
    answer(state());
    expect((await getPaymentsAdminState()).settings.card_mode).toBe('off');
    const { url, init } = lastCall();
    expect(url).toBe('/api/billing/admin/state');
    expect(init.method).toBe('GET');
    expect(init.headers.Authorization).toBe('Bearer staff-bearer');
    expect(token.fresh).toHaveBeenCalledExactlyOnceWith(undefined);
  });

  it('refuses a state that is not the contract', async () => {
    const broken: Array<(s: ReturnType<typeof state>) => unknown> = [
      (s) => ({ ...s, settings: { ...s.settings, card_mode: 'maybe' } }),
      (s) => ({ ...s, settings: { ...s.settings, card_purposes: ['donation'] } }),
      (s) => ({ ...s, provider: { ...s.provider, status: 'fine' } }),
      (s) => ({ ...s, provider: { ...s.provider, webhook_active: 'yes' } }),
      (s) => ({ ...s, counts: { ...s.counts, review: '1' } }),
      (s) => ({ ...s, ages: null }),
      (s) => ({ ...s, items: [{ ...s.items[0], enabled: 'no' }] }),
      (s) => ({ ...s, items: 'none' }),
      (s) => ({ ...s, shapes: [{ type: 'x', shape: [1] }] }),
      () => null,
      () => [],
    ];
    for (const [index, mutate] of broken.entries()) {
      answer(mutate(state()));
      expect((await failureOf(getPaymentsAdminState())).code, String(index)).toBe('provider_unavailable');
    }
  });

  it('lists payments with only the filters that were given', async () => {
    answer({ items: [row()], next_before: '2026-11-01T08:00:00Z' });
    const page = await listAdminPayments({ flag: 'review', limit: 25 });
    expect(page.items[0].status).toBe('review');
    expect(page.next_before).toBe('2026-11-01T08:00:00Z');
    expect(lastCall().url).toBe('/api/billing/admin/payments?flag=review&limit=25');

    answer({ items: [], next_before: null });
    await listAdminPayments({});
    expect(lastCall().url).toBe('/api/billing/admin/payments');
    await listAdminPayments({ status: 'refunded', before: '2026-11-01T08:00:00+01:00' });
    expect(lastCall().url).toBe('/api/billing/admin/payments?status=refunded&before=2026-11-01T08%3A00%3A00%2B01%3A00');
  });

  it('refuses a payments page whose rows are not the contract', async () => {
    for (const bad of [row({ status: 'paid' }), row({ purpose: 'tip' }), row({ amount_minor: '500' }), row({ livemode: 'true' }), row({ refund_state: 'done' }), row({ summary: 4 }), row({ has_verified_claim: 'yes' }), 'row', null]) {
      answer({ items: [row(), bad], next_before: null });
      expect((await failureOf(listAdminPayments({}))).code, JSON.stringify(bad)).toBe('provider_unavailable');
    }
    answer({ items: [], next_before: 7 });
    expect((await failureOf(listAdminPayments({}))).code).toBe('provider_unavailable');
    answer({ next_before: null });
    expect((await failureOf(listAdminPayments({}))).code).toBe('provider_unavailable');
  });

  it('lists deliveries by status, and refuses a row that is not the contract', async () => {
    answer({ items: [event()] });
    expect((await listAdminEvents({ status: 'unmatched', limit: 10 })).items[0].event_id).toBe('evt_1');
    expect(lastCall().url).toBe('/api/billing/admin/events?status=unmatched&limit=10');
    await listAdminEvents({});
    expect(lastCall().url).toBe('/api/billing/admin/events');
    for (const bad of [event({ status: 'lost' }), event({ attempts: '1' }), event({ subject: { id: 4 } }), event({ subject: null }), event({ outcome_reason: 3 })]) {
      answer({ items: [bad] });
      expect((await failureOf(listAdminEvents({}))).code, JSON.stringify(bad)).toBe('provider_unavailable');
    }
  });

  it('turns a non-staff caller into forbidden, by the code', async () => {
    answer({ error: 'Sem permissão.', code: 'forbidden' }, { status: 403 });
    expect((await failureOf(getPaymentsAdminState())).code).toBe('forbidden');
    expect((await failureOf(listAdminPayments({}))).code).toBe('forbidden');
  });

  it('sends no session at all as unauthorized without calling the server', async () => {
    token.fresh.mockResolvedValue(null);
    expect((await failureOf(getPaymentsAdminState())).code).toBe('unauthorized');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('the staff writes', () => {
  it('sends the switch exactly as given, with the security code, to the switch route', async () => {
    answer({ ok: true, settings: { card_mode: 'admin' } });
    expect(await setCardSwitch({ mode: 'admin', purposes: ['credit_pack'], min_account_age_hours: 24, code: '123456' })).toEqual({ ok: true });
    const { url, init } = lastCall();
    expect(url).toBe('/api/billing/admin/switch');
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ mode: 'admin', purposes: ['credit_pack'], min_account_age_hours: 24, code: '123456' });
  });

  it('hands a refused security code back as data, for the field to show', async () => {
    for (const reason of ['no_code', 'invalid_code', 'locked']) {
      answer({ ok: false, reason });
      expect(await setCardSwitch({ mode: 'on', code: '000000' })).toEqual({ ok: false, reason });
      expect(await setCardItems({ purpose: 'ai_plan', item_ids: ['x'], enabled: true, code: '000000' })).toEqual({ ok: false, reason });
    }
  });

  it('refuses a switch answer that is neither a success nor a known refusal', async () => {
    for (const body of [{}, { ok: false }, { ok: false, reason: 'because' }, { ok: 'true' }, [], null]) {
      answer(body);
      expect((await failureOf(setCardSwitch({ mode: 'off' }))).code, JSON.stringify(body)).toBe('provider_unavailable');
    }
  });

  it('sends the items to the items route', async () => {
    answer({ ok: true });
    expect(await setCardItems({ purpose: 'credit_pack', item_ids: ['a', 'b'], enabled: false })).toEqual({ ok: true });
    expect(lastCall().url).toBe('/api/billing/admin/items');
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ purpose: 'credit_pack', item_ids: ['a', 'b'], enabled: false });
  });

  it('refunds with the code and the credits choice, and reads the three outcomes', async () => {
    for (const outcome of ['done', 'unknown', 'rejected'] as const) {
      answer({ ok: true, refund_id: REFUND, state: outcome, reversed_minor: 500 });
      expect(await refundPayment({ checkout_id: CHECKOUT, credits_action: 'keep', reason: 'duplicate', code: '123456' })).toEqual({ ok: true, refund_id: REFUND, state: outcome, reversed_minor: 500 });
    }
    expect(lastCall().url).toBe('/api/billing/admin/refund');
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ checkout_id: CHECKOUT, credits_action: 'keep', reason: 'duplicate', code: '123456' });
  });

  it('reads every refusal of a refund, and refuses an unknown one', async () => {
    for (const reason of ['no_code', 'invalid_code', 'locked', 'not_found', 'not_refundable', 'refund_in_progress', 'nothing_refundable', 'invalid_amount']) {
      answer({ ok: false, reason });
      expect(await refundPayment({ checkout_id: CHECKOUT, code: 'x' })).toEqual({ ok: false, reason });
    }
    for (const body of [{ ok: false, reason: 'later' }, { ok: true, refund_id: REFUND, state: 'maybe', reversed_minor: 1 }, { ok: true, refund_id: REFUND, state: 'done' }, { ok: true, state: 'done', reversed_minor: 1 }]) {
      answer(body);
      expect((await failureOf(refundPayment({ checkout_id: CHECKOUT, code: 'x' }))).code, JSON.stringify(body)).toBe('provider_unavailable');
    }
  });

  it('resolves an unknown refund, and passes a refusal token through as it is', async () => {
    answer({ ok: true });
    expect(await resolveRefund({ refund_id: REFUND, outcome: 'succeeded', amount_minor: 500, note: 'Seen on the dashboard', code: '123456' })).toEqual({ ok: true });
    expect(lastCall().url).toBe('/api/billing/admin/refund/resolve');
    answer({ ok: false, reason: 'invalid_code' });
    expect(await resolveRefund({ refund_id: REFUND, outcome: 'rejected', note: 'Never happened', code: '000000' })).toEqual({ ok: false, reason: 'invalid_code' });
    for (const body of [{ ok: false }, { ok: false, reason: '' }, { ok: false, reason: 4 }, {}]) {
      answer(body);
      expect((await failureOf(resolveRefund({ refund_id: REFUND, outcome: 'rejected', note: 'Never happened', code: '0' }))).code, JSON.stringify(body)).toBe('provider_unavailable');
    }
  });

  it('resolves a payment under review with the note', async () => {
    answer({ ok: true });
    expect(await resolvePayment({ checkout_id: CHECKOUT, note: 'Refunded by hand' })).toEqual({ ok: true });
    expect(lastCall().url).toBe('/api/billing/admin/resolve');
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ checkout_id: CHECKOUT, note: 'Refunded by hand' });
    for (const body of [{}, { ok: false }, { ok: 'true' }, null]) {
      answer(body);
      expect((await failureOf(resolvePayment({ checkout_id: CHECKOUT, note: 'Refunded by hand' }))).code, JSON.stringify(body)).toBe('provider_unavailable');
    }
  });

  it('rechecks one checkout and returns its browser-safe view', async () => {
    answer({
      ok: true,
      checkout: { id: CHECKOUT, purpose: 'ai_plan', state: 'processing', amount_minor: 1499, currency: 'usd', completed_at: null, failure_code: null, superseded_request: false },
    });
    const rechecked = await recheckPayment({ checkout_id: CHECKOUT });
    expect(rechecked.checkout.state).toBe('processing');
    expect(lastCall().url).toBe('/api/billing/admin/recheck');
    answer({ ok: true, checkout: { id: CHECKOUT } });
    expect((await failureOf(recheckPayment({ checkout_id: CHECKOUT }))).code).toBe('provider_unavailable');
  });

  it('maps a rate limit to its code with the wait', async () => {
    answer({ error: 'x', code: 'rate_limited', retry_after: 60 }, { status: 429 });
    const error = await failureOf(refundPayment({ checkout_id: CHECKOUT, code: 'x' }));
    expect(error.code).toBe('rate_limited');
    expect(error.retryAfter).toBe(60);
  });
});

describe('the staff client stays in the console', () => {
  const code = readSource('src/lib/paymentsAdminClient.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  it('goes through the one request helper, with no direct database call and no storage', () => {
    expect(code).not.toMatch(/supabase\s*\.\s*(from|rpc)\(|from\s*['"]\.\/supabase['"]|\bfetch\(|localStorage|sessionStorage|console\./);
    expect(code).toContain("from './paymentsClient'");
  });
});
