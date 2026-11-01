import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { resolveHandyPayConfig } from './config';
import { HANDYPAY_EVENT_TYPES, parseHandyPayEvent, subjectOf } from './events';
import { parseCheckoutSession, parseSubscription } from './responses';
import { verifyHandyPaySignature } from './signature';
import { isRecord } from './untrusted';
import {
  countingBudget,
  createFakeHandyPay,
  ERROR_FIXTURES,
  eventFixture,
  FIXTURE_IDS,
  passthroughCompletedEvent,
  REST_FIXTURES,
  signedDelivery,
  signedEvent,
  TEST_API_KEY,
  TEST_LIVE_API_KEY,
  TEST_WEBHOOK_SECRET,
  TEST_WEBHOOK_SECRET_PREVIOUS,
  type EventShape,
} from './testkit';

const SHAPES: readonly EventShape[] = ['object', 'flat'];

/** A request to the fake, as the client would make it. */
function request(fake: ReturnType<typeof createFakeHandyPay>, method: 'GET' | 'POST', path: string, body?: unknown, apiKey = TEST_API_KEY) {
  return fake.fetch(`https://handypay.test/api/v1${path}`, {
    method,
    headers: { Authorization: `Bearer ${apiKey}`, Accept: 'application/json', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(5000),
    redirect: 'manual',
  });
}

const validPayment = {
  line_items: [{ amount: 1999, currency: 'usd', name: 'Pack', quantity: 1 }],
  success_url: 'https://app.example.com/ok',
  cancel_url: 'https://app.example.com/no',
};

describe('the secrets are obviously fake and cannot be mistaken for real ones', () => {
  it('all say so, and none looks like a live credential', () => {
    for (const secret of [TEST_API_KEY, TEST_LIVE_API_KEY, TEST_WEBHOOK_SECRET, TEST_WEBHOOK_SECRET_PREVIOUS]) expect(secret).toMatch(/FAKE|NOT-A-REAL/);
    expect(resolveHandyPayConfig({ HIMMIH_PAY: TEST_API_KEY, HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET })?.mode).toBe('test');
    expect(resolveHandyPayConfig({ HIMMIH_PAY: TEST_LIVE_API_KEY, HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET })?.mode).toBe('live');
  });
});

describe('signedDelivery', () => {
  it('signs the exact bytes: a string, an object and raw bytes agree with node:crypto', async () => {
    const object = { id: 'evt_abcdef12', type: 'charge.refunded' };
    const text = JSON.stringify(object);
    const bytes = new TextEncoder().encode(text);
    const expected = `sha256=${createHmac('sha256', TEST_WEBHOOK_SECRET).update(bytes).digest('hex')}`;
    for (const body of [object, text, bytes]) {
      const delivery = await signedDelivery(body);
      expect(delivery.header).toBe(expected);
      expect(Array.from(delivery.body)).toEqual(Array.from(bytes));
    }
  });

  it('signs raw bytes that are not valid UTF-8 without touching them', async () => {
    const bytes = Uint8Array.from([0x7b, 0xff, 0xfe, 0x7d]);
    const delivery = await signedDelivery(bytes);
    expect(delivery.body).toBe(bytes);
    expect(delivery.header).toBe(`sha256=${createHmac('sha256', TEST_WEBHOOK_SECRET).update(bytes).digest('hex')}`);
  });

  it('signs with the secret it is given', async () => {
    const delivery = await signedDelivery('{}', TEST_WEBHOOK_SECRET_PREVIOUS);
    expect(await verifyHandyPaySignature(delivery.body, delivery.header, [TEST_WEBHOOK_SECRET])).toBe(false);
    expect(await verifyHandyPaySignature(delivery.body, delivery.header, [TEST_WEBHOOK_SECRET_PREVIOUS])).toBe(true);
  });
});

describe('the webhook primitives compose: verify, parse, name the subject', () => {
  describe.each(HANDYPAY_EVENT_TYPES)('%s', (type) => {
    it.each(SHAPES)('in the %s shape', async (shape) => {
      const delivery = await signedEvent(type, shape);
      expect(await verifyHandyPaySignature(delivery.body, delivery.header, [TEST_WEBHOOK_SECRET])).toBe(true);
      const parsed = parseHandyPayEvent(delivery.body);
      expect(parsed.ok).toBe(true);
      if (!parsed.ok) return;
      expect(parsed.type).toBe(type);
      const subject = subjectOf(parsed);
      const named = [subject.sessionId, subject.subscriptionId, subject.paymentIntentId, subject.disputeId, subject.chargeId].filter((id) => id !== null);
      expect(named.length).toBeGreaterThan(0);
    });
  });

  it('accepts a delivery signed with the previous secret during a rotation, configured as the Worker would', async () => {
    const config = resolveHandyPayConfig({
      HIMMIH_PAY: TEST_LIVE_API_KEY,
      HIMMIH_PAY_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET,
      HIMMIH_PAY_WEBHOOK_SECRET_PREVIOUS: TEST_WEBHOOK_SECRET_PREVIOUS,
    });
    const delivery = await signedEvent('checkout.session.completed', 'object', TEST_WEBHOOK_SECRET_PREVIOUS);
    expect(await verifyHandyPaySignature(delivery.body, delivery.header, config?.webhookSecrets ?? [])).toBe(true);
  });

  it('refuses a delivery whose body was altered after signing', async () => {
    const delivery = await signedEvent('checkout.session.completed');
    const altered = delivery.body.slice();
    altered[altered.length - 3] ^= 0x01;
    expect(await verifyHandyPaySignature(altered, delivery.header, [TEST_WEBHOOK_SECRET])).toBe(false);
  });

  it('a replayed delivery verifies again: the signature alone is no replay defence', async () => {
    const delivery = await signedEvent('checkout.session.completed');
    expect(await verifyHandyPaySignature(delivery.body, delivery.header, [TEST_WEBHOOK_SECRET])).toBe(true);
    expect(await verifyHandyPaySignature(delivery.body, delivery.header, [TEST_WEBHOOK_SECRET])).toBe(true);
  });
});

describe('the fixtures', () => {
  it('hand out fresh copies of an event every time', () => {
    const first = eventFixture('checkout.session.completed');
    const resource = first.data.object;
    if (!isRecord(resource)) throw new Error('the fixture has no data.object');
    resource.id = 'cs_mutated12345';
    expect(eventFixture('checkout.session.completed').data).toMatchObject({ object: { id: FIXTURE_IDS.session } });
  });

  it('put the resource under data.object in one shape and in data itself in the other', () => {
    const wrapped = eventFixture('customer.subscription.created', 'object');
    const flat = eventFixture('customer.subscription.created', 'flat');
    expect(wrapped.data).toEqual({ object: flat.data });
    expect(flat.data.id).toBe(FIXTURE_IDS.subscription);
    expect(wrapped.data.id).toBeUndefined();
  });

  it('carry the same envelope in both shapes', () => {
    const envelopeOf = (event: { id: string; type: string; created: number }) => ({ id: event.id, type: event.type, created: event.created });
    for (const type of HANDYPAY_EVENT_TYPES) {
      expect(envelopeOf(eventFixture(type, 'object'))).toEqual(envelopeOf(eventFixture(type, 'flat')));
    }
  });

  it('give every event its own id', () => {
    const ids = HANDYPAY_EVENT_TYPES.map((type) => eventFixture(type).id);
    expect(new Set(ids).size).toBe(HANDYPAY_EVENT_TYPES.length);
  });

  it('include a Stripe passthrough variant with the extra keys', () => {
    const event = passthroughCompletedEvent();
    expect(event.data.object).toMatchObject({ object: 'checkout.session', mode: 'payment', client_reference_id: FIXTURE_IDS.user });
  });

  it('are usable by the client\'s own mappers: every REST session and subscription fixture parses', () => {
    for (const [name, fixture] of Object.entries(REST_FIXTURES)) {
      const parsed = name.startsWith('subscription') && !name.startsWith('subscriptionSession') ? parseSubscription(fixture) : parseCheckoutSession(fixture);
      expect(parsed, name).not.toBeNull();
    }
  });

  it('give every error envelope a UUID request id', () => {
    for (const fixture of Object.values(ERROR_FIXTURES)) expect(fixture.request_id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  });
});

describe('the fake HandyPay', () => {
  it('answers 401 to a request with the wrong key and to one with none', async () => {
    const fake = createFakeHandyPay();
    expect((await request(fake, 'GET', '/webhook-endpoints', undefined, 'hp_test_SOMEONE-ELSES-FAKE-KEY')).status).toBe(401);
    const bare = await fake.fetch('https://handypay.test/api/v1/webhook-endpoints', { method: 'GET', headers: {}, signal: AbortSignal.timeout(5000), redirect: 'manual' });
    expect(bare.status).toBe(401);
  });

  it('answers 404 endpoint_not_found for a route it does not have', async () => {
    const fake = createFakeHandyPay();
    const response = await request(fake, 'GET', '/products');
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ success: false, error: { code: 'endpoint_not_found' } });
  });

  it('wraps every answer in the envelope with a UUID request id', async () => {
    const fake = createFakeHandyPay();
    const ok = await (await request(fake, 'GET', '/webhook-endpoints')).json();
    const bad = await (await request(fake, 'GET', '/payment-sessions/cs_unknown1234')).json();
    expect(ok).toMatchObject({ success: true, request_id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
    expect(bad).toMatchObject({ success: false, error: { code: 'session_not_found' }, request_id: expect.stringMatching(/^[0-9a-f-]{36}$/) });
  });

  it('validates request bodies as the OpenAPI does, so a client that sends the wrong wire names fails here', async () => {
    const fake = createFakeHandyPay();
    for (const body of [
      {},
      { ...validPayment, line_items: [] },
      { ...validPayment, line_items: [{ amount: 0, currency: 'usd', name: 'x', quantity: 1 }] },
      { ...validPayment, line_items: [{ amount: 100, currency: 'usd', name: 'x', quantity: 0 }] },
      { ...validPayment, line_items: [{ amount: 100, currency: 'us', name: 'x', quantity: 1 }] },
      { ...validPayment, line_items: [{ amount: 100, currency: 'usd', quantity: 1 }] },
      { ...validPayment, success_url: 'http://app.example.com/ok' },
      { ...validPayment, cancel_url: undefined },
      { ...validPayment, pass_fees_to_customer: 'no' },
      { ...validPayment, metadata: { a: 1 } },
      { lineItems: validPayment.line_items, successUrl: validPayment.success_url, cancelUrl: validPayment.cancel_url },
    ]) {
      const response = await request(fake, 'POST', '/payment-sessions', body);
      expect(response.status, JSON.stringify(body)).toBe(400);
    }
    expect((await request(fake, 'POST', '/payment-sessions', validPayment)).status).toBe(200);
  });

  it('validates a subscription body: the inline form needs amount_cents, currency and an interval of this endpoint', async () => {
    const fake = createFakeHandyPay();
    const valid = { amount_cents: 1500, currency: 'usd', interval: 'month', success_url: 'https://app.example.com/ok', cancel_url: 'https://app.example.com/no' };
    for (const body of [{ ...valid, interval: 'monthly' }, { ...valid, amount_cents: undefined }, { ...valid, amount: 1500, amount_cents: undefined }, { ...valid, interval_count: 53 }, { ...valid, quantity: 0 }, { ...valid, price_id: 'price_abcdef12' }]) {
      expect((await request(fake, 'POST', '/subscription-sessions', body)).status, JSON.stringify(body)).toBe(400);
    }
    expect((await request(fake, 'POST', '/subscription-sessions', valid)).status).toBe(200);
  });

  it('moves a session from unpaid to paid only when the test says so, and then mints the subscription', async () => {
    const fake = createFakeHandyPay();
    const created = await (await request(fake, 'POST', '/subscription-sessions', { amount_cents: 1500, currency: 'USD', interval: 'week', interval_count: 2, success_url: 'https://app.example.com/ok', cancel_url: 'https://app.example.com/no', metadata: { k: 'v' } })).json();
    const id: string = created.data.id;
    expect(fake.session(id)).toMatchObject({ payment_status: 'unpaid', status: 'open', subscription: null, currency: 'usd' });
    fake.pay(id);
    const paid = fake.session(id);
    expect(paid).toMatchObject({ payment_status: 'paid', status: 'complete', url: null });
    expect(paid?.subscription).toMatch(/^sub_/);
    const minted = paid?.subscription ? fake.subscription(paid.subscription) : undefined;
    expect(minted).toMatchObject({ status: 'active', interval: 'week', interval_count: 2, amount: 1500, metadata: { k: 'v' } });
    expect(minted && minted.current_period_end - minted.current_period_start).toBe(2 * 604_800);
  });

  it('refuses to pay or expire a session it does not know', () => {
    const fake = createFakeHandyPay();
    expect(() => fake.pay('cs_nope12345678')).toThrow(/no session/);
    expect(() => fake.expire('cs_nope12345678')).toThrow(/no session/);
    expect(() => fake.updateSubscription('sub_nope12345678', {})).toThrow();
  });

  it('applies a fault to the next request only, or to the next N, or only to one endpoint', async () => {
    const fake = createFakeHandyPay();
    fake.failNext({ type: 'http', status: 500 });
    expect((await request(fake, 'GET', '/webhook-endpoints')).status).toBe(500);
    expect((await request(fake, 'GET', '/webhook-endpoints')).status).toBe(200);

    fake.failNext({ type: 'http', status: 503 }, { times: 2 });
    expect([(await request(fake, 'GET', '/webhook-endpoints')).status, (await request(fake, 'GET', '/webhook-endpoints')).status, (await request(fake, 'GET', '/webhook-endpoints')).status]).toEqual([503, 503, 200]);

    fake.failNext({ type: 'http', status: 429, retryAfter: '9' }, { endpoint: 'createPaymentSession' });
    expect((await request(fake, 'GET', '/webhook-endpoints')).status).toBe(200);
    const limited = await request(fake, 'POST', '/payment-sessions', validPayment);
    expect([limited.status, limited.headers.get('Retry-After')]).toEqual([429, '9']);
  });

  it('records every request it saw, headers lower-cased and the body parsed', async () => {
    const fake = createFakeHandyPay();
    await request(fake, 'POST', '/payment-sessions', validPayment);
    expect(fake.requests).toHaveLength(1);
    expect(fake.requests[0]).toMatchObject({ operation: 'createPaymentSession', method: 'POST', body: validPayment });
    expect(fake.requests[0]?.headers.authorization).toBe(`Bearer ${TEST_API_KEY}`);
  });

  it('never lists a webhook endpoint\'s secret', async () => {
    const fake = createFakeHandyPay();
    const listed = JSON.stringify(await (await request(fake, 'GET', '/webhook-endpoints')).json());
    expect(listed).not.toMatch(/secret/i);
  });
});

describe('countingBudget', () => {
  it('grants the first N and refuses the rest, remembering the kind of every ask', async () => {
    const budget = countingBudget(2);
    expect([await budget.take('create'), await budget.take('read'), await budget.take('manage')]).toEqual([true, true, false]);
    expect(budget.taken).toEqual(['create', 'read', 'manage']);
  });

  it('grants everything by default', async () => {
    const budget = countingBudget();
    for (let index = 0; index < 50; index += 1) expect(await budget.take('read')).toBe(true);
  });
});
