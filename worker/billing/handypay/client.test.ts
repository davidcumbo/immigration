import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createHandyPayClient,
  DEFAULT_HANDYPAY_BASE_URL,
  MAX_RESPONSE_BYTES,
  type HandyPayCall,
  type HandyPayClient,
  type HandyPayClientOptions,
  type HandyPayFetch,
  type RequestBudget,
  type RequestKind,
} from './client';
import { HandyPayError, type HandyPayErrorKind } from './errors';
import type { CreatePaymentSessionInput, CreateSubscriptionSessionInput } from './requests';
import {
  countingBudget,
  createFakeHandyPay,
  DISPUTE_FIXTURE,
  ERROR_FIXTURES,
  FIXTURE_IDS,
  REST_FIXTURES,
  TEST_API_KEY,
  TRUSTED_CHECKOUT_ORIGIN,
  type FakeFault,
  type FakeHandyPay,
} from './testkit';

const BASE_URL = 'https://handypay.test/api/v1';
const SUCCESS_URL = 'https://app.example.com/credits?checkout=success&session_id={CHECKOUT_SESSION_ID}';
const CANCEL_URL = 'https://app.example.com/credits?checkout=cancelled';

const paymentInput = (overrides: Partial<CreatePaymentSessionInput> = {}): CreatePaymentSessionInput => ({
  lineItems: [{ name: 'HIMMIH AI credits - 500 pack', amount: 1999, currency: 'usd', quantity: 1 }],
  successUrl: SUCCESS_URL,
  cancelUrl: CANCEL_URL,
  metadata: { purpose: 'ai_credits', order_id: FIXTURE_IDS.order },
  ...overrides,
});

const subscriptionInput = (overrides: Partial<CreateSubscriptionSessionInput> = {}): CreateSubscriptionSessionInput => ({
  name: 'HIMMIH AI Plus',
  amount: 1500,
  currency: 'usd',
  interval: 'month',
  successUrl: 'https://app.example.com/credits?subscription=success&session_id={CHECKOUT_SESSION_ID}',
  cancelUrl: 'https://app.example.com/credits?subscription=cancelled',
  metadata: { purpose: 'ai_subscription', user_id: FIXTURE_IDS.user, plan_id: FIXTURE_IDS.plan },
  ...overrides,
});

interface Setup {
  readonly fake: FakeHandyPay;
  readonly client: HandyPayClient;
  readonly calls: HandyPayCall[];
}

function setup(options: Partial<HandyPayClientOptions> = {}): Setup {
  const fake = createFakeHandyPay();
  const calls: HandyPayCall[] = [];
  const client = createHandyPayClient({ apiKey: TEST_API_KEY, fetch: fake.fetch, baseUrl: BASE_URL, onCall: (call) => calls.push(call), ...options });
  return { fake, client, calls };
}

/** What a promise was rejected with; fails the test if it resolved. */
async function failure(promise: Promise<unknown>): Promise<HandyPayError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof HandyPayError) return error;
    throw error;
  }
  throw new Error('expected the call to fail');
}

