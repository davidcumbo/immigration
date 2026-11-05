import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandyPayClient } from '../handypay/client';
import { TEST_API_KEY, TEST_WEBHOOK_SECRET, type FakeFault } from '../handypay/testkit';
import { confirmCheckout, type ConfirmOutcome } from './confirm';
import { MEMBER_ID, OTHER_MEMBER_ID, paymentsHarness, rpcOk, rpcRaise, type PaymentsHarness, type PaymentsHarnessOptions } from './testkit';

const CHECKOUT = '11111111-2222-4333-8444-555555555555';
const OTHER_CHECKOUT = '99999999-2222-4333-8444-555555555555';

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

const principal = (token?: string) => ({ userId: MEMBER_ID, accessToken: token ?? h.member.token });

async function makeSession(orderId = CHECKOUT, purpose = 'credit_pack'): Promise<string> {
  const client = createHandyPayClient({ apiKey: TEST_API_KEY, fetch: h.handypay.fetch });
  const created = await client.createPaymentSession({
    lineItems: [{ name: 'HIMMIH AI credits - 75', amount: 1499, currency: 'usd', quantity: 1 }],
    successUrl: 'https://immitrip.com/credits?payment=return',
    cancelUrl: 'https://immitrip.com/credits?payment=cancelled',
    metadata: { order_id: orderId, purpose },
  });
  h.handypay.requests.length = 0;
  return created.id;
}

/** The row `payment_my_checkout` returns, with fields a browser must never see. */
function row(status: string, extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: CHECKOUT,
    purpose: 'credit_pack',
    status,
    amount_minor: 1499,
    currency: 'usd',
    completed_at: status === 'completed' ? '2026-11-01T12:00:00Z' : null,
    failure_code: null,
    superseded_request: false,
    ...extra,
  };
}

/**
 * The database for one checkout. `mine` is the sequence of rows `payment_my_checkout` answers (the last repeats);
 * the member who owns the row is MEMBER_ID, any other caller gets "not found".
 */
function database(mine: Record<string, unknown>[], options: { session?: string; allowed?: boolean; purpose?: string } = {}): void {
  let reads = 0;
  h.rpc.script('payment_my_checkout', (_args, call) => {
    if (call.userId !== MEMBER_ID) return rpcRaise('PT404', 'not_found', 404);
    return rpcOk(mine[Math.min(reads++, mine.length - 1)]);
  });
  h.rpc.script('payment_touch_check', rpcOk({ allowed: options.allowed ?? true, status: 'open', provider_session_id: options.session ?? null }));
  h.rpc.script('payment_resolve_subject', rpcOk({
    found: true,
    checkout_id: CHECKOUT,
    purpose: options.purpose ?? 'credit_pack',
    status: 'open',
    livemode: false,
    provider_session_id: options.session ?? null,
    provider_subscription_id: null,
    created_at: '2026-11-01T11:00:00Z',
  }));
  h.rpc.script('payment_apply_session', rpcOk({ ok: true, result: 'completed', purpose: 'credit_pack' }));
  h.rpc.script('payment_record_provider_failure', rpcOk({ ok: true, status: 'ok', degraded_until: null }));
}

function settled(outcome: ConfirmOutcome): { state: string; settled: boolean; view: Record<string, unknown> } {
  if (!outcome.ok) throw new Error(`expected a view, got ${outcome.code} ${outcome.status}`);
  return { state: outcome.value.checkout.state, settled: outcome.value.settled, view: { ...outcome.value.checkout } };
}

const reads = (): string[] => h.handypay.requests.filter((request) => request.method === 'GET').map((request) => request.operation);

