import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readSource } from '../test/readSource';

const token = vi.hoisted(() => ({ fresh: vi.fn() }));
vi.mock('./freshAccessToken', () => ({ freshAccessToken: token.fresh }));

import { PAYMENT_ERROR_CODES, type PaymentErrorCode } from './paymentContract';
import { PaymentRequestError, cancelCardSubscription, confirmCardCheckout, getCardMethods, startCardCheckout } from './paymentsClient';

const USER = 'u-1';
const CHECKOUT = '3f2b8c1e-9d4a-4b6e-8f10-2a5c7d9e1b34';
const PACK = '11111111-2222-4333-8444-555555555555';
const PLAN = '66666666-7777-4888-8999-000000000000';

const view = (overrides: Record<string, unknown> = {}) => ({
  id: CHECKOUT, purpose: 'credit_pack', state: 'completed', amount_minor: 500, currency: 'usd', completed_at: '2026-11-01T10:00:00Z', failure_code: null, superseded_request: false, ...overrides,
});

const fetchMock = vi.fn();

function lastCall(): { url: string; init: RequestInit & { headers: Record<string, string> } } {
  const [url, init] = fetchMock.mock.calls.at(-1) as [string, RequestInit & { headers: Record<string, string> }];
  return { url, init };
}

async function failureOf(call: Promise<unknown>): Promise<PaymentRequestError> {
  const error = await call.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(PaymentRequestError);
  return error as PaymentRequestError;
}

beforeEach(() => {
  token.fresh.mockReset();
  token.fresh.mockImplementation(async (userId?: string) => (userId === undefined || userId === USER ? 'bearer-1' : null));
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => vi.unstubAllGlobals());

describe('every call', () => {
  it('sends the bearer token the session holds right now, for the account the page names', async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true, cancel_at_period_end: true, current_period_end: null }));
    await cancelCardSubscription(USER);
    expect(token.fresh).toHaveBeenCalledExactlyOnceWith(USER);
    expect(lastCall().init.headers.Authorization).toBe('Bearer bearer-1');
  });

  it('sends nothing when the session is gone or belongs to another account', async () => {
    expect((await failureOf(startCardCheckout('credit_pack', PACK, 'someone-else'))).code).toBe('unauthorized');
    expect((await failureOf(confirmCardCheckout(CHECKOUT, 'someone-else'))).code).toBe('unauthorized');
    expect((await failureOf(cancelCardSubscription('someone-else'))).code).toBe('unauthorized');
    token.fresh.mockRejectedValue(new Error('storage locked'));
    expect((await failureOf(cancelCardSubscription(USER))).code).toBe('unauthorized');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('gives every request a clock, no caching, and no cookie-only trust', async () => {
    fetchMock.mockResolvedValue(Response.json(view(), { status: 500 }));
    await getCardMethods('credit_pack', USER);
    await startCardCheckout('credit_pack', PACK, USER).catch(() => null);
    await confirmCardCheckout(CHECKOUT, USER).catch(() => null);
    await cancelCardSubscription(USER).catch(() => null);
    expect(fetchMock).toHaveBeenCalledTimes(4);
    for (const [, init] of fetchMock.mock.calls as Array<[string, RequestInit]>) {
      expect(init.signal).toBeInstanceOf(AbortSignal);
      expect(init.cache).toBe('no-store');
      expect(new Headers(init.headers).get('Authorization')).toBe('Bearer bearer-1');
    }
  });

  it('gives each call its own clock: methods 10 s, start 30 s, confirm 20 s, cancel 30 s', async () => {
    // The Worker waits up to 15 s for HandyPay to create a checkout, so a start shorter than that would abandon a checkout
    // that exists, and a methods read longer than 10 s would hold the page's quiet request open.
    const clock = vi.spyOn(AbortSignal, 'timeout');
    fetchMock.mockResolvedValue(Response.json(view(), { status: 500 }));
    await getCardMethods('credit_pack', USER);
    await startCardCheckout('credit_pack', PACK, USER).catch(() => null);
    await confirmCardCheckout(CHECKOUT, USER).catch(() => null);
    await cancelCardSubscription(USER).catch(() => null);
    expect(clock.mock.calls.map(([ms]) => ms)).toEqual([10_000, 30_000, 20_000, 30_000]);
    clock.mockRestore();
  });

  it('says the provider is unavailable when the request never arrives, instead of the engine\'s words', async () => {
    fetchMock.mockRejectedValue(new TypeError('Load failed'));
    const error = await failureOf(startCardCheckout('ai_plan', PLAN, USER));
    expect(error.code).toBe('provider_unavailable');
    expect(error.message).toBe('provider_unavailable');
  });
});

