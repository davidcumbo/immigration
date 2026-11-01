import { describe, expect, it } from 'vitest';
import {
  parseCheckoutSession,
  parseCreatedCheckoutSession,
  parseDispute,
  parseEnvelope,
  parsePortalSession,
  parseRefund,
  parseSubscription,
  parseSubscriptionPage,
  parseWebhookEndpoints,
  UntrustedCheckoutHost,
} from './responses';
import { DISPUTE_FIXTURE, ERROR_FIXTURES, FIXTURE_IDS, REST_FIXTURES, TRUSTED_CHECKOUT_ORIGIN, UNTRUSTED_CHECKOUT_ORIGIN, type WireCheckoutSession, type WireSubscription } from './testkit';

const REQUEST_ID = '5b536fd2-f701-4df3-b7a3-091f90040208';

/** A copy of a wire object with some fields replaced (undefined removes one). */
function withFields<T extends object>(base: T, changes: Record<string, unknown>): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) delete copy[key];
    else copy[key] = value;
  }
  return copy;
}

describe('parseEnvelope', () => {
  const success = (overrides: Record<string, unknown> = {}) => JSON.stringify({ success: true, data: { ok: 1 }, request_id: REQUEST_ID, ...overrides });

  it('reads a success: the data and the request id', () => {
    expect(parseEnvelope(success())).toEqual({ success: true, data: { ok: 1 }, requestId: REQUEST_ID });
  });

  it('keeps whatever data is — mapping it is the endpoint\'s job — including null and arrays', () => {
    expect(parseEnvelope(success({ data: null }))).toEqual({ success: true, data: null, requestId: REQUEST_ID });
    expect(parseEnvelope(success({ data: [1, 2] }))).toEqual({ success: true, data: [1, 2], requestId: REQUEST_ID });
  });

  it('reads a failure: the sanitised code and request id, never the message', () => {
    const parsed = parseEnvelope(JSON.stringify(ERROR_FIXTURES.rateLimited));
    expect(parsed).toEqual({ success: false, code: 'rate_limit_exceeded', requestId: ERROR_FIXTURES.rateLimited.request_id });
    expect(JSON.stringify(parsed)).not.toContain('Too many requests');
  });

  it('reads a failure leniently: it only names the error', () => {
    expect(parseEnvelope('{"success":false}')).toEqual({ success: false, code: null, requestId: null });
    expect(parseEnvelope('{"success":false,"error":"boom","request_id":"nope"}')).toEqual({ success: false, code: null, requestId: null });
    expect(parseEnvelope('{"success":false,"error":{"code":"Bad Code!"},"request_id":"5B536FD2-F701-4DF3-B7A3-091F90040208"}')).toEqual({ success: false, code: 'bad_code_', requestId: REQUEST_ID });
  });

  it.each([
    ['not JSON', 'not json'],
    ['an empty body', ''],
    ['null', 'null'],
    ['an array', '[]'],
    ['a string', '"ok"'],
    ['no success flag', JSON.stringify({ data: {}, request_id: REQUEST_ID })],
    ['success as a string', success({ success: 'true' })],
    ['success as 1', success({ success: 1 })],
    ['another envelope entirely', JSON.stringify({ ok: true, result: {} })],
    ['a success without data', JSON.stringify({ success: true, request_id: REQUEST_ID })],
    ['a success without a request id', JSON.stringify({ success: true, data: {} })],
    ['a success with a request id that is not a UUID', success({ request_id: 'req_123' })],
    ['a success with a numeric request id', success({ request_id: 12345 })],
  ])('refuses %s', (_label, text) => {
    expect(parseEnvelope(text)).toBeNull();
  });

  it('does not read a success through the prototype', () => {
    // "data" would be found on a polluted prototype; own properties only.
    expect(parseEnvelope(JSON.stringify({ success: true, request_id: REQUEST_ID }))).toBeNull();
  });
});