/** A subscription that exists in the fake: a subscription checkout, paid. */
async function activeSubscription(fake: FakeHandyPay, client: HandyPayClient): Promise<string> {
  const created = await client.createSubscriptionSession(subscriptionInput());
  fake.pay(created.id);
  const session = await client.getPaymentSession(created.id);
  if (session.subscriptionId === null) throw new Error('the fake did not mint a subscription');
  return session.subscriptionId;
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('createHandyPayClient: construction', () => {
  it('exposes the eleven calls and nothing else — in particular not the key', () => {
    const { client } = setup();
    expect(Object.keys(client).sort()).toEqual([
      'cancelSubscription',
      'createPaymentSession',
      'createRefund',
      'createSubscriptionPortalSession',
      'createSubscriptionSession',
      'getDispute',
      'getPaymentSession',
      'getSubscription',
      'listSubscriptions',
      'listWebhookEndpoints',
      'resumeSubscription',
    ]);
    expect(Object.isFrozen(client)).toBe(true);
    expect(JSON.stringify(client)).toBe('{}');
    expect(String(Object.values(client).map(String))).not.toContain(TEST_API_KEY);
  });

  it.each([
    ['empty', ''],
    ['too short', 'hp_test_short'],
    ['another vendor', 'sk_test_FAKE-KEY-NOT-A-REAL-CREDENTIAL'],
    ['padded with a space', ` ${TEST_API_KEY}`],
    ['holding a newline', 'hp_test_FAKE-KEY\nNOT-A-REAL-CREDENTIAL'],
    ['not a string', 12345678901234],
    ['missing', undefined],
  ])('refuses a key that is %s, without printing it', (_label, apiKey) => {
    // @ts-expect-error deliberately the wrong type
    const attempt = () => createHandyPayClient({ apiKey, fetch: createFakeHandyPay().fetch });
    expect(attempt).toThrow(TypeError);
    expect(attempt).toThrow(/not a HandyPay API key/);
    const message = (() => {
      try {
        attempt();
      } catch (error) {
        return String(error);
      }
      return '';
    })();
    if (typeof apiKey === 'string' && apiKey.trim().length > 0) expect(message).not.toContain(apiKey.trim());
  });

  it.each([
    ['http', 'http://handypay.test/api/v1'],
    ['no scheme', 'handypay.test/api/v1'],
    ['credentials', 'https://user:pass@handypay.test/api/v1'],
    ['a query', 'https://handypay.test/api/v1?x=1'],
    ['a fragment', 'https://handypay.test/api/v1#x'],
    ['whitespace inside', 'https://handypay.test/api /v1'],
    ['padding', ' https://handypay.test/api/v1'],
    ['a line break', 'https://handypay.test/api/v1\n'],
    ['nothing', ''],
    ['ftp', 'ftp://handypay.test/api/v1'],
  ])('refuses a base URL that is %s', (_label, baseUrl) => {
    expect(() => createHandyPayClient({ apiKey: TEST_API_KEY, fetch: createFakeHandyPay().fetch, baseUrl })).toThrow(/baseUrl must be an absolute https URL/);
  });

  it.each([0, -1, 1.5, 60_001, Number.NaN, Number.POSITIVE_INFINITY])('refuses a timeout of %s', (timeoutMs) => {
    expect(() => createHandyPayClient({ apiKey: TEST_API_KEY, fetch: createFakeHandyPay().fetch, timeoutMs })).toThrow(/timeoutMs/);
  });

  it('talks to the vendor\'s documented base URL unless told otherwise', async () => {
    const fake = createFakeHandyPay();
    const client = createHandyPayClient({ apiKey: TEST_API_KEY, fetch: fake.fetch });
    await client.listWebhookEndpoints();
    expect(DEFAULT_HANDYPAY_BASE_URL).toBe('https://api.handypay.me/api/v1');
    expect(fake.requests[0]?.url).toBe('https://api.handypay.me/api/v1/webhook-endpoints');
  });

  it('joins paths to a base URL with or without a trailing slash, and keeps its path and port', async () => {
    for (const baseUrl of ['https://handypay.test:8443/api/v1', 'https://handypay.test:8443/api/v1/', 'https://handypay.test:8443/api/v1///']) {
      const { client, fake } = setup({ baseUrl });
      await client.listWebhookEndpoints();
      expect(fake.requests[0]?.url).toBe('https://handypay.test:8443/api/v1/webhook-endpoints');
    }
  });

  it('reads a base URL with a hostile run of slashes in one pass', () => {
    // Stripping trailing slashes with /\/+$/ re-scans the whole run from every slash of it: quadratic.
    const started = performance.now();
    expect(() => createHandyPayClient({ apiKey: TEST_API_KEY, fetch: createFakeHandyPay().fetch, baseUrl: `https://handypay.test/${'/'.repeat(60_000)}x` })).not.toThrow();
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it('uses the global fetch when none is injected, called as a plain function', async () => {
    const seen: { url: string; method: string | undefined }[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init: { method?: string }) => {
        seen.push({ url, method: init.method });
        return new Response(JSON.stringify({ success: true, data: [], request_id: '5b536fd2-f701-4df3-b7a3-091f90040208' }), { status: 200 });
      }),
    );
    const client = createHandyPayClient({ apiKey: TEST_API_KEY, baseUrl: BASE_URL });
    expect(await client.listWebhookEndpoints()).toEqual([]);
    expect(seen).toEqual([{ url: `${BASE_URL}/webhook-endpoints`, method: 'GET' }]);
  });
});

describe('what goes on the wire', () => {
  it('sends a JSON POST with exactly Authorization, Accept and Content-Type, under a timeout, following no redirect', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const { client, fake } = setup();
    await client.createPaymentSession(paymentInput());
    const request = fake.requests[0];
    expect(request).toBeDefined();
    expect(request?.method).toBe('POST');
    expect(request?.url).toBe(`${BASE_URL}/payment-sessions`);
    expect(request?.headers).toEqual({ authorization: `Bearer ${TEST_API_KEY}`, accept: 'application/json', 'content-type': 'application/json' });
    expect(request?.redirect).toBe('manual');
    expect(request?.signal).toBeInstanceOf(AbortSignal);
    expect(timeout).toHaveBeenCalledWith(15_000);
  });

  it('sends a GET with Authorization and Accept only, and no body', async () => {
    const { client, fake } = setup();
    await client.listWebhookEndpoints();
    const request = fake.requests[0];
    expect(request?.method).toBe('GET');
    expect(request?.headers).toEqual({ authorization: `Bearer ${TEST_API_KEY}`, accept: 'application/json' });
    expect(request?.bodyText).toBeUndefined();
  });

  it('sends the configured timeout on every call', async () => {
    const timeout = vi.spyOn(AbortSignal, 'timeout');
    const { client } = setup({ timeoutMs: 4321 });
    await client.listWebhookEndpoints();
    await client.createPaymentSession(paymentInput());
    expect(timeout.mock.calls).toEqual([[4321], [4321]]);
  });

  it('sends the contract\'s credit-pack body (5.5) — snake_case, JSON, fees never passed on to the customer', async () => {
    const { client, fake } = setup();
    await client.createPaymentSession(paymentInput());
    expect(fake.requests[0]?.body).toEqual({
      line_items: [{ amount: 1999, currency: 'usd', name: 'HIMMIH AI credits - 500 pack', quantity: 1 }],
      success_url: SUCCESS_URL,
      cancel_url: CANCEL_URL,
      pass_fees_to_customer: false,
      metadata: { purpose: 'ai_credits', order_id: FIXTURE_IDS.order },
    });
  });

  it('lets {CHECKOUT_SESSION_ID} reach the wire unencoded, in both of the places a caller can put it', async () => {
    const { client, fake } = setup();
    await client.createPaymentSession(paymentInput());
    await client.createSubscriptionSession(subscriptionInput({ successUrl: 'https://app.example.com/billing/{CHECKOUT_SESSION_ID}/done' }));
    const [payment, plan] = fake.requests;
    expect(payment?.bodyText).toContain('"success_url":"https://app.example.com/credits?checkout=success&session_id={CHECKOUT_SESSION_ID}"');
    expect(plan?.bodyText).toContain('"success_url":"https://app.example.com/billing/{CHECKOUT_SESSION_ID}/done"');
    for (const request of [payment, plan]) expect(request?.bodyText).not.toMatch(/%7B|%7D/i);
  });

  it('sends the subscription body of the contract (5.5), with amount_cents and the interval vocabulary of this endpoint', async () => {
    const { client, fake } = setup();
    await client.createSubscriptionSession(subscriptionInput());
    expect(fake.requests[0]?.url).toBe(`${BASE_URL}/subscription-sessions`);
    expect(fake.requests[0]?.body).toEqual({
      amount_cents: 1500,
      currency: 'usd',
      interval: 'month',
      interval_count: 1,
      name: 'HIMMIH AI Plus',
      quantity: 1,
      success_url: 'https://app.example.com/credits?subscription=success&session_id={CHECKOUT_SESSION_ID}',
      cancel_url: 'https://app.example.com/credits?subscription=cancelled',
      metadata: { purpose: 'ai_subscription', user_id: FIXTURE_IDS.user, plan_id: FIXTURE_IDS.plan },
    });
  });

  it('sends cancel with the default spelled out, and portal-session with an empty object because the OpenAPI wants a body', async () => {
    const { client, fake } = setup();
    const subscriptionId = await activeSubscription(fake, client);
    const before = fake.requests.length;
    await client.cancelSubscription(subscriptionId);
    await client.cancelSubscription(subscriptionId, { atPeriodEnd: false });
    await client.createSubscriptionPortalSession(subscriptionId);
    expect(fake.requests.slice(before).map((request) => [request.method, new URL(request.url).pathname, request.body])).toEqual([
      ['POST', `/api/v1/subscriptions/${subscriptionId}/cancel`, { at_period_end: true }],
      ['POST', `/api/v1/subscriptions/${subscriptionId}/cancel`, { at_period_end: false }],
      ['POST', `/api/v1/subscriptions/${subscriptionId}/portal-session`, {}],
    ]);
  });

  it('sends resume as a POST with no body and no Content-Type', async () => {
    const { client, fake } = setup();
    const subscriptionId = await activeSubscription(fake, client);
    const before = fake.requests.length;
    await client.resumeSubscription(subscriptionId);
    const request = fake.requests[before];
    expect(request?.method).toBe('POST');
    expect(request?.bodyText).toBeUndefined();
    expect(request?.headers).toEqual({ authorization: `Bearer ${TEST_API_KEY}`, accept: 'application/json' });
  });

  it('sends a refund with exactly one target and the wire\'s own field names', async () => {
    const { client, fake } = setup();
    const created = await client.createPaymentSession(paymentInput());
    fake.pay(created.id);
    await client.createRefund({ sessionId: created.id, amount: 500, reason: 'requested_by_customer' });
    expect(fake.requests.at(-1)?.url).toBe(`${BASE_URL}/refunds`);
    expect(fake.requests.at(-1)?.body).toEqual({ session_id: created.id, amount: 500, reason: 'requested_by_customer' });
  });
});

