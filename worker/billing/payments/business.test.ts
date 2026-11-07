import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEST_LIVE_API_KEY, TRUSTED_CHECKOUT_ORIGIN } from '../handypay/testkit';
import { businessCardMethods, confirmBusinessCheckout, startBusinessCardCheckout } from './business';
import type { CheckoutOutcome } from './checkout';
import { lineItemName } from './names';
import { MEMBER_ID, OTHER_MEMBER_ID, paymentsHarness, rpcOk, rpcRaise, type PaymentsHarness, type PaymentsHarnessOptions } from './testkit';

const CHECKOUT = '11111111-2222-4333-8444-555555555555';
const ORG = '7d0c2f4e-5b1a-4c3d-9e8f-2a6b4c8d0e1f';
const OTHER_ORG = '3e9a1b7c-6d2f-4a58-8b0c-5f1e7d3a9c24';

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

/** The Business session's access token is the member's own: that is what the route hands the adapter. */
const principal = (token?: string) => ({ userId: MEMBER_ID, accessToken: token ?? h.member.token });

// ---------------------------------------------------------------------------------------------
// startBusinessCardCheckout
// ---------------------------------------------------------------------------------------------

const PLAN_BEGIN = {
  checkout_id: CHECKOUT, purpose: 'business_plan', amount_minor: 24900, currency: 'usd', livemode: false, name_key: 'business_plan',
  snapshot: { code: 'visa', name: 'VISA', months: 12 }, reused: false, checkout_url: null,
};
const CREDITS_BEGIN = {
  checkout_id: CHECKOUT, purpose: 'business_credits', amount_minor: 500, currency: 'usd', livemode: false, name_key: 'business_credits',
  snapshot: { code: 'starter', name: 'Starter', credits: 2500 }, reused: false, checkout_url: null,
};

function businessDatabase(begin = rpcOk(PLAN_BEGIN)): void {
  h.rpc.script('payment_begin_business_checkout', begin);
  h.rpc.script('payment_attach_session', rpcOk({ ok: true, status: 'open' }));
  h.rpc.script('payment_fail_checkout', rpcOk({ ok: true, status: 'failed' }));
  h.rpc.script('payment_record_provider_failure', rpcOk({ ok: true, status: 'ok', degraded_until: null }));
}

function created(outcome: CheckoutOutcome): { url: string; checkout_id: string; reused: boolean } {
  if (!outcome.ok) throw new Error(`expected a checkout, got ${outcome.code} ${outcome.status}`);
  return outcome.value;
}