describe('parseCheckoutSession', () => {
  it('maps an open one-time session', () => {
    expect(parseCheckoutSession(REST_FIXTURES.sessionOpen)).toEqual({
      id: FIXTURE_IDS.session,
      url: `${TRUSTED_CHECKOUT_ORIGIN}/c/pay/${FIXTURE_IDS.session}`,
      status: 'open',
      paymentStatus: 'unpaid',
      amountTotal: 1999,
      currency: 'usd',
      customerId: null,
      subscriptionId: null,
      metadata: { purpose: 'ai_credits', order_id: FIXTURE_IDS.order },
      created: 1793447100,
    });
  });

  it('maps a paid, an expired and an async-pending session, reporting the vendor\'s words unchanged', () => {
    expect(parseCheckoutSession(REST_FIXTURES.sessionPaid)).toMatchObject({ url: null, status: 'complete', paymentStatus: 'paid' });
    expect(parseCheckoutSession(REST_FIXTURES.sessionExpired)).toMatchObject({ url: null, status: 'expired', paymentStatus: 'unpaid' });
    expect(parseCheckoutSession(REST_FIXTURES.sessionAsyncPending)).toMatchObject({ status: 'complete', paymentStatus: 'unpaid' });
  });

  it('maps a completed subscription session with its customer and subscription', () => {
    expect(parseCheckoutSession(REST_FIXTURES.subscriptionSessionComplete)).toMatchObject({
      id: FIXTURE_IDS.subscriptionSession,
      customerId: FIXTURE_IDS.customer,
      subscriptionId: FIXTURE_IDS.subscription,
      amountTotal: 1500,
      paymentStatus: 'paid',
    });
  });

  it('maps a trial: nothing to pay now, amount zero', () => {
    expect(parseCheckoutSession(REST_FIXTURES.subscriptionSessionTrial)).toMatchObject({ paymentStatus: 'no_payment_required', amountTotal: 0 });
  });

  it('lower-cases the currency', () => {
    expect(parseCheckoutSession({ ...REST_FIXTURES.sessionPaid, currency: 'USD' })?.currency).toBe('usd');
  });

  it('ignores fields it does not know, including a Stripe passthrough\'s', () => {
    const parsed = parseCheckoutSession({ ...REST_FIXTURES.sessionPaid, object: 'checkout.session', mode: 'payment', client_reference_id: FIXTURE_IDS.user, payment_intent: FIXTURE_IDS.paymentIntent });
    expect(parsed).toBeTruthy();
    expect(Object.keys(parsed ?? {}).sort()).toEqual(['amountTotal', 'created', 'currency', 'customerId', 'id', 'metadata', 'paymentStatus', 'status', 'subscriptionId', 'url']);
  });

  it('treats absent optional fields as null: amount, currency, customer, subscription, status, url', () => {
    const minimal = { id: FIXTURE_IDS.session, payment_status: 'unpaid', created: 1793447100 };
    expect(parseCheckoutSession(minimal)).toEqual({
      id: FIXTURE_IDS.session,
      url: null,
      status: null,
      paymentStatus: 'unpaid',
      amountTotal: null,
      currency: null,
      customerId: null,
      subscriptionId: null,
      metadata: {},
      created: 1793447100,
    });
  });

  describe('the url is exposed only when it is on the checkout allowlist', () => {
    it('keeps a trusted one', () => {
      expect(parseCheckoutSession(withFields(REST_FIXTURES.sessionOpen, { url: 'https://checkout.stripe.com/c/pay/cs_test_abc#frag' }))?.url).toBe('https://checkout.stripe.com/c/pay/cs_test_abc#frag');
    });

    it.each([
      ['another host', `${UNTRUSTED_CHECKOUT_ORIGIN}/c/pay/x`],
      ['http', 'http://checkout.handypay.me/c/pay/x'],
      ['userinfo', 'https://checkout.handypay.me@evil.com/'],
      ['javascript:', 'javascript:alert(1)'],
      ['an empty string', ''],
    ])('drops %s instead of passing it on, and the rest of the session stays usable', (_label, url) => {
      const parsed = parseCheckoutSession(withFields(REST_FIXTURES.sessionOpen, { url }));
      expect(parsed?.url).toBeNull();
      expect(parsed?.id).toBe(FIXTURE_IDS.session);
    });

    it('refuses a url that is not even a string', () => {
      expect(parseCheckoutSession(withFields(REST_FIXTURES.sessionOpen, { url: 42 }))).toBeNull();
      expect(parseCheckoutSession(withFields(REST_FIXTURES.sessionOpen, { url: { href: 'x' } }))).toBeNull();
    });
  });

  describe('metadata is read loosely: only trustworthy strings are kept', () => {
    it('drops values that are not strings, __proto__ keys and oversize entries without failing the response', () => {
      const metadata = JSON.parse(`{"order_id":"${FIXTURE_IDS.order}","hp_internal":42,"nested":{"a":"b"},"__proto__":"x","long":"${'v'.repeat(501)}"}`);
      expect(parseCheckoutSession(withFields(REST_FIXTURES.sessionPaid, { metadata }))?.metadata).toEqual({ order_id: FIXTURE_IDS.order });
    });

    it.each([null, 'order_id=1', 7, ['a']])('treats %j as no metadata', (metadata) => {
      expect(parseCheckoutSession(withFields(REST_FIXTURES.sessionPaid, { metadata }))?.metadata).toEqual({});
    });
  });

  describe('is unusable (null) when a required field is missing or wrong', () => {
    it.each([
      ['no id', { id: undefined }],
      ['an id of another kind', { id: FIXTURE_IDS.subscription }],
      ['an id with a newline', { id: 'cs_abcdef12\n' }],
      ['a numeric id', { id: 123456789 }],
      ['no payment_status', { payment_status: undefined }],
      ['a null payment_status', { payment_status: null }],
      ['an empty payment_status', { payment_status: '' }],
      ['a payment_status with a space', { payment_status: 'not paid' }],
      ['a payment_status over 64 characters', { payment_status: 'p'.repeat(65) }],
      ['a numeric payment_status', { payment_status: 1 }],
      ['a boolean payment_status', { payment_status: true }],
      ['no created', { created: undefined }],
      ['a null created', { created: null }],
      ['a created in milliseconds', { created: 1793447100000 }],
      ['a string created', { created: '1793447100' }],
    ])('%s', (_label, changes) => {
      expect(parseCheckoutSession(withFields(REST_FIXTURES.sessionPaid, changes))).toBeNull();
    });
  });

  describe('is unusable (null) when an optional field is present and wrong', () => {
    it.each([
      ['a negative amount_total', { amount_total: -1 }],
      ['a fractional amount_total', { amount_total: 19.99 }],
      ['a string amount_total', { amount_total: '1999' }],
      ['an unsafe amount_total', { amount_total: 2 ** 60 }],
      ['a two-letter currency', { currency: 'us' }],
      ['a numeric currency', { currency: 840 }],
      ['a customer of another kind', { customer: FIXTURE_IDS.subscription }],
      ['a customer with a slash', { customer: 'cus_abc/def12' }],
      ['a subscription of another kind', { subscription: FIXTURE_IDS.customer }],
      ['a numeric subscription', { subscription: 12345678 }],
      ['a numeric status', { status: 5 }],
      ['a status with markup', { status: '<b>open</b>' }],
    ])('%s', (_label, changes) => {
      expect(parseCheckoutSession(withFields(REST_FIXTURES.sessionPaid, changes))).toBeNull();
    });
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['an array', [REST_FIXTURES.sessionPaid]],
    ['a string', FIXTURE_IDS.session],
    ['a number', 1],
    ['an empty object', {}],
  ])('is unusable when the data is %s', (_label, data) => {
    expect(parseCheckoutSession(data)).toBeNull();
  });
});