describe('what each call sends', () => {
  it('names a pack by its id to the credits route', async () => {
    fetchMock.mockResolvedValue(Response.json({ url: 'https://checkout.handypay.me/c/1', checkout_id: CHECKOUT, reused: false }));
    expect(await startCardCheckout('credit_pack', PACK, USER)).toEqual({
      mode: 'hosted',
      url: 'https://checkout.handypay.me/c/1',
      checkout_id: CHECKOUT,
      reused: false,
    });
    const { url, init } = lastCall();
    expect(url).toBe('/api/credits/checkout');
    expect(init.method).toBe('POST');
    expect(init.headers['Content-Type']).toBe('application/json');
    expect(JSON.parse(String(init.body))).toEqual({ package_id: PACK });
  });

  it('names a plan by its id to the subscribe route, and never sends a price', async () => {
    fetchMock.mockResolvedValue(Response.json({ url: 'https://checkout.handypay.me/c/2', checkout_id: CHECKOUT, reused: true }));
    expect((await startCardCheckout('ai_plan', PLAN, USER)).reused).toBe(true);
    const { url, init } = lastCall();
    expect(url).toBe('/api/billing/subscribe');
    expect(JSON.parse(String(init.body))).toEqual({ plan_id: PLAN });
  });

  it('asks about one checkout by OUR id', async () => {
    fetchMock.mockResolvedValue(Response.json({ checkout: view(), settled: true }));
    const answer = await confirmCardCheckout(CHECKOUT, USER);
    expect(answer.settled).toBe(true);
    expect(answer.checkout.state).toBe('completed');
    expect(lastCall().url).toBe('/api/billing/confirm');
    expect(JSON.parse(String(lastCall().init.body))).toEqual({ checkout_id: CHECKOUT });
  });

  it('cancels with an empty body: the server knows whose subscription it is', async () => {
    fetchMock.mockResolvedValue(Response.json({ ok: true, cancel_at_period_end: true, current_period_end: '2026-12-01T00:00:00Z' }));
    expect(await cancelCardSubscription(USER)).toEqual({ ok: true, cancel_at_period_end: true, current_period_end: '2026-12-01T00:00:00Z' });
    expect(lastCall().url).toBe('/api/billing/cancel');
    expect(JSON.parse(String(lastCall().init.body))).toEqual({});
  });

  it('reads the methods with a GET that carries no body', async () => {
    fetchMock.mockResolvedValue(Response.json({ purpose: 'ai_plan', card: { open: false, items: {} } }));
    await getCardMethods('ai_plan', USER);
    const { url, init } = lastCall();
    expect(url).toBe('/api/billing/methods?purpose=ai_plan');
    expect(init.method).toBe('GET');
    expect(init.body).toBeUndefined();
    expect(init.headers['Content-Type']).toBeUndefined();
  });
});

