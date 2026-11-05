import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEST_LIVE_API_KEY, TRUSTED_CHECKOUT_ORIGIN } from '../handypay/testkit';
import { adsBillingMethods, confirmAdsCheckout, startAdsCardDeposit } from './ads';
import type { CheckoutOutcome } from './checkout';
import { MEMBER_ID, OTHER_MEMBER_ID, paymentsHarness, rpcOk, rpcRaise, type PaymentsHarness, type PaymentsHarnessOptions } from './testkit';

const CHECKOUT = '11111111-2222-4333-8444-555555555555';
const ACCOUNT = 'e5b0c3a7-2d14-4f9a-a6c8-91b7d3f0e254';
const OTHER_ACCOUNT = '0b6f3d2e-8a41-4c75-9e13-7d5a2c4b8f60';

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

/** The Ads session's access token is the advertiser's own: that is what the route hands the adapter. */
const principal = (token?: string) => ({ userId: MEMBER_ID, accessToken: token ?? h.member.token });

// ---------------------------------------------------------------------------------------------
// startAdsCardDeposit
// ---------------------------------------------------------------------------------------------

const BEGIN = { checkout_id: CHECKOUT, purpose: 'ad_deposit', amount_minor: 5000, currency: 'usd', livemode: false, name_key: 'ads_balance', snapshot: {}, reused: false, checkout_url: null };

function depositDatabase(begin = rpcOk(BEGIN)): void {
  h.rpc.script('payment_begin_checkout', begin);
  h.rpc.script('payment_attach_session', rpcOk({ ok: true, status: 'open' }));
  h.rpc.script('payment_fail_checkout', rpcOk({ ok: true, status: 'failed' }));
  h.rpc.script('payment_record_provider_failure', rpcOk({ ok: true, status: 'ok', degraded_until: null }));
}

function created(outcome: CheckoutOutcome): { url: string; checkout_id: string; reused: boolean } {
  if (!outcome.ok) throw new Error(`expected a checkout, got ${outcome.code} ${outcome.status}`);
  return outcome.value;
}