describe('parseCreatedCheckoutSession', () => {
  it('returns a session with a url on the allowlist', () => {
    const parsed = parseCreatedCheckoutSession(REST_FIXTURES.sessionOpen);
    expect(parsed?.url).toBe(`${TRUSTED_CHECKOUT_ORIGIN}/c/pay/${FIXTURE_IDS.session}`);
    expect(parsed?.paymentStatus).toBe('unpaid');
  });

  it.each([
    ['null', null],
    ['absent', undefined],
    ['http', 'http://checkout.handypay.me/c/pay/x'],
    ['userinfo', 'https://checkout.handypay.me@evil.com/c/pay/x'],
    ['a number', 7],
  ])('fails closed when the url is %s: a session nobody can safely be sent to is no session', (_label, url) => {
    expect(parseCreatedCheckoutSession(withFields(REST_FIXTURES.sessionOpen, { url }))).toBeNull();
  });

  // Amendment A1: a well-formed https URL on a host outside the allowlist is the one failure that is not
  // silent — the host is what the owner needs to extend the list from the first real checkout.
  it.each([
    ['an untrusted host', `${UNTRUSTED_CHECKOUT_ORIGIN}/c/pay/x?token=secret`, 'checkout.evil.example'],
    ['a look-alike host', 'https://checkout.handypay.me.evil.com/c/pay/x', 'checkout.handypay.me.evil.com'],
    ['a port on a trusted name', 'https://checkout.handypay.me:8443/c/pay/x', 'checkout.handypay.me'],
    ['an upper-case host', 'https://CHECKOUT.EVIL.example/c/pay/x', 'checkout.evil.example'],
  ])('throws UntrustedCheckoutHost naming only the host when the url is %s', (_label, url, host) => {
    const attempt = () => parseCreatedCheckoutSession(withFields(REST_FIXTURES.sessionOpen, { url }));
    expect(attempt).toThrow(UntrustedCheckoutHost);
    try {
      attempt();
    } catch (error) {
      expect(error).toMatchObject({ host });
      expect(`${String(error)} ${JSON.stringify(error)}`).not.toMatch(/secret|\/c\/pay/);
    }
  });

  it('is as strict as parseCheckoutSession about everything else', () => {
    expect(parseCreatedCheckoutSession(withFields(REST_FIXTURES.sessionOpen, { id: 'nope' }))).toBeNull();
    expect(parseCreatedCheckoutSession(withFields(REST_FIXTURES.sessionOpen, { payment_status: undefined }))).toBeNull();
  });
});

