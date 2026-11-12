import { describe, expect, it } from 'vitest';
import { CORE_WEBHOOK_EVENTS, HANDYPAY_EVENT_TYPES, isFreshEvent, isHandyPayEventType, REQUIRED_WEBHOOK_EVENTS, parseHandyPayEvent, subjectOf, type EventSubject, type HandyPayEvent, type HandyPayEventType } from './events';
import { eventFixture, FIXTURE_IDS, passthroughCompletedEvent, type EventShape } from './testkit';

const SHAPES: readonly EventShape[] = ['object', 'flat'];
const text = (event: unknown) => JSON.stringify(event);

/** An envelope that parses, with one part replaced. */
function envelope(overrides: Record<string, unknown>): string {
  return text({ id: 'evt_abcdef12', type: 'checkout.session.completed', created: 1793448000, data: { object: { id: 'cs_abcdef12' } }, ...overrides });
}

/** The event a body parses to, without the `ok` flag. */
function parsedEvent(body: string): HandyPayEvent {
  const parsed = parseHandyPayEvent(body);
  if (!parsed.ok) throw new Error(`expected an event, got ${parsed.reason}`);
  return { id: parsed.id, type: parsed.type, created: parsed.created, data: parsed.data };
}

// Amendment A3: one list for the registration scripts, the runbook and the health poll.
describe('the webhook registration lists', () => {
  it('REQUIRED_WEBHOOK_EVENTS covers hosted checkout plus embedded PaymentIntent settlement', () => {
    expect([...REQUIRED_WEBHOOK_EVENTS].sort()).toEqual(
      [
        'charge.dispute.closed',
        'charge.dispute.created',
        'charge.refunded',
        'checkout.session.async_payment_failed',
        'checkout.session.async_payment_succeeded',
        'checkout.session.completed',
        'checkout.session.expired',
        'customer.subscription.created',
        'customer.subscription.deleted',
        'customer.subscription.updated',
        'invoice.paid',
        'invoice.payment_failed',
        'payment_intent.payment_failed',
        'payment_intent.succeeded',
      ].sort(),
    );
    expect(new Set(REQUIRED_WEBHOOK_EVENTS).size).toBe(14);
  });

  it('CORE_WEBHOOK_EVENTS is exactly the two the health poll insists on', () => {
    expect([...CORE_WEBHOOK_EVENTS]).toEqual(['checkout.session.completed', 'customer.subscription.updated']);
  });

  it('only names event types the parser knows, and the core is part of the required list', () => {
    for (const type of REQUIRED_WEBHOOK_EVENTS) expect(isHandyPayEventType(type)).toBe(true);
    for (const type of CORE_WEBHOOK_EVENTS) expect(REQUIRED_WEBHOOK_EVENTS).toContain(type);
  });
});

// Amendment A10: the signed `created` is the only freshness evidence.
describe('isFreshEvent', () => {
  const NOW_MS = 1_793_448_000_000;
  const NOW_S = NOW_MS / 1000;
  const DAYS_14 = 14 * 86_400;

  it('accepts an event created now, and one created a day ago', () => {
    expect(isFreshEvent(NOW_S, NOW_MS)).toBe(true);
    expect(isFreshEvent(NOW_S - 86_400, NOW_MS)).toBe(true);
  });

  it('draws the old boundary at exactly 14 days, inclusive', () => {
    expect(isFreshEvent(NOW_S - DAYS_14, NOW_MS)).toBe(true);
    expect(isFreshEvent(NOW_S - DAYS_14 - 1, NOW_MS)).toBe(false);
  });

  it('draws the future boundary at exactly 600 seconds, inclusive', () => {
    expect(isFreshEvent(NOW_S + 600, NOW_MS)).toBe(true);
    expect(isFreshEvent(NOW_S + 601, NOW_MS)).toBe(false);
  });

  it('takes other limits when given', () => {
    expect(isFreshEvent(NOW_S - 61, NOW_MS, 60)).toBe(false);
    expect(isFreshEvent(NOW_S - 60, NOW_MS, 60)).toBe(true);
    expect(isFreshEvent(NOW_S + 11, NOW_MS, DAYS_14, 10)).toBe(false);
    expect(isFreshEvent(NOW_S + 10, NOW_MS, DAYS_14, 10)).toBe(true);
  });

  it.each([NaN, Infinity, -Infinity])('is not fresh when the value is %s', (value) => {
    expect(isFreshEvent(value, NOW_MS)).toBe(false);
    expect(isFreshEvent(NOW_S, value)).toBe(false);
    expect(isFreshEvent(NOW_S, NOW_MS, value)).toBe(false);
    expect(isFreshEvent(NOW_S, NOW_MS, DAYS_14, value)).toBe(false);
  });
});