describe('startAdsCardDeposit', () => {
  it('begins AS THE ADVERTISER (the cookie session\'s own token), never with the service key, and asks for the account and amount only', async () => {
    start();
    depositDatabase();
    created(await startAdsCardDeposit(h.env, h.deps, principal(), { accountId: ACCOUNT, amountCents: 5000 }));

    const begin = h.rpc.callsOf('payment_begin_checkout');
    expect(begin).toHaveLength(1);
    expect(begin[0].credential).toBe('member');
    expect(begin[0].userId).toBe(MEMBER_ID);
    expect(begin[0].args).toEqual({ p_purpose: 'ad_deposit', p_ad_account_id: ACCOUNT, p_amount_minor: 5000, p_livemode: false });
    // Only the attach (after HandyPay answered) uses the service key.
    expect(h.rpc.names()).toEqual(['payment_begin_checkout', 'payment_attach_session']);
    expect(h.rpc.callsOf('payment_attach_session')[0].credential).toBe('service');
  });

  it('sends HandyPay the Ads return URLs, the fixed line-item name and the metadata {order_id, purpose}, and the database\'s price', async () => {
    start();
    // The database's answer is the price: whatever the route passed, the session carries the stored amount.
    depositDatabase(rpcOk({ ...BEGIN, amount_minor: 4900 }));
    const value = created(await startAdsCardDeposit(h.env, h.deps, principal(), { accountId: ACCOUNT, amountCents: 5000 }));
    expect(value.checkout_id).toBe(CHECKOUT);
    expect(value.reused).toBe(false);

    const request = h.handypay.requests[0];
    expect(request.body).toEqual({
      line_items: [{ amount: 4900, currency: 'usd', name: 'HIMMIH Ads prepaid balance', quantity: 1 }],
      success_url: `https://ads.immitrip.com/billing?payment=return&checkout=${CHECKOUT}`,
      cancel_url: `https://ads.immitrip.com/billing?payment=cancelled&checkout=${CHECKOUT}`,
      pass_fees_to_customer: false,
      metadata: { order_id: CHECKOUT, purpose: 'ad_deposit' },
    });
    // Data minimisation: the advertiser's account id and address never reach the provider.
    expect(request.bodyText).not.toContain(ACCOUNT);
    expect(request.bodyText).not.toContain('customer_email');
  });

  it.each([
    ['an account that is not a uuid', { accountId: 'not-a-uuid', amountCents: 5000 }],
    ['a fractional amount', { accountId: ACCOUNT, amountCents: 50.5 }],
    ['a zero amount', { accountId: ACCOUNT, amountCents: 0 }],
    ['a negative amount', { accountId: ACCOUNT, amountCents: -5 }],
    ['an amount beyond the safe integers', { accountId: ACCOUNT, amountCents: 2 ** 60 }],
    ['an amount that is not a number', { accountId: ACCOUNT, amountCents: Number.NaN }],
  ])('refuses %s before any call', async (_name, input) => {
    start();
    expect(await startAdsCardDeposit(h.env, h.deps, principal(), input)).toEqual({ ok: false, code: 'invalid_request', status: 400 });
    expect(h.outbound).toHaveLength(0);
  });

  it('without the HandyPay secrets the card is unavailable and nothing is called (EUR accounts live here until a later slice)', async () => {
    start({ apiKey: null });
    expect(await startAdsCardDeposit(h.env, h.deps, principal(), { accountId: ACCOUNT, amountCents: 5000 })).toEqual({ ok: false, code: 'card_unavailable', status: 503 });
    expect(h.outbound).toHaveLength(0);
  });

  it('the database saying no (EUR account, switch off, not enabled for card) is card_unavailable and HandyPay is never asked', async () => {
    start();
    depositDatabase(rpcRaise('PT400', 'card_unavailable'));
    expect(await startAdsCardDeposit(h.env, h.deps, principal(), { accountId: ACCOUNT, amountCents: 5000 })).toEqual({ ok: false, code: 'card_unavailable', status: 409 });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.callsOf('payment_attach_session')).toHaveLength(0);
  });

  it('a member of another account is refused by the database\'s own role check, as not found', async () => {
    start();
    depositDatabase(rpcRaise('PT404', 'not_found', 404));
    expect(await startAdsCardDeposit(h.env, h.deps, principal(), { accountId: OTHER_ACCOUNT, amountCents: 5000 })).toEqual({ ok: false, code: 'not_found', status: 404 });
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('a second click returns the open attempt again, with no second session at HandyPay', async () => {
    start();
    depositDatabase(rpcOk({ ...BEGIN, reused: true, checkout_url: `${TRUSTED_CHECKOUT_ORIGIN}/c/pay/cs_abcdef123456` }));
    const value = created(await startAdsCardDeposit(h.env, h.deps, principal(), { accountId: ACCOUNT, amountCents: 5000 }));
    expect(value.reused).toBe(true);
    expect(h.handypay.requests).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------------------------
// adsBillingMethods
// ---------------------------------------------------------------------------------------------

/** What `payment_card_catalog('ad_deposit', account)` answers (Appendix 12.3). */
function catalog(overrides: Record<string, unknown> = {}, item: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    open: true,
    is_admin: false,
    items: [{ item_id: ACCOUNT, open: true, amount_minor: null, currency: 'usd', reason: null, ...item }],
    ads: { min_cents: 2000, max_cents: 1_000_000, manual_open: false },
    ...overrides,
  };
}

describe('adsBillingMethods', () => {
  it('asks the database as the advertiser for THIS account and answers the page\'s contract', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog', rpcOk(catalog({ ads: { min_cents: 2000, max_cents: 1_000_000, manual_open: true } })));
    expect(await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT)).toEqual({
      ok: true,
      value: { account_id: ACCOUNT, card: { open: true, currency: 'usd' }, manual: { open: true }, min_cents: 2000, max_cents: 1_000_000 },
    });
    const call = h.rpc.callsOf('payment_card_catalog')[0];
    expect(call.credential).toBe('member');
    expect(call.userId).toBe(MEMBER_ID);
    expect(call.args).toEqual({ p_purpose: 'ad_deposit', p_ad_account_id: ACCOUNT });
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('an EUR account has no card (the database closes it) but still reports the bank transfer: card.open=false, currency null', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog', rpcOk(catalog({ open: false, ads: { min_cents: 2000, max_cents: 1_000_000, manual_open: true } }, { open: false, currency: 'eur', reason: null })));
    const outcome = await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT);
    expect(outcome).toEqual({ ok: true, value: { account_id: ACCOUNT, card: { open: false, currency: null }, manual: { open: true }, min_cents: 2000, max_cents: 1_000_000 } });
  });

  it('both closed is today\'s behaviour: the answer exists, and says so', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog', rpcOk(catalog({ open: false }, { open: false, currency: 'eur' })));
    const outcome = await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT);
    expect(outcome.ok && outcome.value.card.open).toBe(false);
    expect(outcome.ok && outcome.value.manual.open).toBe(false);
  });

  it('the Worker\'s half closes what the database opened: no secrets, or a test key for a non-admin, or neither', async () => {
    start({ apiKey: null });
    h.rpc.script('payment_card_catalog', rpcOk(catalog()));
    const noKey = await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT);
    expect(noKey.ok && noKey.value.card).toEqual({ open: false, currency: null });
    expect(noKey.ok && noKey.value.reasons).toBeUndefined();

    start(); // the default fixture key is a TEST key
    h.rpc.script('payment_card_catalog', rpcOk(catalog()));
    const testKey = await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT);
    expect(testKey.ok && testKey.value.card).toEqual({ open: false, currency: null });
    expect(testKey.ok && testKey.value.reasons).toBeUndefined();
  });

  it('a platform admin may use a test key, and is told WHY a card is closed; nobody else ever is', async () => {
    start();
    h.rpc.script('payment_card_catalog', rpcOk(catalog({ is_admin: true })));
    const admin = await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT);
    expect(admin.ok && admin.value.card).toEqual({ open: true, currency: 'usd' });

    start({ apiKey: null });
    h.rpc.script('payment_card_catalog', rpcOk(catalog({ is_admin: true })));
    const closed = await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT);
    expect(closed.ok && closed.value.reasons).toEqual({ [ACCOUNT]: 'worker_not_configured' });

    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog', rpcOk(catalog({ is_admin: true, open: false }, { open: false, currency: 'eur', reason: 'currency_not_allowed' })));
    const database = await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT);
    expect(database.ok && database.value.reasons).toEqual({ [ACCOUNT]: 'currency_not_allowed' });

    // A database that leaked a reason to a non-admin does not get it forwarded.
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog', rpcOk(catalog({ open: false }, { open: false, currency: 'eur', reason: 'currency_not_allowed' })));
    const leaked = await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT);
    expect(leaked.ok && leaked.value.reasons).toBeUndefined();
  });

  it('an account the catalogue does not list has no card', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog', rpcOk(catalog({ items: [] })));
    const outcome = await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT);
    expect(outcome.ok && outcome.value.card).toEqual({ open: false, currency: null });
  });

  it('a stranger to the account gets the database\'s not found, and a bad id is refused before any call', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog', rpcRaise('PT404', 'not_found', 404));
    expect(await adsBillingMethods(h.env, h.deps, principal(), OTHER_ACCOUNT)).toEqual({ ok: false, code: 'not_found', status: 404 });
    h.rpc.script('payment_card_catalog', rpcRaise('42501', 'unauthorized', 403));
    expect(await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT)).toEqual({ ok: false, code: 'unauthorized', status: 401 });
    const calls = h.outbound.length;
    expect(await adsBillingMethods(h.env, h.deps, principal(), 'not-a-uuid')).toEqual({ ok: false, code: 'invalid_request', status: 400 });
    expect(h.outbound).toHaveLength(calls);
  });

  it.each([
    ['not an object', 'ok'],
    ['no bounds', catalog({ ads: { manual_open: false } })],
    ['bounds the wrong way round', catalog({ ads: { min_cents: 5000, max_cents: 2000, manual_open: false } })],
    ['a fractional bound', catalog({ ads: { min_cents: 20.5, max_cents: 100000, manual_open: false } })],
    ['a bank-transfer flag that is not a boolean', catalog({ ads: { min_cents: 2000, max_cents: 100000, manual_open: 'yes' } })],
    ['an open item without a currency', catalog({}, { currency: 'Euro' })],
    ['no ads block', catalog({ ads: null })],
    ['an admin flag that is not a boolean', catalog({ is_admin: 'no' })],
  ])('an answer with %s is not an answer: 503, so the page shows both ways closed', async (_name, answer) => {
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog', rpcOk(answer));
    expect(await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
  });

  it('a database error is a refusal, never "open"', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_card_catalog', rpcRaise('XX000', 'boom', 500));
    expect(await adsBillingMethods(h.env, h.deps, principal(), ACCOUNT)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
  });
});