describe('who may ask', () => {
  it('answers a row that is not the caller\'s exactly like one that does not exist: 404, nothing else called', async () => {
    start();
    database([row('open')]);
    const stranger = h.signIn(OTHER_MEMBER_ID);
    expect(await confirmCheckout(h.env, h.deps, principal(stranger), CHECKOUT)).toEqual({ ok: false, code: 'not_found', status: 404 });
    expect(h.rpc.names()).toEqual(['payment_my_checkout']);
    expect(h.rpc.calls[0].credential).toBe('member');
    expect(h.rpc.calls[0].userId).toBe(OTHER_MEMBER_ID);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it.each(['not-a-uuid', '', '11111111-2222-4333-8444-5555555555'])('refuses %j before any call', async (bad) => {
    start();
    expect(await confirmCheckout(h.env, h.deps, principal(), bad)).toEqual({ ok: false, code: 'invalid_request', status: 400 });
    expect(h.outbound).toHaveLength(0);
  });

  it.each([
    ['a rejected session', rpcRaise('42501', 'unauthorized', 403), { code: 'unauthorized', status: 401 }],
    ['an invalid argument', rpcRaise('PT400', 'invalid_argument'), { code: 'invalid_request', status: 400 }],
    ['a database error', rpcRaise('XX000', 'boom', 500), { code: 'provider_unavailable', status: 503 }],
  ])('%s -> %j', async (_name, reply, expected) => {
    start();
    database([row('open')]);
    h.rpc.script('payment_my_checkout', reply);
    expect(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT)).toEqual({ ok: false, ...expected });
    expect(h.handypay.requests).toHaveLength(0);
  });

  it.each([
    ['not an object', 'ok'],
    ['an unknown status', row('exploded')],
    ['a purpose we do not have', row('open', { purpose: 'donation' })],
    ['a fractional amount', row('open', { amount_minor: 14.99 })],
    ['a row with another id', row('open', { id: OTHER_CHECKOUT })],
  ])('an answer with %s is not an answer', async (_name, answer) => {
    start();
    database([row('open')]);
    h.rpc.script('payment_my_checkout', rpcOk(answer));
    expect(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(h.handypay.requests).toHaveLength(0);
  });
});

describe('a settled row costs nothing', () => {
  it.each([
    ['completed', 'completed', true],
    ['failed', 'failed', true],
    ['expired', 'expired', true],
    ['review', 'review', true],
    ['closed', 'closed', true],
    ['refunded', 'closed', true],
    ['creating', 'creating', false],
  ])('a %s row is returned as %s (settled: %s) with no touch and no HandyPay request', async (status, state, isSettled) => {
    start();
    database([row(status)]);
    const result = settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT));
    expect(result.state).toBe(state);
    expect(result.settled).toBe(isSettled);
    expect(h.rpc.names()).toEqual(['payment_my_checkout']);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('shows the browser the eight fields of CheckoutView and nothing the row also carried', async () => {
    start();
    database([row('completed', { user_id: MEMBER_ID, provider_session_id: 'cs_test_SECRET0001', checkout_url: 'https://checkout.handypay.me/x', review_reason: 'amount_mismatch', superseded_request: true, failure_code: 'timeout' })]);
    const { view } = settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT));
    expect(Object.keys(view).sort()).toEqual(['amount_minor', 'completed_at', 'currency', 'failure_code', 'id', 'purpose', 'state', 'superseded_request']);
    expect(view).toEqual({
      id: CHECKOUT,
      purpose: 'credit_pack',
      state: 'completed',
      amount_minor: 1499,
      currency: 'usd',
      completed_at: '2026-11-01T12:00:00Z',
      failure_code: 'timeout',
      superseded_request: true,
    });
  });

  it('drops a failure code that is not a plain token and a completion time that is not a date', async () => {
    start();
    database([row('failed', { failure_code: 'Robert"); DROP TABLE', completed_at: 'yesterday-ish' })]);
    const { view } = settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT));
    expect(view).toMatchObject({ failure_code: null, completed_at: null });
  });
});

