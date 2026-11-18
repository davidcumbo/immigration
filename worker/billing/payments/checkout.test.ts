import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandyPayClient } from '../handypay/client';
import { TEST_API_KEY, TEST_LIVE_API_KEY, TEST_WEBHOOK_SECRET, TRUSTED_CHECKOUT_ORIGIN, type FakeFault } from '../handypay/testkit';
import { createCardCheckout, type CheckoutOutcome, type CheckoutPrincipal, type CheckoutRequest } from './checkout';
import { ADS_RETURN_TARGET, returnTargetFor } from './gate';
import { MEMBER_ID, paymentsHarness, rpcOk, rpcRaise, type PaymentsHarness, type PaymentsHarnessOptions, type RpcScript } from './testkit';

const CHECKOUT = '11111111-2222-4333-8444-555555555555';
const PACK = '7c9e6679-7425-40de-944b-e07fc1f90ae7';
const PLAN = 'a1d4f6b2-9c3e-4e57-b8a0-2f6d1c8e7b35';
const ACCOUNT = 'e5b0c3a7-2d14-4f9a-a6c8-91b7d3f0e254';
const BOOKING = 'fc361d42-f6d2-4f12-bfe2-2ac797fedfd0';

const MAIN = returnTargetFor(new URL('https://immitrip.com/api/credits/checkout')) ?? ADS_RETURN_TARGET;
const WWW = returnTargetFor(new URL('https://www.immitrip.com/api/credits/checkout')) ?? ADS_RETURN_TARGET;
const BOOKING_RETURN = returnTargetFor(new URL('https://immitrip.com/api/bookings/checkout')) ?? ADS_RETURN_TARGET;

const PACK_REQUEST: CheckoutRequest = { purpose: 'credit_pack', itemId: PACK };
const PLAN_REQUEST: CheckoutRequest = { purpose: 'ai_plan', itemId: PLAN };
const ADS_REQUEST: CheckoutRequest = { purpose: 'ad_deposit', accountId: ACCOUNT, amountMinor: 5000 };
const BOOKING_REQUEST: CheckoutRequest = { purpose: 'service_booking', itemId: BOOKING };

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

const principal = (): CheckoutPrincipal => ({ userId: MEMBER_ID, accessToken: h.member.token });

/** What payment_begin_checkout answers for a fresh attempt at each purpose. */
const BEGIN = {
  credit_pack: { checkout_id: CHECKOUT, purpose: 'credit_pack', amount_minor: 1499, currency: 'usd', livemode: false, name_key: 'ai_credits', snapshot: { credits: 75 }, reused: false, checkout_url: null },
  ai_plan: {
    checkout_id: CHECKOUT,
    purpose: 'ai_plan',
    amount_minor: 1500,
    currency: 'usd',
    livemode: false,
    name_key: 'ai_plus',
    snapshot: { tier: 'plus', interval: 'month', interval_count: 1, included_credits: 0 },
    reused: false,
    checkout_url: null,
  },
  ad_deposit: { checkout_id: CHECKOUT, purpose: 'ad_deposit', amount_minor: 5000, currency: 'usd', livemode: false, name_key: 'ads_balance', snapshot: {}, reused: false, checkout_url: null },
  service_booking: {
    checkout_id: CHECKOUT,
    purpose: 'service_booking',
    amount_minor: 5600,
    currency: 'usd',
    livemode: false,
    name_key: 'service_booking',
    snapshot: { booking_id: BOOKING },
    reused: false,
    checkout_url: null,
  },
} as const;

/** The database: a fresh `creating` row, the attach that works, the failure marker, the health counter. Each test then changes the one answer it is about. */
function database(begin: RpcScript = rpcOk(BEGIN.credit_pack)): void {
  h.rpc.script('payment_begin_checkout', begin);
  h.rpc.script('payment_begin_service_booking_checkout', begin);
  h.rpc.script('payment_attach_session', rpcOk({ ok: true, status: 'open' }));
  h.rpc.script('payment_attach_payment_intent', rpcOk({ ok: true, status: 'open' }));
  h.rpc.script('payment_fail_checkout', rpcOk({ ok: true, status: 'failed' }));
  h.rpc.script('payment_record_provider_failure', rpcOk({ ok: true, status: 'ok', degraded_until: null }));
  h.rpc.script('payment_resolve_subject', rpcOk({ found: false }));
  h.rpc.script('payment_apply_session', rpcOk({ ok: true, result: 'not_paid' }));
  h.rpc.script('payment_apply_payment_intent', rpcOk({ ok: true, result: 'not_paid' }));
}