describe('startBusinessCardCheckout', () => {
  it('begins AS THE MEMBER (the Business session\'s own token), naming the organization and the code only, never an amount', async () => {
    start();
    businessDatabase();
    created(await startBusinessCardCheckout(h.env, h.deps, principal(), { purpose: 'business_plan', organizationId: ORG, code: 'visa' }));

    const begin = h.rpc.callsOf('payment_begin_business_checkout');
    expect(begin).toHaveLength(1);
    expect(begin[0].credential).toBe('member');
    expect(begin[0].userId).toBe(MEMBER_ID);
    expect(begin[0].args).toEqual({ p_purpose: 'business_plan', p_org_id: ORG, p_code: 'visa', p_livemode: false });
    // Only the attach (after HandyPay answered) uses the service key; the generic begin is never asked.
    expect(h.rpc.names()).toEqual(['payment_begin_business_checkout', 'payment_attach_session']);
    expect(h.rpc.callsOf('payment_attach_session')[0].credential).toBe('service');
  });

  it('a plan: the Plan page return URLs, the line item named by its length (never its name), the metadata and the database\'s price', async () => {
    start();
    businessDatabase();
    const value = created(await startBusinessCardCheckout(h.env, h.deps, principal(), { purpose: 'business_plan', organizationId: ORG, code: 'visa' }));
    expect(value).toMatchObject({ checkout_id: CHECKOUT, reused: false });

    const request = h.handypay.requests[0];
    expect(request.body).toEqual({
      line_items: [{ amount: 24900, currency: 'usd', name: 'HIMMIH Business plan - 12 months', quantity: 1 }],
      success_url: `https://business.immitrip.com/plan?payment=return&checkout=${CHECKOUT}`,
      cancel_url: `https://business.immitrip.com/plan?payment=cancelled&checkout=${CHECKOUT}`,
      pass_fees_to_customer: false,
      metadata: { order_id: CHECKOUT, purpose: 'business_plan' },
    });
    // Data minimisation: the organization, its plan's own name and the member's address never reach the provider.
    expect(request.bodyText).not.toContain(ORG);
    expect(request.bodyText).not.toContain('VISA');
    expect(request.bodyText).not.toContain('customer_email');
  });

  it('credits: a one-time session back to the Panfilo.ai page, named by the number of credits', async () => {
    start();
    businessDatabase(rpcOk(CREDITS_BEGIN));
    created(await startBusinessCardCheckout(h.env, h.deps, principal(), { purpose: 'business_credits', organizationId: ORG, code: 'starter' }));
    const request = h.handypay.requests[0];
    expect(request.body).toMatchObject({
      line_items: [{ amount: 500, currency: 'usd', name: 'HIMMIH Business Panfilo.ai credits - 2500', quantity: 1 }],
      success_url: `https://business.immitrip.com/panfilo?payment=return&checkout=${CHECKOUT}`,
      cancel_url: `https://business.immitrip.com/panfilo?payment=cancelled&checkout=${CHECKOUT}`,
      metadata: { order_id: CHECKOUT, purpose: 'business_credits' },
    });
  });

  it.each([
    ['an organization that is not a uuid', { purpose: 'business_plan', organizationId: 'nope', code: 'visa' }],
    ['a code with capitals', { purpose: 'business_plan', organizationId: ORG, code: 'VISA' }],
    ['a code with a quote', { purpose: 'business_credits', organizationId: ORG, code: "starter'--" }],
    ['an empty code', { purpose: 'business_credits', organizationId: ORG, code: '' }],
    ['another purpose', { purpose: 'ad_deposit', organizationId: ORG, code: 'visa' }],
  ])('refuses %s before any call', async (_name, input) => {
    start();
    // The route's types are checked again at run time: a cast in a caller must not reach the database.
    expect(await startBusinessCardCheckout(h.env, h.deps, principal(), input as Parameters<typeof startBusinessCardCheckout>[3]))
      .toEqual({ ok: false, code: 'invalid_request', status: 400 });
    expect(h.outbound).toHaveLength(0);
  });

  it('without the HandyPay secrets the card is unavailable and nothing is called', async () => {
    start({ apiKey: null });
    expect(await startBusinessCardCheckout(h.env, h.deps, principal(), { purpose: 'business_plan', organizationId: ORG, code: 'visa' }))
      .toEqual({ ok: false, code: 'card_unavailable', status: 503 });
    expect(h.outbound).toHaveLength(0);
  });

  it('the database saying no (purpose off, a role that does not pay, not verified, a transfer waiting) is card_unavailable, HandyPay never asked', async () => {
    start();
    businessDatabase(rpcRaise('PT400', 'card_unavailable'));
    expect(await startBusinessCardCheckout(h.env, h.deps, principal(), { purpose: 'business_plan', organizationId: ORG, code: 'visa' }))
      .toEqual({ ok: false, code: 'card_unavailable', status: 409 });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.callsOf('payment_attach_session')).toHaveLength(0);
  });

  it('an attempt still being created is checkout_in_progress; the member\'s hourly cap is rate_limited', async () => {
    start();
    businessDatabase(rpcRaise('PT400', 'checkout_in_progress'));
    expect(await startBusinessCardCheckout(h.env, h.deps, principal(), { purpose: 'business_plan', organizationId: ORG, code: 'visa' }))
      .toEqual({ ok: false, code: 'checkout_in_progress', status: 409 });
    start();
    businessDatabase(rpcRaise('PT400', 'too_many_attempts'));
    expect(await startBusinessCardCheckout(h.env, h.deps, principal(), { purpose: 'business_plan', organizationId: OTHER_ORG, code: 'visa' }))
      .toMatchObject({ ok: false, code: 'rate_limited', status: 429 });
  });

  it('a second click returns the open attempt again, with no second session at HandyPay', async () => {
    start();
    businessDatabase(rpcOk({ ...PLAN_BEGIN, reused: true, checkout_url: `${TRUSTED_CHECKOUT_ORIGIN}/c/pay/cs_abcdef123456` }));
    const value = created(await startBusinessCardCheckout(h.env, h.deps, principal(), { purpose: 'business_plan', organizationId: ORG, code: 'visa' }));
    expect(value.reused).toBe(true);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('a snapshot the line-item template cannot name is refused, and the row is failed: nothing is sold under another name', async () => {
    start();
    businessDatabase(rpcOk({ ...PLAN_BEGIN, snapshot: { code: 'visa', name: 'VISA' } }));
    expect(await startBusinessCardCheckout(h.env, h.deps, principal(), { purpose: 'business_plan', organizationId: ORG, code: 'visa' }))
      .toEqual({ ok: false, code: 'card_unavailable', status: 409 });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.callsOf('payment_fail_checkout')[0].args).toEqual({ p_checkout_id: CHECKOUT, p_code: 'name_refused' });
  });
});

