import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandyPayClient } from '../handypay/client';
import { TEST_API_KEY, TEST_LIVE_API_KEY, TEST_WEBHOOK_SECRET } from '../handypay/testkit';
import { applySessionFromProvider, applySubscriptionFromProvider, processClaimedEvent, type ClaimedEvent } from './process';
import { paymentsHarness, rpcOk, rpcRaise, TEST_NOW_MS, type PaymentsHarness, type PaymentsHarnessOptions } from './testkit';

const CHECKOUT = '11111111-2222-4333-8444-555555555555';
const OTHER_CHECKOUT = '99999999-2222-4333-8444-555555555555';
const FOREIGN_SESSION = 'cs_test_SOMEBODY0ELSES0SESSION';
const FOREIGN_SUBSCRIPTION = 'sub_SOMEBODY0ELSES0SUB';
const PAYMENT_INTENT = 'pi_TriggerEventHadOne1';
const CHARGE = 'ch_TriggerEventCharge1';
const DISPUTE = 'dp_TriggerEventDispute1';

type Purpose = 'credit_pack' | 'ai_plan';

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

/** A session at the fake, created the way checkout.ts creates one: our order id and purpose in the metadata. */
async function makeSession(purpose: Purpose = 'credit_pack', checkoutId = CHECKOUT, amount = 1499): Promise<string> {
  const client = createHandyPayClient({ apiKey: h.env.HIMMIH_PAY ?? TEST_API_KEY, fetch: h.handypay.fetch });
  const common = { successUrl: 'https://immitrip.com/credits?payment=return', cancelUrl: 'https://immitrip.com/credits?payment=cancelled', metadata: { order_id: checkoutId, purpose } };
  const created =
    purpose === 'ai_plan'
      ? await client.createSubscriptionSession({ name: 'HIMMIH AI Plus', amount, currency: 'usd', interval: 'month', ...common })
      : await client.createPaymentSession({ lineItems: [{ name: 'HIMMIH AI credits - 75', amount, currency: 'usd', quantity: 1 }], ...common });
  return created.id;
}

interface Row {
  checkout_id?: string;
  purpose?: Purpose | 'ad_deposit';
  status?: string;
  provider_session_id?: string | null;
  provider_subscription_id?: string | null;
}

/** The database as the SQL contract describes it, for one checkout; each test then overrides the one answer it is about. */
function database(row: Row | null, overrides: { apply?: unknown; applySubscription?: unknown } = {}): void {
  h.rpc.script('payment_resolve_subject', () =>
    rpcOk(
      row === null
        ? { found: false }
        : {
            found: true,
            checkout_id: row.checkout_id ?? CHECKOUT,
            purpose: row.purpose ?? 'credit_pack',
            status: row.status ?? 'open',
            livemode: false,
            provider_session_id: row.provider_session_id ?? null,
            provider_subscription_id: row.provider_subscription_id ?? null,
            created_at: '2026-11-01T11:00:00Z',
          },
    ),
  );
  h.rpc.script('payment_apply_session', rpcOk(overrides.apply ?? { ok: true, result: 'completed', purpose: 'credit_pack' }));
  h.rpc.script('payment_apply_subscription', rpcOk(overrides.applySubscription ?? { ok: true, result: 'renewed', subscription_id: CHECKOUT }));
  h.rpc.script('payment_record_provider_failure', rpcOk({ ok: true, status: 'ok', degraded_until: null }));
  h.rpc.script('payment_event_take', rpcOk(true));
  h.rpc.script('payment_event_finish', rpcOk({ ok: true, status: 'done' }));
  h.rpc.script('payment_flag_reversal', rpcOk({ ok: true, result: 'flagged' }));
}

function event(type: string, subject: Record<string, unknown>, extra: Partial<ClaimedEvent> = {}): ClaimedEvent {
  return { eventId: 'evt_FAKE0000000001', type, subject, attempts: 0, livemode: null, ...extra };
}

function finished(): { status: unknown; outcome: unknown; retry: unknown } {
  const calls = h.rpc.callsOf('payment_event_finish');
  expect(calls).toHaveLength(1);
  const args = calls[0].args;
  return { status: args.p_status, outcome: args.p_outcome, retry: args.p_retry_after_seconds };
}

/** The reads made of HandyPay; the sessions a test creates at the fake are POSTs and do not count. */
const providerReads = (): unknown[] => h.handypay.requests.filter((request) => request.method === 'GET');
const kindsAsked = (): string[] => h.rateLimitAsks.map((ask) => ask.kind);