describe('failures are told apart by the code, never by the sentence', () => {
  it.each(PAYMENT_ERROR_CODES)('maps the code %s to itself whatever the status and the text say', async (code) => {
    for (const status of [400, 404, 409, 429, 502, 503]) {
      fetchMock.mockResolvedValue(Response.json({ error: 'Pacote de créditos não encontrado.', code }, { status }));
      const error = await failureOf(startCardCheckout('credit_pack', PACK, USER));
      expect(error.code, `${code} at ${status}`).toBe(code);
      expect(error.message).toBe(code);
    }
  });

  it('falls back to the status when the body names no code, or one the contract does not have', async () => {
    const expected: Array<[number, PaymentErrorCode]> = [
      [401, 'unauthorized'], [403, 'forbidden'], [404, 'not_found'], [413, 'too_large'], [429, 'rate_limited'],
      [400, 'invalid_request'], [409, 'invalid_request'], [500, 'provider_unavailable'], [502, 'provider_unavailable'], [503, 'provider_unavailable'],
    ];
    for (const [status, code] of expected) {
      for (const body of [{ error: 'card_unavailable' }, { code: 'brand_new_code' }, { code: 7 }, 'plain text', null]) {
        fetchMock.mockResolvedValue(new Response(JSON.stringify(body), { status }));
        expect((await failureOf(confirmCardCheckout(CHECKOUT, USER))).code, `${status} ${JSON.stringify(body)}`).toBe(code);
      }
    }
    fetchMock.mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 }));
    expect((await failureOf(confirmCardCheckout(CHECKOUT, USER))).code).toBe('provider_unavailable');
  });

  it('keeps the wait the server asked for, from the body or the header, on a rate limit only', async () => {
    fetchMock.mockResolvedValue(Response.json({ error: 'x', code: 'rate_limited', retry_after: 42 }, { status: 429 }));
    expect((await failureOf(startCardCheckout('credit_pack', PACK, USER))).retryAfter).toBe(42);

    fetchMock.mockResolvedValue(Response.json({ error: 'x', code: 'rate_limited' }, { status: 429, headers: { 'Retry-After': '90' } }));
    expect((await failureOf(startCardCheckout('credit_pack', PACK, USER))).retryAfter).toBe(90);

    fetchMock.mockResolvedValue(Response.json({ error: 'x', code: 'rate_limited', retry_after: 1.2 }, { status: 429 }));
    expect((await failureOf(startCardCheckout('credit_pack', PACK, USER))).retryAfter).toBe(2);

    for (const body of [{ code: 'rate_limited' }, { code: 'rate_limited', retry_after: -3 }, { code: 'rate_limited', retry_after: 'soon' }, { code: 'rate_limited', retry_after: 0 }]) {
      fetchMock.mockResolvedValue(Response.json(body, { status: 429 }));
      expect((await failureOf(startCardCheckout('credit_pack', PACK, USER))).retryAfter, JSON.stringify(body)).toBeNull();
    }

    fetchMock.mockResolvedValue(Response.json({ code: 'card_unavailable', retry_after: 30 }, { status: 409, headers: { 'Retry-After': '30' } }));
    expect((await failureOf(startCardCheckout('credit_pack', PACK, USER))).retryAfter).toBeNull();
  });
});

