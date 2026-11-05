import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandyPayClient } from '../handypay/client';
import { TEST_API_KEY, TEST_LIVE_API_KEY, type FakeFault } from '../handypay/testkit';
import {
  adminEvents,
  adminItems,
  adminPayments,
  adminRecheck,
  adminRefund,
  adminResolve,
  adminResolveRefund,
  adminState,
  adminSwitch,
  parseEventsQuery,
  parseItemsRequest,
  parsePaymentsQuery,
  parseRecheckRequest,
  parseRefundRequest,
  parseResolveRefundRequest,
  parseResolveRequest,
  parseSwitchRequest,
} from './admin';
import { MEMBER_ID, paymentsHarness, rpcOk, rpcRaise, STAFF_ID, type PaymentsHarness, type PaymentsHarnessOptions, type RpcCall, type RpcReply } from './testkit';

const CHECKOUT = '11111111-2222-4333-8444-555555555555';
const REFUND = '22222222-3333-4444-8555-666666666666';
const ITEM = '33333333-4444-4555-8666-777777777777';
const CODE = '482913';

let h: PaymentsHarness;
let logged: string[];

function start(options: PaymentsHarnessOptions = {}): PaymentsHarness {
  h = paymentsHarness(options);
  h.stubGlobalFetch();
  h.rpc.script('payment_record_provider_failure', rpcOk({ ok: true, status: 'ok', degraded_until: null }));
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

const staff = () => ({ userId: STAFF_ID, accessToken: h.staff.token });

/** A staff function as the database answers it: staff get `reply`, anyone else gets the role refusal. */
function staffOnly(reply: RpcReply | ((args: Readonly<Record<string, unknown>>, call: RpcCall) => RpcReply)) {
  return (args: Readonly<Record<string, unknown>>, call: RpcCall): RpcReply => {
    if (call.userId !== STAFF_ID) return rpcRaise('42501', 'unauthorized', 403);
    return typeof reply === 'function' ? reply(args, call) : reply;
  };
}

describe('request guards', () => {
  beforeEach(() => {
    start();
  });

  it('parseSwitchRequest takes the mode, the purposes, the age and the code, and nothing else', () => {
    expect(parseSwitchRequest({ mode: 'off' })).toEqual({ mode: 'off' });
    expect(parseSwitchRequest({ mode: 'admin', purposes: ['credit_pack', 'ai_plan'], min_account_age_hours: 24, code: CODE, secret: 'x', ...JSON.parse('{"__proto__": {"mode": "on"}}') })).toEqual({
      mode: 'admin',
      purposes: ['credit_pack', 'ai_plan'],
      min_account_age_hours: 24,
      code: CODE,
    });
    expect(parseSwitchRequest({ mode: 'on', purposes: null, min_account_age_hours: null, code: null })).toEqual({ mode: 'on' });
  });

  it.each([
    ['not an object', 'on'],
    ['an array', ['on']],
    ['no mode', {}],
    ['an unknown mode', { mode: 'maybe' }],
    ['purposes that are not a list', { mode: 'on', purposes: 'credit_pack' }],
    ['an unknown purpose', { mode: 'on', purposes: ['gold'] }],
    ['a repeated purpose', { mode: 'on', purposes: ['ai_plan', 'ai_plan'] }],
    ['too many purposes', { mode: 'on', purposes: ['ai_plan', 'credit_pack', 'ad_deposit', 'ai_plan'] }],
    ['a negative age', { mode: 'on', min_account_age_hours: -1 }],
    ['a fractional age', { mode: 'on', min_account_age_hours: 1.5 }],
    ['an age beyond the database ceiling of 720 hours (30 days)', { mode: 'on', min_account_age_hours: 721 }],
    ['an age that is text', { mode: 'on', min_account_age_hours: '24' }],
    ['a code that is a number', { mode: 'on', code: 482913 }],
    ['an empty code', { mode: 'on', code: '' }],
    ['a code of 129 characters', { mode: 'on', code: '1'.repeat(129) }],
  ])('parseSwitchRequest refuses %s', (_name, body) => {
    expect(parseSwitchRequest(body)).toBeNull();
  });

  it('parseItemsRequest needs the purpose, 1 to 100 uuids and a boolean', () => {
    expect(parseItemsRequest({ purpose: 'ai_plan', item_ids: [ITEM], enabled: true, code: CODE })).toEqual({ purpose: 'ai_plan', item_ids: [ITEM], enabled: true, code: CODE });
    expect(parseItemsRequest({ purpose: 'credit_pack', item_ids: [ITEM], enabled: false })).toEqual({ purpose: 'credit_pack', item_ids: [ITEM], enabled: false });
    for (const body of [
      { purpose: 'ad_deposit', item_ids: [ITEM], enabled: true },
      { purpose: 'ai_plan', item_ids: [], enabled: true },
      { purpose: 'ai_plan', item_ids: Array.from({ length: 101 }, () => ITEM), enabled: true },
      { purpose: 'ai_plan', item_ids: ['not-a-uuid'], enabled: true },
      { purpose: 'ai_plan', item_ids: [ITEM], enabled: 'yes' },
      { purpose: 'ai_plan', item_ids: ITEM, enabled: true },
      { purpose: 'ai_plan', item_ids: [ITEM], enabled: true, code: {} },
    ]) {
      expect(parseItemsRequest(body)).toBeNull();
    }
  });

  it('parseRefundRequest REQUIRES the security code and keeps only the known fields', () => {
    expect(parseRefundRequest({ checkout_id: CHECKOUT, code: CODE })).toEqual({ checkout_id: CHECKOUT, code: CODE });
    expect(parseRefundRequest({ checkout_id: CHECKOUT, code: CODE, amount_minor: 500, reason: 'duplicate', credits_action: 'keep', extra: 1 })).toEqual({
      checkout_id: CHECKOUT,
      code: CODE,
      amount_minor: 500,
      reason: 'duplicate',
      credits_action: 'keep',
    });
    for (const body of [
      { checkout_id: CHECKOUT },
      { checkout_id: CHECKOUT, code: '' },
      { checkout_id: 'x', code: CODE },
      { checkout_id: CHECKOUT, code: CODE, amount_minor: 0 },
      { checkout_id: CHECKOUT, code: CODE, amount_minor: 1.5 },
      { checkout_id: CHECKOUT, code: CODE, amount_minor: '500' },
      { checkout_id: CHECKOUT, code: CODE, reason: 'because' },
      { checkout_id: CHECKOUT, code: CODE, credits_action: 'burn' },
    ]) {
      expect(parseRefundRequest(body)).toBeNull();
    }
  });

  it('parseResolveRefundRequest needs the refund, the outcome, a valid note and the code', () => {
    const good = { refund_id: REFUND, outcome: 'succeeded', amount_minor: 750, note: 'Seen in the dashboard', code: CODE };
    expect(parseResolveRefundRequest(good)).toEqual(good);
    expect(parseResolveRefundRequest({ ...good, outcome: 'rejected', amount_minor: undefined })).toEqual({ refund_id: REFUND, outcome: 'rejected', note: 'Seen in the dashboard', code: CODE });
    for (const bad of [{ code: undefined }, { outcome: 'unknown' }, { note: 'abcd' }, { note: 'a'.repeat(501) }, { note: 'line\u0000break ok?' }, { note: 'rtl ‮ trick' }, { amount_minor: -5 }, { refund_id: 'nope' }]) {
      expect(parseResolveRefundRequest({ ...good, ...bad })).toBeNull();
    }
  });

  it('notes are validated, never repaired: control characters and over-long text are refusals; the note is trimmed, five to 500 characters', () => {
    expect(parseResolveRequest({ checkout_id: CHECKOUT, note: '  delivered by hand  ' })).toEqual({ checkout_id: CHECKOUT, note: 'delivered by hand' });
    expect(parseResolveRequest({ checkout_id: CHECKOUT, note: 'a'.repeat(500) })?.note).toHaveLength(500);
    expect(parseResolveRequest({ checkout_id: CHECKOUT, note: '    ab    ' })).toBeNull();
    expect(parseResolveRequest({ checkout_id: CHECKOUT, note: 'a'.repeat(501) })).toBeNull();
    expect(parseResolveRequest({ checkout_id: CHECKOUT, note: 'bad\u0007bell' })).toBeNull();
    expect(parseResolveRequest({ checkout_id: CHECKOUT })).toBeNull();
    expect(parseRecheckRequest({ checkout_id: CHECKOUT })).toEqual({ checkout_id: CHECKOUT });
    expect(parseRecheckRequest({ checkout_id: 'x' })).toBeNull();
  });

  it('parsePaymentsQuery and parseEventsQuery take closed values and a bounded limit', () => {
    expect(parsePaymentsQuery(new URLSearchParams(''))).toEqual({ status: null, flag: null, before: null, limit: 50 });
    expect(parsePaymentsQuery(new URLSearchParams('status=review&flag=unknown_refund&before=2026-11-01T12:00:00Z&limit=100'))).toEqual({
      status: 'review',
      flag: 'unknown_refund',
      before: '2026-11-01T12:00:00Z',
      limit: 100,
    });
    for (const query of ['status=bogus', 'flag=other', 'before=yesterday', 'before=2026-13-45T99:99:99Z', 'limit=0', 'limit=101', 'limit=abc', 'limit=1e2', 'limit=-1']) {
      expect(parsePaymentsQuery(new URLSearchParams(query))).toBeNull();
    }
    expect(parseEventsQuery(new URLSearchParams('status=unmatched&limit=5'))).toEqual({ status: 'unmatched', limit: 5 });
    expect(parseEventsQuery(new URLSearchParams(''))).toEqual({ status: null, limit: 50 });
    expect(parseEventsQuery(new URLSearchParams('status=done'))).toBeNull();
    expect(parseEventsQuery(new URLSearchParams('limit=500'))).toBeNull();
  });
});

describe('who is staff is the database\'s answer, with the staff member\'s own token', () => {
  type Principal = { userId: string; accessToken: string };
  const calls: [string, (who: Principal) => Promise<unknown>, string][] = [
    ['adminState', (who) => adminState(h.env, who), 'payment_admin_state'],
    ['adminPayments', (who) => adminPayments(h.env, who, { status: null, flag: null, before: null, limit: 50 }), 'payment_admin_list'],
    ['adminEvents', (who) => adminEvents(h.env, who, { status: null, limit: 50 }), 'payment_admin_list_events'],
    ['adminSwitch', (who) => adminSwitch(h.env, who, { mode: 'off' }), 'payment_admin_set_card'],
    ['adminItems', (who) => adminItems(h.env, who, { purpose: 'ai_plan', item_ids: [ITEM], enabled: false }), 'payment_admin_set_card_items'],
    ['adminResolve', (who) => adminResolve(h.env, who, { checkout_id: CHECKOUT, note: 'handled by hand' }), 'payment_admin_resolve'],
    ['adminResolveRefund', (who) => adminResolveRefund(h.env, who, { refund_id: REFUND, outcome: 'rejected', note: 'dashboard says no', code: CODE }), 'payment_admin_resolve_refund'],
  ];

  it.each(calls)('%s: a non-staff caller is forbidden (403), and the call travels with its own token', async (_name, run, fn) => {
    start();
    h.rpc.script(fn, staffOnly(rpcOk({ ok: true, settings: { card_mode: 'off' }, provider: {}, items: [] })));
    const outcome = await run({ userId: MEMBER_ID, accessToken: h.member.token });
    expect(outcome).toEqual({ ok: false, code: 'forbidden', status: 403 });
    expect(h.rpc.calls.map((call) => call.credential)).toEqual(['member']);
    expect(h.rpc.calls[0].userId).toBe(MEMBER_ID);
  });

  it('never reaches the database with the service key for a staff read or write', async () => {
    start();
    h.rpc.script('payment_admin_state', staffOnly(rpcOk({ settings: {}, provider: {}, items: [] })));
    await adminState(h.env, staff());
    expect(h.rpc.calls).toHaveLength(1);
    expect(h.rpc.calls[0]).toMatchObject({ fn: 'payment_admin_state', credential: 'member', userId: STAFF_ID });
  });

  it.each([
    ['a missing row', rpcRaise('PT404', 'not_found', 404), { code: 'not_found', status: 404 }],
    ['an invalid argument', rpcRaise('PT400', 'invalid_argument'), { code: 'invalid_request', status: 400 }],
    ['a database error', rpcRaise('XX000', 'boom', 500), { code: 'provider_unavailable', status: 503 }],
  ])('%s -> %j', async (_name, reply, expected) => {
    start();
    h.rpc.script('payment_admin_resolve', reply);
    expect(await adminResolve(h.env, staff(), { checkout_id: CHECKOUT, note: 'handled by hand' })).toEqual({ ok: false, ...expected });
  });
});

describe('reads', () => {
  it('adminState forwards the database\'s object and sends no argument', async () => {
    start();
    const state = { settings: { card_mode: 'off' }, provider: { status: 'unknown' }, counts: {}, ages: {}, items: [], shapes: [] };
    h.rpc.script('payment_admin_state', staffOnly(rpcOk(state)));
    expect(await adminState(h.env, staff())).toEqual({ ok: true, value: state });
    expect(h.rpc.calls[0].args).toEqual({});
  });

  it.each([
    ['an array', []],
    ['text', 'state'],
    ['an object without the settings', { provider: {}, items: [] }],
  ])('adminState refuses %s as an answer: 503', async (_name, body) => {
    start();
    h.rpc.script('payment_admin_state', staffOnly(rpcOk(body)));
    expect(await adminState(h.env, staff())).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
  });

  it('adminPayments and adminEvents pass the filters as arguments, null when absent', async () => {
    start();
    h.rpc.script('payment_admin_list', staffOnly(rpcOk({ items: [], next_before: null })));
    h.rpc.script('payment_admin_list_events', staffOnly(rpcOk({ items: [] })));
    await adminPayments(h.env, staff(), { status: 'review', flag: 'unknown_refund', before: '2026-11-01T12:00:00Z', limit: 20 });
    await adminPayments(h.env, staff(), { status: null, flag: null, before: null, limit: 50 });
    await adminEvents(h.env, staff(), { status: 'unmatched', limit: 10 });
    expect(h.rpc.callsOf('payment_admin_list').map((call) => call.args)).toEqual([
      { p_status: 'review', p_flag: 'unknown_refund', p_limit: 20, p_before: '2026-11-01T12:00:00Z' },
      { p_status: null, p_flag: null, p_limit: 50, p_before: null },
    ]);
    expect(h.rpc.callsOf('payment_admin_list_events')[0].args).toEqual({ p_status: 'unmatched', p_limit: 10 });
  });

  it('refuses a list answer without an items array', async () => {
    start();
    h.rpc.script('payment_admin_list', staffOnly(rpcOk({ rows: [] })));
    expect(await adminPayments(h.env, staff(), { status: null, flag: null, before: null, limit: 50 })).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
  });
});

describe('writes that are data, not errors', () => {
  it('adminSwitch sends every argument, null for what was not sent, and answers only {ok: true} (the new settings are the state route\'s business)', async () => {
    start();
    h.rpc.script('payment_admin_set_card', staffOnly(rpcOk({ ok: true, settings: { card_mode: 'on' } })));
    expect(await adminSwitch(h.env, staff(), { mode: 'on', purposes: ['credit_pack'], min_account_age_hours: 48, code: CODE })).toEqual({ ok: true, value: { ok: true } });
    expect(await adminSwitch(h.env, staff(), { mode: 'off' })).toEqual({ ok: true, value: { ok: true } });
    expect(h.rpc.callsOf('payment_admin_set_card').map((call) => call.args)).toEqual([
      { p_mode: 'on', p_purposes: ['credit_pack'], p_code: CODE, p_min_account_age_hours: 48 },
      { p_mode: 'off', p_purposes: null, p_code: null, p_min_account_age_hours: null },
    ]);
  });

  it.each(['no_code', 'invalid_code', 'locked'])('a refused security code (%s) is an answer, not an error: the failure is data', async (reason) => {
    start();
    h.rpc.script('payment_admin_set_card', staffOnly(rpcOk({ ok: false, reason })));
    h.rpc.script('payment_admin_set_card_items', staffOnly(rpcOk({ ok: false, reason })));
    expect(await adminSwitch(h.env, staff(), { mode: 'on', code: 'wrong' })).toEqual({ ok: true, value: { ok: false, reason } });
    expect(await adminItems(h.env, staff(), { purpose: 'credit_pack', item_ids: [ITEM], enabled: true })).toEqual({ ok: true, value: { ok: false, reason } });
  });

  it('never passes on a reason it does not know, free text included', async () => {
    start();
    for (const reply of [{ ok: false, reason: 'Pedido não encontrado.' }, { ok: false, reason: 'weird_new_reason' }, { ok: false }, { ok: 'true' }, 'ok', null]) {
      h.rpc.script('payment_admin_set_card', staffOnly(rpcOk(reply)));
      expect(await adminSwitch(h.env, staff(), { mode: 'off' })).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    }
  });

  it('adminItems maps its arguments; adminResolve answers its own refusals', async () => {
    start();
    h.rpc.script('payment_admin_set_card_items', staffOnly(rpcOk({ ok: true, count: 1 })));
    h.rpc.script('payment_admin_resolve', staffOnly(rpcOk({ ok: false, reason: 'not_flagged' })));
    expect(await adminItems(h.env, staff(), { purpose: 'ai_plan', item_ids: [ITEM], enabled: true, code: CODE })).toEqual({ ok: true, value: { ok: true } });
    expect(h.rpc.callsOf('payment_admin_set_card_items')[0].args).toEqual({ p_purpose: 'ai_plan', p_item_ids: [ITEM], p_enabled: true, p_code: CODE });
    expect(await adminResolve(h.env, staff(), { checkout_id: CHECKOUT, note: 'handled by hand' })).toEqual({ ok: true, value: { ok: false, reason: 'not_flagged' } });
    expect(h.rpc.callsOf('payment_admin_resolve')[0].args).toEqual({ p_checkout_id: CHECKOUT, p_note: 'handled by hand' });
  });

  it('adminResolveRefund passes the real amount and the code, and knows its refusals', async () => {
    start();
    h.rpc.script('payment_admin_resolve_refund', staffOnly(rpcOk({ ok: true, state: 'succeeded', reversed_minor: 750 })));
    expect(await adminResolveRefund(h.env, staff(), { refund_id: REFUND, outcome: 'succeeded', amount_minor: 750, note: 'Seen in the dashboard', code: CODE })).toEqual({ ok: true, value: { ok: true } });
    expect(h.rpc.callsOf('payment_admin_resolve_refund')[0].args).toEqual({ p_refund_id: REFUND, p_outcome: 'succeeded', p_amount_minor: 750, p_note: 'Seen in the dashboard', p_code: CODE });
    for (const reason of ['unknown_refund', 'not_unknown', 'invalid_amount', 'invalid_code']) {
      h.rpc.script('payment_admin_resolve_refund', staffOnly(rpcOk({ ok: false, reason })));
      expect(await adminResolveRefund(h.env, staff(), { refund_id: REFUND, outcome: 'rejected', note: 'dashboard says no', code: CODE })).toEqual({ ok: true, value: { ok: false, reason } });
    }
  });

  it('never writes the security code into a log line', async () => {
    start();
    h.rpc.script('payment_admin_set_card', staffOnly(rpcOk({ ok: false, reason: 'invalid_code' })));
    h.rpc.script('payment_admin_set_card_items', staffOnly(rpcRaise('XX000', 'boom', 500)));
    await adminSwitch(h.env, staff(), { mode: 'on', code: CODE });
    await adminItems(h.env, staff(), { purpose: 'ai_plan', item_ids: [ITEM], enabled: true, code: CODE });
    expect(logged.join('\n')).not.toContain(CODE);
  });
});

describe('a refund', () => {
  const REQUEST = { checkout_id: CHECKOUT, code: CODE } as const;

  /** A paid session at the fake, a reservation for it, and a database that settles whatever outcome it is told. */
  async function world(options: { amount?: number; refundMinor?: number; livemode?: boolean } = {}): Promise<string> {
    const client = createHandyPayClient({ apiKey: h.env.HIMMIH_PAY ?? TEST_API_KEY, fetch: h.handypay.fetch });
    const created = await client.createPaymentSession({
      lineItems: [{ name: 'HIMMIH AI credits - 75', amount: options.amount ?? 1499, currency: 'usd', quantity: 1 }],
      successUrl: 'https://immitrip.com/credits?payment=return',
      cancelUrl: 'https://immitrip.com/credits?payment=cancelled',
      metadata: { order_id: CHECKOUT, purpose: 'credit_pack' },
    });
    h.handypay.pay(created.id);
    h.handypay.requests.length = 0;
    h.outbound.length = 0;
    h.rpc.script(
      'payment_admin_begin_refund',
      staffOnly(rpcOk({ ok: true, refund_id: REFUND, provider_session_id: created.id, livemode: options.livemode ?? false, purpose: 'credit_pack', refund_minor: options.refundMinor ?? 1499 })),
    );
    h.rpc.script('payment_finish_refund', (args) =>
      rpcOk({ ok: true, state: args.p_outcome, reversed_minor: args.p_outcome === 'succeeded' ? options.refundMinor ?? 1499 : 0, checkout_status: 'refunded' }),
    );
    return created.id;
  }

  it('reserves in the database BEFORE it asks HandyPay, and writes the outcome back AFTER', async () => {
    // The HandyPay client uses the global fetch here, so the harness records every outbound call in ONE ordered list.
    start({ injectHandyPayFetch: false });
    const sessionId = await world();
    const outcome = await adminRefund(h.env, h.deps, staff(), { ...REQUEST, reason: 'duplicate' });
    expect(outcome).toEqual({ ok: true, value: { ok: true, refund_id: REFUND, state: 'done', reversed_minor: 1499 } });

    expect(h.outbound.map((entry) => entry.url.replace('https://db.test/rest/v1/rpc/', 'rpc:').replace('https://api.handypay.me/api/v1/', 'handypay:'))).toEqual([
      'rpc:payment_admin_begin_refund',
      'handypay:refunds',
      'rpc:payment_finish_refund',
    ]);
    const [begin, finish] = [h.rpc.calls[0], h.rpc.calls[1]];
    expect(begin).toMatchObject({ fn: 'payment_admin_begin_refund', credential: 'member', userId: STAFF_ID });
    expect(begin.args).toEqual({ p_checkout_id: CHECKOUT, p_amount_minor: null, p_credits_action: 'claw_back_unspent', p_reason: 'duplicate', p_code: CODE });
    expect(finish).toMatchObject({ fn: 'payment_finish_refund', credential: 'service' });
    expect(finish.args).toMatchObject({ p_refund_id: REFUND, p_outcome: 'succeeded' });
    expect(String(finish.args.p_provider_ref)).toMatch(/^re_/);
    expect(h.handypay.requests[0].body).toEqual({ session_id: sessionId, amount: 1499, reason: 'duplicate' });
  });

  it('sends the amount the reservation says, not one of the request, and passes the staff choices to the reservation', async () => {
    start();
    await world({ refundMinor: 500 });
    const outcome = await adminRefund(h.env, h.deps, staff(), { ...REQUEST, amount_minor: 500, credits_action: 'keep' });
    expect(outcome).toMatchObject({ ok: true, value: { state: 'done', reversed_minor: 500 } });
    expect(h.rpc.calls[0].args).toMatchObject({ p_amount_minor: 500, p_credits_action: 'keep', p_reason: null });
    expect(h.handypay.requests[0].body).toEqual({ session_id: expect.any(String), amount: 500 });
  });

  it.each(['no_code', 'invalid_code', 'locked', 'not_found', 'not_refundable', 'refund_in_progress', 'nothing_refundable', 'invalid_amount'])(
    'a refusal of the reservation (%s) is data and reaches neither HandyPay nor the settlement',
    async (reason) => {
      start();
      await world();
      h.rpc.script('payment_admin_begin_refund', staffOnly(rpcOk({ ok: false, reason })));
      expect(await adminRefund(h.env, h.deps, staff(), REQUEST)).toEqual({ ok: true, value: { ok: false, reason } });
      expect(h.handypay.requests).toHaveLength(0);
      expect(h.rpc.names()).toEqual(['payment_admin_begin_refund']);
    },
  );

  it('a non-staff caller is forbidden and nothing else is called', async () => {
    start();
    await world();
    expect(await adminRefund(h.env, h.deps, { userId: MEMBER_ID, accessToken: h.member.token }, REQUEST)).toEqual({ ok: false, code: 'forbidden', status: 403 });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.names()).toEqual(['payment_admin_begin_refund']);
  });

  it.each([
    ['a refusal reason it does not know', rpcOk({ ok: false, reason: 'Pagamento inexistente' })],
    ['an answer that is not an object', rpcOk('yes')],
    ['a yes without the reservation', rpcOk({ ok: true })],
    ['a yes with an amount it cannot read', rpcOk({ ok: true, refund_id: REFUND, provider_session_id: 'cs_test_whatever12345', livemode: false, purpose: 'credit_pack', refund_minor: 0 })],
    ['a yes naming something that is not a session', rpcOk({ ok: true, refund_id: REFUND, provider_session_id: 'pi_wrong_kind_of_id', livemode: false, purpose: 'credit_pack', refund_minor: 10 })],
  ])('%s from the reservation is a failure of the route and never reaches HandyPay', async (_name, reply) => {
    start();
    await world();
    h.rpc.script('payment_admin_begin_refund', staffOnly(reply));
    expect(await adminRefund(h.env, h.deps, staff(), REQUEST)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.callsOf('payment_finish_refund')).toHaveLength(0);
  });

  it.each([
    ['a refusal of the amount', 'rejected', { type: 'http', status: 400, code: 'refund_amount_too_large' }],
    ['a payment HandyPay cannot find', 'rejected', { type: 'http', status: 404, code: 'payment_not_found' }],
    ['a rate limit', 'rejected', { type: 'http', status: 429, retryAfter: '60' }],
    ['a refused key', 'rejected', { type: 'http', status: 401 }],
    ['already refunded', 'unknown', { type: 'http', status: 400, code: 'already_refunded' }],
    ['a server error', 'unknown', { type: 'http', status: 500 }],
    ['a conflict', 'unknown', { type: 'http', status: 409 }],
    ['a connection that dies', 'unknown', { type: 'network_error' }],
    ['an answer that is not JSON', 'unknown', { type: 'malformed_json' }],
  ] as const satisfies readonly [string, string, FakeFault][])('%s settles as %s', async (_name, settled, fault) => {
    start();
    await world();
    h.handypay.failNext(fault, { endpoint: 'createRefund' });
    const outcome = await adminRefund(h.env, h.deps, staff(), REQUEST);
    expect(outcome).toEqual({ ok: true, value: { ok: true, refund_id: REFUND, state: settled, reversed_minor: 0 } });
    expect(h.rpc.callsOf('payment_finish_refund')[0].args).toMatchObject({ p_outcome: settled, p_provider_ref: null });
    expect(logged.some((line) => line.includes('refund_unknown'))).toBe(settled === 'unknown');
  });

  it('feeds the provider health only for the failures that are about HandyPay: a 429, a 5xx, a refused key; not a refused amount', async () => {
    start();
    await world();
    for (const status of [400, 429, 500, 401]) {
      h.handypay.failNext({ type: 'http', status, code: status === 400 ? 'refund_not_allowed' : undefined }, { endpoint: 'createRefund' });
      await adminRefund(h.env, h.deps, staff(), REQUEST);
    }
    expect(h.rpc.callsOf('payment_record_provider_failure').map((call) => call.args.p_code)).toEqual(['rate_limited', 'unavailable', 'key_refused']);
  });

  it('settles a refund HandyPay answered with another amount as unknown, for the dashboard to decide', async () => {
    start();
    await world();
    const real = h.handypay.fetch;
    h.deps.fetch = async (url, init) => {
      const response = await real(url, init);
      if (!url.endsWith('/refunds')) return response;
      const body = (await response.json()) as { data: Record<string, unknown> };
      return Response.json({ ...body, data: { ...body.data, amount_cents: 1 } });
    };
    expect(await adminRefund(h.env, h.deps, staff(), REQUEST)).toMatchObject({ ok: true, value: { state: 'unknown' } });
  });

  it.each([
    ['no key at all', { apiKey: null }, false],
    ['a key of the other mode', { apiKey: TEST_LIVE_API_KEY }, false],
  ])('sends nothing and releases the reservation with %s', async (_name, options, livemode) => {
    start(options);
    await world({ livemode });
    expect(await adminRefund(h.env, h.deps, staff(), REQUEST)).toMatchObject({ ok: true, value: { state: 'rejected', reversed_minor: 0 } });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.callsOf('payment_finish_refund')[0].args).toMatchObject({ p_outcome: 'rejected' });
  });

  it('never counts OUR spent budget as the provider\'s failure, and releases the reservation', async () => {
    start({ allowRateLimit: false });
    await world();
    expect(await adminRefund(h.env, h.deps, staff(), REQUEST)).toMatchObject({ ok: true, value: { state: 'rejected' } });
    expect(h.rpc.callsOf('payment_record_provider_failure')).toHaveLength(0);
  });

  it('retries the settlement once, and reports a 503 and an alert when the database will not take it at all', async () => {
    start();
    await world();
    let attempts = 0;
    h.rpc.script('payment_finish_refund', () => (attempts++ === 0 ? rpcRaise('XX000', 'down', 500) : rpcOk({ ok: true, state: 'succeeded', reversed_minor: 1499, checkout_status: 'refunded' })));
    expect(await adminRefund(h.env, h.deps, staff(), REQUEST)).toMatchObject({ ok: true, value: { state: 'done' } });
    expect(h.rpc.callsOf('payment_finish_refund')).toHaveLength(2);

    await world();
    h.rpc.script('payment_finish_refund', rpcRaise('XX000', 'down', 500));
    expect(await adminRefund(h.env, h.deps, staff(), REQUEST)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(logged.some((line) => line.includes('refund_unknown'))).toBe(true);
  });

  it('does not retry a settlement the database answered with a refusal', async () => {
    start();
    await world();
    h.rpc.script('payment_finish_refund', rpcOk({ ok: false, reason: 'not_pending' }));
    expect(await adminRefund(h.env, h.deps, staff(), REQUEST)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(h.rpc.callsOf('payment_finish_refund')).toHaveLength(1);
  });

  it('runs on the manage lane alone', async () => {
    start();
    await world();
    await adminRefund(h.env, h.deps, staff(), REQUEST);
    expect([...new Set(h.rateLimitAsks.map((ask) => ask.kind))]).toEqual(['hp-manage']);
  });
});

describe('re-checking an open row', () => {
  function row(status: string, sessionId: string | null, extra: Record<string, unknown> = {}): Record<string, unknown> {
    return { id: CHECKOUT, purpose: 'credit_pack', status, livemode: false, amount_minor: 1499, currency: 'usd', provider_session_id: sessionId, provider_subscription_id: null, reversed_minor: 0, review_reason: null, ...extra };
  }

  async function openSession(): Promise<string> {
    const client = createHandyPayClient({ apiKey: TEST_API_KEY, fetch: h.handypay.fetch });
    const created = await client.createPaymentSession({
      lineItems: [{ name: 'HIMMIH AI credits - 75', amount: 1499, currency: 'usd', quantity: 1 }],
      successUrl: 'https://immitrip.com/credits?payment=return',
      cancelUrl: 'https://immitrip.com/credits?payment=cancelled',
      metadata: { order_id: CHECKOUT, purpose: 'credit_pack' },
    });
    h.handypay.requests.length = 0;
    return created.id;
  }

  function database(sessionId: string | null, rows: Record<string, unknown>[]): void {
    let reads = 0;
    h.rpc.script('payment_admin_get', staffOnly(() => rpcOk(rows[Math.min(reads++, rows.length - 1)])));
    h.rpc.script('payment_touch_check', rpcOk({ allowed: true, status: 'open', provider_session_id: sessionId }));
    h.rpc.script('payment_resolve_subject', rpcOk({ found: true, checkout_id: CHECKOUT, purpose: 'credit_pack', status: 'open', livemode: false, provider_session_id: sessionId, provider_subscription_id: null, created_at: '2026-11-01T11:00:00Z' }));
    h.rpc.script('payment_apply_session', rpcOk({ ok: true, result: 'completed', purpose: 'credit_pack' }));
  }

  it('asks HandyPay once for an open row, through the shared apply on the confirm lane, and answers with the refreshed view', async () => {
    start();
    const sessionId = await openSession();
    h.handypay.pay(sessionId);
    h.handypay.requests.length = 0;
    database(sessionId, [row('open', sessionId), row('completed', sessionId, { completed_at: '2026-11-01T12:00:00Z' })]);
    const outcome = await adminRecheck(h.env, h.deps, staff(), { checkout_id: CHECKOUT });
    expect(outcome).toEqual({
      ok: true,
      value: { ok: true, checkout: { id: CHECKOUT, purpose: 'credit_pack', state: 'completed', amount_minor: 1499, currency: 'usd', completed_at: '2026-11-01T12:00:00Z', failure_code: null, superseded_request: false } },
    });
    expect(h.handypay.requests.map((request) => request.operation)).toEqual(['getPaymentSession']);
    expect(h.rpc.callsOf('payment_apply_session')).toHaveLength(1);
    expect(h.rpc.callsOf('payment_admin_get').every((call) => call.credential === 'member' && call.userId === STAFF_ID)).toBe(true);
    // L3-3: never the manage lane (the member's cancel and the refunds); the database is told the read is for an ACTION.
    expect([...new Set(h.rateLimitAsks.map((ask) => ask.kind))]).toEqual(['hp-confirm']);
    expect(h.rpc.callsOf('payment_admin_get').every((call) => call.args.p_admin_only === true)).toBe(true);
    expect(h.rpc.callsOf('payment_touch_check').map((call) => call.args)).toEqual([{ p_checkout_id: CHECKOUT, p_min_interval_seconds: 10, p_evidence: false }]);
  });

  it('takes the per-checkout slot first: a second press inside ten seconds reads nothing from HandyPay', async () => {
    start();
    const sessionId = await openSession();
    database(sessionId, [row('open', sessionId)]);
    h.rpc.script('payment_touch_check', rpcOk({ allowed: false, status: 'open', provider_session_id: sessionId }));
    const outcome = await adminRecheck(h.env, h.deps, staff(), { checkout_id: CHECKOUT });
    expect(outcome).toMatchObject({ ok: true, value: { ok: true, checkout: { id: CHECKOUT, state: 'processing' } } });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.callsOf('payment_apply_session')).toHaveLength(0);
  });

  it('a slot the database cannot give is "not now", never a failure of the button', async () => {
    start();
    const sessionId = await openSession();
    database(sessionId, [row('open', sessionId)]);
    h.rpc.script('payment_touch_check', rpcRaise('XX000', 'boom', 500));
    expect(await adminRecheck(h.env, h.deps, staff(), { checkout_id: CHECKOUT })).toMatchObject({ ok: true });
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('a staff member who may only look at the payments is refused by the database, before any request exists', async () => {
    start();
    const sessionId = await openSession();
    database(sessionId, [row('open', sessionId)]);
    h.rpc.script('payment_admin_get', (args) => (args.p_admin_only === true ? rpcRaise('42501', 'unauthorized', 403) : rpcOk(row('open', sessionId))));
    expect(await adminRecheck(h.env, h.deps, staff(), { checkout_id: CHECKOUT })).toEqual({ ok: false, code: 'forbidden', status: 403 });
    expect(h.rpc.callsOf('payment_touch_check')).toHaveLength(0);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it.each([
    ['a settled row', 'completed', 'cs_test_whatever12345'],
    ['an open row without a session', 'open', null],
    ['a row still being created', 'creating', null],
  ])('asks HandyPay nothing for %s', async (_name, status, sessionId) => {
    start();
    database(sessionId, [row(status, sessionId)]);
    const outcome = await adminRecheck(h.env, h.deps, staff(), { checkout_id: CHECKOUT });
    expect(outcome).toMatchObject({ ok: true, value: { ok: true, checkout: { id: CHECKOUT } } });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.callsOf('payment_apply_session')).toHaveLength(0);
  });

  it('answers with the current view when HandyPay will not answer: a re-check is a button, not a risk', async () => {
    start();
    const sessionId = await openSession();
    database(sessionId, [row('open', sessionId)]);
    h.handypay.failNext({ type: 'http', status: 500 }, { endpoint: 'getPaymentSession' });
    const outcome = await adminRecheck(h.env, h.deps, staff(), { checkout_id: CHECKOUT });
    expect(outcome).toMatchObject({ ok: true, value: { ok: true, checkout: { state: 'processing' } } });
  });

  it('a non-staff caller is forbidden, an unknown row is 404, an unreadable row is 503', async () => {
    start();
    database(null, [row('open', null)]);
    expect(await adminRecheck(h.env, h.deps, { userId: MEMBER_ID, accessToken: h.member.token }, { checkout_id: CHECKOUT })).toEqual({ ok: false, code: 'forbidden', status: 403 });
    h.rpc.script('payment_admin_get', staffOnly(rpcRaise('PT404', 'not_found', 404)));
    expect(await adminRecheck(h.env, h.deps, staff(), { checkout_id: CHECKOUT })).toEqual({ ok: false, code: 'not_found', status: 404 });
    h.rpc.script('payment_admin_get', staffOnly(rpcOk(row('open', null, { id: '99999999-2222-4333-8444-555555555555' }))));
    expect(await adminRecheck(h.env, h.deps, staff(), { checkout_id: CHECKOUT })).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    h.rpc.script('payment_admin_get', staffOnly(rpcOk({ id: CHECKOUT })));
    expect(await adminRecheck(h.env, h.deps, staff(), { checkout_id: CHECKOUT })).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(h.handypay.requests).toHaveLength(0);
  });
});
