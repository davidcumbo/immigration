import { describe, expect, it } from 'vitest';
import { HandyPayError } from './errors';
import {
  cancelBody,
  MAX_AMOUNT,
  paymentSessionBody,
  refundBody,
  requireSessionId,
  requireSubscriptionId,
  subscriptionSessionBody,
  type CreatePaymentSessionInput,
  type CreateRefundInput,
  type CreateSubscriptionSessionInput,
} from './requests';
import { FIXTURE_IDS } from './testkit';

const SUCCESS_URL = 'https://app.example.com/credits?checkout=success&session_id={CHECKOUT_SESSION_ID}';
const CANCEL_URL = 'https://app.example.com/credits?checkout=cancelled';

const payment = (overrides: Partial<CreatePaymentSessionInput> = {}): CreatePaymentSessionInput => ({
  lineItems: [{ name: 'HIMMIH AI credits - 500 pack', amount: 1999, currency: 'USD', quantity: 1 }],
  successUrl: SUCCESS_URL,
  cancelUrl: CANCEL_URL,
  metadata: { purpose: 'ai_credits', order_id: FIXTURE_IDS.order },
  ...overrides,
});

const subscription = (overrides: Partial<CreateSubscriptionSessionInput> = {}): CreateSubscriptionSessionInput => ({
  name: 'HIMMIH AI Plus',
  amount: 1500,
  currency: 'usd',
  interval: 'month',
  successUrl: 'https://app.example.com/credits?subscription=success&session_id={CHECKOUT_SESSION_ID}',
  cancelUrl: 'https://app.example.com/credits?subscription=cancelled',
  metadata: { purpose: 'ai_subscription', user_id: FIXTURE_IDS.user, plan_id: FIXTURE_IDS.plan },
  ...overrides,
});

/** The error an action is refused with; fails the test if it is not refused. */
function refusal(action: () => unknown): HandyPayError {
  try {
    action();
  } catch (error) {
    if (error instanceof HandyPayError) return error;
    throw error;
  }
  throw new Error('expected the request to be refused');
}

/** The code a refusal carries, after checking it is the local kind: "rejected", with no HTTP status. */
function refusedWith(action: () => unknown): string | null {
  const error = refusal(action);
  expect(error.kind).toBe('rejected');
  expect(error.status).toBeNull();
  expect(error.requestId).toBeNull();
  return error.code;
}