describe('an open row: one HandyPay read per checkout per ten seconds, decided by the database', () => {
  it('records the return, reads the session through the shared function, and answers with a fresh read of our own row', async () => {
    start();
    const session = await makeSession();
    h.handypay.pay(session);
    database([row('open'), row('completed')], { session });

    const result = settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT));

    expect(result).toMatchObject({ state: 'completed', settled: true });
    expect(h.rpc.names()).toEqual(['payment_my_checkout', 'payment_touch_check', 'payment_resolve_subject', 'payment_apply_session', 'payment_my_checkout']);
    expect(h.rpc.callsOf('payment_my_checkout').map((call) => call.credential)).toEqual(['member', 'member']);
    expect(h.rpc.callsOf('payment_touch_check')[0].credential).toBe('service');
    expect(h.rpc.callsOf('payment_touch_check')[0].args).toEqual({ p_checkout_id: CHECKOUT, p_min_interval_seconds: 10, p_evidence: true });
    expect(h.rpc.callsOf('payment_apply_session')[0].args).toMatchObject({ p_provider_session_id: session, p_payment_status: 'paid', p_amount_total: 1499, p_currency: 'usd' });
    expect(reads()).toEqual(['getPaymentSession']);
    expect(h.rateLimitAsks.map((ask) => ask.kind)).toEqual(['hp-confirm-member', 'hp-confirm']);
  });

  // L1-2 / L3-4: one account pressing confirm all day cannot spend the platform's confirm lane (10 reads in five minutes).
  it('a member gets two reads of the lane per five minutes: the third answers from our own state, and spends neither the database slot nor the lane', async () => {
    const used = new Map<string, number>();
    start({ allowRateLimit: (ask) => {
      const key = `${ask.kind}:${ask.key}`;
      used.set(key, (used.get(key) ?? 0) + ask.cost);
      return (used.get(key) ?? 0) <= ask.max;
    } });
    const session = await makeSession();
    database([row('open')], { session });
    for (let press = 0; press < 2; press += 1) await confirmCheckout(h.env, h.deps, principal(), CHECKOUT);
    expect(used.get('hp-confirm:global')).toBe(2);
    h.rpc.calls.length = 0;
    h.handypay.requests.length = 0;
    expect(settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT))).toMatchObject({ state: 'processing', settled: false });
    expect(h.rpc.callsOf('payment_touch_check')).toHaveLength(0);
    expect(h.handypay.requests).toHaveLength(0);
    expect(used.get('hp-confirm:global')).toBe(2);
  });

  it('the share is per member: another member still has both reads', async () => {
    const used = new Map<string, number>();
    start({ allowRateLimit: (ask) => {
      const key = `${ask.kind}:${ask.key}`;
      used.set(key, (used.get(key) ?? 0) + ask.cost);
      return (used.get(key) ?? 0) <= ask.max;
    } });
    const session = await makeSession();
    database([row('open')], { session });
    for (let press = 0; press < 3; press += 1) await confirmCheckout(h.env, h.deps, principal(), CHECKOUT);
    expect(used.get(`hp-confirm-member:${MEMBER_ID}`)).toBe(3);
    expect(used.get('hp-confirm-member:' + OTHER_MEMBER_ID)).toBeUndefined();
  });

  it('a second confirm inside the ten seconds asks HandyPay nothing: the database says "not now"', async () => {
    start();
    const session = await makeSession();
    database([row('open')], { session });
    let touches = 0;
    h.rpc.script('payment_touch_check', () => rpcOk({ allowed: (touches += 1) === 1, status: 'open', provider_session_id: session }));
    h.rpc.script('payment_apply_session', rpcOk({ ok: true, result: 'not_paid' }));

    const first = settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT));
    const second = settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT));
    const third = settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT));

    expect([first.state, second.state, third.state]).toEqual(['processing', 'processing', 'processing']);
    expect([first.settled, second.settled, third.settled]).toEqual([false, false, false]);
    expect(h.rpc.callsOf('payment_touch_check')).toHaveLength(3);
    expect(reads()).toEqual(['getPaymentSession']);
    expect(h.rpc.callsOf('payment_apply_session')).toHaveLength(1);
  });

  it('an unpaid session leaves the row open: "processing", not settled', async () => {
    start();
    const session = await makeSession();
    database([row('open')], { session });
    h.rpc.script('payment_apply_session', rpcOk({ ok: true, result: 'not_paid' }));
    expect(settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT))).toMatchObject({ state: 'processing', settled: false });
  });

  it('a mismatch the database puts in review is a settled "review", with no refund of the truth to the browser', async () => {
    start();
    const session = await makeSession();
    h.handypay.pay(session);
    database([row('open'), row('review')], { session });
    h.rpc.script('payment_apply_session', rpcOk({ ok: false, reason: 'mismatch', review_reason: 'amount_mismatch' }));
    const result = settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT));
    expect(result).toMatchObject({ state: 'review', settled: true });
    expect(JSON.stringify(result)).not.toContain('amount_mismatch');
  });

  it('a session id the database hands back that is not ours is not read (the lookup in our tables comes first)', async () => {
    start();
    const session = await makeSession();
    h.handypay.pay(session);
    database([row('open')], { session });
    h.rpc.script('payment_resolve_subject', rpcOk({ found: false }));
    expect(settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT))).toMatchObject({ state: 'processing', settled: false });
    expect(reads()).toEqual([]);
    expect(h.rpc.callsOf('payment_apply_session')).toHaveLength(0);
  });

  it('a touch answer with no usable session id reads nothing', async () => {
    start();
    database([row('open')], { session: 'sub_NotASession0001' });
    expect(settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT))).toMatchObject({ state: 'processing' });
    expect(h.rpc.names()).toEqual(['payment_my_checkout', 'payment_touch_check']);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('a paid session whose order or purpose is not the row\'s is handed to the database as foreign (it refuses it): nothing is delivered', async () => {
    start();
    const foreign = await makeSession(OTHER_CHECKOUT);
    h.handypay.pay(foreign);
    database([row('open')], { session: foreign });
    h.rpc.script('payment_apply_session', rpcOk({ ok: false, reason: 'mismatch', review_reason: 'foreign_session' }));
    expect(settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT))).toMatchObject({ state: 'processing', settled: false });
    expect(h.rpc.callsOf('payment_apply_session').map((call) => call.args.p_metadata_ok)).toEqual([false]);

    h.rpc.calls.length = 0;
    const wrongPurpose = await makeSession(CHECKOUT, 'ad_deposit');
    h.handypay.pay(wrongPurpose);
    database([row('open')], { session: wrongPurpose });
    h.rpc.script('payment_apply_session', rpcOk({ ok: false, reason: 'mismatch', review_reason: 'foreign_session' }));
    expect(settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT))).toMatchObject({ state: 'processing', settled: false });
    expect(h.rpc.callsOf('payment_apply_session').map((call) => call.args.p_metadata_ok)).toEqual([false]);
  });

  it('a touch that fails reads nothing and returns the row as it is', async () => {
    start();
    database([row('open')], { session: 'cs_test_FAKE00000001' });
    h.rpc.script('payment_touch_check', rpcRaise('XX000', 'boom', 500));
    expect(settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT))).toMatchObject({ state: 'processing', settled: false });
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('a re-read that fails after the apply returns the first read, not an error', async () => {
    start();
    const session = await makeSession();
    h.handypay.pay(session);
    database([row('open')], { session });
    let count = 0;
    h.rpc.script('payment_my_checkout', () => ((count += 1) === 1 ? rpcOk(row('open')) : rpcRaise('XX000', 'boom', 500)));
    expect(settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT))).toMatchObject({ state: 'processing', settled: false });
  });
});