function created(outcome: CheckoutOutcome): Extract<CheckoutOutcome, { ok: true }>['value'] {
  if (!outcome.ok) throw new Error(`expected a checkout, got ${outcome.code} ${outcome.status}`);
  return outcome.value;
}

function hosted(outcome: CheckoutOutcome): { mode: 'hosted'; url: string; checkout_id: string; reused: boolean } {
  const value = created(outcome);
  if (value.mode !== 'hosted') throw new Error(`expected hosted checkout, got ${value.mode}`);
  return value;
}

const posts = (): { operation: string; body: Record<string, unknown> }[] =>
  h.handypay.requests.filter((request) => request.method === 'POST').map((request) => ({ operation: request.operation, body: request.body as Record<string, unknown> }));

const failedWith = (): unknown[] => h.rpc.callsOf('payment_fail_checkout').map((call) => [call.args.p_checkout_id, call.args.p_code]);
const providerFailures = (): unknown[][] => h.rpc.callsOf('payment_record_provider_failure').map((call) => [call.args.p_code, call.args.p_retry_seconds]);

describe('a card checkout, end to end', () => {
  it('begins as the member, creates the session at HandyPay, attaches it with the service key, and only then returns the URL', async () => {
    start({ injectHandyPayFetch: false });
    database();
    const value = hosted(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN));

    expect(value.reused).toBe(false);
    expect(value.checkout_id).toBe(CHECKOUT);
    const session = h.handypay.session(value.url.split('/').at(-1) ?? '');
    expect(value.url).toBe(`${TRUSTED_CHECKOUT_ORIGIN}/c/pay/${session?.id}`);

    const order = h.outbound.map((entry) => entry.url.replace('https://db.test/rest/v1/rpc/', 'rpc:').replace('https://api.handypay.me/api/v1', 'hp:'));
    expect(order).toEqual(['rpc:payment_begin_checkout', 'hp:/payment-sessions', 'rpc:payment_attach_session']);

    const begin = h.rpc.callsOf('payment_begin_checkout')[0];
    expect(begin.credential).toBe('member');
    expect(begin.userId).toBe(MEMBER_ID);
    expect(begin.args).toEqual({ p_purpose: 'credit_pack', p_item_id: PACK, p_livemode: false });
    const attach = h.rpc.callsOf('payment_attach_session')[0];
    expect(attach.credential).toBe('service');
    expect(attach.args).toEqual({ p_checkout_id: CHECKOUT, p_session_id: session?.id, p_checkout_url: value.url });
    expect(h.rpc.callsOf('payment_fail_checkout')).toHaveLength(0);
    expect(logged.some((line) => line.includes('payment_checkout_created'))).toBe(true);
  });

  it('sends HandyPay exactly the documented request: the database\'s price and name, our return URLs, metadata {order_id, purpose}, fees never passed on', async () => {
    start();
    database();
    const hostile = { purpose: 'credit_pack', itemId: PACK, amountMinor: 1, amount: 1, name: 'Visa', customerEmail: 'a@b.test' } as CheckoutRequest;
    hosted(await createCardCheckout(h.env, h.deps, principal(), hostile, MAIN));

    const request = h.handypay.requests[0];
    expect(request.method).toBe('POST');
    expect(request.headers.authorization).toBe(`Bearer ${TEST_API_KEY}`);
    expect(request.body).toEqual({
      line_items: [{ amount: 1499, currency: 'usd', name: 'HIMMIH AI credits - 75', quantity: 1 }],
      success_url: `https://immitrip.com/credits?payment=return&checkout=${CHECKOUT}`,
      cancel_url: `https://immitrip.com/credits?payment=cancelled&checkout=${CHECKOUT}`,
      pass_fees_to_customer: false,
      metadata: { order_id: CHECKOUT, purpose: 'credit_pack' },
    });
    expect(request.bodyText).not.toMatch(/CHECKOUT_SESSION_ID/i);
    expect(request.bodyText).not.toContain('customer_email');
    expect(request.signal.aborted).toBe(false);
  });

  it('a plan is a subscription session: the database\'s tier, interval and price, the plan name from the fixed template', async () => {
    start();
    database(rpcOk(BEGIN.ai_plan));
    created(await createCardCheckout(h.env, h.deps, principal(), PLAN_REQUEST, MAIN));
    expect(posts()).toHaveLength(1);
    expect(posts()[0].operation).toBe('createSubscriptionSession');
    expect(posts()[0].body).toEqual({
      name: 'HIMMIH AI Plus',
      amount_cents: 1500,
      currency: 'usd',
      interval: 'month',
      interval_count: 1,
      quantity: 1,
      success_url: `https://immitrip.com/credits?payment=return&checkout=${CHECKOUT}`,
      cancel_url: `https://immitrip.com/credits?payment=cancelled&checkout=${CHECKOUT}`,
      metadata: { order_id: CHECKOUT, purpose: 'ai_plan' },
    });
    expect(h.rpc.callsOf('payment_begin_checkout')[0].args).toEqual({ p_purpose: 'ai_plan', p_item_id: PLAN, p_livemode: false });
  });

  it('an Ads deposit names the account and the amount, and comes back to the Ads app', async () => {
    start();
    database(rpcOk(BEGIN.ad_deposit));
    created(await createCardCheckout(h.env, h.deps, principal(), ADS_REQUEST, ADS_RETURN_TARGET));
    expect(h.rpc.callsOf('payment_begin_checkout')[0].args).toEqual({ p_purpose: 'ad_deposit', p_ad_account_id: ACCOUNT, p_amount_minor: 5000, p_livemode: false });
    expect(posts()[0].body).toMatchObject({
      line_items: [{ name: 'HIMMIH Ads prepaid balance', amount: 5000, currency: 'usd', quantity: 1 }],
      success_url: `https://ads.immitrip.com/billing?payment=return&checkout=${CHECKOUT}`,
      metadata: { order_id: CHECKOUT, purpose: 'ad_deposit' },
    });
  });

  it('a service booking begins with its own RPC, opens HandyPay hosted checkout, and names the mentoring line item', async () => {
    start({ injectHandyPayFetch: false });
    database(rpcOk(BEGIN.service_booking));
    const value = hosted(await createCardCheckout(h.env, h.deps, principal(), BOOKING_REQUEST, BOOKING_RETURN));
    expect(value.checkout_id).toBe(CHECKOUT);
    expect(h.rpc.callsOf('payment_begin_service_booking_checkout')[0].args).toEqual({
      p_booking_id: BOOKING,
      p_livemode: false,
    });
    expect(h.rpc.callsOf('payment_begin_checkout')).toHaveLength(0);
    expect(posts()[0].body).toMatchObject({
      line_items: [{ name: 'HIMMIH mentoring session', amount: 5600, currency: 'usd', quantity: 1 }],
      metadata: { order_id: CHECKOUT, purpose: 'service_booking' },
    });
  });

  it('comes back to the origin the member started on (www included)', async () => {
    start();
    database(rpcOk(BEGIN.ai_plan));
    created(await createCardCheckout(h.env, h.deps, principal(), PLAN_REQUEST, WWW));
    expect(posts()[0].body.success_url).toBe(`https://www.immitrip.com/credits?payment=return&checkout=${CHECKOUT}`);
  });

  it.each([
    ['a test key', TEST_API_KEY, false],
    ['a live key', TEST_LIVE_API_KEY, true],
  ])('tells the database the mode of the key (%s): p_livemode %s', async (_name, apiKey, livemode) => {
    start({ apiKey });
    database();
    created(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN));
    expect(h.rpc.callsOf('payment_begin_checkout')[0].args.p_livemode).toBe(livemode);
  });

  it('spends the create lane and nothing else', async () => {
    start();
    database();
    created(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN));
    // The member's own share of the lane first (3 per window), then the shared lane (L1-2).
    expect(h.rateLimitAsks.map((ask) => [ask.kind, ask.key, ask.windowSeconds, ask.max, ask.cost])).toEqual([
      ['hp-create-member', MEMBER_ID, 300, 3, 1],
      ['hp-create', 'global', 300, 20, 1],
    ]);
  });

  it('one member cannot take more than three attempts of the create lane in five minutes: the fourth is refused before the database counts it', async () => {
    const used = new Map<string, number>();
    start({ allowRateLimit: (ask) => {
      const key = `${ask.kind}:${ask.key}`;
      used.set(key, (used.get(key) ?? 0) + ask.cost);
      return (used.get(key) ?? 0) <= ask.max;
    } });
    database();
    for (let attempt = 0; attempt < 3; attempt += 1) created(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN));
    h.rpc.calls.length = 0;
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, code: 'rate_limited', status: 429, retryAfter: 300 });
    expect(h.rpc.callsOf('payment_begin_checkout')).toHaveLength(0);
    expect(used.get('hp-create:global')).toBe(3);
  });
});