describe('a 200 that is not the contract is a failure, never a success', () => {
  const garbage: unknown[] = [null, 'ok', [], {}, { url: 'https://checkout.handypay.me/c/1' }, { url: '', checkout_id: CHECKOUT, reused: false }, { url: 'https://checkout.handypay.me/c/1', checkout_id: '', reused: false }, { url: 'https://checkout.handypay.me/c/1', checkout_id: CHECKOUT, reused: 'no' }, { url: 7, checkout_id: CHECKOUT, reused: false }];

  it('refuses a start without a url, an id and the reused flag', async () => {
    for (const body of garbage) {
      fetchMock.mockResolvedValue(Response.json(body));
      expect((await failureOf(startCardCheckout('credit_pack', PACK, USER))).code, JSON.stringify(body)).toBe('provider_unavailable');
    }
    fetchMock.mockResolvedValue(new Response('not json', { status: 200 }));
    expect((await failureOf(startCardCheckout('credit_pack', PACK, USER))).code).toBe('provider_unavailable');
  });

  it('refuses a confirm whose checkout view is incomplete or names a state the browser does not know', async () => {
    const bad: unknown[] = [
      { settled: true },
      { checkout: view() },
      { checkout: view(), settled: 'yes' },
      { checkout: view({ state: 'open' }), settled: false },
      { checkout: view({ state: 'paid' }), settled: true },
      { checkout: view({ purpose: 'donation' }), settled: true },
      { checkout: view({ id: '' }), settled: true },
      { checkout: view({ amount_minor: '500' }), settled: true },
      { checkout: view({ completed_at: undefined }), settled: true },
      { checkout: view({ superseded_request: 'false' }), settled: true },
      { checkout: null, settled: true },
    ];
    for (const body of bad) {
      fetchMock.mockResolvedValue(Response.json(body));
      expect((await failureOf(confirmCardCheckout(CHECKOUT, USER))).code, JSON.stringify(body)).toBe('provider_unavailable');
    }
  });

  it('accepts every state the browser can show, and the nulls the contract allows', async () => {
    for (const state of ['creating', 'processing', 'completed', 'expired', 'failed', 'review', 'closed']) {
      fetchMock.mockResolvedValue(Response.json({ checkout: view({ state, completed_at: null, failure_code: state === 'failed' ? 'card_declined' : null }), settled: state === 'completed' }));
      expect((await confirmCardCheckout(CHECKOUT, USER)).checkout.state).toBe(state);
    }
  });

  it('refuses a cancel that does not say ok, or does not say what happens at the period end', async () => {
    for (const body of [{}, { ok: false }, { ok: true }, { ok: true, cancel_at_period_end: 'yes', current_period_end: null }, { ok: true, cancel_at_period_end: true }]) {
      fetchMock.mockResolvedValue(Response.json(body));
      expect((await failureOf(cancelCardSubscription(USER))).code, JSON.stringify(body)).toBe('provider_unavailable');
    }
  });
});