describe('the happy paths, against the in-memory HandyPay', () => {
  it('credit pack: create, redirect target on the allowlist, pay, then read back the paid session', async () => {
    const { client, fake } = setup();
    const created = await client.createPaymentSession(paymentInput());
    expect(created).toMatchObject({ status: 'open', paymentStatus: 'unpaid', amountTotal: 1999, currency: 'usd', customerId: null, subscriptionId: null, metadata: { purpose: 'ai_credits', order_id: FIXTURE_IDS.order } });
    expect(created.url).toBe(`${TRUSTED_CHECKOUT_ORIGIN}/c/pay/${created.id}`);

    expect(await client.getPaymentSession(created.id)).toEqual(created);
    fake.pay(created.id);
    const paid = await client.getPaymentSession(created.id);
    expect(paid).toMatchObject({ id: created.id, url: null, status: 'complete', paymentStatus: 'paid', amountTotal: 1999, currency: 'usd' });
  });

  it('reports the amount the customer pays, so the caller can compare it with its own price', async () => {
    const { client } = setup();
    const created = await client.createPaymentSession(
      paymentInput({
        lineItems: [
          { name: 'Pack', amount: 1000, currency: 'EUR', quantity: 3 },
          { name: 'Extra', amount: 250, currency: 'eur', quantity: 2 },
        ],
      }),
    );
    expect(created.amountTotal).toBe(3500);
    expect(created.currency).toBe('eur');
  });

  it('expired session: readable, without a url', async () => {
    const { client, fake } = setup();
    const created = await client.createPaymentSession(paymentInput());
    fake.expire(created.id);
    expect(await client.getPaymentSession(created.id)).toMatchObject({ status: 'expired', paymentStatus: 'unpaid', url: null });
  });

  it('AI plan: subscription checkout, pay, read the subscription, cancel at the end of the period, resume, portal, cancel now', async () => {
    const { client, fake } = setup();
    const created = await client.createSubscriptionSession(subscriptionInput());
    expect(created).toMatchObject({ paymentStatus: 'unpaid', amountTotal: 1500, subscriptionId: null });

    fake.pay(created.id);
    const completed = await client.getPaymentSession(created.id);
    expect(completed).toMatchObject({ paymentStatus: 'paid', url: null });
    const subscriptionId = completed.subscriptionId;
    expect(subscriptionId).not.toBeNull();
    if (subscriptionId === null) return;
    expect(completed.customerId).not.toBeNull();

    const active = await client.getSubscription(subscriptionId);
    expect(active).toMatchObject({ id: subscriptionId, status: 'active', cancelAtPeriodEnd: false, amount: 1500, currency: 'usd', interval: 'month', intervalCount: 1, metadata: { purpose: 'ai_subscription', user_id: FIXTURE_IDS.user, plan_id: FIXTURE_IDS.plan } });
    expect(active.currentPeriodEnd).toBeGreaterThan(active.currentPeriodStart ?? 0);

    const scheduled = await client.cancelSubscription(subscriptionId);
    expect(scheduled).toMatchObject({ status: 'active', cancelAtPeriodEnd: true, cancelAt: active.currentPeriodEnd });
    const resumed = await client.resumeSubscription(subscriptionId);
    expect(resumed).toMatchObject({ cancelAtPeriodEnd: false, cancelAt: null });

    const portal = await client.createSubscriptionPortalSession(subscriptionId);
    expect(portal.url).toBe(`${TRUSTED_CHECKOUT_ORIGIN}/manage/${subscriptionId}`);

    const ended = await client.cancelSubscription(subscriptionId, { atPeriodEnd: false });
    expect(ended.status).toBe('canceled');
    expect(await failure(client.resumeSubscription(subscriptionId))).toMatchObject({ kind: 'rejected', status: 400 });
  });

  it('refunds: partial, then the rest, then nothing left to refund', async () => {
    const { client, fake } = setup();
    const created = await client.createPaymentSession(paymentInput());
    fake.pay(created.id);
    const partial = await client.createRefund({ sessionId: created.id, amount: 500 });
    expect(partial).toMatchObject({ amount: 500, currency: 'usd', status: 'succeeded' });
    expect(partial.id).toMatch(/^re_/);
    expect(await client.createRefund({ sessionId: created.id })).toMatchObject({ amount: 1499 });
    expect(await failure(client.createRefund({ sessionId: created.id }))).toMatchObject({ kind: 'rejected', status: 400, code: 'already_refunded' });
  });

  it('refuses a refund that is too large, and one for a payment nobody made', async () => {
    const { client, fake } = setup();
    const created = await client.createPaymentSession(paymentInput());
    expect(await failure(client.createRefund({ sessionId: created.id }))).toMatchObject({ kind: 'not_found', code: 'payment_not_found' });
    fake.pay(created.id);
    expect(await failure(client.createRefund({ sessionId: created.id, amount: 2000 }))).toMatchObject({ kind: 'rejected', code: 'refund_amount_too_large' });
  });

  it('webhook health: lists each endpoint\'s isActive and consecutiveFailures, and sees a deactivation', async () => {
    const { client, fake } = setup();
    expect(await client.listWebhookEndpoints()).toEqual([{ id: 'we_FAKE00000001', url: 'https://app.example.com/api/webhooks/handypay', isActive: true, consecutiveFailures: 0, events: ['checkout.session.completed', 'customer.subscription.updated'] }]);
    fake.setWebhookEndpoints([{ id: 'we_FAKE00000001', url: 'https://app.example.com/api/webhooks/handypay', events: [], isActive: false, consecutiveFailures: 10 }]);
    expect(await client.listWebhookEndpoints()).toEqual([{ id: 'we_FAKE00000001', url: 'https://app.example.com/api/webhooks/handypay', isActive: false, consecutiveFailures: 10, events: [] }]);
  });

  it('answers 404 for an unknown session and subscription', async () => {
    const { client } = setup();
    expect(await failure(client.getPaymentSession('cs_test_unknown00000'))).toMatchObject({ kind: 'not_found', status: 404, code: 'session_not_found', endpoint: 'getPaymentSession' });
    expect(await failure(client.getSubscription('sub_unknown0000000'))).toMatchObject({ kind: 'not_found', status: 404, code: 'subscription_not_found' });
  });

  it('is refused with 401 when the key is not the one the vendor knows', async () => {
    const { fake } = setup();
    const client = createHandyPayClient({ apiKey: 'hp_test_ANOTHER-FAKE-KEY-0000', fetch: fake.fetch, baseUrl: BASE_URL });
    const error = await failure(client.listWebhookEndpoints());
    expect(error).toMatchObject({ kind: 'unauthorized', status: 401, code: 'unauthorized' });
    expect(`${error.message} ${JSON.stringify(error)}`).not.toContain('ANOTHER-FAKE-KEY');
  });
});