describe('applySessionFromProvider: ours first, then the provider, then the database', () => {
  it('a foreign session id spends nothing: it is resolved in our tables before any HandyPay request exists', async () => {
    start();
    database(null);
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, FOREIGN_SESSION, 'confirm')).toBe('deferred');
    expect(h.handyPayRequests()).toHaveLength(0);
    expect(h.rpc.callsOf('payment_apply_session')).toHaveLength(0);
    expect(h.rpc.names()).toEqual(['payment_resolve_subject']);
  });

  it('a session that is ours but filed under another checkout id spends nothing either', async () => {
    start();
    const session = await makeSession();
    database({ checkout_id: OTHER_CHECKOUT, provider_session_id: session });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('deferred');
    expect(h.handyPayRequests().filter((request) => request.method === 'GET')).toHaveLength(0);
  });

  it.each(['not-a-session', '', 'sub_looksLikeASubscription1'])('refuses %j as a session id without a single call', async (bad) => {
    start();
    database({ provider_session_id: null });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, bad, 'confirm')).toBe('deferred');
    expect(h.rpc.calls).toHaveLength(0);
  });

  it('reads a paid session once and hands the fetched facts to payment_apply_session, in the key\'s mode', async () => {
    start();
    const session = await makeSession('credit_pack', CHECKOUT, 1499);
    h.handypay.pay(session);
    database({ provider_session_id: session });
    h.handypay.requests.length = 0;

    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('completed');

    expect(h.handypay.requests.map((request) => request.operation)).toEqual(['getPaymentSession']);
    const apply = h.rpc.callsOf('payment_apply_session');
    expect(apply).toHaveLength(1);
    expect(apply[0].credential).toBe('service');
    expect(apply[0].args).toMatchObject({
      p_provider_session_id: session,
      p_payment_status: 'paid',
      p_session_status: 'complete',
      p_amount_total: 1499,
      p_currency: 'usd',
      p_livemode: false,
      p_provider_subscription_id: null,
      p_period_start: null,
      p_period_end: null,
    });
    // The lane's bucket was charged, and only that one.
    expect(kindsAsked()).toEqual(['hp-confirm']);
  });

  it('passes the fetched amount untouched: the Worker has no amount of its own to put beside it', async () => {
    start();
    const session = await makeSession('credit_pack', CHECKOUT, 1);
    h.handypay.pay(session);
    database({ provider_session_id: session });
    await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm');
    expect(h.rpc.callsOf('payment_apply_session')[0].args.p_amount_total).toBe(1);
  });

  it('takes the mode from the KEY\'S prefix: a live key says livemode true', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    const session = await makeSession();
    h.handypay.pay(session);
    database({ provider_session_id: session });
    await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm');
    expect(h.rpc.callsOf('payment_apply_session')[0].args.p_livemode).toBe(true);
  });

  // L1-4: the database is told the session is not tagged with our order, so it can refuse it WITH a review row, a notification
  // and the cancel of a plan subscription; dropping it here left a paid row open, polled for ever, and nobody told.
  const FOREIGN = { ok: false, reason: 'mismatch', review_reason: 'foreign_session' } as const;

  it('a paid session whose order id is another order\'s is handed to the database as foreign, never as ours', async () => {
    start();
    const session = await makeSession('credit_pack', OTHER_CHECKOUT);
    h.handypay.pay(session);
    database({ provider_session_id: session }, { apply: FOREIGN });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('review');
    expect(h.rpc.callsOf('payment_apply_session').map((call) => call.args.p_metadata_ok)).toEqual([false]);
    expect(logged.some((line) => line.includes('payment_mismatch'))).toBe(true);
  });

  it('a session that is ours says so to the database', async () => {
    start();
    const session = await makeSession();
    h.handypay.pay(session);
    database({ provider_session_id: session });
    await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm');
    expect(h.rpc.callsOf('payment_apply_session').map((call) => call.args.p_metadata_ok)).toEqual([true]);
  });

  it('a paid session whose purpose the row does not match is handed over as foreign, without reading a subscription', async () => {
    start();
    const session = await makeSession('credit_pack');
    h.handypay.pay(session);
    database({ purpose: 'ai_plan', provider_session_id: session }, { apply: FOREIGN });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('review');
    expect(h.rpc.callsOf('payment_apply_session').map((call) => [call.args.p_metadata_ok, call.args.p_period_start, call.args.p_period_end])).toEqual([[false, null, null]]);
  });

  it('a session without our metadata is not ours: flagged for the database, which moves it to review', async () => {
    start();
    const client = createHandyPayClient({ apiKey: TEST_API_KEY, fetch: h.handypay.fetch });
    const bare = await client.createPaymentSession({
      lineItems: [{ name: 'HIMMIH AI credits - 75', amount: 1499, currency: 'usd', quantity: 1 }],
      successUrl: 'https://immitrip.com/credits?payment=return',
      cancelUrl: 'https://immitrip.com/credits?payment=cancelled',
      metadata: {},
    });
    h.handypay.pay(bare.id);
    database({ provider_session_id: bare.id }, { apply: FOREIGN });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, bare.id, 'confirm')).toBe('review');
    expect(h.rpc.callsOf('payment_apply_session').map((call) => call.args.p_metadata_ok)).toEqual([false]);
  });

  it('reports the database\'s mismatch as a review, and the amount mismatch never credits', async () => {
    start();
    const session = await makeSession();
    h.handypay.pay(session);
    database({ provider_session_id: session }, { apply: { ok: false, reason: 'mismatch', review_reason: 'amount_mismatch' } });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('review');
    expect(logged.some((line) => line.includes('payment_review_opened') && line.includes('amount_mismatch'))).toBe(true);
  });

  it('an unpaid open session is "not paid"; an expired one is "expired"', async () => {
    start();
    const open = await makeSession();
    database({ provider_session_id: open }, { apply: { ok: true, result: 'not_paid' } });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, open, 'confirm')).toBe('not_paid');
    expect(h.rpc.callsOf('payment_apply_session')[0].args).toMatchObject({ p_payment_status: 'unpaid', p_session_status: 'open' });

    h.handypay.expire(open);
    database({ provider_session_id: open }, { apply: { ok: true, result: 'expired' } });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, open, 'confirm')).toBe('expired');
    expect(h.rpc.callsOf('payment_apply_session')[1].args).toMatchObject({ p_payment_status: 'unpaid', p_session_status: 'expired' });
  });

  it.each(['completed', 'refunded', 'closed'])('a %s row is answered from our side: no HandyPay request, no apply', async (status) => {
    start();
    const session = await makeSession();
    database({ status, provider_session_id: session });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('completed');
    expect(providerReads()).toHaveLength(0);
    expect(h.rpc.callsOf('payment_apply_session')).toHaveLength(0);
  });

  it('a row in review stays in review without a request: only staff leave it', async () => {
    start();
    const session = await makeSession();
    database({ status: 'review', provider_session_id: session });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('review');
    expect(providerReads()).toHaveLength(0);
  });

  it('without the HandyPay secrets it asks nothing of HandyPay', async () => {
    start({ apiKey: null });
    const session = 'cs_test_FAKE00000001';
    database({ provider_session_id: session });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('deferred');
    expect(providerReads()).toHaveLength(0);
  });

  it('a paid plan reads its subscription too and passes the provider\'s period, not a computed one', async () => {
    start();
    const session = await makeSession('ai_plan', CHECKOUT, 1500);
    h.handypay.pay(session);
    const subscriptionId = h.handypay.session(session)?.subscription ?? '';
    const periodEnd = h.handypay.subscription(subscriptionId)?.current_period_end ?? 0;
    database({ purpose: 'ai_plan', provider_session_id: session });
    h.handypay.requests.length = 0;

    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('completed');

    expect(h.handypay.requests.map((request) => request.operation)).toEqual(['getPaymentSession', 'getSubscription']);
    expect(h.rpc.callsOf('payment_apply_session')[0].args).toMatchObject({
      p_provider_subscription_id: subscriptionId,
      p_provider_customer_id: h.handypay.session(session)?.customer,
      p_period_start: new Date(h.handypay.subscription(subscriptionId)?.current_period_start! * 1000).toISOString(),
      p_period_end: new Date(periodEnd * 1000).toISOString(),
    });
  });

  it('a paid plan whose subscription cannot be read is still applied, with no period (the database computes one)', async () => {
    start();
    const session = await makeSession('ai_plan', CHECKOUT, 1500);
    h.handypay.pay(session);
    database({ purpose: 'ai_plan', provider_session_id: session });
    h.handypay.failNext({ type: 'http', status: 500 }, { endpoint: 'getSubscription' });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('completed');
    expect(h.rpc.callsOf('payment_apply_session')[0].args).toMatchObject({ p_period_start: null, p_period_end: null });
  });

  it('never reads a subscription for a credit pack, nor for an unpaid plan', async () => {
    start();
    const pack = await makeSession('credit_pack');
    h.handypay.pay(pack);
    database({ provider_session_id: pack });
    await applySessionFromProvider(h.env, h.deps, CHECKOUT, pack, 'confirm');
    const plan = await makeSession('ai_plan', CHECKOUT, 1500);
    database({ purpose: 'ai_plan', provider_session_id: plan });
    await applySessionFromProvider(h.env, h.deps, CHECKOUT, plan, 'confirm');
    expect(h.handypay.requests.map((request) => request.operation)).not.toContain('getSubscription');
  });

  it('a database that cannot apply is "deferred", never a success; so is an answer of a shape we do not know', async () => {
    start();
    const session = await makeSession();
    h.handypay.pay(session);
    database({ provider_session_id: session });
    h.rpc.script('payment_apply_session', rpcRaise('XX000', 'boom', 500));
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('deferred');
    h.rpc.script('payment_apply_session', rpcOk({ ok: true, result: 'something_new' }));
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('deferred');
    h.rpc.script('payment_apply_session', rpcOk({ ok: false, reason: 'not_ready' }));
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('deferred');
  });
});

