import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PAYMENT_ERROR_CODES } from '../../../src/lib/paymentContract';
import { FIXTURE_IDS, REST_FIXTURES, signedEvent, TEST_API_KEY } from '../handypay/testkit';
import { handlePaymentsRequest } from './api';
import { MEMBER_ID, paymentsHarness, rpcOk, rpcRaise, STAFF_ID, type PaymentsHarness, type PaymentsHarnessOptions, type RpcCall, type RpcReply } from './testkit';

const CHECKOUT = '11111111-2222-4333-8444-555555555555';
const PACK = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const PLAN = 'a1d4f6b2-9c3e-4e57-b8a0-2f6d1c8e7b35';
const REFUND = '22222222-3333-4444-8555-666666666666';
const IP = '203.0.113.9';

let h: PaymentsHarness;
let logged: string[];

function start(options: PaymentsHarnessOptions = {}): PaymentsHarness {
  h = paymentsHarness(options);
  h.stubGlobalFetch();
  return h;
}

beforeEach(() => {
  logged = [];
  vi.spyOn(console, 'log').mockImplementation((line: unknown) => void logged.push(String(line)));
  vi.spyOn(console, 'error').mockImplementation((line: unknown) => void logged.push(String(line)));
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  h.verify();
});

interface Init {
  readonly method?: string;
  readonly body?: unknown;
  readonly token?: string | null;
  readonly origin?: string;
  readonly headers?: Record<string, string>;
}

async function call(path: string, init: Init = {}): Promise<{ status: number; body: Record<string, unknown>; response: Response } | null> {
  const request = h.request(path, { ...init, headers: { 'CF-Connecting-IP': IP, ...init.headers } });
  const response = await handlePaymentsRequest(request, new URL(request.url), h.env, h.deps);
  if (response === null) return null;
  return { status: response.status, body: (await response.json()) as Record<string, unknown>, response };
}

async function answered(path: string, init: Init = {}): Promise<{ status: number; body: Record<string, unknown>; response: Response }> {
  const result = await call(path, init);
  if (result === null) throw new Error(`${path} was not answered by the payments router`);
  return result;
}

/** A staff function as the database answers it: staff get `reply`, anyone else the role refusal. */
function staffOnly(reply: RpcReply) {
  return (_args: Readonly<Record<string, unknown>>, rpcCall: RpcCall): RpcReply => (rpcCall.userId === STAFF_ID ? reply : rpcRaise('42501', 'unauthorized', 403));
}

/** What the ROUTES asked the limiter, in order; the HandyPay budget's own asks (hp-*) are not the router's. */
const asks = (kind?: string) => h.rateLimitAsks.filter((ask) => (kind === undefined ? !ask.kind.startsWith('hp-') : ask.kind === kind)).map((ask) => [ask.key, ask.kind, ask.windowSeconds, ask.max]);

/** Every route of the table: [method, path, a body the route would accept]. */
const ROUTES: readonly (readonly [string, string])[] = [
  ['POST', '/api/credits/checkout'],
  ['POST', '/api/billing/subscribe'],
  ['POST', '/api/billing/confirm'],
  ['GET', '/api/billing/methods'],
  ['POST', '/api/billing/cancel'],
  ['GET', '/api/billing/admin/state'],
  ['GET', '/api/billing/admin/payments'],
  ['GET', '/api/billing/admin/events'],
  ['POST', '/api/billing/admin/switch'],
  ['POST', '/api/billing/admin/items'],
  ['POST', '/api/billing/admin/refund'],
  ['POST', '/api/billing/admin/refund/resolve'],
  ['POST', '/api/billing/admin/resolve'],
  ['POST', '/api/billing/admin/recheck'],
];