describe('getCardMethods: any doubt is "card closed"', () => {
  const open = (extra: Record<string, unknown> = {}) => ({
    purpose: 'credit_pack',
    card: { open: true, items: { [PACK]: { amount_minor: 500, currency: 'usd' } } },
    ...extra,
  });

  it('returns what the server says is open', async () => {
    fetchMock.mockResolvedValue(Response.json(open()));
    expect(await getCardMethods('credit_pack', USER)).toEqual({ purpose: 'credit_pack', card: { open: true, items: { [PACK]: { amount_minor: 500, currency: 'usd' } } } });
  });

  it('is null for every failure: no session, a timeout, a network error, a non-200, a body that is not JSON', async () => {
    fetchMock.mockResolvedValue(Response.json(open()));
    expect(await getCardMethods('credit_pack', 'someone-else')).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    for (const status of [401, 403, 404, 409, 429, 500, 503]) {
      fetchMock.mockResolvedValue(Response.json({ code: 'card_unavailable' }, { status }));
      expect(await getCardMethods('credit_pack', USER), String(status)).toBeNull();
    }
    fetchMock.mockRejectedValue(new DOMException('The operation timed out.', 'TimeoutError'));
    expect(await getCardMethods('credit_pack', USER)).toBeNull();
    fetchMock.mockResolvedValue(new Response('<html></html>', { status: 200 }));
    expect(await getCardMethods('credit_pack', USER)).toBeNull();
  });

  it('is null for an answer about another purpose, or one that is not the contract', async () => {
    for (const body of [
      { ...open(), purpose: 'ai_plan' },
      { purpose: 'credit_pack' },
      { purpose: 'credit_pack', card: null },
      { purpose: 'credit_pack', card: { open: 'yes', items: {} } },
      { purpose: 'credit_pack', card: { open: true } },
      { purpose: 'credit_pack', card: { open: true, items: [] } },
      [],
      null,
    ]) {
      fetchMock.mockResolvedValue(Response.json(body));
      expect(await getCardMethods('credit_pack', USER), JSON.stringify(body)).toBeNull();
    }
  });

  it('drops every item of a closed card, so a closed card can never offer one', async () => {
    fetchMock.mockResolvedValue(Response.json(open({ card: { open: false, items: { [PACK]: { amount_minor: 500, currency: 'usd' } } } })));
    expect(await getCardMethods('credit_pack', USER)).toEqual({ purpose: 'credit_pack', card: { open: false, items: {} } });
  });

  it('is null when one item is not a quote, rather than a list that silently lost an item', async () => {
    for (const quote of [null, 'usd', {}, { amount_minor: '500', currency: 'usd' }, { amount_minor: 5.5, currency: 'usd' }, { amount_minor: -1, currency: 'usd' }, { amount_minor: 500, currency: '' }, { amount_minor: 500 }]) {
      fetchMock.mockResolvedValue(Response.json(open({ card: { open: true, items: { [PACK]: { amount_minor: 500, currency: 'usd' }, other: quote } } })));
      expect(await getCardMethods('credit_pack', USER), JSON.stringify(quote)).toBeNull();
    }
  });

  it('keeps an item id such as __proto__ as plain data', async () => {
    fetchMock.mockResolvedValue(new Response('{"purpose":"credit_pack","card":{"open":true,"items":{"__proto__":{"amount_minor":1,"currency":"usd"}}}}'));
    const methods = await getCardMethods('credit_pack', USER);
    expect(Object.getPrototypeOf(methods?.card.items)).toBe(Object.prototype);
    expect(Object.keys(methods?.card.items ?? {})).toEqual(['__proto__']);
    expect(({} as Record<string, unknown>).amount_minor).toBeUndefined();
  });

  it('reads the card subscription of a plan answer, and refuses a damaged one', async () => {
    const plans = (subscription: unknown) => ({ purpose: 'ai_plan', card: { open: true, items: { [PLAN]: { amount_minor: 1499, currency: 'usd' } } }, subscription });
    const active = { card_active: true, plan_id: PLAN, current_period_end: '2026-12-01T00:00:00Z', cancel_at_period_end: false };
    fetchMock.mockResolvedValue(Response.json(plans(active)));
    expect((await getCardMethods('ai_plan', USER))?.subscription).toEqual(active);
    fetchMock.mockResolvedValue(Response.json(plans({ card_active: false, plan_id: null, current_period_end: null, cancel_at_period_end: null })));
    expect((await getCardMethods('ai_plan', USER))?.subscription?.card_active).toBe(false);
    for (const damaged of [null, 'active', {}, { ...active, card_active: 'true' }, { ...active, plan_id: 4 }, { ...active, cancel_at_period_end: 'no' }, { ...active, current_period_end: undefined }]) {
      fetchMock.mockResolvedValue(Response.json(plans(damaged)));
      expect(await getCardMethods('ai_plan', USER), JSON.stringify(damaged)).toBeNull();
    }
  });

  it('passes the admin reasons through as text and nothing else', async () => {
    fetchMock.mockResolvedValue(Response.json(open({ reasons: { [PACK]: 'item_not_enabled', other: 4, third: null } })));
    expect((await getCardMethods('credit_pack', USER))?.reasons).toEqual({ [PACK]: 'item_not_enabled' });
  });
});

describe('what this file is allowed to touch', () => {
  const code = readSource('src/lib/paymentsClient.ts').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

  it('adds no direct database call, no polling and no storage', () => {
    expect(code).not.toMatch(/supabase\s*\.\s*(from|rpc)\(|from\s*['"]\.\/supabase['"]|refetchInterval|refetchOnWindowFocus|localStorage|sessionStorage/);
  });

  it('never reads the sentence of an error body', () => {
    expect(code).not.toMatch(/\.error\b|\[['"]error['"]\]/);
  });

  it('never writes a secret, a token or a provider URL to the console', () => {
    expect(code).not.toMatch(/console\./);
  });
});