describe('applySessionFromProvider: when HandyPay does not answer', () => {
  async function paidSession(): Promise<string> {
    const session = await makeSession();
    h.handypay.pay(session);
    database({ provider_session_id: session });
    return session;
  }
  const failures = (): unknown[][] => h.rpc.callsOf('payment_record_provider_failure').map((call) => [call.args.p_code, call.args.p_retry_seconds]);

  it('a budget denial never degrades the provider: nothing is recorded, nothing is drained, no request is made', async () => {
    start({ allowRateLimit: (ask) => ask.kind !== 'hp-confirm' });
    const session = await paidSession();
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('deferred');
    expect(providerReads()).toHaveLength(0);
    expect(h.rpc.callsOf('payment_record_provider_failure')).toHaveLength(0);
    expect(h.rpc.callsOf('payment_apply_session')).toHaveLength(0);
    // The only thing asked of the limiter is the one unit the lane was refused; no drain followed.
    expect(h.rateLimitAsks).toHaveLength(1);
  });

  it('a limiter that breaks grants nothing', async () => {
    start({ allowRateLimit: () => false });
    const session = await paidSession();
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('deferred');
    expect(providerReads()).toHaveLength(0);
  });

  it('a 429 drains every lane, tells the database how long to wait, and applies nothing', async () => {
    start();
    const session = await paidSession();
    h.handypay.failNext({ type: 'http', status: 429, retryAfter: '120' });
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('deferred');
    expect(failures()).toEqual([['rate_limited', 120]]);
    for (const bucket of ['hp-create', 'hp-confirm', 'hp-hook', 'hp-manage', 'hp-bg', 'hp-health']) {
      expect(kindsAsked()).toContain(bucket);
    }
    expect(h.rpc.callsOf('payment_apply_session')).toHaveLength(0);
  });

  it.each([
    ['a 500', { type: 'http', status: 500 } as const, 'unavailable'],
    ['a network error', { type: 'network_error' } as const, 'unavailable'],
    ['a refused key', { type: 'http', status: 401 } as const, 'key_refused'],
  ])('%s is counted as a provider failure (%s)', async (_name, fault, code) => {
    start();
    const session = await paidSession();
    h.handypay.failNext(fault);
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('deferred');
    expect(failures()).toEqual([[code, null]]);
    expect(h.rpc.callsOf('payment_apply_session')).toHaveLength(0);
  });

  it.each([
    ['a 404 (a session read with the wrong key mode)', { type: 'http', status: 404 } as const],
    ['a rejected request', { type: 'http', status: 400 } as const],
    ['an answer that is not an envelope', { type: 'wrong_envelope' } as const],
  ])('%s is not counted against the provider\'s health', async (_name, fault) => {
    start();
    const session = await paidSession();
    h.handypay.failNext(fault);
    expect(await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).toBe('deferred');
    expect(h.rpc.callsOf('payment_record_provider_failure')).toHaveLength(0);
  });

  it('a counter that cannot be written does not turn the payment into an error', async () => {
    start();
    const session = await paidSession();
    h.rpc.script('payment_record_provider_failure', rpcRaise('XX000', 'boom', 500));
    h.handypay.failNext({ type: 'http', status: 503 });
    await expect(applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm')).resolves.toBe('deferred');
  });
});

describe('processClaimedEvent: a signed event is only a trigger', () => {
  async function paidSession(purpose: Purpose = 'credit_pack'): Promise<string> {
    const session = await makeSession(purpose, CHECKOUT, purpose === 'ai_plan' ? 1500 : 1499);
    h.handypay.pay(session);
    return session;
  }

  it('leases the event, resolves ours, reads the session, applies it and records "done" (lane hook)', async () => {
    start();
    const session = await paidSession();
    database({ provider_session_id: session });
    h.handypay.requests.length = 0;

    const result = await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session, payment_intent_id: PAYMENT_INTENT }), 'hook');

    expect(result).toBe('done');
    expect(h.rpc.names()).toEqual(['payment_event_take', 'payment_resolve_subject', 'payment_apply_session', 'payment_event_finish']);
    expect(h.rpc.callsOf('payment_event_take')[0].args).toEqual({ p_event_id: 'evt_FAKE0000000001', p_lease_seconds: 120 });
    expect(h.rpc.callsOf('payment_resolve_subject')[0].args).toEqual({ p_session_id: session });
    expect(h.rpc.callsOf('payment_apply_session')[0].args).toMatchObject({ p_provider_payment_intent: PAYMENT_INTENT });
    expect(finished()).toEqual({ status: 'done', outcome: { result: 'completed' }, retry: null });
    expect(kindsAsked()).toEqual(['hp-hook']);
    expect(h.handypay.requests.map((request) => request.operation)).toEqual(['getPaymentSession']);
  });

  it('a foreign id is "unmatched" and spends nothing: the lookup in our tables comes before any HandyPay request', async () => {
    start();
    database(null);
    const result = await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: FOREIGN_SESSION }), 'hook');
    expect(result).toBe('unmatched');
    expect(providerReads()).toHaveLength(0);
    expect(h.rpc.callsOf('payment_apply_session')).toHaveLength(0);
    expect(finished().status).toBe('unmatched');
    expect(h.rateLimitAsks).toHaveLength(0);
  });

  it('an event with no id of ours to look for is "unmatched" without a single lookup', async () => {
    start();
    database(null);
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { subscription_id: 'sub_NotASessionEvent1' }), 'hook')).toBe('unmatched');
    expect(h.rpc.callsOf('payment_resolve_subject')).toHaveLength(0);
  });

  it('falls back to the order id the event carried, and still reads the session OUR row stores', async () => {
    start();
    const session = await paidSession();
    database({ provider_session_id: session });
    await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { order_id: CHECKOUT }), 'hook');
    expect(h.rpc.callsOf('payment_resolve_subject')[0].args).toEqual({ p_order_id: CHECKOUT });
    expect(h.handypay.requests.at(-1)?.url.endsWith(session)).toBe(true);
  });

  it('reads the session OUR row stores, not the one the event names, when both are ours', async () => {
    start();
    const ours = await paidSession();
    const decoy = await makeSession('credit_pack', OTHER_CHECKOUT);
    h.handypay.pay(decoy);
    database({ provider_session_id: ours });
    h.handypay.requests.length = 0;
    await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: decoy }), 'hook');
    expect(h.handypay.requests.map((request) => request.url.split('/').at(-1))).toEqual([ours]);
  });

  it('never takes the mode from the event: a live key says live whatever the event says', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    const session = await paidSession();
    database({ provider_session_id: session });
    await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }, { livemode: false }), 'hook');
    expect(h.rpc.callsOf('payment_apply_session')[0].args.p_livemode).toBe(true);
  });

  it('does nothing when somebody else holds the lease', async () => {
    start();
    database(null);
    h.rpc.script('payment_event_take', rpcOk(false));
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: FOREIGN_SESSION }), 'hook')).toBe('deferred');
    expect(h.rpc.names()).toEqual(['payment_event_take']);
  });

  it('treats a lease answer that is not exactly true as "not mine"', async () => {
    start();
    database(null);
    h.rpc.script('payment_event_take', rpcOk('true'));
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: FOREIGN_SESSION }), 'hook')).toBe('deferred');
    expect(h.rpc.names()).toEqual(['payment_event_take']);
  });

  it('records a mismatch as done and raises the alert: a retry would only repeat it', async () => {
    start();
    const session = await paidSession();
    database({ provider_session_id: session }, { apply: { ok: false, reason: 'mismatch', review_reason: 'currency_mismatch' } });
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }), 'hook')).toBe('done');
    expect(finished().outcome).toEqual({ result: 'review', reason: 'currency_mismatch' });
    expect(logged.some((line) => line.includes('payment_alert') && line.includes('payment_mismatch'))).toBe(true);
  });

  it('defers an unpaid session by two minutes (a delayed method), and a plan without its subscription by one', async () => {
    start();
    const session = await makeSession();
    database({ provider_session_id: session }, { apply: { ok: true, result: 'not_paid' } });
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.async_payment_failed', { session_id: session }), 'hook')).toBe('deferred');
    expect(finished().retry).toBe(120);

    h.rpc.calls.length = 0;
    database({ provider_session_id: session }, { apply: { ok: false, reason: 'not_ready' } });
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }), 'hook')).toBe('deferred');
    expect(finished().retry).toBe(60);
  });

  it('an expired session closes the event', async () => {
    start();
    const session = await makeSession();
    h.handypay.expire(session);
    database({ provider_session_id: session }, { apply: { ok: true, result: 'expired' } });
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.expired', { session_id: session }), 'hook')).toBe('done');
  });

  it('an apply the database keeps REFUSING is deferred twice and then "failed" with the checkout named, for the sweeper to move to review', async () => {
    start();
    const session = await paidSession();
    database({ provider_session_id: session });
    h.rpc.script('payment_apply_session', rpcRaise('23514', 'violates check constraint', 400));
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }, { attempts: 1 }), 'hook')).toBe('deferred');
    expect(finished()).toMatchObject({ status: 'deferred', retry: null });

    h.rpc.calls.length = 0;
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }, { attempts: 2 }), 'hook')).toBe('failed');
    expect(finished()).toMatchObject({ status: 'failed', outcome: { reason: 'apply_error', checkout_id: CHECKOUT } });
    expect(logged.some((line) => line.includes('event_failed_terminal'))).toBe(true);
  });

  // L1-9: a paid checkout must not turn into a review because the database was slow or busy for ten minutes. Only a
  // refusal that repeats counts as an apply failure.
  it.each([
    ['a statement timeout', rpcRaise('57014', 'canceling statement due to statement timeout', 500)],
    ['a deadlock', rpcRaise('40P01', 'deadlock detected', 500)],
    ['a lock timeout', rpcRaise('55P03', 'could not obtain lock', 500)],
    ['a gateway error', rpcRaise('XX000', 'bad gateway', 502)],
  ])('%s of the apply is never counted as an apply failure: the event waits, however often it comes back', async (_name, reply) => {
    start();
    const session = await paidSession();
    database({ provider_session_id: session });
    h.rpc.script('payment_apply_session', reply);
    for (const attempts of [0, 2, 5, 9]) {
      h.rpc.calls.length = 0;
      expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }, { attempts }), 'hook')).toBe('deferred');
      expect(finished()).toMatchObject({ status: 'deferred', retry: null, outcome: { reason: 'database_unavailable' } });
    }
  });

  it('a malformed answer of the apply still counts as an apply failure', async () => {
    start();
    const session = await paidSession();
    database({ provider_session_id: session });
    h.rpc.script('payment_apply_session', rpcOk('nonsense'));
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }, { attempts: 2 }), 'hook')).toBe('failed');
  });

  it('a 404 from HandyPay is deferred three times and then unmatched', async () => {
    start();
    database({ provider_session_id: 'cs_test_FAKE0NEVER0CREATED' });
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: 'cs_test_FAKE0NEVER0CREATED' }, { attempts: 2 }), 'hook')).toBe('deferred');
    h.rpc.calls.length = 0;
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: 'cs_test_FAKE0NEVER0CREATED' }, { attempts: 3 }), 'hook')).toBe('unmatched');
    expect(h.rpc.callsOf('payment_record_provider_failure')).toHaveLength(0);
  });

  it('a 429 is deferred for the time HandyPay asked', async () => {
    start();
    const session = await paidSession();
    database({ provider_session_id: session });
    h.handypay.failNext({ type: 'http', status: 429, retryAfter: '240' });
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }), 'hook')).toBe('deferred');
    expect(finished().retry).toBe(240);
    expect(h.rpc.callsOf('payment_record_provider_failure').map((call) => call.args.p_retry_seconds)).toEqual([240]);
  });

  // L4-2: HandyPay does not always say how long (no Retry-After): the database must still hear it was a 429.
  it('a 429 without Retry-After is told to the database with the five minutes we use ourselves', async () => {
    start();
    const session = await paidSession();
    database({ provider_session_id: session });
    h.handypay.failNext({ type: 'http', status: 429 });
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }), 'hook')).toBe('deferred');
    expect(h.rpc.callsOf('payment_record_provider_failure').map((call) => [call.args.p_code, call.args.p_retry_seconds])).toEqual([['rate_limited', 300]]);
    expect(finished().retry).toBe(300);
  });

  // L4-3: an hour of provider trouble must not spend the twelve attempts of every event (a fixed two minutes did).
  it.each([
    ['a server error', { type: 'http', status: 503 } as const],
    ['a network failure', { type: 'network_error' } as const],
    ['an answer that is not JSON', { type: 'malformed_json' } as const],
  ])('%s of HandyPay is deferred with the own growing backoff of the database, not a fixed two minutes', async (_name, fault) => {
    start();
    const session = await paidSession();
    database({ provider_session_id: session });
    h.handypay.failNext(fault);
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }, { attempts: 4 }), 'hook')).toBe('deferred');
    expect(finished().retry).toBeNull();
  });

  it('a budget denial is deferred for two minutes, says so (the database hands the attempt back) and does not touch the failure counter', async () => {
    start({ allowRateLimit: (ask) => ask.kind !== 'hp-hook' });
    const session = await paidSession();
    database({ provider_session_id: session });
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }), 'hook')).toBe('deferred');
    expect(finished()).toMatchObject({ retry: 120, outcome: { reason: 'budget_exhausted' } });
    expect(h.rpc.callsOf('payment_record_provider_failure')).toHaveLength(0);
  });

  it('without the HandyPay key the event waits ten minutes', async () => {
    start({ apiKey: null });
    database({ provider_session_id: 'cs_test_FAKE00000001' });
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: 'cs_test_FAKE00000001' }), 'hook')).toBe('deferred');
    expect(finished().retry).toBe(600);
  });

  it('a database that cannot resolve leaves the event deferred, not lost', async () => {
    start();
    database(null);
    h.rpc.script('payment_resolve_subject', rpcRaise('XX000', 'boom', 500));
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: FOREIGN_SESSION }), 'hook')).toBe('deferred');
    expect(finished().status).toBe('deferred');
  });

  it('when even the verdict cannot be written, the answer is "deferred": the lease runs out and the event is due again', async () => {
    start();
    const session = await paidSession();
    database({ provider_session_id: session });
    h.rpc.script('payment_event_finish', rpcRaise('XX000', 'boom', 500));
    expect(await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }), 'hook')).toBe('deferred');
  });

  it.each(['customer.subscription.trial_will_end', 'something.we.never.heard.of'])(
    'ignores %s without a lookup or a request',
    async (type) => {
      start();
      database(null);
      expect(await processClaimedEvent(h.env, h.deps, event(type, { session_id: FOREIGN_SESSION }), 'hook')).toBe('ignored');
      expect(h.rpc.names()).toEqual(['payment_event_take', 'payment_event_finish']);
      expect(providerReads()).toHaveLength(0);
    },
  );

  it.each(['payment_intent.succeeded', 'payment_intent.payment_failed'])(
    'marks %s unmatched when no checkout owns the intent (no provider read)',
    async (type) => {
      start();
      database(null);
      expect(await processClaimedEvent(h.env, h.deps, event(type, { payment_intent_id: PAYMENT_INTENT }), 'hook')).toBe('unmatched');
      expect(h.rpc.names()).toEqual(['payment_event_take', 'payment_resolve_subject', 'payment_event_finish']);
      expect(providerReads()).toHaveLength(0);
    },
  );
});