describe('parseSubscription', () => {
  it('maps an active subscription', () => {
    expect(parseSubscription(REST_FIXTURES.subscriptionActive)).toEqual({
      id: FIXTURE_IDS.subscription,
      status: 'active',
      customerId: FIXTURE_IDS.customer,
      currentPeriodStart: 1793016000,
      currentPeriodEnd: 1795608000,
      cancelAtPeriodEnd: false,
      cancelAt: null,
      canceledAt: null,
      trialEnd: null,
      currency: 'usd',
      amount: 1500,
      interval: 'month',
      intervalCount: 1,
      quantity: 1,
      metadata: { purpose: 'ai_subscription', user_id: FIXTURE_IDS.user, plan_id: FIXTURE_IDS.plan },
      created: 1790424000,
    });
  });

  // Amendment A7: a quantity changed through any other channel must be visible to the period-extension rule.
  describe('quantity', () => {
    const withItems = (items: unknown) => parseSubscription({ ...REST_FIXTURES.subscriptionActive, items });

    it('is the quantity of the primary item', () => {
      expect(withItems([{ price_id: 'price_a', product_id: 'prod_a', quantity: 3 }, { quantity: 9 }])?.quantity).toBe(3);
    });

    it.each([
      ['absent', undefined],
      ['null', null],
      ['an empty list', []],
      ['an item with no quantity', [{ price_id: 'price_a' }]],
      ['an item with a null quantity', [{ quantity: null }]],
    ])('is null when the answer carries %s', (_label, items) => {
      expect(withItems(items)?.quantity).toBeNull();
    });

    it.each([
      ['a string', [{ quantity: '2' }]],
      ['zero', [{ quantity: 0 }]],
      ['a fraction', [{ quantity: 1.5 }]],
      ['a negative number', [{ quantity: -1 }]],
      ['items that are not a list', { quantity: 2 }],
      ['a first item that is not an object', ['x']],
    ])('makes the answer unusable when it is %s: a quantity that is present but unreadable is never "none"', (_label, items) => {
      expect(withItems(items)).toBeNull();
    });
  });

  it('maps past due, canceled and scheduled-to-cancel', () => {
    expect(parseSubscription(REST_FIXTURES.subscriptionPastDue)).toMatchObject({ status: 'past_due', cancelAtPeriodEnd: false });
    expect(parseSubscription(REST_FIXTURES.subscriptionCanceled)).toMatchObject({ status: 'canceled', canceledAt: 1792584000, currentPeriodEnd: 1792584000 });
    expect(parseSubscription(REST_FIXTURES.subscriptionCancelScheduled)).toMatchObject({ status: 'active', cancelAtPeriodEnd: true, cancelAt: 1795608000, canceledAt: 1793444400 });
  });

  it('accepts every interval of the OpenAPI enum and null', () => {
    for (const interval of ['day', 'week', 'month', 'year', null] as const) {
      expect(parseSubscription({ ...REST_FIXTURES.subscriptionActive, interval })?.interval).toBe(interval);
    }
  });

  it('treats the optional fields as null when absent', () => {
    const minimal = { id: FIXTURE_IDS.subscription, status: 'trialing', current_period_end: 1795608000, cancel_at_period_end: false };
    expect(parseSubscription(minimal)).toEqual({
      id: FIXTURE_IDS.subscription,
      status: 'trialing',
      customerId: null,
      currentPeriodStart: null,
      currentPeriodEnd: 1795608000,
      cancelAtPeriodEnd: false,
      cancelAt: null,
      canceledAt: null,
      trialEnd: null,
      currency: null,
      amount: null,
      interval: null,
      intervalCount: null,
      quantity: null,
      metadata: {},
      created: null,
    });
  });

  describe('is unusable (null) when', () => {
    it.each([
      ['there is no id', { id: undefined }],
      ['the id is a session id', { id: FIXTURE_IDS.session }],
      ['there is no status', { status: undefined }],
      ['the status has a space', { status: 'past due' }],
      ['there is no current_period_end', { current_period_end: undefined }],
      ['current_period_end is null', { current_period_end: null }],
      ['current_period_end is in milliseconds', { current_period_end: 1795608000000 }],
      ['cancel_at_period_end is missing', { cancel_at_period_end: undefined }],
      ['cancel_at_period_end is a string', { cancel_at_period_end: 'true' }],
      ['cancel_at_period_end is 1', { cancel_at_period_end: 1 }],
      ['canceled_at is a string', { canceled_at: '1792584000' }],
      ['trial_end is zero', { trial_end: 0 }],
      ['the interval is outside the enum', { interval: 'quarter' }],
      ['the interval is in the product vocabulary', { interval: 'monthly' }],
      ['the interval count is zero', { interval_count: 0 }],
      ['the interval count is a fraction', { interval_count: 1.5 }],
      ['the amount is negative', { amount: -1 }],
      ['the currency is not three letters', { currency: 'usdollar' }],
      ['the customer is of another kind', { customer: FIXTURE_IDS.subscription }],
      ['created is a string', { created: 'yesterday' }],
    ])('%s', (_label, changes) => {
      expect(parseSubscription(withFields(REST_FIXTURES.subscriptionActive, changes))).toBeNull();
    });
  });

  it.each([null, undefined, [], 'sub_x', 1])('is unusable when the data is %j', (data) => {
    expect(parseSubscription(data)).toBeNull();
  });

  it('keeps no items array, and reads metadata loosely', () => {
    const parsed = parseSubscription({ ...REST_FIXTURES.subscriptionActive, metadata: { purpose: 'ai_subscription', seats: 3 } });
    expect(parsed?.metadata).toEqual({ purpose: 'ai_subscription' });
    expect(parsed && 'items' in parsed).toBe(false);
  });
});