describe('the event types', () => {
  it('are the 15 of the OpenAPI enum, in its order', () => {
    expect(HANDYPAY_EVENT_TYPES).toEqual([
      'payment_intent.succeeded',
      'payment_intent.payment_failed',
      'checkout.session.completed',
      'checkout.session.expired',
      'checkout.session.async_payment_succeeded',
      'checkout.session.async_payment_failed',
      'customer.subscription.created',
      'customer.subscription.updated',
      'customer.subscription.deleted',
      'invoice.paid',
      'invoice.payment_failed',
      'customer.subscription.trial_will_end',
      'charge.refunded',
      'charge.dispute.created',
      'charge.dispute.closed',
    ]);
    expect(new Set(HANDYPAY_EVENT_TYPES).size).toBe(15);
  });

  it('are recognised exactly, as strings', () => {
    for (const type of HANDYPAY_EVENT_TYPES) expect(isHandyPayEventType(type)).toBe(true);
    for (const value of ['', 'checkout.session.completed ', 'Checkout.Session.Completed', 'invoice.voided', 'charge', null, undefined, 3, {}, ['invoice.paid']]) {
      expect(isHandyPayEventType(value)).toBe(false);
    }
  });
});

describe('parseHandyPayEvent', () => {
  describe.each(HANDYPAY_EVENT_TYPES)('%s', (type) => {
    it.each(SHAPES)('parses the fixture in the %s shape, from text and from bytes', (shape) => {
      const fixture = eventFixture(type, shape);
      for (const raw of [text(fixture), new TextEncoder().encode(text(fixture))]) {
        expect(parseHandyPayEvent(raw)).toEqual({ ok: true, id: fixture.id, type, created: fixture.created, data: fixture.data });
      }
    });
  });

  it('ignores envelope keys it does not know: an event is its four documented fields and the ok flag', () => {
    const parsed = parseHandyPayEvent(envelope({ livemode: false, api_version: '2025-01-01', pending_webhooks: 1 }));
    expect(Object.keys(parsed).sort()).toEqual(['created', 'data', 'id', 'ok', 'type']);
  });

  it('lets the id be read the same way from an event and from an unknown type, for the claim that comes first', () => {
    for (const type of ['checkout.session.completed', 'payout.paid']) {
      const parsed = parseHandyPayEvent(envelope({ type }));
      expect(parsed.ok || parsed.reason === 'unknown_type' ? parsed.id : null).toBe('evt_abcdef12');
    }
  });

  it('accepts a body that starts with a byte-order mark when it arrives as bytes (the signature covers those bytes)', () => {
    const bytes = new TextEncoder().encode(`﻿${envelope({})}`);
    expect(parseHandyPayEvent(bytes).ok).toBe(true);
    // ... but not as a string carrying the character: that is no longer the delivery.
    expect(parseHandyPayEvent(`﻿${envelope({})}`)).toEqual({ ok: false, reason: 'not_json' });
  });

  describe('not_json', () => {
    it.each([
      ['an empty body', ''],
      ['a truncated object', '{"id":"evt_abcdef12"'],
      ['plain words', 'not json at all'],
      ['trailing garbage', `${envelope({})} trailing`],
      ['single quotes', "{'id':'evt_abcdef12'}"],
      ['NaN, which JSON does not have', '{"created":NaN}'],
    ])('%s', (_label, raw) => {
      expect(parseHandyPayEvent(raw)).toEqual({ ok: false, reason: 'not_json' });
    });

    it('bytes that are not UTF-8', () => {
      expect(parseHandyPayEvent(Uint8Array.from([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x7d]))).toEqual({ ok: false, reason: 'not_json' });
    });

    it('bytes that are not UTF-8 even where the JSON around them is perfect: read leniently they would not be what was signed', () => {
      const encoder = new TextEncoder();
      const valid = encoder.encode(envelope({ note: 'x' }));
      expect(parseHandyPayEvent(valid).ok).toBe(true);
      // A lenient decoder turns 0xFF into U+FFFD inside the string and carries on: only a fatal one refuses.
      const at = valid.lastIndexOf(0x78);
      const corrupted = Uint8Array.from([...valid.subarray(0, at), 0xff, ...valid.subarray(at + 1)]);
      expect(parseHandyPayEvent(corrupted)).toEqual({ ok: false, reason: 'not_json' });
    });

    it('nesting so deep the parser gives up', () => {
      expect(parseHandyPayEvent('['.repeat(200_000))).toEqual({ ok: false, reason: 'not_json' });
      expect(parseHandyPayEvent(`{"data":${'{"a":'.repeat(100_000)}1${'}'.repeat(100_000)}}`).ok).toBe(false);
    });

    it('nothing at all', () => {
      // @ts-expect-error deliberately the wrong type
      expect(parseHandyPayEvent(undefined)).toEqual({ ok: false, reason: 'not_json' });
      // @ts-expect-error deliberately the wrong type
      expect(parseHandyPayEvent(12345)).toEqual({ ok: false, reason: 'not_json' });
    });
  });

  describe('not_object', () => {
    it.each([
      ['null', 'null'],
      ['an array of events', `[${envelope({})}]`],
      ['a string', '"evt_abcdef12"'],
      ['a number', '42'],
      ['a boolean', 'true'],
    ])('%s', (_label, raw) => {
      expect(parseHandyPayEvent(raw)).toEqual({ ok: false, reason: 'not_object' });
    });
  });

  describe('bad_id', () => {
    it.each([
      ['a missing id', { id: undefined }],
      ['a number', { id: 12345678 }],
      ['null', { id: null }],
      ['an object', { id: { value: 'evt_abcdef12' } }],
      ['another prefix', { id: 'cs_abcdef12' }],
      ['five characters after the prefix', { id: 'evt_abcde' }],
      ['two hundred and one characters', { id: `evt_${'a'.repeat(201)}` }],
      ['a newline', { id: 'evt_abcdef12\n' }],
      ['a slash', { id: 'evt_abc/def12' }],
      ['a space', { id: 'evt_abc def12' }],
    ])('%s', (_label, overrides) => {
      expect(parseHandyPayEvent(envelope(overrides))).toEqual({ ok: false, reason: 'bad_id' });
    });
  });

  describe('bad_created', () => {
    it.each([
      ['a missing timestamp', { created: undefined }],
      ['a string', { created: '1793448000' }],
      ['a fraction', { created: 1793448000.5 }],
      ['zero', { created: 0 }],
      ['a negative number', { created: -5 }],
      ['milliseconds', { created: 1793448000000 }],
      ['null', { created: null }],
      ['a boolean', { created: true }],
      ['a number no date can hold', { created: 1e20 }],
    ])('%s', (_label, overrides) => {
      expect(parseHandyPayEvent(envelope(overrides))).toEqual({ ok: false, reason: 'bad_created' });
    });
  });

  describe('unknown_type: authenticated, well formed, not ours — distinguishable from garbage', () => {
    it('carries what the caller needs to claim the id, answer 2xx and raise an alert', () => {
      expect(parseHandyPayEvent(envelope({ type: 'invoice.voided' }))).toEqual({
        ok: false,
        reason: 'unknown_type',
        id: 'evt_abcdef12',
        created: 1793448000,
        type: 'invoice.voided',
      });
    });

    it('is reported whatever the data looks like: a type nobody knows has no shape to check', () => {
      for (const data of [undefined, null, 5, [], 'x', { anything: true }]) {
        expect(parseHandyPayEvent(envelope({ type: 'payout.paid', data })), JSON.stringify(data)).toMatchObject({ ok: false, reason: 'unknown_type', type: 'payout.paid' });
      }
    });

    it.each([
      ['a missing type', { type: undefined }],
      ['a number', { type: 7 }],
      ['null', { type: null }],
      ['an object', { type: { name: 'checkout.session.completed' } }],
      ['upper case', { type: 'Checkout.Session.Completed' }],
      ['a trailing space', { type: 'checkout.session.completed ' }],
      ['a line break (log injection)', { type: 'invoice.voided\n{"msg":"forged"}' }],
      ['markup', { type: '<script>alert(1)</script>' }],
      ['81 characters', { type: 'a'.repeat(81) }],
    ])('labels %s as "malformed" so it is safe to log', (_label, overrides) => {
      expect(parseHandyPayEvent(envelope(overrides))).toMatchObject({ ok: false, reason: 'unknown_type', type: 'malformed' });
    });

    it('keeps a long but well formed type label up to 80 characters', () => {
      const type = `custom.${'a'.repeat(73)}`;
      expect(parseHandyPayEvent(envelope({ type }))).toMatchObject({ reason: 'unknown_type', type });
    });
  });

  describe('bad_data', () => {
    it.each([
      ['missing', { data: undefined }],
      ['null', { data: null }],
      ['an array', { data: [{ object: { id: 'cs_abcdef12' } }] }],
      ['a string', { data: 'cs_abcdef12' }],
      ['a number', { data: 5 }],
      ['a boolean', { data: true }],
    ])('a known type whose data is %s', (_label, overrides) => {
      expect(parseHandyPayEvent(envelope(overrides))).toEqual({ ok: false, reason: 'bad_data' });
    });

    it('accepts an empty object: what is missing from it is the extractors\' business', () => {
      expect(parseHandyPayEvent(envelope({ data: {} })).ok).toBe(true);
    });
  });

  it('reports the first problem in a fixed order: id, created, type, data', () => {
    const everythingWrong = { id: 'x', created: 'y', type: 'z', data: 1 };
    expect(parseHandyPayEvent(text(everythingWrong))).toEqual({ ok: false, reason: 'bad_id' });
    expect(parseHandyPayEvent(text({ ...everythingWrong, id: 'evt_abcdef12' }))).toEqual({ ok: false, reason: 'bad_created' });
    expect(parseHandyPayEvent(text({ ...everythingWrong, id: 'evt_abcdef12', created: 1793448000 }))).toMatchObject({ reason: 'unknown_type' });
    expect(parseHandyPayEvent(text({ ...everythingWrong, id: 'evt_abcdef12', created: 1793448000, type: 'charge.refunded' }))).toEqual({ ok: false, reason: 'bad_data' });
  });

  it('keeps a hostile "__proto__" key in data as plain data and pollutes nothing', () => {
    const parsed = parseHandyPayEvent(envelope({ data: JSON.parse('{"__proto__":{"polluted":"yes"},"object":{"id":"cs_abcdef12"}}') }));
    expect(parsed.ok).toBe(true);
    const probe: Record<string, unknown> = {};
    expect(probe.polluted).toBeUndefined();
    if (parsed.ok) expect(subjectOf(parsed).sessionId).toBe('cs_abcdef12');
  });
});