describe('closed before anything is spent', () => {
  it.each([
    ['no API key', { apiKey: null }],
    ['no webhook secret', { webhookSecret: null }],
  ])('%s: card_unavailable 503 with no database call and no HandyPay call', async (_name, options) => {
    start(options);
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, code: 'card_unavailable', status: 503 });
    expect(h.outbound).toHaveLength(0);
  });

  it.each([
    ['an item id that is not a uuid', { purpose: 'credit_pack', itemId: 'not-a-uuid' }],
    ['an account id that is not a uuid', { purpose: 'ad_deposit', accountId: '1', amountMinor: 5000 }],
    ['a fractional amount', { purpose: 'ad_deposit', accountId: ACCOUNT, amountMinor: 50.5 }],
    ['a zero amount', { purpose: 'ad_deposit', accountId: ACCOUNT, amountMinor: 0 }],
    ['an unknown purpose', { purpose: 'donation', itemId: PACK }],
  ])('%s is invalid_request 400 without any call', async (_name, bad) => {
    start();
    expect(await createCardCheckout(h.env, h.deps, principal(), bad as CheckoutRequest, MAIN)).toEqual({ ok: false, code: 'invalid_request', status: 400 });
    expect(h.outbound).toHaveLength(0);
  });
});

describe('what the database can say at the gate', () => {
  it.each([
    ['card_unavailable', rpcRaise('PT400', 'card_unavailable'), { code: 'card_unavailable', status: 409 }],
    ['an unknown token', rpcRaise('PT400', 'something_new'), { code: 'card_unavailable', status: 409 }],
    ['a refusal without a token', rpcRaise('23514', 'new row violates check'), { code: 'card_unavailable', status: 409 }],
    ['already_subscribed', rpcRaise('PT400', 'already_subscribed'), { code: 'already_subscribed', status: 409 }],
    ['checkout_in_progress', rpcRaise('PT400', 'checkout_in_progress'), { code: 'checkout_in_progress', status: 409 }],
    ['too_many_attempts', rpcRaise('PT400', 'too_many_attempts'), { code: 'rate_limited', status: 429, retryAfter: 3600 }],
    ['invalid_argument', rpcRaise('PT400', 'invalid_argument'), { code: 'invalid_request', status: 400 }],
    ['unauthorized', rpcRaise('42501', 'unauthorized', 403), { code: 'unauthorized', status: 401 }],
    ['not_found', rpcRaise('PT404', 'not_found', 404), { code: 'not_found', status: 404 }],
    ['a database error', rpcRaise('XX000', 'boom', 500), { code: 'provider_unavailable', status: 503 }],
  ])('%s -> %j, with no HandyPay call', async (_name, reply, expected) => {
    start();
    database(reply);
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, ...expected });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.callsOf('payment_attach_session')).toHaveLength(0);
  });

  it.each([
    ['not an object', rpcOk('ok')],
    ['no checkout id', rpcOk({ ...BEGIN.credit_pack, checkout_id: 'x' })],
    ['a fractional amount', rpcOk({ ...BEGIN.credit_pack, amount_minor: 14.99 })],
    ['a zero amount', rpcOk({ ...BEGIN.credit_pack, amount_minor: 0 })],
    ['a currency that is not three letters', rpcOk({ ...BEGIN.credit_pack, currency: 'USD$' })],
    ['an unknown name key', rpcOk({ ...BEGIN.credit_pack, name_key: 'ai_gold' })],
    ['no snapshot', rpcOk({ ...BEGIN.credit_pack, snapshot: null })],
    ['a stale attempt with a session id that is not one', rpcOk({ needs_verify: true, checkout_id: CHECKOUT, provider_session_id: 'sub_X1234567', checkout_url: null })],
  ])('an answer with %s creates nothing', async (_name, reply) => {
    start();
    database(reply);
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('refuses a name the fixed templates cannot make (the row is failed, HandyPay is not asked)', async () => {
    start();
    database(rpcOk({ ...BEGIN.credit_pack, snapshot: {} }));
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, code: 'card_unavailable', status: 409 });
    expect(failedWith()).toEqual([[CHECKOUT, 'name_refused']]);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('refuses a plan whose interval the database did not state', async () => {
    start();
    database(rpcOk({ ...BEGIN.ai_plan, snapshot: { tier: 'plus' } }));
    expect(await createCardCheckout(h.env, h.deps, principal(), PLAN_REQUEST, MAIN)).toEqual({ ok: false, code: 'card_unavailable', status: 409 });
    expect(failedWith()).toEqual([[CHECKOUT, 'snapshot_invalid']]);
    expect(h.handypay.requests).toHaveLength(0);
  });
});