describe('parseRefund', () => {
  const refund = { id: 're_FAKE00000001', status: 'succeeded', amount_cents: 2500, currency: 'USD' };

  it('maps a refund, calling the amount by its one name', () => {
    expect(parseRefund(refund)).toEqual({ id: 're_FAKE00000001', status: 'succeeded', amount: 2500, currency: 'usd' });
  });

  it('accepts a zero amount and any short status token', () => {
    expect(parseRefund({ ...refund, amount_cents: 0, status: 'pending' })).toMatchObject({ amount: 0, status: 'pending' });
  });

  it.each([
    ['no id', { id: undefined }],
    ['an id of another kind', { id: 'cs_abcdef12' }],
    ['no status', { status: undefined }],
    ['no amount', { amount_cents: undefined }],
    ['the request\'s name for the amount', { amount_cents: undefined, amount: 2500 }],
    ['a negative amount', { amount_cents: -1 }],
    ['a fractional amount', { amount_cents: 25.5 }],
    ['no currency', { currency: undefined }],
    ['a currency that is not three letters', { currency: 'dollars' }],
    ['a null currency', { currency: null }],
  ])('is unusable with %s', (_label, changes) => {
    expect(parseRefund(withFields(refund, changes))).toBeNull();
  });

  it('is unusable when the data is not an object', () => {
    for (const data of [null, undefined, [], 're_FAKE00000001']) expect(parseRefund(data)).toBeNull();
  });
});