const NONE = { sessionId: null, subscriptionId: null, paymentIntentId: null, disputeId: null, chargeId: null };

/** What the fixtures of every type must yield, the same in both shapes. */
const EXPECTED: Record<HandyPayEventType, { ids: Partial<typeof NONE>; metadata: Record<string, string> }> = {
  'checkout.session.completed': {
    ids: { sessionId: FIXTURE_IDS.session, paymentIntentId: FIXTURE_IDS.paymentIntent },
    metadata: { purpose: 'ai_credits', order_id: FIXTURE_IDS.order },
  },
  'checkout.session.expired': { ids: { sessionId: FIXTURE_IDS.session }, metadata: { purpose: 'ai_credits', order_id: FIXTURE_IDS.order } },
  'checkout.session.async_payment_succeeded': {
    ids: { sessionId: FIXTURE_IDS.adSession, paymentIntentId: FIXTURE_IDS.adPaymentIntent },
    metadata: { purpose: 'ad_deposit', ad_payment_id: FIXTURE_IDS.adPayment },
  },
  'checkout.session.async_payment_failed': { ids: { sessionId: FIXTURE_IDS.adSession }, metadata: { purpose: 'ad_deposit', ad_payment_id: FIXTURE_IDS.adPayment } },
  'payment_intent.succeeded': { ids: { paymentIntentId: FIXTURE_IDS.paymentIntent }, metadata: { order_id: FIXTURE_IDS.order } },
  'payment_intent.payment_failed': { ids: { paymentIntentId: FIXTURE_IDS.paymentIntent }, metadata: { order_id: FIXTURE_IDS.order } },
  'customer.subscription.created': {
    ids: { subscriptionId: FIXTURE_IDS.subscription },
    metadata: { purpose: 'ai_subscription', user_id: FIXTURE_IDS.user, plan_id: FIXTURE_IDS.plan },
  },
  'customer.subscription.updated': {
    ids: { subscriptionId: FIXTURE_IDS.cancelScheduledSubscription },
    metadata: { purpose: 'ai_subscription', user_id: FIXTURE_IDS.user, plan_id: FIXTURE_IDS.plan },
  },
  'customer.subscription.deleted': {
    ids: { subscriptionId: FIXTURE_IDS.canceledSubscription },
    metadata: { purpose: 'ai_subscription', user_id: FIXTURE_IDS.user, plan_id: FIXTURE_IDS.plan },
  },
  'customer.subscription.trial_will_end': {
    ids: { subscriptionId: FIXTURE_IDS.subscription },
    metadata: { purpose: 'ai_subscription', user_id: FIXTURE_IDS.user, plan_id: FIXTURE_IDS.plan },
  },
  // An invoice's own id (in_…) is not any kind we follow; the subscription it bills is.
  'invoice.paid': { ids: { subscriptionId: FIXTURE_IDS.subscription }, metadata: {} },
  'invoice.payment_failed': { ids: { subscriptionId: FIXTURE_IDS.pastDueSubscription }, metadata: {} },
  'charge.refunded': { ids: { chargeId: FIXTURE_IDS.charge, paymentIntentId: FIXTURE_IDS.adPaymentIntent }, metadata: {} },
  'charge.dispute.created': {
    ids: { disputeId: FIXTURE_IDS.dispute, paymentIntentId: FIXTURE_IDS.adPaymentIntent, chargeId: FIXTURE_IDS.charge },
    metadata: {},
  },
  'charge.dispute.closed': {
    ids: { disputeId: FIXTURE_IDS.dispute, paymentIntentId: FIXTURE_IDS.adPaymentIntent, chargeId: FIXTURE_IDS.charge },
    metadata: {},
  },
};