// Amendment A8: the daily reconciliation walks every subscription, including the ones the default list hides.
describe('listSubscriptions', () => {
  const seed = (fake: FakeHandyPay, count: number): string[] => {
    const ids = Array.from({ length: count }, (_unused, index) => `sub_LIST${String(index).padStart(8, '0')}`);
    for (const id of ids) fake.addSubscription({ ...REST_FIXTURES.subscriptionActive, id });
    return ids;
  };
  const listUrls = (fake: FakeHandyPay) => fake.requests.filter((request) => request.operation === 'listSubscriptions').map((request) => new URL(request.url).search);

  it('asks for status=all when told to: the default list hides past_due and canceled', async () => {
    const { client, fake } = setup();
    const [active] = seed(fake, 1);
    fake.addSubscription(REST_FIXTURES.subscriptionPastDue);
    expect((await client.listSubscriptions()).items.map((item) => item.id)).toEqual([active]);
    expect((await client.listSubscriptions({ status: 'all' })).items.map((item) => item.id)).toEqual([active, FIXTURE_IDS.pastDueSubscription]);
    expect(listUrls(fake)).toEqual(['', '?status=all']);
  });

  it('serves a page and the cursor of the next, in the order of the last id (starting_after)', async () => {
    const { client, fake } = setup();
    const ids = seed(fake, 5);
    const first = await client.listSubscriptions({ limit: 2 });
    expect(first.items.map((item) => item.id)).toEqual(ids.slice(0, 2));
    expect(first.nextCursor).toBe(`after:${ids[1]}`);
    const second = await client.listSubscriptions({ limit: 2, cursor: first.nextCursor ?? undefined });
    expect(second.items.map((item) => item.id)).toEqual(ids.slice(2, 4));
    const last = await client.listSubscriptions({ limit: 2, cursor: second.nextCursor ?? undefined });
    expect(last.items.map((item) => item.id)).toEqual(ids.slice(4));
    expect(last.nextCursor).toBeNull();
    expect(listUrls(fake)).toEqual(['?limit=2', `?limit=2&starting_after=${ids[1]}`, `?limit=2&starting_after=${ids[3]}`]);
  });

  it('follows the hosted style as well: next_page goes back as page', async () => {
    const fake = createFakeHandyPay({ listPaging: 'token' });
    const client = createHandyPayClient({ apiKey: TEST_API_KEY, fetch: fake.fetch, baseUrl: BASE_URL });
    const ids = seed(fake, 3);
    const first = await client.listSubscriptions({ limit: 2 });
    expect(first.nextCursor).toBe('page:tok_2');
    const second = await client.listSubscriptions({ limit: 2, cursor: first.nextCursor ?? undefined });
    expect(second.items.map((item) => item.id)).toEqual(ids.slice(2));
    expect(second.nextCursor).toBeNull();
    expect(listUrls(fake)).toEqual(['?limit=2', '?limit=2&page=tok_2']);
  });

  it('counts one budget unit per call, as a read', async () => {
    const budget = countingBudget();
    const { client, fake } = setup({ budget });
    seed(fake, 3);
    await client.listSubscriptions({ limit: 2 });
    await client.listSubscriptions({ limit: 2, cursor: 'after:sub_LIST00000001' });
    expect(budget.taken).toEqual(['read', 'read']);
  });

  it('maps a 429 to rate_limited and keeps the Retry-After', async () => {
    const { client, fake } = setup();
    fake.failNext({ type: 'http', status: 429, retryAfter: '30' }, { endpoint: 'listSubscriptions' });
    expect(await failure(client.listSubscriptions({ status: 'all' }))).toMatchObject({ kind: 'rate_limited', status: 429, endpoint: 'listSubscriptions', retryAfterSeconds: 30 });
  });

  it('refuses a page it cannot follow: more to come, nothing to continue from', async () => {
    const { client } = setup({
      fetch: async () => new Response(JSON.stringify({ success: true, data: { data: [], has_more: true }, request_id: '00000000-0000-4000-8000-000000000001' }), { status: 200 }),
    });
    expect(await failure(client.listSubscriptions())).toMatchObject({ kind: 'invalid_response' });
  });
});

// Amendment A9: a chargeback event names the dispute; only this call links it to a payment.
describe('getDispute', () => {
  it('reads the links to the payment intent and the charge', async () => {
    const { client, fake } = setup();
    fake.addDispute(DISPUTE_FIXTURE);
    expect(await client.getDispute(FIXTURE_IDS.dispute)).toEqual({
      id: FIXTURE_IDS.dispute,
      paymentIntentId: FIXTURE_IDS.adPaymentIntent,
      chargeId: FIXTURE_IDS.charge,
      status: 'needs_response',
      amount: 5000,
      currency: 'usd',
    });
    expect(fake.requests.map((request) => [request.method, new URL(request.url).pathname])).toEqual([['GET', `/api/v1/disputes/${FIXTURE_IDS.dispute}`]]);
  });

  it('is not found for a dispute the vendor does not know: a 404, not an empty model', async () => {
    const { client } = setup();
    expect(await failure(client.getDispute(FIXTURE_IDS.dispute))).toMatchObject({ kind: 'not_found', status: 404, endpoint: 'getDispute' });
  });

  it('maps a 429 to rate_limited', async () => {
    const { client, fake } = setup();
    fake.failNext({ type: 'http', status: 429 }, { endpoint: 'getDispute' });
    expect((await failure(client.getDispute(FIXTURE_IDS.dispute))).kind).toBe('rate_limited');
  });

  it('refuses an answer about another dispute than the one asked for', async () => {
    const fake = createFakeHandyPay();
    fake.addDispute({ ...DISPUTE_FIXTURE, id: 'dp_OTHER0000000001' });
    const { client } = setup({ fetch: async (url, init) => fake.fetch(url.replace(FIXTURE_IDS.dispute, 'dp_OTHER0000000001'), init) });
    expect(await failure(client.getDispute(FIXTURE_IDS.dispute))).toMatchObject({ kind: 'invalid_response' });
  });
});