describe('parsePortalSession', () => {
  it('maps a url on the allowlist', () => {
    expect(parsePortalSession({ url: `${TRUSTED_CHECKOUT_ORIGIN}/manage/${FIXTURE_IDS.subscription}` })).toEqual({ url: `${TRUSTED_CHECKOUT_ORIGIN}/manage/${FIXTURE_IDS.subscription}` });
  });

  it.each([
    ['missing', {}],
    ['null', { url: null }],
    ['an untrusted host', { url: `${UNTRUSTED_CHECKOUT_ORIGIN}/manage/x` }],
    ['http', { url: 'http://checkout.handypay.me/manage/x' }],
    ['a number', { url: 5 }],
  ])('is unusable when the url is %s: the customer would be sent somewhere unknown', (_label, data) => {
    expect(parsePortalSession(data)).toBeNull();
  });

  it('is unusable when the data is not an object', () => {
    for (const data of [null, undefined, [], 'https://checkout.handypay.me/']) expect(parsePortalSession(data)).toBeNull();
  });
});

// Amendment A9: all defensive: only the id is required, every other field may be missing, nothing unknown is kept.
describe('parseDispute', () => {
  it('maps the links, the status, the amount and the currency', () => {
    expect(parseDispute(DISPUTE_FIXTURE)).toEqual({
      id: FIXTURE_IDS.dispute,
      paymentIntentId: FIXTURE_IDS.adPaymentIntent,
      chargeId: FIXTURE_IDS.charge,
      status: 'needs_response',
      amount: 5000,
      currency: 'usd',
    });
  });

  it('ignores a field it does not know', () => {
    const model = parseDispute({ ...DISPUTE_FIXTURE, reason: 'fraudulent', network_reason_code: '10.4', evidence: { secret: 'x' } });
    expect(model).not.toBeNull();
    expect(Object.keys(model ?? {}).sort()).toEqual(['amount', 'chargeId', 'currency', 'id', 'paymentIntentId', 'status']);
  });

  it.each(['payment_intent', 'charge', 'status', 'amount_cents', 'currency'])('has null for a missing %s', (field) => {
    const model = parseDispute(withFields(DISPUTE_FIXTURE, { [field]: undefined }));
    expect(model).not.toBeNull();
    expect(Object.values(model ?? {}).filter((value) => value === null)).toHaveLength(1);
  });

  it('has null links when the vendor sends null for them', () => {
    expect(parseDispute({ ...DISPUTE_FIXTURE, payment_intent: null, charge: null })).toMatchObject({ paymentIntentId: null, chargeId: null });
  });

  it.each([
    ['no id', { id: undefined }],
    ['an id of another kind', { id: FIXTURE_IDS.charge }],
    ['a payment intent of another kind', { payment_intent: FIXTURE_IDS.charge }],
    ['a charge that is not an id', { charge: 'ch_../../x' }],
    ['a negative amount', { amount_cents: -1 }],
    ['a fractional amount', { amount_cents: 1.5 }],
    ['a currency that is not ISO', { currency: 'dollars' }],
    ['a status holding a line break', { status: 'lost\nwon' }],
  ])('is unusable with %s: a link that cannot be trusted is never guessed', (_label, changes) => {
    expect(parseDispute(withFields(DISPUTE_FIXTURE, changes))).toBeNull();
  });

  it('is unusable when the data is not an object', () => {
    for (const data of [null, undefined, [], FIXTURE_IDS.dispute]) expect(parseDispute(data)).toBeNull();
  });
});