describe('the table: 404 for the unknown, 405 for the wrong method, 401 for nobody, all before any outbound call', () => {
  it.each(['/', '/api/credits', '/api/credits/packages', '/api/credits/checkout/', '/api/billing', '/api/billing/', '/api/billing/other', '/api/billing/admin', '/api/ads/billing/deposit', '/api/billing/subscribe/x'])(
    'leaves %s to the rest of the Worker (null)',
    async (path) => {
      start();
      expect(await call(path, { method: 'POST', body: {} })).toBeNull();
      expect(h.outbound).toHaveLength(0);
    },
  );

  it.each(['/api/billing/admin/nothing', '/api/billing/admin/state/extra', '/api/billing/admin/', '/api/billing/admin/refund/other'])('answers 404 not_found for %s, without a session or any call', async (path) => {
    start();
    const result = await answered(path, { token: null });
    expect(result.status).toBe(404);
    expect(result.body).toMatchObject({ code: 'not_found' });
    expect(h.outbound).toHaveLength(0);
  });

  it.each(ROUTES)('answers 405 with Allow: %s for %s used with the other method, before the session is even looked at', async (method, path) => {
    start();
    const getUser = vi.spyOn(h.deps, 'getUserIdFresh');
    const other = method === 'GET' ? 'POST' : 'GET';
    const result = await answered(path, { method: other, body: other === 'POST' ? {} : undefined });
    expect(result.status).toBe(405);
    expect(result.response.headers.get('Allow')).toBe(method);
    expect(getUser).not.toHaveBeenCalled();
    expect(h.outbound).toHaveLength(0);
  });

  it.each(['GET', 'PUT', 'DELETE', 'PATCH'])('answers 405 Allow: POST for the webhook used with %s', async (method) => {
    start();
    const result = await answered('/api/credits/webhook', { method, token: null });
    expect(result.status).toBe(405);
    expect(result.response.headers.get('Allow')).toBe('POST');
    expect(h.outbound).toHaveLength(0);
  });

  it.each(ROUTES)('answers 401 unauthorized to %s %s without a token, a bad token or a stranger\'s, with nothing called', async (method, path) => {
    start();
    const getUser = vi.spyOn(h.deps, 'getUserIdFresh');
    for (const token of [null, 'not-a-token', 'a.b.c']) {
      const result = await answered(path, { method, token, body: method === 'POST' ? {} : undefined });
      expect(result.status).toBe(401);
      expect(result.body).toEqual({ error: 'Invalid or expired session.', code: 'unauthorized' });
    }
    // With no token the session service is not even asked.
    expect(getUser).toHaveBeenCalledTimes(2);
    expect(h.outbound).toHaveLength(0);
    expect(h.rateLimitAsks).toHaveLength(0);
  });
});

describe('every refusal has one body', () => {
  it('is {error, code} and a retry_after only with rate_limited, for each kind of refusal the router produces', async () => {
    const bodies: Record<string, unknown>[] = [];
    start();
    bodies.push((await answered('/api/billing/cancel', { token: null, body: {} })).body); // unauthorized
    bodies.push((await answered('/api/billing/admin/nothing')).body); // not_found
    bodies.push((await answered('/api/billing/confirm', { body: { checkout_id: 'x' } })).body); // invalid_request
    bodies.push((await answered('/api/billing/confirm', { body: { checkout_id: CHECKOUT, padding: 'x'.repeat(5000) } })).body); // too_large
    h.rpc.script('payment_admin_state', staffOnly(rpcOk({})));
    bodies.push((await answered('/api/billing/admin/state')).body); // forbidden
    bodies.push((await answered('/api/credits/checkout', { origin: 'https://abc.immi7.pages.dev', body: { package_id: PACK } })).body); // card_unavailable
    start({ allowRateLimit: false });
    bodies.push((await answered('/api/billing/confirm', { body: { checkout_id: CHECKOUT } })).body); // rate_limited
    expect(bodies.map((body) => body.code)).toEqual(['unauthorized', 'not_found', 'invalid_request', 'too_large', 'forbidden', 'card_unavailable', 'rate_limited']);
    for (const body of bodies) {
      expect(Object.keys(body).sort()).toEqual(body.code === 'rate_limited' ? ['code', 'error', 'retry_after'] : ['code', 'error']);
      expect(PAYMENT_ERROR_CODES).toContain(body.code);
      expect(typeof body.error).toBe('string');
    }
  });
});