describe('the request is checked before anything else happens', () => {
  const badCalls: [string, (client: HandyPayClient) => Promise<unknown>][] = [
    ['a payment with no line items', (client) => client.createPaymentSession(paymentInput({ lineItems: [] }))],
    ['a payment of zero', (client) => client.createPaymentSession(paymentInput({ lineItems: [{ name: 'x', amount: 0, currency: 'usd', quantity: 1 }] }))],
    ['a payment with an http return URL', (client) => client.createPaymentSession(paymentInput({ successUrl: 'http://app.example.com/x' }))],
    ['a payment with an encoded placeholder', (client) => client.createPaymentSession(paymentInput({ successUrl: 'https://app.example.com/?s=%7BCHECKOUT_SESSION_ID%7D' }))],
    ['a payment with a name holding a line break', (client) => client.createPaymentSession(paymentInput({ lineItems: [{ name: 'a\nb', amount: 100, currency: 'usd', quantity: 1 }] }))],
    ['a payment with 51 metadata entries', (client) => client.createPaymentSession(paymentInput({ metadata: Object.fromEntries(Array.from({ length: 51 }, (_unused, index) => [`k${index}`, 'v'])) }))],
    // @ts-expect-error deliberately outside the interval vocabulary of this endpoint
    ['a subscription with a product-style interval', (client) => client.createSubscriptionSession(subscriptionInput({ interval: 'monthly' }))],
    ['a subscription of 99 999 999 + 1', (client) => client.createSubscriptionSession(subscriptionInput({ amount: 100_000_000 }))],
    ['a lookup of an id of another kind', (client) => client.getPaymentSession(FIXTURE_IDS.subscription)],
    ['a lookup of a path traversal', (client) => client.getPaymentSession('cs_../../v1/refunds')],
    ['a subscription lookup of a session id', (client) => client.getSubscription(FIXTURE_IDS.session)],
    ['a cancel of an id with a newline', (client) => client.cancelSubscription('sub_abcdef12\n')],
    // @ts-expect-error deliberately not a boolean
    ['a cancel that is not boolean', (client) => client.cancelSubscription(FIXTURE_IDS.subscription, { atPeriodEnd: 'no' })],
    ['a resume of nothing', (client) => client.resumeSubscription('')],
    ['a dispute lookup of a charge id', (client) => client.getDispute(FIXTURE_IDS.charge)],
    ['a dispute lookup of a path traversal', (client) => client.getDispute('dp_../../v1/refunds')],
    ['a list of a status that does not exist', (client) => client.listSubscriptions({ status: 'everything' })],
    ['a list of 101', (client) => client.listSubscriptions({ limit: 101 })],
    ['a list of zero', (client) => client.listSubscriptions({ limit: 0 })],
    ['a list of 1.5', (client) => client.listSubscriptions({ limit: 1.5 })],
    ['a list from a cursor nobody handed out', (client) => client.listSubscriptions({ cursor: 'sub_abcdef12' })],
    ['a list from a page token that needs escaping', (client) => client.listSubscriptions({ cursor: 'page:a&status=all' })],
    ['a list from an after cursor that is not a subscription id', (client) => client.listSubscriptions({ cursor: `after:${FIXTURE_IDS.session}` })],
    ['a portal of a session id', (client) => client.createSubscriptionPortalSession(FIXTURE_IDS.session)],
    // @ts-expect-error both targets: the OpenAPI's oneOf forbids it
    ['a refund of both targets', (client) => client.createRefund({ sessionId: FIXTURE_IDS.session, paymentIntentId: FIXTURE_IDS.paymentIntent })],
    // @ts-expect-error no target
    ['a refund of nothing', (client) => client.createRefund({})],
    ['a refund of zero', (client) => client.createRefund({ sessionId: FIXTURE_IDS.session, amount: 0 })],
  ];

  it.each(badCalls)('%s is rejected locally: no budget spent, no request made, no hook called', async (_label, call) => {
    const budget = countingBudget();
    const { client, fake, calls } = setup({ budget });
    const error = await failure(call(client));
    expect(error.kind).toBe('rejected');
    expect(error.status).toBeNull();
    expect(error.code).toMatch(/^invalid_[a-z_]+$/);
    expect(fake.requests).toHaveLength(0);
    expect(budget.taken).toEqual([]);
    expect(calls).toEqual([]);
  });

  it('rejects the promise instead of throwing before there is one', async () => {
    const { client } = setup();
    let promise: Promise<unknown> | undefined;
    expect(() => {
      promise = client.getPaymentSession('not-an-id');
    }).not.toThrow();
    expect(await failure(promise ?? Promise.resolve())).toMatchObject({ kind: 'rejected' });
  });
});

describe('the request budget', () => {
  const callsByKind: [RequestKind, string, (client: HandyPayClient, fake: FakeHandyPay) => Promise<unknown>][] = [
    ['create', 'createPaymentSession', (client) => client.createPaymentSession(paymentInput())],
    ['create', 'createSubscriptionSession', (client) => client.createSubscriptionSession(subscriptionInput())],
    ['read', 'getPaymentSession', (client) => client.getPaymentSession(FIXTURE_IDS.session)],
    ['read', 'getSubscription', (client) => client.getSubscription(FIXTURE_IDS.subscription)],
    ['read', 'listWebhookEndpoints', (client) => client.listWebhookEndpoints()],
    ['read', 'listSubscriptions', (client) => client.listSubscriptions({ status: 'all' })],
    ['read', 'getDispute', (client) => client.getDispute(FIXTURE_IDS.dispute)],
    ['manage', 'cancelSubscription', (client) => client.cancelSubscription(FIXTURE_IDS.subscription)],
    ['manage', 'resumeSubscription', (client) => client.resumeSubscription(FIXTURE_IDS.subscription)],
    ['manage', 'createSubscriptionPortalSession', (client) => client.createSubscriptionPortalSession(FIXTURE_IDS.subscription)],
    ['manage', 'createRefund', (client) => client.createRefund({ sessionId: FIXTURE_IDS.session })],
  ];

  it.each(callsByKind)('asks once, as "%s", before %s', async (kind, endpoint, call) => {
    const budget = countingBudget();
    const { client, fake } = setup({ budget });
    await call(client, fake).catch(() => undefined);
    expect(budget.taken).toEqual([kind]);
    expect(fake.requests.map((request) => request.operation)).toEqual([endpoint]);
  });

  it.each(callsByKind)('does not touch the network when the budget says no to %s', async (_kind, endpoint, call) => {
    const budget = countingBudget(0);
    const { client, fake, calls } = setup({ budget });
    const error = await failure(call(client, fake));
    expect(error).toMatchObject({ kind: 'budget_exhausted', status: null, code: null, endpoint });
    expect(fake.requests).toHaveLength(0);
    expect(calls).toEqual([]);
  });

  it('treats a budget that throws as a refusal: the safe answer when the counter is down', async () => {
    const broken: RequestBudget = {
      take: async () => {
        throw new Error('counter unavailable: SECRET-INTERNALS');
      },
    };
    const { client, fake } = setup({ budget: broken });
    const error = await failure(client.listWebhookEndpoints());
    expect(error.kind).toBe('budget_exhausted');
    expect(`${error.message} ${JSON.stringify(error)}`).not.toContain('SECRET-INTERNALS');
    expect(fake.requests).toHaveLength(0);
  });

  it.each([1, 'yes', {}, undefined, null])('takes only the boolean true for a yes (%j)', async (answer) => {
    // @ts-expect-error deliberately not a boolean
    const budget: RequestBudget = { take: async () => answer };
    const { client, fake } = setup({ budget });
    expect((await failure(client.listWebhookEndpoints())).kind).toBe('budget_exhausted');
    expect(fake.requests).toHaveLength(0);
  });

  it('is spent request by request: two granted, the third refused', async () => {
    const budget = countingBudget(2);
    const { client, fake } = setup({ budget });
    await client.listWebhookEndpoints();
    await client.listWebhookEndpoints();
    expect((await failure(client.listWebhookEndpoints())).kind).toBe('budget_exhausted');
    expect(fake.requests).toHaveLength(2);
    expect(budget.taken).toEqual(['read', 'read', 'read']);
  });

  it('spends one unit per call, retries and failures included: nothing is retried behind its back', async () => {
    const budget = countingBudget();
    const { client, fake } = setup({ budget });
    fake.failNext({ type: 'http', status: 500 });
    await failure(client.listWebhookEndpoints());
    expect(budget.taken).toEqual(['read']);
    expect(fake.requests).toHaveLength(1);
  });

  it('is optional', async () => {
    const { client } = setup();
    await expect(client.listWebhookEndpoints()).resolves.toHaveLength(1);
  });
});