// ---------------------------------------------------------------------------------------------
// confirmAdsCheckout
// ---------------------------------------------------------------------------------------------

function mine(purpose: string, status = 'completed'): Record<string, unknown> {
  return {
    id: CHECKOUT,
    purpose,
    status,
    amount_minor: 5000,
    currency: 'usd',
    completed_at: status === 'completed' ? '2026-11-01T12:00:00Z' : null,
    failure_code: null,
    superseded_request: false,
  };
}

describe('confirmAdsCheckout', () => {
  it('shows the advertiser the state of their own deposit, as the advertiser', async () => {
    start();
    h.rpc.script('payment_my_checkout', rpcOk(mine('ad_deposit')));
    const outcome = await confirmAdsCheckout(h.env, h.deps, principal(), CHECKOUT);
    expect(outcome.ok && outcome.value.settled).toBe(true);
    expect(outcome.ok && outcome.value.checkout.purpose).toBe('ad_deposit');
    expect(h.rpc.callsOf('payment_my_checkout')[0].credential).toBe('member');
    expect(h.rpc.callsOf('payment_my_checkout')[0].userId).toBe(MEMBER_ID);
  });

  it('a credit pack or a plan of the same person is not found here: the Ads session reads Ads deposits only', async () => {
    for (const purpose of ['credit_pack', 'ai_plan']) {
      start();
      h.rpc.script('payment_my_checkout', rpcOk(mine(purpose)));
      expect(await confirmAdsCheckout(h.env, h.deps, principal(), CHECKOUT)).toEqual({ ok: false, code: 'not_found', status: 404 });
    }
  });

  it('someone else\'s deposit is not found, the same words as a row that does not exist', async () => {
    start();
    h.rpc.script('payment_my_checkout', (_args, call) => (call.userId === MEMBER_ID ? rpcOk(mine('ad_deposit')) : rpcRaise('PT404', 'not_found', 404)));
    expect(await confirmAdsCheckout(h.env, h.deps, principal(h.signIn(OTHER_MEMBER_ID)), CHECKOUT)).toEqual({ ok: false, code: 'not_found', status: 404 });
  });

  it('refuses a checkout id that is not a uuid before any call', async () => {
    start();
    expect(await confirmAdsCheckout(h.env, h.deps, principal(), 'nope')).toEqual({ ok: false, code: 'invalid_request', status: 400 });
    expect(h.outbound).toHaveLength(0);
  });
});