describe('processClaimedEvent: subscriptions', () => {
  async function paidPlan(): Promise<{ session: string; subscription: string }> {
    const session = await makeSession('ai_plan', CHECKOUT, 1500);
    h.handypay.pay(session);
    return { session, subscription: h.handypay.session(session)?.subscription ?? '' };
  }

  it('reads the subscription OUR row stores and applies its facts, quantity included, in the key\'s mode', async () => {
    start();
    const { session, subscription } = await paidPlan();
    database({ purpose: 'ai_plan', provider_session_id: session, provider_subscription_id: subscription });
    h.handypay.requests.length = 0;
    const wire = h.handypay.subscription(subscription);

    expect(await processClaimedEvent(h.env, h.deps, event('customer.subscription.updated', { subscription_id: subscription }), 'hook')).toBe('done');

    expect(h.handypay.requests.map((request) => request.operation)).toEqual(['getSubscription']);
    expect(h.rpc.callsOf('payment_resolve_subject')[0].args).toEqual({ p_subscription_id: subscription });
    expect(h.rpc.callsOf('payment_apply_subscription')[0].args).toEqual({
      p_provider_subscription_id: subscription,
      p_status: 'active',
      p_period_start: new Date((wire?.current_period_start ?? 0) * 1000).toISOString(),
      p_period_end: new Date((wire?.current_period_end ?? 0) * 1000).toISOString(),
      p_cancel_at_period_end: false,
      p_amount_minor: 1500,
      p_currency: 'usd',
      p_quantity: 1,
      p_livemode: false,
    });
    expect(finished().outcome).toEqual({ result: 'renewed' });
  });

  it('a renewal the database cannot yet prove (no evidence) is re-checked in thirty minutes', async () => {
    start();
    const { session, subscription } = await paidPlan();
    database({ purpose: 'ai_plan', provider_session_id: session, provider_subscription_id: subscription }, { applySubscription: { ok: true, result: 'awaiting_evidence', subscription_id: CHECKOUT } });
    expect(await processClaimedEvent(h.env, h.deps, event('invoice.paid', { subscription_id: subscription }), 'hook')).toBe('deferred');
    expect(finished().retry).toBe(1800);
  });

  it('a changed amount (the database\'s mismatch) is recorded as done with an alert', async () => {
    start();
    const { session, subscription } = await paidPlan();
    database({ purpose: 'ai_plan', provider_session_id: session, provider_subscription_id: subscription }, { applySubscription: { ok: false, reason: 'mismatch', review_reason: 'amount_changed' } });
    expect(await processClaimedEvent(h.env, h.deps, event('customer.subscription.updated', { subscription_id: subscription }), 'hook')).toBe('done');
    expect(logged.some((line) => line.includes('payment_mismatch'))).toBe(true);
  });

  it('a subscription id that is not ours spends nothing: deferred while the event is young, unmatched when it is old', async () => {
    start();
    database(null);
    const young = event('customer.subscription.created', { subscription_id: FOREIGN_SUBSCRIPTION }, { created: TEST_NOW_MS / 1000 - 3600 });
    expect(await processClaimedEvent(h.env, h.deps, young, 'hook')).toBe('deferred');
    expect(finished()).toMatchObject({ status: 'deferred', retry: null });

    h.rpc.calls.length = 0;
    const old = event('customer.subscription.created', { subscription_id: FOREIGN_SUBSCRIPTION }, { created: TEST_NOW_MS / 1000 - 2 * 86_400 });
    expect(await processClaimedEvent(h.env, h.deps, old, 'hook')).toBe('unmatched');
    expect(providerReads()).toHaveLength(0);
  });

  it('an event with no known age is deferred (the database ends it after twelve attempts)', async () => {
    start();
    database(null);
    expect(await processClaimedEvent(h.env, h.deps, event('customer.subscription.created', { subscription_id: FOREIGN_SUBSCRIPTION }), 'hook')).toBe('deferred');
  });

  it('a subscription our row does not store is not read even when the lookup found a checkout', async () => {
    start();
    database({ purpose: 'ai_plan', provider_subscription_id: 'sub_ANOTHER0SUBSCRIPTION1' });
    expect(await processClaimedEvent(h.env, h.deps, event('customer.subscription.updated', { subscription_id: FOREIGN_SUBSCRIPTION }), 'hook')).toBe('deferred');
    expect(providerReads()).toHaveLength(0);
  });

  it('a database that does not know the subscription yet defers the event', async () => {
    start();
    const { session, subscription } = await paidPlan();
    database({ purpose: 'ai_plan', provider_session_id: session, provider_subscription_id: subscription }, { applySubscription: { ok: false, reason: 'unknown_subscription' } });
    expect(await processClaimedEvent(h.env, h.deps, event('customer.subscription.updated', { subscription_id: subscription }), 'hook')).toBe('deferred');
  });
});