describe('errors', () => {
  const statuses: [number, HandyPayErrorKind][] = [
    [400, 'rejected'],
    [413, 'rejected'],
    [401, 'unauthorized'],
    [403, 'rejected'],
    [404, 'not_found'],
    [409, 'conflict'],
    [429, 'rate_limited'],
    [500, 'unavailable'],
    [502, 'unavailable'],
    [503, 'unavailable'],
    [504, 'unavailable'],
    [422, 'rejected'],
    [418, 'rejected'],
  ];

  it.each(statuses)('HTTP %i is "%s"', async (status, kind) => {
    const { client, fake } = setup();
    fake.failNext({ type: 'http', status });
    const error = await failure(client.getPaymentSession(FIXTURE_IDS.session));
    expect(error).toBeInstanceOf(HandyPayError);
    expect(error.kind).toBe(kind);
    expect(error.status).toBe(status);
    expect(error.endpoint).toBe('getPaymentSession');
    expect(error.requestId).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  });

  it('maps by status when the vendor documents no code: the made-up codes of 403 and 409 are kept as opaque, sanitised words', async () => {
    const { client, fake } = setup();
    fake.failNext({ type: 'http', status: 403 });
    expect(await failure(client.listWebhookEndpoints())).toMatchObject({ kind: 'rejected', status: 403, code: 'unlisted_code_for_403' });
    fake.failNext({ type: 'http', status: 409 });
    expect(await failure(client.listWebhookEndpoints())).toMatchObject({ kind: 'conflict', status: 409, code: 'unlisted_code_for_409' });
  });

  it('does not let an unknown code change the class of a failure', async () => {
    const { client, fake } = setup();
    fake.failNext({ type: 'http', status: 500, code: 'rate_limit_exceeded' });
    expect((await failure(client.listWebhookEndpoints())).kind).toBe('unavailable');
    fake.failNext({ type: 'http', status: 429, code: 'internal_error' });
    expect((await failure(client.listWebhookEndpoints())).kind).toBe('rate_limited');
  });

  describe('429 and Retry-After', () => {
    it.each([
      ['37', 37],
      ['0', 0],
      ['86400', 86_400],
      ['999999', 86_400],
      ['1.5', 2],
      ['not a number', null],
      ['-5', null],
      ['', null],
    ])('seconds %j -> %j', async (retryAfter, expected) => {
      const { client, fake } = setup();
      fake.failNext({ type: 'http', status: 429, retryAfter });
      const error = await failure(client.createPaymentSession(paymentInput()));
      expect(error).toMatchObject({ kind: 'rate_limited', status: 429, code: 'rate_limit_exceeded', retryAfterSeconds: expected });
    });

    it('reads an HTTP date as the seconds until it', async () => {
      const { client, fake } = setup();
      const at = new Date(Date.now() + 90_000);
      fake.failNext({ type: 'http', status: 429, retryAfter: at.toUTCString() });
      const error = await failure(client.createPaymentSession(paymentInput()));
      expect(error.retryAfterSeconds).toBeGreaterThanOrEqual(88);
      expect(error.retryAfterSeconds).toBeLessThanOrEqual(90);
    });

    it('has none when the header is absent', async () => {
      const { client, fake } = setup();
      fake.failNext({ type: 'http', status: 429 });
      expect((await failure(client.listWebhookEndpoints())).retryAfterSeconds).toBeNull();
    });

    it('reports a Retry-After on a 503 as well', async () => {
      const { client, fake } = setup();
      fake.failNext({ type: 'http', status: 503, retryAfter: '12' });
      expect(await failure(client.listWebhookEndpoints())).toMatchObject({ kind: 'unavailable', retryAfterSeconds: 12 });
    });
  });

  it('survives a gateway\'s HTML page and an empty body: the status decides, there is no code and no request id', async () => {
    const { client, fake } = setup();
    fake.failNext({ type: 'http', status: 504, body: 'html' });
    expect(await failure(client.listWebhookEndpoints())).toMatchObject({ kind: 'unavailable', status: 504, code: null, requestId: null });
    fake.failNext({ type: 'http', status: 503, body: 'empty' });
    expect(await failure(client.listWebhookEndpoints())).toMatchObject({ kind: 'unavailable', status: 503, code: null, requestId: null });
  });

  it('a network failure is "unavailable", with no status', async () => {
    const { client, fake, calls } = setup();
    fake.failNext({ type: 'network_error' });
    const error = await failure(client.listWebhookEndpoints());
    expect(error).toMatchObject({ kind: 'unavailable', status: null, code: null, requestId: null, retryAfterSeconds: null });
    expect(calls).toEqual([{ endpoint: 'listWebhookEndpoints', method: 'GET', status: null, ms: expect.any(Number) }]);
  });

  it('a call that outlives its timeout is "timeout", and the signal the fake saw is the one that fired', async () => {
    const { client, fake } = setup({ timeoutMs: 20 });
    fake.failNext({ type: 'slow' });
    const error = await failure(client.getPaymentSession(FIXTURE_IDS.session));
    expect(error).toMatchObject({ kind: 'timeout', status: null });
    expect(fake.requests[0]?.signal.aborted).toBe(true);
  });

  it('a timeout is reported to the hook with no status', async () => {
    const { client, fake, calls } = setup({ timeoutMs: 20 });
    fake.failNext({ type: 'slow' });
    await failure(client.listWebhookEndpoints());
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({ endpoint: 'listWebhookEndpoints', method: 'GET', status: null });
    expect(calls[0]?.ms).toBeGreaterThanOrEqual(10);
  });

  it('a redirect is never followed and is not usable: "invalid_response"', async () => {
    const { client, fake } = setup();
    fake.failNext({ type: 'redirect' });
    const error = await failure(client.createPaymentSession(paymentInput()));
    expect(error).toMatchObject({ kind: 'invalid_response', status: 302 });
    expect(fake.requests).toHaveLength(1);
  });

  it('a 200 whose body is not JSON is "invalid_response"', async () => {
    const { client, fake } = setup();
    fake.failNext({ type: 'malformed_json' });
    expect(await failure(client.createPaymentSession(paymentInput()))).toMatchObject({ kind: 'invalid_response', status: 200, code: null });
  });

  it('a 200 with the wrong envelope is "invalid_response"', async () => {
    const { client, fake } = setup();
    fake.failNext({ type: 'wrong_envelope' });
    expect(await failure(client.getSubscription(FIXTURE_IDS.subscription))).toMatchObject({ kind: 'invalid_response', status: 200 });
  });

  it('a 200 that carries a failure envelope is "invalid_response", keeping its code and request id', async () => {
    const custom: HandyPayFetch = async () => new Response(JSON.stringify(ERROR_FIXTURES.validation), { status: 200 });
    const { client } = setup({ fetch: custom });
    expect(await failure(client.listWebhookEndpoints())).toMatchObject({ kind: 'invalid_response', status: 200, code: 'validation_error', requestId: ERROR_FIXTURES.validation.request_id });
  });

  it('an HTTP error whose body claims success is still an error by its status', async () => {
    const custom: HandyPayFetch = async () => new Response(JSON.stringify({ success: true, data: [], request_id: ERROR_FIXTURES.validation.request_id }), { status: 500 });
    const { client } = setup({ fetch: custom });
    expect(await failure(client.listWebhookEndpoints())).toMatchObject({ kind: 'unavailable', status: 500 });
  });

  it('a success whose data does not fit the model is "invalid_response", keeping the request id', async () => {
    const custom: HandyPayFetch = async () =>
      new Response(JSON.stringify({ success: true, data: { ...REST_FIXTURES.sessionPaid, payment_status: 42 }, request_id: '5b536fd2-f701-4df3-b7a3-091f90040208' }), { status: 200 });
    const { client } = setup({ fetch: custom });
    expect(await failure(client.getPaymentSession(FIXTURE_IDS.session))).toMatchObject({ kind: 'invalid_response', status: 200, requestId: '5b536fd2-f701-4df3-b7a3-091f90040208' });
  });

  describe('an answer must be about the object that was asked for', () => {
    const REQUEST_ID = '5b536fd2-f701-4df3-b7a3-091f90040208';
    const answering = (data: unknown): HandyPayFetch => async () => new Response(JSON.stringify({ success: true, data, request_id: REQUEST_ID }), { status: 200 });

    it('refuses another session than the one read: its status, amount and metadata are not the asked-for order\'s', async () => {
      const { client } = setup({ fetch: answering(REST_FIXTURES.sessionPaid) });
      expect(await client.getPaymentSession(FIXTURE_IDS.session)).toMatchObject({ id: FIXTURE_IDS.session, paymentStatus: 'paid' });
      expect(await failure(client.getPaymentSession(FIXTURE_IDS.adSession))).toMatchObject({ kind: 'invalid_response', status: 200, requestId: REQUEST_ID });
    });

    it.each([
      ['reads', (client: HandyPayClient, id: string) => client.getSubscription(id)],
      ['cancels', (client: HandyPayClient, id: string) => client.cancelSubscription(id)],
      ['resumes', (client: HandyPayClient, id: string) => client.resumeSubscription(id)],
    ])('refuses another subscription than the one the call %s', async (_label, call) => {
      const { client } = setup({ fetch: answering(REST_FIXTURES.subscriptionActive) });
      expect(await call(client, FIXTURE_IDS.subscription)).toMatchObject({ id: FIXTURE_IDS.subscription });
      expect(await failure(call(client, FIXTURE_IDS.pastDueSubscription))).toMatchObject({ kind: 'invalid_response', status: 200, requestId: REQUEST_ID });
    });
  });

  describe('a created session must be redirectable to somewhere known', () => {
    it('fails closed when the url is on a host outside the allowlist, names that host, and keeps no path', async () => {
      const { client, fake } = setup();
      fake.failNext({ type: 'untrusted_url' }, { endpoint: 'createPaymentSession' });
      const error = await failure(client.createPaymentSession(paymentInput()));
      expect(error).toMatchObject({ kind: 'invalid_response', status: 200, code: 'untrusted_checkout_host', host: 'checkout.evil.example' });
      expect(`${error.message} ${JSON.stringify(error)}`).not.toContain('/c/pay');
    });

    it('does the same for a subscription checkout', async () => {
      const { client, fake } = setup();
      fake.failNext({ type: 'untrusted_url' }, { endpoint: 'createSubscriptionSession' });
      expect(await failure(client.createSubscriptionSession(subscriptionInput()))).toMatchObject({ kind: 'invalid_response', code: 'untrusted_checkout_host', host: 'checkout.evil.example' });
    });

    it('does not hand out a session url on an untrusted host when reading one back', async () => {
      const { client, fake } = setup();
      const created = await client.createPaymentSession(paymentInput());
      fake.failNext({ type: 'untrusted_url' }, { endpoint: 'getPaymentSession' });
      const read = await client.getPaymentSession(created.id);
      expect(read.url).toBeNull();
      expect(read.paymentStatus).toBe('unpaid');
    });
  });

  describe('the answer is read within limits', () => {
    it('refuses a body declared bigger than 1 MiB without reading it', async () => {
      const { client, fake } = setup();
      fake.failNext({ type: 'oversized', how: 'content_length' });
      expect(await failure(client.listWebhookEndpoints())).toMatchObject({ kind: 'invalid_response', status: 200 });
      // Without the header check the streaming cap would also refuse it, but only after pulling 16 pieces out of the body.
      expect(fake.oversizedChunksPulled()).toBeLessThanOrEqual(1);
    });

    it('stops reading a streamed body that grows past 1 MiB, long before the end of it', async () => {
      const { client, fake } = setup();
      fake.failNext({ type: 'oversized', how: 'streamed' });
      expect(await failure(client.listWebhookEndpoints())).toMatchObject({ kind: 'invalid_response', status: 200 });
      const pieces = Math.ceil(MAX_RESPONSE_BYTES / (64 * 1024));
      expect(fake.oversizedChunksPulled()).toBeGreaterThanOrEqual(pieces);
      expect(fake.oversizedChunksPulled()).toBeLessThan(pieces + 6);
    });

    it('reads a large answer that fits, delivered in many pieces, with multi-byte text split across them', async () => {
      const buyer = 'Zoë Ávila – São Paulo 日本語 \u{1F4B3}';
      const payload = JSON.stringify({
        success: true,
        data: { ...REST_FIXTURES.sessionPaid, metadata: { buyer, order_id: FIXTURE_IDS.order }, padding: 'x'.repeat(900 * 1024) },
        request_id: '5b536fd2-f701-4df3-b7a3-091f90040208',
      });
      const bytes = new TextEncoder().encode(payload);
      expect(bytes.byteLength).toBeLessThan(MAX_RESPONSE_BYTES);
      const pieced: HandyPayFetch = async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              for (let offset = 0; offset < bytes.byteLength; offset += 7_001) controller.enqueue(bytes.subarray(offset, offset + 7_001));
              controller.close();
            },
          }),
          { status: 200 },
        );
      const { client } = setup({ fetch: pieced });
      expect((await client.getPaymentSession(FIXTURE_IDS.session)).metadata).toEqual({ buyer, order_id: FIXTURE_IDS.order });
    });

    it('splits a multi-byte character across pieces without damaging it', async () => {
      const payload = JSON.stringify({ success: true, data: { ...REST_FIXTURES.sessionPaid, metadata: { note: '日本語\u{1F4B3}' } }, request_id: '5b536fd2-f701-4df3-b7a3-091f90040208' });
      const bytes = new TextEncoder().encode(payload);
      const oneByteAtATime: HandyPayFetch = async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              for (let offset = 0; offset < bytes.byteLength; offset += 1) controller.enqueue(bytes.subarray(offset, offset + 1));
              controller.close();
            },
          }),
          { status: 200 },
        );
      const { client } = setup({ fetch: oneByteAtATime });
      expect((await client.getPaymentSession(FIXTURE_IDS.session)).metadata).toEqual({ note: '日本語\u{1F4B3}' });
    });

    it('refuses an answer that is not UTF-8', async () => {
      const bytes: HandyPayFetch = async () => new Response(Uint8Array.from([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d]), { status: 200 });
      const { client } = setup({ fetch: bytes });
      expect(await failure(client.listWebhookEndpoints())).toMatchObject({ kind: 'invalid_response', status: 200 });
    });

    it('refuses an answer that is not UTF-8 even where the JSON around the bad byte is perfect', async () => {
      // Read leniently, 0xFF becomes U+FFFD inside the string and this would be a valid, empty list of endpoints.
      const text = JSON.stringify({ success: true, data: [], request_id: '5b536fd2-f701-4df3-b7a3-091f90040208', note: 'x' });
      const valid = new TextEncoder().encode(text);
      const at = valid.lastIndexOf(0x78);
      const corrupted = Uint8Array.from([...valid.subarray(0, at), 0xff, ...valid.subarray(at + 1)]);
      expect(await setup({ fetch: async () => new Response(valid, { status: 200 }) }).client.listWebhookEndpoints()).toEqual([]);
      const { client } = setup({ fetch: async () => new Response(corrupted, { status: 200 }) });
      expect(await failure(client.listWebhookEndpoints())).toMatchObject({ kind: 'invalid_response', status: 200 });
    });

    it('reads an empty answer as unusable', async () => {
      const empty: HandyPayFetch = async () => new Response(null, { status: 200 });
      const { client } = setup({ fetch: empty });
      expect((await failure(client.listWebhookEndpoints())).kind).toBe('invalid_response');
    });

    it('a stream that breaks half-way is "unavailable", not "invalid_response"', async () => {
      const broken: HandyPayFetch = async () =>
        new Response(
          new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(new TextEncoder().encode('{"success":'));
              controller.error(new TypeError('terminated'));
            },
          }),
          { status: 200 },
        );
      const { client } = setup({ fetch: broken });
      expect(await failure(client.listWebhookEndpoints())).toMatchObject({ kind: 'unavailable', status: 200 });
    });
  });

  describe('nothing secret ever ends up on an error', () => {
    it.each([400, 401, 403, 404, 409, 429, 500, 502])('HTTP %i, whatever the vendor echoes back', async (status) => {
      const canary = 'CANARY-BODY-TEXT-7f3a9';
      const echoing: HandyPayFetch = async (_url, init) =>
        new Response(
          JSON.stringify({
            success: false,
            error: { code: 'Echo Code!', message: `${canary} ${init.headers.Authorization} ${TEST_API_KEY}` },
            request_id: '5b536fd2-f701-4df3-b7a3-091f90040208',
            debug: { authorization: init.headers.Authorization },
          }),
          { status, headers: { 'Retry-After': '5' } },
        );
      const { client } = setup({ fetch: echoing });
      const error = await failure(client.createPaymentSession(paymentInput()));
      const everything = [error.message, String(error.stack), JSON.stringify(error), String(error), error.code, error.requestId].join(' ');
      expect(everything).not.toContain(canary);
      expect(everything).not.toContain(TEST_API_KEY);
      expect(everything).not.toMatch(/Bearer|Authorization/i);
      expect(error.code).toBe('echo_code_');
    });

    it('the hook and the error carry no URL either: ids stay out of the endpoint label', async () => {
      const { client, calls } = setup();
      const error = await failure(client.getPaymentSession('cs_test_unknown00000'));
      expect(error.endpoint).toBe('getPaymentSession');
      expect(error.message).not.toContain('cs_test_unknown00000');
      expect(JSON.stringify(calls)).not.toContain('cs_test_unknown00000');
    });
  });

  it('does not retry anything: one failed call is one request', async () => {
    const { client, fake } = setup();
    const faults: FakeFault[] = [{ type: 'http', status: 500 }, { type: 'http', status: 429 }, { type: 'network_error' }, { type: 'malformed_json' }];
    for (const fault of faults) fake.failNext(fault);
    for (let index = 0; index < faults.length; index += 1) await failure(client.createPaymentSession(paymentInput()));
    expect(fake.requests).toHaveLength(faults.length);
  });
});