describe('POST /api/credits/checkout and /api/billing/subscribe', () => {
  const BEGIN = {
    credit_pack: { checkout_id: CHECKOUT, purpose: 'credit_pack', amount_minor: 1499, currency: 'usd', livemode: false, name_key: 'ai_credits', snapshot: { credits: 75 }, reused: false, checkout_url: null },
    ai_plan: { checkout_id: CHECKOUT, purpose: 'ai_plan', amount_minor: 1500, currency: 'usd', livemode: false, name_key: 'ai_plus', snapshot: { tier: 'plus', interval: 'month', interval_count: 1, included_credits: 0 }, reused: false, checkout_url: null },
  } as const;

  function database(purpose: 'credit_pack' | 'ai_plan' = 'credit_pack'): void {
    h.rpc.script('payment_begin_checkout', rpcOk(BEGIN[purpose]));
    h.rpc.script('payment_attach_session', rpcOk({ ok: true, status: 'open' }));
    h.rpc.script('payment_attach_payment_intent', rpcOk({ ok: true, status: 'open' }));
    h.rpc.script('payment_fail_checkout', rpcOk({ ok: true, status: 'failed' }));
    h.rpc.script('payment_record_provider_failure', rpcOk({ ok: true, status: 'ok', degraded_until: null }));
  }

  it('creates a pack checkout: begin as the member, then PaymentIntent, then attach, and answers Elements credentials', async () => {
    // The HandyPay client uses the global fetch here, so every outbound call lands in one ordered list.
    start({ injectHandyPayFetch: false });
    database();
    const result = await answered('/api/credits/checkout', { body: { package_id: PACK } });
    expect(result.status).toBe(200);
    expect(result.body).toMatchObject({
      mode: 'embedded',
      checkout_id: CHECKOUT,
      reused: false,
      amount_minor: 1499,
      currency: 'usd',
    });
    expect(String(result.body.client_secret)).toMatch(/^pi_.*_secret_/);
    expect(String(result.body.publishable_key)).toMatch(/^pk_test_/);
    expect(String(result.body.stripe_account)).toMatch(/^acct_/);

    expect(h.outbound.map((entry) => entry.url.replace('https://db.test/rest/v1/rpc/', 'rpc:').replace('https://api.handypay.me/api/v1/', 'handypay:'))).toEqual([
      'rpc:payment_begin_checkout',
      'handypay:payment-intents',
      'rpc:payment_attach_payment_intent',
    ]);
    expect(h.rpc.calls[0]).toMatchObject({ fn: 'payment_begin_checkout', credential: 'member', userId: MEMBER_ID });
    expect(h.rpc.calls[0].args).toEqual({ p_purpose: 'credit_pack', p_item_id: PACK, p_livemode: false });
    expect(h.rpc.calls[1]).toMatchObject({ fn: 'payment_attach_payment_intent', credential: 'service' });
  });

  it('sends HandyPay exactly the quote of the database: the key, the fixed name, pass_fees_to_customer false, order_id and purpose only', async () => {
    start();
    database();
    await answered('/api/credits/checkout', { body: { package_id: PACK } });
    const [request] = h.handypay.requests;
    expect(request.operation).toBe('createPaymentIntent');
    expect(request.url).toBe('https://api.handypay.me/api/v1/payment-intents');
    expect(request.headers.authorization).toBe(`Bearer ${TEST_API_KEY}`);
    expect(request.body).toEqual({
      amount: 1499,
      currency: 'usd',
      description: 'HIMMIH AI credits - 75',
      pass_fees_to_customer: false,
      metadata: { order_id: CHECKOUT, purpose: 'credit_pack' },
    });
  });

  it('ignores every amount, price or currency the browser sends', async () => {
    start();
    database();
    await answered('/api/credits/checkout', { body: { package_id: PACK, amount: 1, amount_minor: 1, price: 1, currency: 'eur', amount_cents: 1 } });
    expect(h.rpc.calls[0].args).toEqual({ p_purpose: 'credit_pack', p_item_id: PACK, p_livemode: false });
    expect(JSON.stringify(h.handypay.requests[0].body)).not.toContain('"amount":1,');
    expect((h.handypay.requests[0].body as { amount: number }).amount).toBe(1499);
  });

  it('creates a plan checkout as a subscription session with the plan\'s own terms', async () => {
    start();
    database('ai_plan');
    const result = await answered('/api/billing/subscribe', { body: { plan_id: PLAN } });
    expect(result.status).toBe(200);
    expect(h.rpc.calls[0].args).toEqual({ p_purpose: 'ai_plan', p_item_id: PLAN, p_livemode: false });
    expect(h.handypay.requests[0].operation).toBe('createSubscriptionSession');
    expect(h.handypay.requests[0].body).toMatchObject({ name: 'HIMMIH AI Plus', amount_cents: 1500, interval: 'month', interval_count: 1, metadata: { order_id: CHECKOUT, purpose: 'ai_plan' } });
  });

  it('uses the page\'s own origin for the return URL, www included, and refuses any other: previews and localhost cannot be returned to', async () => {
    start();
    database('ai_plan');
    await answered('/api/billing/subscribe', { origin: 'https://www.immitrip.com', body: { plan_id: PLAN } });
    expect((h.handypay.requests[0].body as { success_url: string }).success_url).toBe(`https://www.immitrip.com/credits?payment=return&checkout=${CHECKOUT}`);
    h.rpc.calls.length = 0;
    h.handypay.requests.length = 0;
    for (const origin of ['https://abc123.immi7.pages.dev', 'http://localhost:5173', 'https://immitrip.com.evil.example', 'https://ads.immitrip.com']) {
      const result = await answered('/api/credits/checkout', { origin, body: { package_id: PACK } });
      expect(result.status).toBe(409);
      expect(result.body).toMatchObject({ code: 'card_unavailable' });
    }
    expect(h.rpc.calls).toHaveLength(0);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('is closed with 503 card_unavailable before the limiter, the body or any database call when HandyPay is not configured', async () => {
    for (const options of [{ apiKey: null }, { webhookSecret: null }] as const) {
      start(options);
      const result = await answered('/api/credits/checkout', { body: { package_id: PACK } });
      expect(result.status).toBe(503);
      expect(result.body).toMatchObject({ code: 'card_unavailable' });
      expect(h.rateLimitAsks).toHaveLength(0);
      expect(h.outbound).toHaveLength(0);
      h.verify();
    }
  });

  it('limits a member to 10 an hour and an address to 20, both fail-closed, before the body is read', async () => {
    start();
    database();
    await answered('/api/credits/checkout', { body: { package_id: PACK } });
    expect(asks()).toEqual([[MEMBER_ID, 'checkout', 3600, 10], [IP, 'checkout-ip', 3600, 20]]);

    for (const [denied, expectedAsks] of [['checkout', 1], ['checkout-ip', 2]] as const) {
      start({ allowRateLimit: (ask) => ask.kind !== denied });
      database();
      const read = vi.spyOn(h.deps, 'readBoundedJson');
      const refused = await answered('/api/credits/checkout', { body: { package_id: PACK } });
      expect(refused.status).toBe(429);
      expect(refused.body).toEqual({ error: 'Demasiadas tentativas de compra. Tenta novamente daqui a pouco.', code: 'rate_limited', retry_after: 3600 });
      expect(refused.response.headers.get('Retry-After')).toBe('3600');
      expect(h.rateLimitAsks).toHaveLength(expectedAsks);
      expect(read).not.toHaveBeenCalled();
      expect(h.outbound).toHaveLength(0);
      h.verify();
    }
  });

  it('shares the member\'s hourly bucket between packs and plans', async () => {
    start();
    database();
    await answered('/api/credits/checkout', { body: { package_id: PACK } });
    database('ai_plan');
    await answered('/api/billing/subscribe', { body: { plan_id: PLAN } });
    expect(asks('checkout')).toEqual([[MEMBER_ID, 'checkout', 3600, 10], [MEMBER_ID, 'checkout', 3600, 10]]);
  });

  it.each([
    ['not JSON', 'not json', 400],
    ['an array', [PACK], 400],
    ['null', null, 400],
    ['no id', {}, 400],
    ['an id that is not a uuid', { package_id: 'pack-1' }, 400],
    ['an id that is a number', { package_id: 7 }, 400],
    ['the other route\'s field', { plan_id: PACK }, 400],
    ['a body over 4 KiB', { package_id: PACK, padding: 'x'.repeat(5000) }, 413],
  ])('refuses %s with %i and nothing called', async (_name, body, status) => {
    start();
    database();
    const result = await answered('/api/credits/checkout', { body });
    expect(result.status).toBe(status);
    expect(result.body).toMatchObject({ code: status === 413 ? 'too_large' : 'invalid_request' });
    expect(h.rpc.calls).toHaveLength(0);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it.each([
    ['already subscribed', rpcRaise('PT400', 'already_subscribed'), 409, 'already_subscribed'],
    ['an attempt in progress', rpcRaise('PT400', 'checkout_in_progress'), 409, 'checkout_in_progress'],
    ['a gate that says no', rpcRaise('PT400', 'card_unavailable'), 409, 'card_unavailable'],
    ['too many attempts', rpcRaise('PT400', 'too_many_attempts'), 429, 'rate_limited'],
    ['a database that is down', rpcRaise('XX000', 'boom', 500), 503, 'provider_unavailable'],
  ])('maps %s to %i %s', async (_name, reply, status, code) => {
    start();
    database();
    h.rpc.script('payment_begin_checkout', reply);
    const result = await answered('/api/credits/checkout', { body: { package_id: PACK } });
    expect(result.status).toBe(status);
    expect(result.body).toMatchObject({ code });
    if (code === 'rate_limited') expect(result.response.headers.get('Retry-After')).toBe('3600');
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('maps a HandyPay failure to 503 or 502 provider_unavailable and marks the row failed', async () => {
    start();
    database();
    h.handypay.failNext({ type: 'http', status: 500 }, { endpoint: 'createPaymentIntent' });
    expect((await answered('/api/credits/checkout', { body: { package_id: PACK } })).status).toBe(503);
    h.handypay.failNext({ type: 'http', status: 400, code: 'invalid_request' }, { endpoint: 'createPaymentIntent' });
    expect((await answered('/api/credits/checkout', { body: { package_id: PACK } })).status).toBe(502);
    expect(h.rpc.callsOf('payment_fail_checkout')).toHaveLength(2);
  });
});

describe('POST /api/billing/confirm', () => {
  const row = (status: string) => ({ id: CHECKOUT, purpose: 'credit_pack', status, amount_minor: 1499, currency: 'usd', completed_at: status === 'completed' ? '2026-11-01T12:00:00Z' : null, failure_code: null, superseded_request: false });

  it('answers the member\'s own row in the browser\'s words, limited to 30 every 10 minutes', async () => {
    start();
    h.rpc.script('payment_my_checkout', rpcOk(row('completed')));
    const result = await answered('/api/billing/confirm', { body: { checkout_id: CHECKOUT } });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ checkout: { id: CHECKOUT, purpose: 'credit_pack', state: 'completed', amount_minor: 1499, currency: 'usd', completed_at: '2026-11-01T12:00:00Z', failure_code: null, superseded_request: false }, settled: true });
    expect(asks()).toEqual([[MEMBER_ID, 'billing-confirm', 600, 30]]);
    expect(h.rpc.calls[0]).toMatchObject({ fn: 'payment_my_checkout', credential: 'member', userId: MEMBER_ID });
  });

  it('answers 404 for a row that is not the caller\'s and 400 for an id that is not a uuid, spending nothing', async () => {
    start();
    h.rpc.script('payment_my_checkout', rpcRaise('PT404', 'not_found', 404));
    expect((await answered('/api/billing/confirm', { body: { checkout_id: CHECKOUT } })).status).toBe(404);
    h.rpc.calls.length = 0;
    for (const body of [{}, { checkout_id: 'x' }, [CHECKOUT], 'text']) {
      expect((await answered('/api/billing/confirm', { body })).status).toBe(400);
    }
    expect(h.rpc.calls).toHaveLength(0);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('answers 429 with Retry-After when the limiter says no, before the body is read', async () => {
    start({ allowRateLimit: false });
    const result = await answered('/api/billing/confirm', { body: { checkout_id: CHECKOUT } });
    expect(result.status).toBe(429);
    expect(result.response.headers.get('Retry-After')).toBe('600');
    expect(result.body).toMatchObject({ code: 'rate_limited', retry_after: 600 });
    expect(h.outbound).toHaveLength(0);
  });

  it('works while the card flow is closed: a payment already made is still shown', async () => {
    start({ apiKey: null });
    h.rpc.script('payment_my_checkout', rpcOk(row('completed')));
    expect((await answered('/api/billing/confirm', { body: { checkout_id: CHECKOUT } })).status).toBe(200);
  });
});

describe('GET /api/billing/methods', () => {
  const catalog = { open: true, is_admin: false, items: [{ item_id: PACK, open: true, amount_minor: 1499, currency: 'usd', reason: null }] };

  it('lists what is open, limited to 60 a minute', async () => {
    start({ apiKey: 'hp_live_FAKE-KEY-FOR-TESTS-0000000000000000' });
    h.rpc.script('payment_card_catalog', rpcOk(catalog));
    const result = await answered('/api/billing/methods?purpose=credit_pack');
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ purpose: 'credit_pack', card: { open: true, items: { [PACK]: { amount_minor: 1499, currency: 'usd' } } } });
    expect(asks()).toEqual([[MEMBER_ID, 'billing-methods', 60, 60]]);
    expect(h.rpc.calls[0]).toMatchObject({ fn: 'payment_card_catalog', credential: 'member', args: { p_purpose: 'credit_pack' } });
  });

  it('shows the manual-only screen, not an error, when the Worker side is closed or the origin is not allowed', async () => {
    start();
    h.rpc.script('payment_card_catalog', rpcOk(catalog));
    // A test key never sells to a member who is not an admin.
    expect((await answered('/api/billing/methods?purpose=credit_pack')).body).toEqual({ purpose: 'credit_pack', card: { open: false, items: {} } });
    expect((await answered('/api/billing/methods?purpose=credit_pack', { origin: 'https://abc.immi7.pages.dev' })).body).toMatchObject({ card: { open: false } });
  });

  it.each(['', '?purpose=', '?purpose=ad_deposit', '?purpose=other', '?purpose=credit_pack,ai_plan', '?purpose[]=credit_pack'])('refuses the query %j with 400 and no call', async (query) => {
    start();
    const result = await answered(`/api/billing/methods${query}`);
    expect(result.status).toBe(400);
    expect(result.body).toMatchObject({ code: 'invalid_request' });
    expect(h.rpc.calls).toHaveLength(0);
  });

  it('answers a database failure as a non-200, which the client reads as "not open"', async () => {
    start();
    h.rpc.script('payment_card_catalog', rpcRaise('XX000', 'boom', 500));
    const result = await answered('/api/billing/methods?purpose=ai_plan');
    expect(result.status).toBe(503);
    expect(result.body).toMatchObject({ code: 'provider_unavailable' });
  });
});

describe('POST /api/billing/cancel', () => {
  function subscription(): void {
    h.handypay.addSubscription(REST_FIXTURES.subscriptionActive);
    h.rpc.script('payment_provider_subscription_for_user', rpcOk({ found: true, provider_subscription_id: FIXTURE_IDS.subscription, livemode: false }));
    h.rpc.script('payment_resolve_subject', rpcOk({ found: true, checkout_id: CHECKOUT, purpose: 'ai_plan', status: 'completed', livemode: false, provider_session_id: null, provider_subscription_id: FIXTURE_IDS.subscription, created_at: '2026-11-01T11:00:00Z' }));
    h.rpc.script('payment_apply_subscription', rpcOk({ ok: true, result: 'updated', subscription_id: CHECKOUT }));
    h.rpc.script('payment_record_provider_failure', rpcOk({ ok: true, status: 'ok', degraded_until: null }));
  }

  it('cancels the member\'s own subscription at the period end, limited to 10 an hour', async () => {
    start();
    subscription();
    const result = await answered('/api/billing/cancel', { body: {} });
    expect(result.status).toBe(200);
    expect(result.body).toEqual({ ok: true, cancel_at_period_end: true, current_period_end: new Date(REST_FIXTURES.subscriptionActive.current_period_end * 1000).toISOString() });
    expect(asks()).toEqual([[MEMBER_ID, 'billing-cancel', 3600, 10]]);
    expect(h.rpc.callsOf('payment_provider_subscription_for_user')[0].args).toEqual({ p_user_id: MEMBER_ID });
  });

  it('answers 404 no_card_subscription, 503 card_unavailable and 429 as the module does', async () => {
    start();
    h.rpc.script('payment_provider_subscription_for_user', rpcOk({ found: false }));
    expect(await answered('/api/billing/cancel', { body: {} })).toMatchObject({ status: 404, body: { code: 'no_card_subscription' } });
    start({ apiKey: null });
    expect(await answered('/api/billing/cancel', { body: {} })).toMatchObject({ status: 503, body: { code: 'card_unavailable' } });
    start({ allowRateLimit: false });
    expect(await answered('/api/billing/cancel', { body: {} })).toMatchObject({ status: 429, body: { code: 'rate_limited' } });
    expect(h.outbound).toHaveLength(0);
  });

  it.each([['an array', []], ['text', 'cancel'], ['not JSON', '{{']])('refuses %s as the body with 400 and nothing called', async (_name, body) => {
    start();
    subscription();
    expect((await answered('/api/billing/cancel', { body })).status).toBe(400);
    expect(h.rpc.calls).toHaveLength(0);
    expect(h.handypay.requests).toHaveLength(0);
  });
});

describe('the staff routes', () => {
  const staffToken = () => h.staff.token;

  it('GET /api/billing/admin/state is the staff member\'s own call, limited to 60 every 10 minutes, and forbids anyone else', async () => {
    start();
    const state = { settings: { card_mode: 'off' }, provider: { status: 'unknown' }, counts: {}, ages: {}, items: [], shapes: [] };
    h.rpc.script('payment_admin_state', staffOnly(rpcOk(state)));
    const result = await answered('/api/billing/admin/state', { token: staffToken() });
    expect(result).toMatchObject({ status: 200, body: state });
    expect(h.rpc.calls[0]).toMatchObject({ fn: 'payment_admin_state', credential: 'member', userId: STAFF_ID });
    expect(asks()).toEqual([[STAFF_ID, 'billing-admin', 600, 60]]);

    const forbidden = await answered('/api/billing/admin/state');
    expect(forbidden.status).toBe(403);
    expect(forbidden.body).toEqual({ error: 'Forbidden.', code: 'forbidden' });
  });

  it('GET payments and events pass their filters and refuse bad ones with 400 before any call', async () => {
    start();
    h.rpc.script('payment_admin_list', staffOnly(rpcOk({ items: [], next_before: null })));
    h.rpc.script('payment_admin_list_events', staffOnly(rpcOk({ items: [] })));
    await answered('/api/billing/admin/payments?status=review&flag=unknown_refund&limit=20', { token: staffToken() });
    await answered('/api/billing/admin/events?status=unmatched&limit=5', { token: staffToken() });
    expect(h.rpc.callsOf('payment_admin_list')[0].args).toEqual({ p_status: 'review', p_flag: 'unknown_refund', p_limit: 20, p_before: null });
    expect(h.rpc.callsOf('payment_admin_list_events')[0].args).toEqual({ p_status: 'unmatched', p_limit: 5 });
    h.rpc.calls.length = 0;
    for (const path of ['/api/billing/admin/payments?status=nope', '/api/billing/admin/payments?limit=500', '/api/billing/admin/events?status=done']) {
      expect((await answered(path, { token: staffToken() })).status).toBe(400);
    }
    expect(h.rpc.calls).toHaveLength(0);
  });

  it('POST switch: the security code failure is a 200 with the reason, never an error', async () => {
    start();
    h.rpc.script('payment_admin_set_card', staffOnly(rpcOk({ ok: false, reason: 'invalid_code' })));
    const result = await answered('/api/billing/admin/switch', { token: staffToken(), body: { mode: 'on', code: '000000' } });
    expect(result).toMatchObject({ status: 200, body: { ok: false, reason: 'invalid_code' } });
    h.rpc.script('payment_admin_set_card', staffOnly(rpcOk({ ok: true, settings: {} })));
    expect(await answered('/api/billing/admin/switch', { token: staffToken(), body: { mode: 'off' } })).toMatchObject({ status: 200, body: { ok: true } });
    expect(h.rpc.callsOf('payment_admin_set_card')[0].args).toEqual({ p_mode: 'on', p_purposes: null, p_code: '000000', p_min_account_age_hours: null });
  });

  it('POST items, resolve and recheck run their module as the staff member', async () => {
    start();
    h.rpc.script('payment_admin_set_card_items', staffOnly(rpcOk({ ok: true, count: 1 })));
    h.rpc.script('payment_admin_resolve', staffOnly(rpcOk({ ok: true })));
    h.rpc.script('payment_admin_get', staffOnly(rpcOk({ id: CHECKOUT, purpose: 'credit_pack', status: 'completed', livemode: false, amount_minor: 1499, currency: 'usd', provider_session_id: null, provider_subscription_id: null, reversed_minor: 0, review_reason: null })));
    expect(await answered('/api/billing/admin/items', { token: staffToken(), body: { purpose: 'credit_pack', item_ids: [PACK], enabled: false } })).toMatchObject({ status: 200, body: { ok: true } });
    expect(await answered('/api/billing/admin/resolve', { token: staffToken(), body: { checkout_id: CHECKOUT, note: 'delivered by hand' } })).toMatchObject({ status: 200, body: { ok: true } });
    const recheck = await answered('/api/billing/admin/recheck', { token: staffToken(), body: { checkout_id: CHECKOUT } });
    expect(recheck).toMatchObject({ status: 200, body: { ok: true, checkout: { id: CHECKOUT, state: 'completed' } } });
    expect(h.rpc.calls.every((rpcCall) => rpcCall.credential === 'member' && rpcCall.userId === STAFF_ID)).toBe(true);
  });

  it('POST refund and refund/resolve are limited to 20 an hour, and refund needs the code in the body', async () => {
    start();
    h.rpc.script('payment_admin_begin_refund', staffOnly(rpcOk({ ok: false, reason: 'invalid_code' })));
    h.rpc.script('payment_admin_resolve_refund', staffOnly(rpcOk({ ok: true, state: 'rejected', reversed_minor: 0 })));
    expect(await answered('/api/billing/admin/refund', { token: staffToken(), body: { checkout_id: CHECKOUT, code: '000000' } })).toMatchObject({ status: 200, body: { ok: false, reason: 'invalid_code' } });
    expect(await answered('/api/billing/admin/refund/resolve', { token: staffToken(), body: { refund_id: REFUND, outcome: 'rejected', note: 'dashboard says no', code: '000000' } })).toMatchObject({ status: 200, body: { ok: true } });
    expect(asks()).toEqual([[STAFF_ID, 'billing-refund', 3600, 20], [STAFF_ID, 'billing-refund', 3600, 20]]);
    expect(h.handypay.requests).toHaveLength(0);

    h.rpc.calls.length = 0;
    expect((await answered('/api/billing/admin/refund', { token: staffToken(), body: { checkout_id: CHECKOUT } })).status).toBe(400);
    expect(h.rpc.calls).toHaveLength(0);
  });

  it.each([
    ['/api/billing/admin/switch', { mode: 'maybe' }],
    ['/api/billing/admin/items', { purpose: 'ad_deposit', item_ids: [PACK], enabled: true }],
    ['/api/billing/admin/refund', { checkout_id: 'x', code: '1' }],
    ['/api/billing/admin/refund/resolve', { refund_id: REFUND, outcome: 'succeeded', note: 'abc', code: '1' }],
    ['/api/billing/admin/resolve', { checkout_id: CHECKOUT, note: 'x' }],
    ['/api/billing/admin/recheck', { checkout_id: 'x' }],
  ])('refuses a malformed body for %s with 400 and no call', async (path, body) => {
    start();
    expect(await answered(path, { token: staffToken(), body })).toMatchObject({ status: 400, body: { code: 'invalid_request' } });
    expect(h.rpc.calls).toHaveLength(0);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('refuses a body over 4 KiB with 413 and a limited staff member with 429', async () => {
    start();
    expect(await answered('/api/billing/admin/resolve', { token: staffToken(), body: { checkout_id: CHECKOUT, note: 'x'.repeat(5000) } })).toMatchObject({ status: 413, body: { code: 'too_large' } });
    start({ allowRateLimit: false });
    expect(await answered('/api/billing/admin/switch', { token: staffToken(), body: { mode: 'off' } })).toMatchObject({ status: 429, body: { code: 'rate_limited' } });
    expect(h.outbound).toHaveLength(0);
  });
});

describe('POST /api/credits/webhook', () => {
  it('needs no session: the signature is the credential, and the handler answers', async () => {
    start();
    h.rpc.script('payment_event_claim', rpcOk({ claimed: true, status: 'received' }));
    h.rpc.script('payment_event_take', rpcOk(false));
    const delivery = await signedEvent('checkout.session.completed');
    const request = new Request('https://immitrip.com/api/credits/webhook', { method: 'POST', headers: { 'X-HandyPay-Signature': delivery.header }, body: delivery.body });
    const response = await handlePaymentsRequest(request, new URL(request.url), h.env, h.deps);
    expect(response?.status).toBe(200);
    expect(await response?.json()).toEqual({ received: true });
    expect(h.rateLimitAsks).toHaveLength(0);
    await h.settle();
  });

  it('rejects a missing or forged signature with 401 whatever else the request carries', async () => {
    start();
    for (const headers of [{}, { 'X-HandyPay-Signature': `sha256=${'0'.repeat(64)}` }, { Authorization: `Bearer ${h.member.token}` }]) {
      const request = new Request('https://immitrip.com/api/credits/webhook', { method: 'POST', headers, body: '{}' });
      const response = await handlePaymentsRequest(request, new URL(request.url), h.env, h.deps);
      expect(response?.status).toBe(401);
    }
    expect(h.rpc.calls).toHaveLength(0);
  });
});

describe('what is logged', () => {
  it('never names a token, a key or an id of the member, whatever the route does', async () => {
    start();
    h.rpc.script('payment_begin_checkout', rpcRaise('XX000', 'boom', 500));
    await answered('/api/credits/checkout', { body: { package_id: PACK } });
    await answered('/api/billing/cancel', { token: 'garbage', body: {} });
    const text = logged.join('\n');
    expect(text).not.toContain(h.member.token);
    expect(text).not.toContain(TEST_API_KEY);
    expect(text).not.toContain(PACK);
  });
});