describe('the Business line-item names', () => {
  it('are fixed templates around a number the database computed', () => {
    expect(lineItemName('business_plan', { months: 1 })).toBe('HIMMIH Business plan - 1 month');
    expect(lineItemName('business_plan', { months: 6, name: 'Trip' })).toBe('HIMMIH Business plan - 6 months');
    expect(lineItemName('business_credits', { credits: 30000 })).toBe('HIMMIH Business Panfilo.ai credits - 30000');
  });

  it.each([
    ['business_plan', { months: 0 }], ['business_plan', { months: 37 }], ['business_plan', { months: 1.5 }], ['business_plan', { months: '12' }],
    ['business_credits', { credits: 0 }], ['business_credits', { credits: 10_000_001 }], ['business_credits', {}],
  ] as const)('refuse %s %j', (key, snapshot) => {
    expect(lineItemName(key, snapshot)).toBeNull();
  });
});

// ---------------------------------------------------------------------------------------------
// businessCardMethods
// ---------------------------------------------------------------------------------------------

/** What `payment_card_catalog_business('business_plan', org)` answers. */
function catalog(overrides: Record<string, unknown> = {}, items?: Record<string, unknown>[]): Record<string, unknown> {
  return {
    open: true,
    is_admin: false,
    items: items ?? [
      { code: 'passaport', open: true, amount_minor: 2900, currency: 'usd', reason: null },
      { code: 'trip', open: true, amount_minor: 14900, currency: 'usd', reason: null },
      { code: 'visa', open: false, amount_minor: null, currency: null, reason: null },
    ],
    ...overrides,
  };
}

describe('businessCardMethods', () => {
  it('asks the database as the member for THIS organization and lists only what is open, by code', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog_business', rpcOk(catalog()));
    expect(await businessCardMethods(h.env, principal(), { purpose: 'business_plan', organizationId: ORG })).toEqual({
      ok: true,
      value: {
        organization_id: ORG,
        purpose: 'business_plan',
        card: { open: true, items: { passaport: { amount_minor: 2900, currency: 'usd' }, trip: { amount_minor: 14900, currency: 'usd' } } },
      },
    });
    const call = h.rpc.callsOf('payment_card_catalog_business')[0];
    expect(call.credential).toBe('member');
    expect(call.userId).toBe(MEMBER_ID);
    expect(call.args).toEqual({ p_purpose: 'business_plan', p_org_id: ORG });
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('everything closed is today\'s page: card.open=false and no items (the bank transfer stays)', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog_business', rpcOk(catalog({ open: false }, [{ code: 'starter', open: false, amount_minor: null, currency: null, reason: null }])));
    expect(await businessCardMethods(h.env, principal(), { purpose: 'business_credits', organizationId: ORG }))
      .toEqual({ ok: true, value: { organization_id: ORG, purpose: 'business_credits', card: { open: false, items: {} } } });
  });

  it('the Worker\'s half closes what the database opened: no secrets, or a test key for a non-admin', async () => {
    start({ apiKey: null });
    h.rpc.script('payment_card_catalog_business', rpcOk(catalog()));
    const noKey = await businessCardMethods(h.env, principal(), { purpose: 'business_plan', organizationId: ORG });
    expect(noKey.ok && noKey.value.card).toEqual({ open: false, items: {} });
    expect(noKey.ok && noKey.value.reasons).toBeUndefined();

    start(); // the default fixture key is a TEST key
    h.rpc.script('payment_card_catalog_business', rpcOk(catalog()));
    const testKey = await businessCardMethods(h.env, principal(), { purpose: 'business_plan', organizationId: ORG });
    expect(testKey.ok && testKey.value.card).toEqual({ open: false, items: {} });
  });

  it('a platform admin may use a test key and is told WHY an item is closed; nobody else ever is', async () => {
    start();
    h.rpc.script('payment_card_catalog_business', rpcOk(catalog({ is_admin: true }, [
      { code: 'trip', open: true, amount_minor: 14900, currency: 'usd', reason: null },
      { code: 'visa', open: false, amount_minor: null, currency: null, reason: 'transfer_pending' },
    ])));
    const admin = await businessCardMethods(h.env, principal(), { purpose: 'business_plan', organizationId: ORG });
    expect(admin.ok && admin.value.card).toEqual({ open: true, items: { trip: { amount_minor: 14900, currency: 'usd' } } });
    expect(admin.ok && admin.value.reasons).toEqual({ visa: 'transfer_pending' });

    start({ apiKey: null });
    h.rpc.script('payment_card_catalog_business', rpcOk(catalog({ is_admin: true }, [{ code: 'trip', open: true, amount_minor: 14900, currency: 'usd', reason: null }])));
    const closed = await businessCardMethods(h.env, principal(), { purpose: 'business_plan', organizationId: ORG });
    expect(closed.ok && closed.value.reasons).toEqual({ trip: 'worker_not_configured' });

    // A database that leaked a reason to a non-admin does not get it forwarded.
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog_business', rpcOk(catalog({}, [{ code: 'visa', open: false, amount_minor: null, currency: null, reason: 'forbidden' }])));
    const leaked = await businessCardMethods(h.env, principal(), { purpose: 'business_plan', organizationId: ORG });
    expect(leaked.ok && leaked.value.reasons).toBeUndefined();
  });

  it('refuses a bad organization or purpose before any call, and passes the database\'s refusals on', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    expect(await businessCardMethods(h.env, principal(), { purpose: 'business_plan', organizationId: 'nope' })).toEqual({ ok: false, code: 'invalid_request', status: 400 });
    expect(await businessCardMethods(h.env, principal(), { purpose: 'ad_deposit' as 'business_plan', organizationId: ORG })).toEqual({ ok: false, code: 'invalid_request', status: 400 });
    expect(h.outbound).toHaveLength(0);
    h.rpc.script('payment_card_catalog_business', rpcRaise('42501', 'unauthorized', 403));
    expect(await businessCardMethods(h.env, principal(), { purpose: 'business_plan', organizationId: ORG })).toEqual({ ok: false, code: 'unauthorized', status: 401 });
  });

  it.each([
    ['not an object', 'ok'],
    ['an item without a code', catalog({}, [{ open: true, amount_minor: 2900, currency: 'usd' }])],
    ['an item code that is not a code', catalog({}, [{ code: 'Visa!', open: true, amount_minor: 2900, currency: 'usd' }])],
    ['an open item without a price', catalog({}, [{ code: 'trip', open: true, amount_minor: null, currency: 'usd' }])],
    ['an open item without a currency', catalog({}, [{ code: 'trip', open: true, amount_minor: 14900, currency: 'Dollar' }])],
    ['an admin flag that is not a boolean', catalog({ is_admin: 'no' })],
  ])('an answer with %s is not an answer: 503, so the page offers the transfer only', async (_name, answer) => {
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog_business', rpcOk(answer));
    expect(await businessCardMethods(h.env, principal(), { purpose: 'business_plan', organizationId: ORG })).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
  });
});