describe('processClaimedEvent: refunds and disputes are flags, never credits', () => {
  it('flags a refund on the checkout the order id names, with the charge as reference, and asks HandyPay nothing', async () => {
    start();
    database({ provider_session_id: 'cs_test_FAKE00000001' });
    expect(await processClaimedEvent(h.env, h.deps, event('charge.refunded', { order_id: CHECKOUT, charge_id: CHARGE, payment_intent_id: PAYMENT_INTENT }), 'hook')).toBe('done');
    expect(h.rpc.callsOf('payment_flag_reversal')[0].args).toEqual({ p_checkout_id: CHECKOUT, p_kind: 'refund', p_provider_ref: CHARGE });
    expect(providerReads()).toHaveLength(0);
    expect(h.rateLimitAsks).toHaveLength(0);
  });

  it('falls back to the payment intent when the order id finds nothing', async () => {
    start();
    database(null);
    h.rpc.script('payment_resolve_subject', (args) =>
      rpcOk(args.p_payment_intent === PAYMENT_INTENT ? { found: true, checkout_id: CHECKOUT, purpose: 'credit_pack', status: 'completed', livemode: false, provider_session_id: null, provider_subscription_id: null, created_at: '2026-11-01T11:00:00Z' } : { found: false }),
    );
    expect(await processClaimedEvent(h.env, h.deps, event('charge.refunded', { order_id: OTHER_CHECKOUT, payment_intent_id: PAYMENT_INTENT }), 'hook')).toBe('done');
    expect(h.rpc.callsOf('payment_resolve_subject').map((call) => call.args)).toEqual([{ p_order_id: OTHER_CHECKOUT }, { p_payment_intent: PAYMENT_INTENT }]);
    expect(h.rpc.callsOf('payment_flag_reversal')[0].args.p_provider_ref).toBe(PAYMENT_INTENT);
  });

  it('a refund of nothing of ours is unmatched', async () => {
    start();
    database(null);
    expect(await processClaimedEvent(h.env, h.deps, event('charge.refunded', { payment_intent_id: PAYMENT_INTENT }), 'hook')).toBe('unmatched');
    expect(h.rpc.callsOf('payment_flag_reversal')).toHaveLength(0);
  });

  it('a flag the database does not understand is retried, never swallowed', async () => {
    start();
    database({});
    h.rpc.script('payment_flag_reversal', rpcOk({ ok: false, reason: 'something_new' }));
    expect(await processClaimedEvent(h.env, h.deps, event('charge.refunded', { order_id: CHECKOUT }), 'hook')).toBe('deferred');
    h.rpc.script('payment_flag_reversal', rpcOk({ ok: false, reason: 'unknown_checkout' }));
    expect(await processClaimedEvent(h.env, h.deps, event('charge.refunded', { order_id: CHECKOUT }), 'hook')).toBe('unmatched');
  });

  it.each([
    ['charge.dispute.created', 'dispute_opened'],
    ['charge.dispute.closed', 'dispute_closed'],
  ])('%s on our order flags %s without a HandyPay request', async (type, kind) => {
    start();
    database({});
    expect(await processClaimedEvent(h.env, h.deps, event(type, { order_id: CHECKOUT, dispute_id: DISPUTE }), 'hook')).toBe('done');
    expect(h.rpc.callsOf('payment_flag_reversal')[0].args).toEqual({ p_checkout_id: CHECKOUT, p_kind: kind, p_provider_ref: DISPUTE });
    expect(providerReads()).toHaveLength(0);
  });

  it('a dispute that names only itself is linked to its payment intent by the dispute object (one request), then by our tables', async () => {
    start();
    h.handypay.addDispute({ id: DISPUTE, status: 'needs_response', reason: 'fraudulent', amount_cents: 1499, currency: 'usd', evidence_due_by: null, has_evidence: false, submission_count: 0, payment_intent: PAYMENT_INTENT, charge: CHARGE, evidence: {}, created: 1793447100 });
    database({});
    h.rpc.script('payment_resolve_subject', (args) =>
      rpcOk(args.p_payment_intent === PAYMENT_INTENT ? { found: true, checkout_id: CHECKOUT, purpose: 'credit_pack', status: 'completed', livemode: false, provider_session_id: null, provider_subscription_id: null, created_at: '2026-11-01T11:00:00Z' } : { found: false }),
    );
    expect(await processClaimedEvent(h.env, h.deps, event('charge.dispute.created', { dispute_id: DISPUTE }), 'hook')).toBe('done');
    expect(h.handypay.requests.map((request) => request.operation)).toEqual(['getDispute']);
    expect(h.rpc.callsOf('payment_flag_reversal')[0].args).toEqual({ p_checkout_id: CHECKOUT, p_kind: 'dispute_opened', p_provider_ref: DISPUTE });
    expect(kindsAsked()).toEqual(['hp-hook']);
  });

  it('a dispute that cannot be linked to anything of ours is unmatched and raises an alert', async () => {
    start();
    h.handypay.addDispute({ id: DISPUTE, status: 'needs_response', reason: 'fraudulent', amount_cents: 1499, currency: 'usd', evidence_due_by: null, has_evidence: false, submission_count: 0, payment_intent: PAYMENT_INTENT, charge: CHARGE, evidence: {}, created: 1793447100 });
    database(null);
    expect(await processClaimedEvent(h.env, h.deps, event('charge.dispute.created', { dispute_id: DISPUTE }), 'hook')).toBe('unmatched');
    expect(logged.some((line) => line.includes('dispute_unmatched'))).toBe(true);
    expect(h.rpc.callsOf('payment_flag_reversal')).toHaveLength(0);
  });

  it('a dispute HandyPay does not know is retried for a while before it is given up on', async () => {
    start();
    database(null);
    expect(await processClaimedEvent(h.env, h.deps, event('charge.dispute.created', { dispute_id: DISPUTE }), 'hook')).toBe('deferred');
  });
});