describe('paymentSessionBody', () => {
  it('builds the credit-pack body of the contract (5.5) with the currency lower-cased', () => {
    expect(paymentSessionBody(payment())).toEqual({
      line_items: [{ amount: 1999, currency: 'usd', name: 'HIMMIH AI credits - 500 pack', quantity: 1 }],
      success_url: SUCCESS_URL,
      cancel_url: CANCEL_URL,
      pass_fees_to_customer: false,
      metadata: { purpose: 'ai_credits', order_id: FIXTURE_IDS.order },
    });
  });

  it('always sends pass_fees_to_customer as false: the caller cannot switch fees on', () => {
    // @ts-expect-error not part of the input: an extra key must not reach the wire
    const body = paymentSessionBody({ ...payment(), passFeesToCustomer: true, pass_fees_to_customer: true });
    expect(body.pass_fees_to_customer).toBe(false);
    expect(Object.keys(body).sort()).toEqual(['cancel_url', 'line_items', 'metadata', 'pass_fees_to_customer', 'success_url']);
  });

  it('adds customer_email only when given', () => {
    expect(paymentSessionBody(payment({ customerEmail: 'ana@example.com' })).customer_email).toBe('ana@example.com');
    expect('customer_email' in paymentSessionBody(payment())).toBe(false);
  });

  it('sends several line items, each checked', () => {
    const body = paymentSessionBody(
      payment({
        lineItems: [
          { name: 'One', amount: 100, currency: 'EUR', quantity: 2 },
          { name: 'Two', amount: 250, currency: 'eur', quantity: 1 },
        ],
      }),
    );
    expect(body.line_items).toEqual([
      { amount: 100, currency: 'eur', name: 'One', quantity: 2 },
      { amount: 250, currency: 'eur', name: 'Two', quantity: 1 },
    ]);
  });

  it('accepts the documented extremes', () => {
    const body = paymentSessionBody(payment({ lineItems: [{ name: 'x', amount: MAX_AMOUNT, currency: 'usd', quantity: 1000 }] }));
    expect(body.line_items).toEqual([{ amount: 99_999_999, currency: 'usd', name: 'x', quantity: 1000 }]);
    expect(paymentSessionBody(payment({ lineItems: [{ name: 'x', amount: 1, currency: 'usd', quantity: 1 }] })).line_items).toHaveLength(1);
  });

  it('does not change what the caller passed', () => {
    const input = payment();
    const before = JSON.stringify(input);
    paymentSessionBody(input);
    expect(JSON.stringify(input)).toBe(before);
  });

  describe('refuses line items that are not 1 to 20 well formed items', () => {
    it.each([
      ['none', []],
      ['a missing list', undefined],
      ['a list that is not a list', { 0: { name: 'x', amount: 1, currency: 'usd', quantity: 1 }, length: 1 }],
      ['null', null],
      ['a string', 'x'],
      ['21 items', Array.from({ length: 21 }, () => ({ name: 'x', amount: 1, currency: 'usd', quantity: 1 }))],
      ['an item that is null', [null]],
      ['an item that is a string', ['x']],
      ['an item that is an array', [['x', 1, 'usd', 1]]],
      // Array.prototype.map skips holes, and JSON.stringify writes a hole as null: an unchecked item would reach the wire.
      ['a list that is only holes', new Array(2)],
      ['a hole between two good items', [{ name: 'x', amount: 1, currency: 'usd', quantity: 1 }, , { name: 'y', amount: 2, currency: 'usd', quantity: 1 }]],
    ])('%s', (_label, lineItems) => {
      // @ts-expect-error deliberately the wrong type
      expect(refusedWith(() => paymentSessionBody(payment({ lineItems })))).toBe('invalid_line_items');
    });

    it('accepts exactly 20', () => {
      const lineItems = Array.from({ length: 20 }, () => ({ name: 'x', amount: 1, currency: 'usd', quantity: 1 }));
      expect(paymentSessionBody(payment({ lineItems })).line_items).toHaveLength(20);
    });
  });

  describe('refuses an amount that is not an integer from 1 to 99 999 999', () => {
    it.each([
      ['zero', 0],
      ['a negative', -1],
      ['a fraction', 19.99],
      ['one over the maximum', MAX_AMOUNT + 1],
      ['ten times the maximum', 999_999_990],
      ['NaN', Number.NaN],
      ['Infinity', Number.POSITIVE_INFINITY],
      ['a numeric string', '1999'],
      ['null', null],
      ['undefined', undefined],
      ['a boolean', true],
      ['an unsafe integer', 2 ** 60],
    ])('%s', (_label, amount) => {
      // @ts-expect-error deliberately the wrong type
      expect(refusedWith(() => paymentSessionBody(payment({ lineItems: [{ name: 'x', amount, currency: 'usd', quantity: 1 }] })))).toBe('invalid_amount');
    });
  });

  describe('refuses a currency that is not three letters', () => {
    it.each([
      ['two letters', 'us'],
      ['four letters', 'usdd'],
      ['a symbol', 'U$D'],
      ['digits', '840'],
      ['empty', ''],
      ['a trailing space', 'usd '],
      ['an accented letter', 'ûsd'],
      ['a number', 840],
      ['null', null],
      ['undefined', undefined],
    ])('%s', (_label, currency) => {
      // @ts-expect-error deliberately the wrong type
      expect(refusedWith(() => paymentSessionBody(payment({ lineItems: [{ name: 'x', amount: 100, currency, quantity: 1 }] })))).toBe('invalid_currency');
    });
  });

  describe('refuses a quantity that is not an integer from 1 to 1000', () => {
    it.each([
      ['zero', 0],
      ['a negative', -3],
      ['1001', 1001],
      ['a fraction', 1.5],
      ['a string', '1'],
      ['undefined', undefined],
      ['NaN', Number.NaN],
    ])('%s', (_label, quantity) => {
      // @ts-expect-error deliberately the wrong type
      expect(refusedWith(() => paymentSessionBody(payment({ lineItems: [{ name: 'x', amount: 100, currency: 'usd', quantity }] })))).toBe('invalid_quantity');
    });
  });

  describe('refuses a name that is not 1 to 120 characters of printable text', () => {
    it.each([
      ['empty', ''],
      ['only spaces', '   '],
      ['121 characters', 'n'.repeat(121)],
      ['a line break', 'Credits\n500'],
      ['a tab', 'Credits\t500'],
      ['a NUL', 'Credits\u0000500'],
      ['an escape character', 'Credits\u001b[31m'],
      ['a DEL', 'Credits\u007f'],
      ['a C1 control', 'Credits\u0085500'],
      ['a bidirectional override', 'Credits‮500'],
      ['a zero-width joiner', 'Credits‍500'],
      ['a line separator', 'Credits 500'],
      ['a private-use character', 'Credits'],
      ['a lone surrogate', 'Credits\ud800'],
      ['a number', 500],
      ['null', null],
      ['undefined', undefined],
      ['an object', { toString: () => 'Credits' }],
    ])('%s', (_label, name) => {
      // @ts-expect-error deliberately the wrong type
      expect(refusedWith(() => paymentSessionBody(payment({ lineItems: [{ name, amount: 100, currency: 'usd', quantity: 1 }] })))).toBe('invalid_name');
    });

    it.each([
      ['120 characters', 'n'.repeat(120)],
      ['accents and dashes', 'Créditos de IA – pacote 500'],
      ['other scripts', '日本語 العربية'],
      ['an emoji', 'HIMMIH \u{1F4B3} credits'],
      ['punctuation and symbols', 'Ads balance (prepaid) + bonus: 10% off, $5/mo'],
      ['a no-break space', 'Credits 500'],
    ])('accepts %s', (_label, name) => {
      const body = paymentSessionBody(payment({ lineItems: [{ name, amount: 100, currency: 'usd', quantity: 1 }] }));
      expect(body.line_items).toEqual([{ amount: 100, currency: 'usd', name, quantity: 1 }]);
    });
  });

  describe('return URLs', () => {
    it('sends the placeholder as the literal HandyPay replaces, byte for byte', () => {
      const body = paymentSessionBody(payment());
      expect(body.success_url).toBe(SUCCESS_URL);
      expect(JSON.stringify(body)).toContain('session_id={CHECKOUT_SESSION_ID}"');
      expect(JSON.stringify(body)).not.toMatch(/%7B/i);
    });

    it('does not rewrite a URL the parser would change', () => {
      // A bare host would gain a "/", a path would have braces percent-encoded: the string is sent as written.
      const url = 'https://app.example.com/pay/{CHECKOUT_SESSION_ID}/done';
      expect(paymentSessionBody(payment({ successUrl: url })).success_url).toBe(url);
      expect(paymentSessionBody(payment({ successUrl: 'https://app.example.com' })).success_url).toBe('https://app.example.com');
    });

    it('accepts a URL with no placeholder, and the placeholder more than once', () => {
      expect(paymentSessionBody(payment({ successUrl: CANCEL_URL })).success_url).toBe(CANCEL_URL);
      const twice = 'https://app.example.com/?a={CHECKOUT_SESSION_ID}&b={CHECKOUT_SESSION_ID}';
      expect(paymentSessionBody(payment({ successUrl: twice })).success_url).toBe(twice);
    });

    it.each([
      ['fully percent-encoded', 'https://app.example.com/?session_id=%7BCHECKOUT_SESSION_ID%7D'],
      ['percent-encoded in lower case', 'https://app.example.com/?session_id=%7bCHECKOUT_SESSION_ID%7d'],
      ['encoded only at the start', 'https://app.example.com/?session_id=%7BCHECKOUT_SESSION_ID}'],
      ['encoded only at the end', 'https://app.example.com/?session_id={CHECKOUT_SESSION_ID%7D'],
      ['in lower case', 'https://app.example.com/?session_id={checkout_session_id}'],
      ['next to a good one', 'https://app.example.com/?a={CHECKOUT_SESSION_ID}&b=%7BCHECKOUT_SESSION_ID%7D'],
      // What URLSearchParams or encodeURIComponent makes of a placeholder somebody had already encoded once.
      ['percent-encoded twice', 'https://app.example.com/?session_id=%257BCHECKOUT_SESSION_ID%257D'],
      ['percent-encoded three times', 'https://app.example.com/?session_id=%25257BCHECKOUT_SESSION_ID%25257D'],
      ['encoded once at the start and twice at the end', 'https://app.example.com/?session_id=%7BCHECKOUT_SESSION_ID%257D'],
    ])('refuses a placeholder spelled %s: HandyPay would never replace it', (_label, successUrl) => {
      expect(refusedWith(() => paymentSessionBody(payment({ successUrl })))).toBe('invalid_url');
    });

    describe.each([
      ['successUrl', 'successUrl'],
      ['cancelUrl', 'cancelUrl'],
    ] as const)('%s must be an https URL as written', (_name, field) => {
      it.each([
        ['http', 'http://app.example.com/credits'],
        ['a protocol-relative URL', '//app.example.com/credits'],
        ['a path', '/credits?checkout=cancelled'],
        ['javascript:', 'javascript:alert(1)'],
        ['a data URL', 'data:text/html,x'],
        ['userinfo', 'https://user:pass@app.example.com/credits'],
        ['a backslash', 'https://app.example.com\\credits'],
        ['a space', 'https://app.example.com/cre dits'],
        ['a leading space', ' https://app.example.com/credits'],
        ['a trailing newline', 'https://app.example.com/credits\n'],
        ['a tab inside', 'https://app.example.com/cre\tdits'],
        ['a control character', 'https://app.example.com/\u0001'],
        ['a bidirectional override', 'https://app.example.com/‮'],
        ['an upper-case scheme', 'HTTPS://app.example.com/credits'],
        ['a mixed-case scheme', 'Https://app.example.com/credits'],
        ['no host', 'https://'],
        ['empty', ''],
        ['2049 characters', `https://app.example.com/${'a'.repeat(2025)}`],
        ['a number', 443],
        ['null', null],
        ['undefined', undefined],
      ])('refuses %s', (_label, value) => {
        // @ts-expect-error deliberately the wrong type
        expect(refusedWith(() => paymentSessionBody(payment({ [field]: value })))).toBe('invalid_url');
      });
    });
  });

  describe('metadata', () => {
    it('may be empty', () => {
      expect(paymentSessionBody(payment({ metadata: {} })).metadata).toEqual({});
    });

    it('accepts 50 entries of 40-character keys and 500-character values', () => {
      const metadata: Record<string, string> = {};
      for (let index = 0; index < 49; index += 1) metadata[`k${index}`] = 'v';
      metadata['k'.repeat(40)] = 'v'.repeat(500);
      const body = paymentSessionBody(payment({ metadata }));
      expect(Object.keys(body.metadata as object)).toHaveLength(50);
    });

    it('accepts an object with no prototype', () => {
      const metadata = Object.assign(Object.create(null), { order_id: FIXTURE_IDS.order });
      expect(paymentSessionBody(payment({ metadata })).metadata).toEqual({ order_id: FIXTURE_IDS.order });
    });

    it.each([
      ['an array', ['a']],
      ['a string', 'order_id=1'],
      ['null', null],
      ['undefined', undefined],
      ['a number', 7],
      ['51 entries', Object.fromEntries(Array.from({ length: 51 }, (_unused, index) => [`k${index}`, 'v']))],
      ['a 41-character key', { ['k'.repeat(41)]: 'v' }],
      ['an empty key', { '': 'v' }],
      ['a 501-character value', { k: 'v'.repeat(501) }],
      ['an empty value', { k: '' }],
      ['a blank value', { k: '   ' }],
      ['a number value', { k: 1 }],
      ['a boolean value', { k: true }],
      ['a null value', { k: null }],
      ['an undefined value', { k: undefined }],
      ['an object value', { k: { nested: 'x' } }],
      ['an array value', { k: ['x'] }],
      ['a control character in a value', { k: 'a\nb' }],
      ['a control character in a key', { 'k\u0000': 'v' }],
      ['a bidirectional override in a value', { k: 'a‮b' }],
      ['a __proto__ key', JSON.parse('{"__proto__":"x"}')],
      ['a constructor key', { constructor: 'x' }],
      ['a prototype key', { prototype: 'x' }],
      // A key an ordinary object already has shadows a method its next reader calls: `${metadata}` throws, `metadata.hasOwnProperty` is a string.
      ['a toString key', { toString: 'x' }],
      ['a valueOf key', { valueOf: 'x' }],
      ['a hasOwnProperty key', { hasOwnProperty: 'x' }],
    ])('refuses %s', (_label, metadata) => {
      // @ts-expect-error deliberately the wrong type
      expect(refusedWith(() => paymentSessionBody(payment({ metadata })))).toBe('invalid_metadata');
    });
  });

  describe('customerEmail', () => {
    it.each(['not-an-email', 'a@b', 'a b@example.com', '@example.com', 'a@@example.com', 'a@example.com\n', `${'a'.repeat(250)}@b.co`, '', 'a@example.com b@example.com'])('refuses %j', (customerEmail) => {
      expect(refusedWith(() => paymentSessionBody(payment({ customerEmail })))).toBe('invalid_email');
    });

    it('refuses what is not a string', () => {
      // @ts-expect-error deliberately the wrong type
      expect(refusedWith(() => paymentSessionBody(payment({ customerEmail: 42 })))).toBe('invalid_email');
      // @ts-expect-error deliberately the wrong type
      expect(refusedWith(() => paymentSessionBody(payment({ customerEmail: null })))).toBe('invalid_email');
    });
  });

  it('refuses an input that is not an object at all', () => {
    for (const input of [undefined, null, 'x', 5, []]) {
      // @ts-expect-error deliberately the wrong type
      expect(refusedWith(() => paymentSessionBody(input))).toBe('invalid_option');
    }
  });

  it('puts nothing the caller passed into the error: not the name, not the URL', () => {
    const error = refusal(() => paymentSessionBody(payment({ successUrl: 'http://secret-host.example/x?token=SECRET-TOKEN' })));
    expect(`${error.message} ${error.code} ${JSON.stringify(error)}`).not.toMatch(/SECRET|secret-host/);
  });
});