// ---------------------------------------------------------------------------------------------
// confirmBusinessCheckout
// ---------------------------------------------------------------------------------------------

function mine(purpose: string, status = 'completed'): Record<string, unknown> {
  return {
    id: CHECKOUT, purpose, status, amount_minor: 24900, currency: 'usd',
    completed_at: status === 'completed' ? '2026-11-06T12:00:00Z' : null, failure_code: null, superseded_request: false,
  };
}

describe('confirmBusinessCheckout', () => {
  it('shows the member the state of their own plan or credits payment, as the member', async () => {
    for (const purpose of ['business_plan', 'business_credits']) {
      start();
      h.rpc.script('payment_my_checkout', rpcOk(mine(purpose)));
      const outcome = await confirmBusinessCheckout(h.env, h.deps, principal(), CHECKOUT);
      expect(outcome.ok && outcome.value).toMatchObject({ settled: true, checkout: { purpose, state: 'completed' } });
      expect(h.rpc.callsOf('payment_my_checkout')[0].credential).toBe('member');
    }
  });

  it('a credit pack, a plan of HIMMIH or an Ads deposit of the same person is not found here', async () => {
    for (const purpose of ['credit_pack', 'ai_plan', 'ad_deposit']) {
      start();
      h.rpc.script('payment_my_checkout', rpcOk(mine(purpose)));
      expect(await confirmBusinessCheckout(h.env, h.deps, principal(), CHECKOUT)).toEqual({ ok: false, code: 'not_found', status: 404 });
    }
  });

  it('someone else\'s payment is not found, the same words as a row that does not exist', async () => {
    start();
    h.rpc.script('payment_my_checkout', (_args, call) => (call.userId === MEMBER_ID ? rpcOk(mine('business_plan')) : rpcRaise('PT404', 'not_found', 404)));
    expect(await confirmBusinessCheckout(h.env, h.deps, principal(h.signIn(OTHER_MEMBER_ID)), CHECKOUT)).toEqual({ ok: false, code: 'not_found', status: 404 });
  });

  it('refuses a checkout id that is not a uuid before any call', async () => {
    start();
    expect(await confirmBusinessCheckout(h.env, h.deps, principal(), 'nope')).toEqual({ ok: false, code: 'invalid_request', status: 400 });
    expect(h.outbound).toHaveLength(0);
  });
});