describe('an attempt that is already open', () => {
  it('returns an open pack session again without a HandyPay call or a second attach', async () => {
    start();
    database(rpcOk({ ...BEGIN.credit_pack, reused: true, checkout_url: `${TRUSTED_CHECKOUT_ORIGIN}/c/pay/cs_test_FAKE00000001` }));
    expect(hosted(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN))).toEqual({
      mode: 'hosted',
      url: `${TRUSTED_CHECKOUT_ORIGIN}/c/pay/cs_test_FAKE00000001`,
      checkout_id: CHECKOUT,
      reused: true,
    });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.names()).toEqual(['payment_begin_checkout']);
  });

  it('a plan still returns the open hosted page without a second HandyPay call', async () => {
    start();
    database(rpcOk({ ...BEGIN.ai_plan, reused: true, checkout_url: `${TRUSTED_CHECKOUT_ORIGIN}/c/pay/cs_test_FAKE00000001` }));
    expect(hosted(await createCardCheckout(h.env, h.deps, principal(), PLAN_REQUEST, MAIN))).toEqual({
      mode: 'hosted',
      url: `${TRUSTED_CHECKOUT_ORIGIN}/c/pay/cs_test_FAKE00000001`,
      checkout_id: CHECKOUT,
      reused: true,
    });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.names()).toEqual(['payment_begin_checkout']);
  });

  it.each([
    ['a host the allowlist does not trust', 'https://checkout.evil.example/c/pay/cs_test_X'],
    ['a look-alike host', 'https://checkout.handypay.me.evil.example/c/pay/x'],
    ['no URL at all', null],
  ])('does not follow %s for a plan', async (_name, url) => {
    start();
    database(rpcOk({ ...BEGIN.ai_plan, reused: true, checkout_url: url }));
    expect(await createCardCheckout(h.env, h.deps, principal(), PLAN_REQUEST, MAIN)).toEqual({ ok: false, code: 'provider_unavailable', status: 502 });
    expect(h.handypay.requests).toHaveLength(0);
  });
});