// Amendment A8: a page is only as good as every subscription in it.
describe('parseSubscriptionPage', () => {
  const active = REST_FIXTURES.subscriptionActive;
  const pastDue = REST_FIXTURES.subscriptionPastDue;

  it('maps the items and has no cursor on the last page', () => {
    const page = parseSubscriptionPage({ data: [active, pastDue], has_more: false });
    expect(page?.items.map((item) => item.id)).toEqual([active.id, pastDue.id]);
    expect(page?.nextCursor).toBeNull();
  });

  it('continues after the last id when the vendor says has_more', () => {
    expect(parseSubscriptionPage({ data: [active, pastDue], has_more: true })?.nextCursor).toBe(`after:${pastDue.id}`);
  });

  it('continues with the hosted token when next_page is present, even if has_more is missing', () => {
    expect(parseSubscriptionPage({ data: [active], next_page: 'abc_DEF-123' })?.nextCursor).toBe('page:abc_DEF-123');
  });

  it('reads an empty list as an empty page, not as a failure', () => {
    expect(parseSubscriptionPage({ data: [], has_more: false })).toEqual({ items: [], nextCursor: null });
  });

  it.each([
    ['no list at all: it must never read as "nothing to reconcile"', {}],
    ['a list that is not an array', { data: {} }],
    ['more than the 100 the limit allows', { data: Array.from({ length: 101 }, () => active) }],
    ['one unusable subscription among good ones', { data: [active, { ...pastDue, current_period_end: 'soon' }] }],
    ['a has_more that is not a boolean', { data: [active], has_more: 'yes' }],
    ['has_more with an empty list: nothing to continue from', { data: [], has_more: true }],
    ['a next_page that needs escaping', { data: [active], next_page: 'a&status=all' }],
    ['a next_page that is not text', { data: [active], next_page: 5 }],
    ['an empty next_page', { data: [active], next_page: '' }],
  ])('is unusable with %s', (_label, data) => {
    expect(parseSubscriptionPage(data)).toBeNull();
  });

  it('is unusable when the data is not an object', () => {
    for (const data of [null, undefined, [], 'sub_x']) expect(parseSubscriptionPage(data)).toBeNull();
  });
});