/** An event around raw `data`, as parseHandyPayEvent would hand it over. */
const around = (data: Record<string, unknown>): Pick<HandyPayEvent, 'data'> => ({ data });

describe('subjectOf', () => {
  describe.each(HANDYPAY_EVENT_TYPES)('%s', (type) => {
    it.each(SHAPES)('names the same objects in the %s shape', (shape) => {
      const subject = subjectOf(parsedEvent(text(eventFixture(type, shape))));
      expect(subject).toEqual({ ...NONE, ...EXPECTED[type].ids, metadata: EXPECTED[type].metadata });
    });
  });

  it('tolerates the extra keys of a Stripe passthrough session (object, mode, client_reference_id)', () => {
    const subject = subjectOf(parsedEvent(text(passthroughCompletedEvent())));
    expect(subject).toEqual({ ...NONE, sessionId: FIXTURE_IDS.session, paymentIntentId: FIXTURE_IDS.paymentIntent, metadata: EXPECTED['checkout.session.completed'].metadata });
  });

  it('reads a flat Stripe-native resource, whose `object` is a STRING and not a wrapper', () => {
    const subject = subjectOf(around({ object: 'checkout.session', id: FIXTURE_IDS.session, payment_intent: FIXTURE_IDS.paymentIntent, metadata: { order_id: FIXTURE_IDS.order } }));
    expect(subject).toEqual({ ...NONE, sessionId: FIXTURE_IDS.session, paymentIntentId: FIXTURE_IDS.paymentIntent, metadata: { order_id: FIXTURE_IDS.order } });
  });

  it('reads a summary object (candidate C) that names its session and intent with _id spellings', () => {
    const subject = subjectOf(
      around({ session_id: FIXTURE_IDS.session, payment_intent_id: FIXTURE_IDS.paymentIntent, subscription_id: FIXTURE_IDS.subscription, amount: 1999, currency: 'usd', customer_email: 'a@example.com', metadata: { order_id: FIXTURE_IDS.order } }),
    );
    expect(subject).toEqual({ ...NONE, sessionId: FIXTURE_IDS.session, paymentIntentId: FIXTURE_IDS.paymentIntent, subscriptionId: FIXTURE_IDS.subscription, metadata: { order_id: FIXTURE_IDS.order } });
  });

  it('uses the wrapper when `object` is a plain object and ignores its siblings', () => {
    const subject = subjectOf(around({ object: { id: 'cs_inside12345' }, id: 'cs_outside1234', payment_intent: FIXTURE_IDS.paymentIntent }));
    expect(subject.sessionId).toBe('cs_inside12345');
    expect(subject.paymentIntentId).toBeNull();
  });

  it.each([
    ['an array', ['cs_abcdef12']],
    ['null', null],
    ['a string', 'checkout.session'],
    ['a number', 7],
    ['a boolean', true],
  ])('falls back to data itself when `object` is %s', (_label, wrapper) => {
    expect(subjectOf(around({ object: wrapper, id: FIXTURE_IDS.session })).sessionId).toBe(FIXTURE_IDS.session);
  });

  it('prefers the resource\'s own id over a field that names another object of the same kind', () => {
    expect(subjectOf(around({ id: 'sub_aaaaaa1', subscription: 'sub_bbbbbb2' })).subscriptionId).toBe('sub_aaaaaa1');
  });

  it('tells the kinds apart by prefix: a pi_ resource is not a session', () => {
    expect(subjectOf(around({ id: FIXTURE_IDS.paymentIntent }))).toEqual({ ...NONE, paymentIntentId: FIXTURE_IDS.paymentIntent, metadata: {} });
    expect(subjectOf(around({ id: FIXTURE_IDS.dispute }))).toEqual({ ...NONE, disputeId: FIXTURE_IDS.dispute, metadata: {} });
    expect(subjectOf(around({ id: FIXTURE_IDS.charge }))).toEqual({ ...NONE, chargeId: FIXTURE_IDS.charge, metadata: {} });
    expect(subjectOf(around({ id: 'in_j0c4lIVc26YwR6e8msvWQF1S' }))).toEqual({ ...NONE, metadata: {} });
  });

  describe('returns null for an id that is not valid', () => {
    it.each([
      ['a newline', 'sub_abcdef12\n'],
      ['a slash', 'sub_abc/def12'],
      ['a path traversal', 'sub_../../x'],
      ['a space', 'sub_abc def12'],
      ['too short', 'sub_abcde'],
      ['too long', `sub_${'a'.repeat(201)}`],
      ['another kind', 'cs_abcdef12'],
      ['upper-case prefix', 'SUB_abcdef12'],
      ['a number', 123456789],
      ['an object', { id: 'sub_abcdef12' }],
      ['an array', ['sub_abcdef12']],
      ['null', null],
    ])('%s', (_label, value) => {
      expect(subjectOf(around({ subscription: value, subscription_id: value })).subscriptionId).toBeNull();
      expect(subjectOf(around({ id: value })).subscriptionId).toBeNull();
    });
  });

  it('does not take an id for the wrong slot', () => {
    const subject = subjectOf(around({ subscription: 'cs_abcdef12', payment_intent: 'sub_abcdef12', charge: 'pi_abcdef12', dispute: 'cus_abcdef12', session_id: 'dp_abcdef12' }));
    expect(subject).toEqual({ ...NONE, metadata: {} });
  });

  describe('metadata', () => {
    it('is empty when absent or not an object', () => {
      for (const metadata of [undefined, null, 'order_id=1', 5, ['a'], [['a', 'b']]]) {
        expect(subjectOf(around({ id: FIXTURE_IDS.session, metadata })).metadata, JSON.stringify(metadata)).toEqual({});
      }
    });

    it('keeps only string values and drops numbers, booleans, nulls, arrays and objects', () => {
      const subject = subjectOf(around({ metadata: { order_id: FIXTURE_IDS.order, n: 1, flag: true, nothing: null, list: ['a'], nested: { x: 'y' } } }));
      expect(subject.metadata).toEqual({ order_id: FIXTURE_IDS.order });
    });

    it('keeps at most 50 entries, none with a key over 40 characters or a value over 500', () => {
      const raw: Record<string, string> = { ['k'.repeat(41)]: 'long key', long_value: 'v'.repeat(501), fine: 'ok' };
      for (let index = 0; index < 100; index += 1) raw[`extra_${index}`] = 'x';
      const metadata = subjectOf(around({ metadata: raw })).metadata;
      expect(Object.keys(metadata)).toHaveLength(50);
      expect(metadata.fine).toBe('ok');
      expect(metadata.long_value).toBeUndefined();
      expect(metadata['k'.repeat(41)]).toBeUndefined();
    });

    it('drops __proto__, constructor and prototype keys', () => {
      const hostile = subjectOf(around({ metadata: JSON.parse('{"__proto__":"x","constructor":"y","prototype":"z","order_id":"o"}') }));
      expect(hostile.metadata).toEqual({ order_id: 'o' });
      expect(Object.getPrototypeOf(hostile.metadata)).toBe(Object.prototype);
    });
  });

  describe('hostile payloads', () => {
    it('never reads a property from the prototype', () => {
      const inherited = Object.create({ id: 'cs_inherited123', subscription: 'sub_inherited1', payment_intent: 'pi_inherited12', metadata: { stolen: 'yes' } });
      expect(subjectOf(around(inherited))).toEqual({ ...NONE, metadata: {} });
      const wrapped = Object.create({ object: { id: 'cs_inherited123' } });
      wrapped.id = 'cs_own1234567';
      expect(subjectOf(around(wrapped)).sessionId).toBe('cs_own1234567');
    });

    it('survives __proto__, constructor and prototype as keys of data and of the resource', () => {
      const data = JSON.parse('{"__proto__":{"id":"cs_hostile1234"},"constructor":{"id":"cs_hostile1234"},"prototype":"x","object":{"__proto__":{"id":"cs_hostile1234"},"id":"cs_real1234567"}}');
      const subject = subjectOf(around(data));
      expect(subject.sessionId).toBe('cs_real1234567');
      const probe: Record<string, unknown> = {};
      expect(probe.id).toBeUndefined();
    });

    it('survives numbers where strings are expected and strings where objects are', () => {
      const subject = subjectOf(around({ id: 12345678, session_id: 99999999, subscription: 1, payment_intent: true, charge: [], dispute: {}, metadata: 'x' }));
      expect(subject).toEqual({ ...NONE, metadata: {} });
    });

    it('survives nested arrays and deep objects', () => {
      let nested: unknown = 'sub_deep1234567';
      for (let level = 0; level < 5_000; level += 1) nested = [nested];
      expect(subjectOf(around({ object: { id: nested, subscription: nested, metadata: nested } }))).toEqual({ ...NONE, metadata: {} });
    });

    it('survives a megabyte of metadata', () => {
      const huge: Record<string, string> = {};
      for (let index = 0; index < 30_000; index += 1) huge[`key_${index}`] = 'v'.repeat(30);
      expect(Object.keys(subjectOf(around({ id: FIXTURE_IDS.session, metadata: huge })).metadata)).toHaveLength(50);
    });

    it('survives an empty object, and a null-prototype one', () => {
      expect(subjectOf(around({}))).toEqual({ ...NONE, metadata: {} });
      expect(subjectOf(around(Object.create(null)))).toEqual({ ...NONE, metadata: {} });
    });

    it('returns a subject of the declared shape for every input', () => {
      const keys: (keyof EventSubject)[] = ['sessionId', 'subscriptionId', 'paymentIntentId', 'disputeId', 'chargeId', 'metadata'];
      for (const data of [{}, { object: {} }, { object: null }, { id: 'cs_abcdef12' }]) {
        expect(Object.keys(subjectOf(around(data))).sort()).toEqual([...keys].sort());
      }
    });
  });
});