describe('an attempt older than the reuse window is read at HandyPay before anything else (D22)', () => {
  async function staleSession(): Promise<string> {
    const client = createHandyPayClient({ apiKey: TEST_API_KEY, fetch: h.handypay.fetch });
    const session = await client.createPaymentSession({
      lineItems: [{ name: 'HIMMIH AI credits - 75', amount: 1499, currency: 'usd', quantity: 1 }],
      successUrl: 'https://immitrip.com/credits?payment=return',
      cancelUrl: 'https://immitrip.com/credits?payment=cancelled',
      metadata: { order_id: CHECKOUT, purpose: 'credit_pack' },
    });
    h.handypay.requests.length = 0;
    return session.id;
  }
  const stale = (session: string) => ({ needs_verify: true, checkout_id: CHECKOUT, provider_session_id: session, checkout_url: `${TRUSTED_CHECKOUT_ORIGIN}/c/pay/${session}` });
  const resolved = (session: string) =>
    rpcOk({ found: true, checkout_id: CHECKOUT, purpose: 'credit_pack', status: 'open', livemode: false, provider_session_id: session, provider_subscription_id: null, created_at: '2026-11-01T11:00:00Z' });

  it('still open at HandyPay: the same URL again, and no second session', async () => {
    start();
    const session = await staleSession();
    database(rpcOk(stale(session)));
    h.rpc.script('payment_resolve_subject', resolved(session));
    expect(hosted(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN))).toEqual({
      mode: 'hosted',
      url: `${TRUSTED_CHECKOUT_ORIGIN}/c/pay/${session}`,
      checkout_id: CHECKOUT,
      reused: true,
    });
    expect(h.handypay.requests.map((request) => request.operation)).toEqual(['getPaymentSession']);
    expect(h.rpc.callsOf('payment_begin_checkout')).toHaveLength(1);
    expect(h.rateLimitAsks.map((ask) => ask.kind)).toEqual(['hp-create-member', 'hp-confirm-member', 'hp-confirm']);
  });

  it('paid after all: "in progress", the normal completion owns the row, and nothing new is created', async () => {
    start();
    const session = await staleSession();
    h.handypay.pay(session);
    database(rpcOk(stale(session)));
    h.rpc.script('payment_resolve_subject', resolved(session));
    h.rpc.script('payment_apply_session', rpcOk({ ok: true, result: 'completed', purpose: 'credit_pack' }));
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, code: 'checkout_in_progress', status: 409 });
    expect(h.handypay.requests.map((request) => request.operation)).toEqual(['getPaymentSession']);
    expect(h.rpc.callsOf('payment_begin_checkout')).toHaveLength(1);
  });

  it('paid but in review: also "in progress", never a second payment link', async () => {
    start();
    const session = await staleSession();
    h.handypay.pay(session);
    database(rpcOk(stale(session)));
    h.rpc.script('payment_resolve_subject', resolved(session));
    h.rpc.script('payment_apply_session', rpcOk({ ok: false, reason: 'mismatch', review_reason: 'amount_mismatch' }));
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, code: 'checkout_in_progress', status: 409 });
  });

  it('expired at HandyPay: only then a new attempt is begun, once', async () => {
    start();
    const session = await staleSession();
    h.handypay.expire(session);
    let calls = 0;
    database((): ReturnType<typeof rpcOk> => rpcOk((calls += 1) === 1 ? stale(session) : BEGIN.credit_pack));
    h.rpc.script('payment_resolve_subject', resolved(session));
    h.rpc.script('payment_apply_session', rpcOk({ ok: true, result: 'expired' }));
    const value = created(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN));
    expect(value.reused).toBe(false);
    expect(h.rpc.callsOf('payment_begin_checkout')).toHaveLength(2);
    expect(h.handypay.requests.map((request) => request.operation)).toEqual(['getPaymentSession', 'createPaymentSession']);
    expect(h.rpc.callsOf('payment_apply_session')[0].args).toMatchObject({ p_session_status: 'expired' });
  });

  it('a second stale attempt right after an expired one is not guessed at', async () => {
    start();
    const session = await staleSession();
    h.handypay.expire(session);
    database(rpcOk(stale(session)));
    h.rpc.script('payment_resolve_subject', resolved(session));
    h.rpc.script('payment_apply_session', rpcOk({ ok: true, result: 'expired' }));
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, code: 'checkout_in_progress', status: 409 });
    expect(h.rpc.callsOf('payment_begin_checkout')).toHaveLength(2);
    expect(h.handypay.requests.map((request) => request.operation)).toEqual(['getPaymentSession']);
  });

  it('cannot be verified (HandyPay down): the old attempt is kept, nothing new is begun or created', async () => {
    start();
    const session = await staleSession();
    database(rpcOk(stale(session)));
    h.rpc.script('payment_resolve_subject', resolved(session));
    h.handypay.failNext({ type: 'http', status: 500 });
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(h.rpc.callsOf('payment_begin_checkout')).toHaveLength(1);
    expect(h.handypay.requests.map((request) => request.operation)).toEqual(['getPaymentSession']);
    expect(failedWith()).toEqual([]);
  });

  it('cannot be verified (no budget): the same', async () => {
    start({ allowRateLimit: (ask) => ask.kind !== 'hp-confirm' });
    const session = await staleSession();
    database(rpcOk(stale(session)));
    h.rpc.script('payment_resolve_subject', resolved(session));
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(h.handypay.requests).toHaveLength(0);
    expect(providerFailures()).toEqual([]);
  });
});