describe('applySubscriptionFromProvider (the sweeper\'s subscription step)', () => {
  it('reads and applies a subscription of ours', async () => {
    start();
    const session = await makeSession('ai_plan', CHECKOUT, 1500);
    h.handypay.pay(session);
    const subscription = h.handypay.session(session)?.subscription ?? '';
    database({ purpose: 'ai_plan', provider_subscription_id: subscription });
    expect(await applySubscriptionFromProvider(h.env, h.deps, subscription, 'background')).toBe('updated');
    expect(kindsAsked()).toEqual(['hp-bg']);
    database({ purpose: 'ai_plan', provider_subscription_id: subscription }, { applySubscription: { ok: true, result: 'awaiting_evidence', subscription_id: CHECKOUT } });
    expect(await applySubscriptionFromProvider(h.env, h.deps, subscription, 'background')).toBe('awaiting_evidence');
  });

  it('spends nothing for a subscription that is not ours or not a subscription id', async () => {
    start();
    database(null);
    expect(await applySubscriptionFromProvider(h.env, h.deps, FOREIGN_SUBSCRIPTION, 'background')).toBe('unknown');
    expect(await applySubscriptionFromProvider(h.env, h.deps, 'cs_test_NotASubscription', 'background')).toBe('unknown');
    expect(providerReads()).toHaveLength(0);
  });
});

describe('logging is payload-free', () => {
  it('writes no key, secret, session id, provider id, URL or token on any path, failures included', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    const session = await makeSession();
    h.handypay.pay(session);
    database({ provider_session_id: session }, { apply: { ok: false, reason: 'mismatch', review_reason: 'amount_mismatch' } });
    await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }), 'hook');
    h.handypay.failNext({ type: 'http', status: 429, retryAfter: '60' });
    await processClaimedEvent(h.env, h.deps, event('checkout.session.completed', { session_id: session }), 'hook');
    h.handypay.failNext({ type: 'http', status: 401 });
    await applySessionFromProvider(h.env, h.deps, CHECKOUT, session, 'confirm');
    await processClaimedEvent(h.env, h.deps, event('charge.dispute.created', { dispute_id: DISPUTE }), 'hook');

    expect(logged.length).toBeGreaterThan(0);
    const all = logged.join('\n');
    for (const secret of [TEST_LIVE_API_KEY, TEST_WEBHOOK_SECRET, session, DISPUTE, h.member.token, 'checkout.handypay.me', 'Bearer', 'immitrip.com']) {
      expect(all).not.toContain(secret);
    }
    for (const line of logged) expect(() => JSON.parse(line)).not.toThrow();
  });
});