describe('subscriptionSessionBody', () => {
  it('builds the AI-plan body of the contract (5.5) with the wire\'s own names', () => {
    expect(subscriptionSessionBody(subscription())).toEqual({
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

  it('sends the interval count and quantity it is given', () => {
    const body = subscriptionSessionBody(subscription({ interval: 'week', intervalCount: 2, quantity: 5, currency: 'EUR', customerEmail: 'ana@example.com' }));
    expect(body).toMatchObject({ interval: 'week', interval_count: 2, quantity: 5, currency: 'eur', customer_email: 'ana@example.com' });
  });

  it('never sends the options the documentation says belong to catalogue prices', () => {
    // @ts-expect-error not part of the input: extra keys must not reach the wire
    const body = subscriptionSessionBody({ ...subscription(), trialPeriodDays: 7, trial_period_days: 7, passFeesToCustomer: true, pass_fees_to_customer: true, customer_id: 'cus_abcdef12', price_id: 'price_abcdef12' });
    expect(Object.keys(body).sort()).toEqual(['amount_cents', 'cancel_url', 'currency', 'interval', 'interval_count', 'metadata', 'name', 'quantity', 'success_url']);
  });

  it.each(['day', 'week', 'month', 'year'] as const)('accepts the interval %s', (interval) => {
    expect(subscriptionSessionBody(subscription({ interval })).interval).toBe(interval);
  });

  it.each([
    ['the product endpoint\'s vocabulary', 'monthly'],
    ['another vocabulary', 'annual'],
    ['quarterly', 'quarterly'],
    ['upper case', 'MONTH'],
    ['plural', 'months'],
    ['empty', ''],
    ['a number', 1],
    ['null', null],
    ['undefined', undefined],
  ])('refuses %s as an interval', (_label, interval) => {
    // @ts-expect-error deliberately the wrong type
    expect(refusedWith(() => subscriptionSessionBody(subscription({ interval })))).toBe('invalid_interval');
  });

  it.each([
    ['zero', 0],
    ['53', 53],
    ['a fraction', 1.5],
    ['a string', '2'],
    ['a negative', -1],
    ['NaN', Number.NaN],
  ])('refuses %s as an interval count', (_label, intervalCount) => {
    // @ts-expect-error deliberately the wrong type
    expect(refusedWith(() => subscriptionSessionBody(subscription({ intervalCount })))).toBe('invalid_interval_count');
  });

  it('accepts the interval counts 1 and 52', () => {
    expect(subscriptionSessionBody(subscription({ intervalCount: 1 })).interval_count).toBe(1);
    expect(subscriptionSessionBody(subscription({ intervalCount: 52 })).interval_count).toBe(52);
  });

  it.each([
    ['zero', 0],
    ['1001', 1001],
    ['a fraction', 2.5],
    ['a string', '1'],
  ])('refuses %s as a quantity', (_label, quantity) => {
    // @ts-expect-error deliberately the wrong type
    expect(refusedWith(() => subscriptionSessionBody(subscription({ quantity })))).toBe('invalid_quantity');
  });

  it('applies the same rules to amount, currency, name, URLs, metadata and email as a payment does', () => {
    expect(refusedWith(() => subscriptionSessionBody(subscription({ amount: 0 })))).toBe('invalid_amount');
    expect(refusedWith(() => subscriptionSessionBody(subscription({ amount: MAX_AMOUNT + 1 })))).toBe('invalid_amount');
    expect(refusedWith(() => subscriptionSessionBody(subscription({ currency: 'dollars' })))).toBe('invalid_currency');
    expect(refusedWith(() => subscriptionSessionBody(subscription({ name: '' })))).toBe('invalid_name');
    expect(refusedWith(() => subscriptionSessionBody(subscription({ name: 'Plus\nPlan' })))).toBe('invalid_name');
    expect(refusedWith(() => subscriptionSessionBody(subscription({ successUrl: 'http://app.example.com/' })))).toBe('invalid_url');
    expect(refusedWith(() => subscriptionSessionBody(subscription({ cancelUrl: 'https://app.example.com/?x=%7BCHECKOUT_SESSION_ID%7D' })))).toBe('invalid_url');
    // @ts-expect-error deliberately the wrong type
    expect(refusedWith(() => subscriptionSessionBody(subscription({ metadata: { k: 1 } })))).toBe('invalid_metadata');
    expect(refusedWith(() => subscriptionSessionBody(subscription({ customerEmail: 'nope' })))).toBe('invalid_email');
  });

  it('refuses an input that is not an object', () => {
    // @ts-expect-error deliberately the wrong type
    expect(refusedWith(() => subscriptionSessionBody(undefined))).toBe('invalid_option');
  });
});

describe('refundBody', () => {
  const bySession: CreateRefundInput = { sessionId: FIXTURE_IDS.session };
  const byIntent: CreateRefundInput = { paymentIntentId: FIXTURE_IDS.paymentIntent };

  it('refunds a session in full when no amount is given', () => {
    expect(refundBody(bySession)).toEqual({ session_id: FIXTURE_IDS.session });
  });

  it('refunds a payment intent', () => {
    expect(refundBody(byIntent)).toEqual({ payment_intent: FIXTURE_IDS.paymentIntent });
  });

  it('sends a partial amount and a reason when given', () => {
    expect(refundBody({ ...bySession, amount: 500, reason: 'requested_by_customer' })).toEqual({ session_id: FIXTURE_IDS.session, amount: 500, reason: 'requested_by_customer' });
    for (const reason of ['duplicate', 'fraudulent', 'requested_by_customer'] as const) expect(refundBody({ ...byIntent, reason }).reason).toBe(reason);
  });

  it('wants exactly one of the two targets: both is as wrong as neither', () => {
    // @ts-expect-error both targets: the OpenAPI's oneOf forbids it
    expect(refusedWith(() => refundBody({ sessionId: FIXTURE_IDS.session, paymentIntentId: FIXTURE_IDS.paymentIntent }))).toBe('invalid_refund_target');
    // @ts-expect-error no target
    expect(refusedWith(() => refundBody({ amount: 100 }))).toBe('invalid_refund_target');
    // @ts-expect-error no target
    expect(refusedWith(() => refundBody({}))).toBe('invalid_refund_target');
  });

  it('checks the kind of each id', () => {
    expect(refusedWith(() => refundBody({ sessionId: FIXTURE_IDS.paymentIntent }))).toBe('invalid_id');
    expect(refusedWith(() => refundBody({ paymentIntentId: FIXTURE_IDS.session }))).toBe('invalid_id');
    expect(refusedWith(() => refundBody({ sessionId: 'cs_x' }))).toBe('invalid_id');
    expect(refusedWith(() => refundBody({ sessionId: 'cs_abcdef12\n' }))).toBe('invalid_id');
    expect(refusedWith(() => refundBody({ paymentIntentId: 'pi_../../x' }))).toBe('invalid_id');
  });

  it('accepts the refund of a whole session at its largest: the largest amount times the largest quantity', () => {
    // A session can hold 1000 of an item at MAX_AMOUNT each, so a refund may exceed the largest single amount.
    expect(refundBody({ ...bySession, amount: MAX_AMOUNT + 1 }).amount).toBe(100_000_000);
    expect(refundBody({ ...bySession, amount: 99_999_999_000 }).amount).toBe(99_999_999_000);
  });

  it.each([
    ['zero', 0],
    ['a negative', -5],
    ['a fraction', 10.5],
    ['a string', '10'],
    ['NaN', Number.NaN],
    ['beyond any session', 99_999_999_001],
  ])('refuses %s as an amount', (_label, amount) => {
    // @ts-expect-error deliberately the wrong type
    expect(refusedWith(() => refundBody({ ...bySession, amount }))).toBe('invalid_amount');
  });

  it.each(['', 'DUPLICATE', 'other', 'requested', 5, null])('refuses %j as a reason', (reason) => {
    // @ts-expect-error deliberately the wrong type
    expect(refusedWith(() => refundBody({ ...bySession, reason }))).toBe('invalid_refund_reason');
  });

  it('refuses an input that is not an object', () => {
    // @ts-expect-error deliberately the wrong type
    expect(refusedWith(() => refundBody(null))).toBe('invalid_option');
  });
});

describe('cancelBody', () => {
  it('spells out the default: the end of the period', () => {
    expect(cancelBody({})).toEqual({ at_period_end: true });
    expect(cancelBody({ atPeriodEnd: true })).toEqual({ at_period_end: true });
  });

  it('ends the subscription now only when told to, explicitly', () => {
    expect(cancelBody({ atPeriodEnd: false })).toEqual({ at_period_end: false });
  });

  it.each(['false', 0, 1, {}])('refuses %j: only a boolean decides whether access ends now', (atPeriodEnd) => {
    // @ts-expect-error deliberately the wrong type
    expect(refusedWith(() => cancelBody({ atPeriodEnd }))).toBe('invalid_option');
  });

  it('refuses options that are not an object', () => {
    // @ts-expect-error deliberately the wrong type
    expect(refusedWith(() => cancelBody(undefined))).toBe('invalid_option');
  });
});

describe('ids that become path segments', () => {
  it('returns a valid id unchanged', () => {
    expect(requireSessionId('getPaymentSession', FIXTURE_IDS.session)).toBe(FIXTURE_IDS.session);
    expect(requireSubscriptionId('getSubscription', FIXTURE_IDS.subscription)).toBe(FIXTURE_IDS.subscription);
  });

  it.each([
    ['another kind', FIXTURE_IDS.subscription],
    ['a path traversal', 'cs_../../v1/refunds'],
    ['a query', 'cs_abcdef12?x=1'],
    ['a newline', 'cs_abcdef12\n'],
    ['empty', ''],
    ['a number', 12345678],
    ['null', null],
  ])('refuses %s as a session id, naming the endpoint but not the value', (_label, value) => {
    const error = refusal(() => requireSessionId('getPaymentSession', value));
    expect([error.kind, error.status, error.code, error.endpoint]).toEqual(['rejected', null, 'invalid_id', 'getPaymentSession']);
    expect(error.message).not.toContain('traversal');
  });

  it('refuses a session id as a subscription id', () => {
    expect(refusedWith(() => requireSubscriptionId('resumeSubscription', FIXTURE_IDS.session))).toBe('invalid_id');
  });
});