describe('HandyPay does not cooperate: the row is failed at once, the member can try again, no URL is returned', () => {
  const retried = ['hp-create', 'hp-confirm', 'hp-hook', 'hp-manage', 'hp-bg', 'hp-health'];

  async function failing(fault: FakeFault): Promise<CheckoutOutcome> {
    start();
    database();
    h.handypay.failNext(fault);
    return createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN);
  }

  it.each([
    ['a 5xx', { type: 'http', status: 500 } as const, 503, 'unavailable', [['unavailable', null]]],
    ['a gateway page instead of JSON', { type: 'http', status: 502, body: 'html' } as const, 503, 'unavailable', [['unavailable', null]]],
    ['a network error', { type: 'network_error' } as const, 503, 'unavailable', [['unavailable', null]]],
    ['a refused key', { type: 'http', status: 401 } as const, 502, 'key_refused', [['key_refused', null]]],
    ['a rejected request', { type: 'http', status: 400 } as const, 502, 'rejected', []],
    ['a merchant restriction (403)', { type: 'http', status: 403 } as const, 502, 'rejected', []],
    ['a conflict', { type: 'http', status: 409 } as const, 502, 'conflict', []],
    ['a 404', { type: 'http', status: 404 } as const, 502, 'not_found', []],
    ['malformed JSON', { type: 'malformed_json' } as const, 502, 'invalid_response', []],
    ['a wrong envelope', { type: 'wrong_envelope' } as const, 502, 'invalid_response', []],
    ['an oversized answer', { type: 'oversized', how: 'content_length' } as const, 502, 'invalid_response', []],
    ['a redirect', { type: 'redirect' } as const, 502, 'invalid_response', []],
  ])('%s -> provider_unavailable %i, row failed "%s"', async (_name, fault, status, code, recorded) => {
    const outcome = await failing(fault);
    expect(outcome).toEqual({ ok: false, code: 'provider_unavailable', status });
    expect(failedWith()).toEqual([[CHECKOUT, code]]);
    expect(providerFailures()).toEqual(recorded);
    expect(h.rpc.callsOf('payment_attach_session')).toHaveLength(0);
    expect(logged.some((line) => line.includes('payment_checkout_failed'))).toBe(true);
  });

  it('a 429 degrades the provider for what HandyPay asked, drains every lane and fails the row', async () => {
    const outcome = await failing({ type: 'http', status: 429, retryAfter: '120' });
    expect(outcome).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(failedWith()).toEqual([[CHECKOUT, 'rate_limited']]);
    expect(providerFailures()).toEqual([['rate_limited', 120]]);
    for (const bucket of retried) expect(h.rateLimitAsks.map((ask) => ask.kind)).toContain(bucket);
    expect(h.rpc.callsOf('payment_attach_session')).toHaveLength(0);
  });

  it('a call that outruns its timeout is a timeout: counted against the provider, row failed', async () => {
    start();
    database();
    const slow = { ...h.deps, fetch: async () => Promise.reject(new DOMException('The operation timed out.', 'TimeoutError')) };
    expect(await createCardCheckout(h.env, slow, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(failedWith()).toEqual([[CHECKOUT, 'timeout']]);
    expect(providerFailures()).toEqual([['timeout', null]]);
  });

  it('does not follow redirects', async () => {
    start();
    database();
    created(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN));
    expect(h.handypay.requests[0].redirect).toBe('manual');
  });

  it('a session on a host the allowlist does not trust is never returned; the host (not the URL) is logged for the owner', async () => {
    start();
    database(rpcOk(BEGIN.ad_deposit));
    h.handypay.failNext({ type: 'untrusted_url' });
    const outcome = await createCardCheckout(h.env, h.deps, principal(), ADS_REQUEST, ADS_RETURN_TARGET);
    expect(outcome).toEqual({ ok: false, code: 'provider_unavailable', status: 502 });
    expect(failedWith()).toEqual([[CHECKOUT, 'invalid_response']]);
    expect(h.rpc.callsOf('payment_attach_session')).toHaveLength(0);
    const line = logged.find((entry) => entry.includes('payment_checkout_failed')) ?? '';
    expect(JSON.parse(line)).toMatchObject({ code: 'untrusted_checkout_host', host: 'checkout.evil.example' });
    expect(line).not.toContain('https://');
  });

  it('our own budget running out is a 503 that fails the row but never degrades the provider', async () => {
    start({ allowRateLimit: (ask) => ask.kind !== 'hp-create' });
    database();
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(failedWith()).toEqual([[CHECKOUT, 'budget']]);
    expect(providerFailures()).toEqual([]);
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rateLimitAsks.map((ask) => ask.kind)).toEqual(['hp-create-member', 'hp-create']);
  });

  it('a limiter that cannot answer grants nothing: refused before the database, nothing spent', async () => {
    start({ allowRateLimit: () => false });
    database();
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toMatchObject({ ok: false, code: 'rate_limited', status: 429 });
    expect(h.rpc.callsOf('payment_begin_checkout')).toHaveLength(0);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('a failure marker that cannot be written still answers the member, and does not throw', async () => {
    start();
    database();
    h.rpc.script('payment_fail_checkout', rpcRaise('XX000', 'boom', 500));
    h.handypay.failNext({ type: 'http', status: 500 });
    await expect(createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).resolves.toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
  });

  it('the member is not locked out: after a failure the same request goes through', async () => {
    start();
    database();
    h.handypay.failNext({ type: 'http', status: 500 });
    expect((await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).ok).toBe(false);
    expect((await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).ok).toBe(true);
  });
});

describe('a session HandyPay made that our row cannot point at', () => {
  it.each([
    ['an attach that raises', rpcRaise('XX000', 'boom', 500)],
    ['an attach that is refused', rpcOk({ ok: false, reason: 'not_creating' })],
    ['an attach that conflicts', rpcOk({ ok: false, reason: 'session_conflict' })],
    ['an attach with an answer of an unknown shape', rpcOk('ok')],
    ['an attach that is not "open"', rpcOk({ ok: true, status: 'failed' })],
  ])('%s: the URL is never returned, the row is failed', async (_name, reply) => {
    start();
    database();
    h.rpc.script('payment_attach_session', reply);
    expect(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(failedWith()).toEqual([[CHECKOUT, 'attach_failed']]);
  });
});

describe('logging is payload-free', () => {
  it('writes no key, secret, token, session id or URL on the success path or on a failure path', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    database();
    const value = hosted(await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN));
    h.handypay.failNext({ type: 'http', status: 429, retryAfter: '60' });
    await createCardCheckout(h.env, h.deps, principal(), PACK_REQUEST, MAIN);
    // Hosted untrusted-url fault only applies to session creates; ads deposit still uses sessions.
    database(rpcOk(BEGIN.ad_deposit));
    h.handypay.failNext({ type: 'untrusted_url' });
    await createCardCheckout(h.env, h.deps, principal(), ADS_REQUEST, ADS_RETURN_TARGET);

    expect(logged.length).toBeGreaterThan(0);
    const all = logged.join('\n');
    for (const secret of [
      TEST_LIVE_API_KEY,
      TEST_WEBHOOK_SECRET,
      h.member.token,
      value.url,
      TRUSTED_CHECKOUT_ORIGIN,
      'Bearer',
      'immitrip.com',
      MEMBER_ID,
    ]) {
      expect(all).not.toContain(secret);
    }
    for (const line of logged) expect(() => JSON.parse(line)).not.toThrow();
  });
});