describe('the onCall hook', () => {
  it('reports each finished call: the endpoint\'s name, the method, the status and the time', async () => {
    const { client, fake, calls } = setup();
    const created = await client.createPaymentSession(paymentInput());
    await client.getPaymentSession(created.id);
    fake.failNext({ type: 'http', status: 429 });
    await failure(client.listWebhookEndpoints());
    expect(calls).toEqual([
      { endpoint: 'createPaymentSession', method: 'POST', status: 200, ms: expect.any(Number) },
      { endpoint: 'getPaymentSession', method: 'GET', status: 200, ms: expect.any(Number) },
      { endpoint: 'listWebhookEndpoints', method: 'GET', status: 429, ms: expect.any(Number) },
    ]);
    for (const call of calls) expect(call.ms).toBeGreaterThanOrEqual(0);
  });

  it('carries no secret: not the key, not a header, not a URL, not an id, not a body', async () => {
    const { client, calls } = setup();
    const created = await client.createPaymentSession(paymentInput({ customerEmail: 'ana@example.com' }));
    await client.getPaymentSession(created.id);
    const text = JSON.stringify(calls);
    for (const call of calls) expect(Object.keys(call).sort()).toEqual(['endpoint', 'method', 'ms', 'status']);
    for (const forbidden of [TEST_API_KEY, 'Bearer', 'Authorization', 'handypay.test', created.id, 'ana@example.com', FIXTURE_IDS.order]) expect(text).not.toContain(forbidden);
  });

  it('is told the status of an answer that turned out unusable', async () => {
    const { client, fake, calls } = setup();
    fake.failNext({ type: 'malformed_json' });
    await failure(client.listWebhookEndpoints());
    expect(calls[0]?.status).toBe(200);
  });

  it('cannot break a payment: a hook that throws changes nothing', async () => {
    const { client } = setup({
      onCall: () => {
        throw new Error('metrics sink down');
      },
    });
    await expect(client.createPaymentSession(paymentInput())).resolves.toMatchObject({ paymentStatus: 'unpaid' });
  });

  it('cannot hide an error either', async () => {
    const { client, fake } = setup({
      onCall: () => {
        throw new Error('metrics sink down');
      },
    });
    fake.failNext({ type: 'http', status: 500 });
    expect((await failure(client.listWebhookEndpoints())).kind).toBe('unavailable');
  });

  it('is optional', async () => {
    const fake = createFakeHandyPay();
    const client = createHandyPayClient({ apiKey: TEST_API_KEY, fetch: fake.fetch, baseUrl: BASE_URL });
    await expect(client.listWebhookEndpoints()).resolves.toHaveLength(1);
  });
});