describe('no provider error reaches the browser', () => {
  async function openRow(options: PaymentsHarnessOptions = {}): Promise<void> {
    start(options);
    const session = await makeSession();
    h.handypay.pay(session);
    database([row('open')], { session });
  }

  it.each<[string, FakeFault, string | null]>([
    ['a 429', { type: 'http', status: 429, retryAfter: '60' }, 'rate_limited'],
    ['a 500', { type: 'http', status: 500 }, 'unavailable'],
    ['a network error', { type: 'network_error' }, 'unavailable'],
    ['a refused key', { type: 'http', status: 401 }, 'key_refused'],
    ['a 404', { type: 'http', status: 404 }, null],
    ['an answer that is not an envelope', { type: 'wrong_envelope' }, null],
    ['an oversized answer', { type: 'oversized', how: 'streamed' }, null],
  ])('%s: the current state, settled false, and the health counter told only when it should be', async (_name, fault, counted) => {
    await openRow();
    h.handypay.failNext(fault);
    const result = settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT));
    expect(result).toMatchObject({ state: 'processing', settled: false });
    expect(h.rpc.callsOf('payment_record_provider_failure').map((call) => call.args.p_code)).toEqual(counted === null ? [] : [counted]);
    expect(h.rpc.callsOf('payment_apply_session')).toHaveLength(0);
  });

  it('a denied budget is the same answer and never touches the failure counter', async () => {
    await openRow({ allowRateLimit: (ask) => ask.kind !== 'hp-confirm' });
    expect(settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT))).toMatchObject({ state: 'processing', settled: false });
    expect(h.handypay.requests.filter((request) => request.method === 'GET')).toHaveLength(0);
    expect(h.rpc.callsOf('payment_record_provider_failure')).toHaveLength(0);
  });

  it('a database that cannot apply is the same answer too', async () => {
    await openRow();
    h.rpc.script('payment_apply_session', rpcRaise('XX000', 'boom', 500));
    expect(settled(await confirmCheckout(h.env, h.deps, principal(), CHECKOUT))).toMatchObject({ state: 'processing', settled: false });
  });

  it('writes no key, secret, token, session id or URL to the log on any of these paths', async () => {
    await openRow();
    h.handypay.failNext({ type: 'http', status: 429, retryAfter: '60' });
    await confirmCheckout(h.env, h.deps, principal(), CHECKOUT);
    h.handypay.failNext({ type: 'http', status: 401 });
    await confirmCheckout(h.env, h.deps, principal(), CHECKOUT);
    const all = logged.join('\n');
    for (const secret of [TEST_API_KEY, TEST_WEBHOOK_SECRET, h.member.token, 'cs_test_', 'checkout.handypay.me', 'Bearer', MEMBER_ID]) expect(all).not.toContain(secret);
    for (const line of logged) expect(() => JSON.parse(line)).not.toThrow();
  });
});