describe('parseWebhookEndpoints', () => {
  const healthy = { id: 'we_ZyczQLszFXToWEDUAZL9S2At', url: 'https://app.example.com/api/webhooks/handypay', events: ['checkout.session.completed'], isActive: true, consecutiveFailures: 0 };

  it('maps the health of each endpoint, in order', () => {
    const deactivated = { ...healthy, id: 'we_second', isActive: false, consecutiveFailures: 10 };
    expect(parseWebhookEndpoints([healthy, deactivated])).toEqual([
      { id: 'we_ZyczQLszFXToWEDUAZL9S2At', url: 'https://app.example.com/api/webhooks/handypay', isActive: true, consecutiveFailures: 0, events: ['checkout.session.completed'] },
      { id: 'we_second', url: 'https://app.example.com/api/webhooks/handypay', isActive: false, consecutiveFailures: 10, events: ['checkout.session.completed'] },
    ]);
  });

  // Amendment A2: the health poll must see which events an endpoint hears.
  describe('events', () => {
    it('keeps the event types the endpoint is subscribed to, in order', () => {
      const events = ['checkout.session.completed', 'customer.subscription.updated', 'charge.refunded'];
      expect(parseWebhookEndpoints([{ ...healthy, events }])?.[0]?.events).toEqual(events);
    });

    it('keeps an empty list as empty: an endpoint that hears nothing is a fact, not garbage', () => {
      expect(parseWebhookEndpoints([{ ...healthy, events: [] }])?.[0]?.events).toEqual([]);
    });

    it('drops entries that are not plain event type labels', () => {
      const events = ['checkout.session.completed', 'Checkout.Session', 'a b', '', 7, null, { type: 'x' }, 'x'.repeat(81), 'x'.repeat(80)];
      expect(parseWebhookEndpoints([{ ...healthy, events }])?.[0]?.events).toEqual(['checkout.session.completed', 'x'.repeat(80)]);
    });

    it('keeps at most 50 entries', () => {
      const events = Array.from({ length: 60 }, (_unused, index) => `event.n${index}`);
      expect(parseWebhookEndpoints([{ ...healthy, events }])?.[0]?.events).toEqual(events.slice(0, 50));
    });

    it.each([
      ['missing', undefined],
      ['null', null],
      ['a string', 'checkout.session.completed'],
      ['an object', { 0: 'checkout.session.completed' }],
    ])('is unusable when the events field is %s', (_label, events) => {
      expect(parseWebhookEndpoints([{ ...healthy, events }])).toBeNull();
    });
  });

  it('maps an empty list', () => {
    expect(parseWebhookEndpoints([])).toEqual([]);
  });

  it('never carries a signing secret into the model, even if one is sent', () => {
    const parsed = parseWebhookEndpoints([{ ...healthy, secret: 'hp-test-leaked-NOT-A-REAL-SECRET' }]);
    expect(JSON.stringify(parsed)).not.toContain('NOT-A-REAL-SECRET');
    expect(Object.keys(parsed?.[0] ?? {}).sort()).toEqual(['consecutiveFailures', 'events', 'id', 'isActive', 'url']);
  });

  it.each([
    ['an object instead of a list', { data: [healthy] }],
    ['null', null],
    ['a string', 'we_x'],
    ['an element that is not an object', [healthy, 'we_x']],
    ['an element that is null', [null]],
    ['an element with no isActive', [{ ...healthy, isActive: undefined }]],
    ['isActive as a string', [{ ...healthy, isActive: 'true' }]],
    ['no consecutiveFailures', [{ ...healthy, consecutiveFailures: undefined }]],
    ['consecutiveFailures as a string', [{ ...healthy, consecutiveFailures: '3' }]],
    ['a negative consecutiveFailures', [{ ...healthy, consecutiveFailures: -1 }]],
    ['a fractional consecutiveFailures', [{ ...healthy, consecutiveFailures: 1.5 }]],
    ['an id with a space', [{ ...healthy, id: 'we x' }]],
    ['no id', [{ ...healthy, id: undefined }]],
    ['an empty id', [{ ...healthy, id: '' }]],
    ['an http url', [{ ...healthy, url: 'http://app.example.com/hook' }]],
    ['a url with userinfo', [{ ...healthy, url: 'https://u:p@app.example.com/hook' }]],
    ['no url', [{ ...healthy, url: undefined }]],
    ['more than 100 endpoints', Array.from({ length: 101 }, () => healthy)],
  ])('is unusable with %s: a health check that guesses is worse than none', (_label, data) => {
    expect(parseWebhookEndpoints(data)).toBeNull();
  });
});

describe('the models are what the wire types promise', () => {
  it('a session maps back to the wire fields it came from', () => {
    const wire: WireCheckoutSession = REST_FIXTURES.subscriptionSessionComplete;
    const model = parseCheckoutSession(wire);
    expect(model).toMatchObject({ id: wire.id, amountTotal: wire.amount_total, customerId: wire.customer, subscriptionId: wire.subscription, created: wire.created });
  });

  it('a subscription maps back to the wire fields it came from', () => {
    const wire: WireSubscription = REST_FIXTURES.subscriptionPastDue;
    const model = parseSubscription(wire);
    expect(model).toMatchObject({ id: wire.id, status: wire.status, currentPeriodEnd: wire.current_period_end, cancelAtPeriodEnd: wire.cancel_at_period_end, amount: wire.amount, intervalCount: wire.interval_count });
  });
});
