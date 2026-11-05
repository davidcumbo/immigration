import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TEST_API_KEY, TEST_LIVE_API_KEY } from '../handypay/testkit';
import { cardMethods, isMethodsPurpose, type MethodsOutcome } from './methods';
import { returnTargetFor } from './gate';
import { MEMBER_ID, paymentsHarness, rpcOk, rpcRaise, type PaymentsHarness, type PaymentsHarnessOptions } from './testkit';

const PACK_A = '0a0a0a0a-1111-4222-8333-444444444441';
const PACK_B = '0b0b0b0b-1111-4222-8333-444444444442';
const PLAN = '0c0c0c0c-1111-4222-8333-444444444443';
const MAIN = returnTargetFor(new URL('https://immitrip.com/credits'));
const WWW = returnTargetFor(new URL('https://www.immitrip.com/credits'));

let h: PaymentsHarness;

/** A live key by default: the key a member of the public is served with. */
function start(options: PaymentsHarnessOptions = {}): PaymentsHarness {
  h = paymentsHarness({ apiKey: TEST_LIVE_API_KEY, ...options });
  h.stubGlobalFetch();
  return h;
}

beforeEach(() => {
  // The RPC layer logs a payload-free line for each refusal; the refusal cases below are on purpose.
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  h.verify();
});

const principal = () => ({ userId: MEMBER_ID, accessToken: h.member.token });

const open = (itemId: string, amount = 1499, currency = 'usd') => ({ item_id: itemId, open: true, amount_minor: amount, currency, reason: null });
const closed = (itemId: string, reason: string | null = null) => ({ item_id: itemId, open: false, amount_minor: 1499, currency: 'eur', reason });
const noSubscription = { card_active: false, plan_id: null, current_period_end: null, cancel_at_period_end: null };

function catalog(items: unknown[], extra: Record<string, unknown> = {}): void {
  h.rpc.script('payment_card_catalog', rpcOk({ open: items.some((item) => (item as { open: boolean }).open), is_admin: false, items, ...extra }));
}

function value(outcome: MethodsOutcome) {
  if (!outcome.ok) throw new Error(`expected an answer, got ${outcome.code} ${outcome.status}`);
  return outcome.value;
}

describe('what is offered', () => {
  it('lists only the open packs, with the price the database quoted, and asks nothing else of anyone', async () => {
    start();
    catalog([open(PACK_A, 299), open(PACK_B, 1499), closed('0d0d0d0d-1111-4222-8333-444444444444')]);
    expect(value(await cardMethods(h.env, principal(), 'credit_pack', MAIN))).toEqual({
      purpose: 'credit_pack',
      card: { open: true, items: { [PACK_A]: { amount_minor: 299, currency: 'usd' }, [PACK_B]: { amount_minor: 1499, currency: 'usd' } } },
    });
    expect(h.rpc.names()).toEqual(['payment_card_catalog']);
    expect(h.rpc.calls[0].credential).toBe('member');
    expect(h.rpc.calls[0].userId).toBe(MEMBER_ID);
    expect(h.rpc.calls[0].args).toEqual({ p_purpose: 'credit_pack' });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rateLimitAsks).toHaveLength(0);
  });

  it('a plan answer carries the member\'s card subscription state, and a pack answer never does', async () => {
    start();
    const active = { card_active: true, plan_id: PLAN, current_period_end: '2026-12-01T00:00:00Z', cancel_at_period_end: false };
    catalog([closed(PLAN, 'already_subscribed')], { subscription: active });
    expect(value(await cardMethods(h.env, principal(), 'ai_plan', MAIN))).toEqual({ purpose: 'ai_plan', card: { open: false, items: {} }, subscription: active });
    catalog([open(PACK_A)], { subscription: active });
    expect(value(await cardMethods(h.env, principal(), 'credit_pack', MAIN))).not.toHaveProperty('subscription');
  });

  it('no item open: card.open is false and the list is empty', async () => {
    start();
    catalog([closed(PACK_A), closed(PACK_B)]);
    expect(value(await cardMethods(h.env, principal(), 'credit_pack', MAIN)).card).toEqual({ open: false, items: {} });
  });

  it('the database saying "closed" closes the list even for items that claim to be open', async () => {
    start();
    h.rpc.script('payment_card_catalog', rpcOk({ open: false, is_admin: false, items: [open(PACK_A)] }));
    expect(value(await cardMethods(h.env, principal(), 'credit_pack', MAIN)).card).toEqual({ open: false, items: {} });
  });

  it('the www origin is an origin the card flow may return to', async () => {
    start();
    catalog([open(PACK_A)]);
    expect(value(await cardMethods(h.env, principal(), 'credit_pack', WWW)).card.open).toBe(true);
  });
});

describe('the Worker\'s half: closed means manual-only, not an error', () => {
  it.each<[string, PaymentsHarnessOptions, typeof MAIN]>([
    ['no API key', { apiKey: null }, MAIN],
    ['no signing secret', { webhookSecret: null }, MAIN],
    ['a test key for a member of the public', { apiKey: TEST_API_KEY }, MAIN],
    ['a preview, localhost or Ads origin (no return target)', {}, null],
  ])('%s: 200, no items, card closed, the subscription still shown', async (_name, options, target) => {
    start(options);
    catalog([open(PLAN)], { subscription: noSubscription });
    const answer = value(await cardMethods(h.env, principal(), 'ai_plan', target));
    expect(answer.card).toEqual({ open: false, items: {} });
    expect(answer.subscription).toEqual(noSubscription);
    expect(answer).not.toHaveProperty('reasons');
  });

  it('no page outside the two main-app origins has a return target', () => {
    for (const page of ['https://ads.immitrip.com/billing', 'https://immi7.pages.dev/credits', 'http://localhost:5173/credits', 'http://immitrip.com/credits']) {
      expect(returnTargetFor(new URL(page))).toBeNull();
    }
  });

  it('a test key is usable by a platform admin only, and that is the database\'s word, not the client\'s', async () => {
    start({ apiKey: TEST_API_KEY });
    h.rpc.script('payment_card_catalog', rpcOk({ open: true, is_admin: true, items: [open(PACK_A)] }));
    expect(value(await cardMethods(h.env, principal(), 'credit_pack', MAIN)).card.open).toBe(true);
    h.rpc.script('payment_card_catalog', rpcOk({ open: true, is_admin: 'yes', items: [open(PACK_A)] }));
    expect(await cardMethods(h.env, principal(), 'credit_pack', MAIN)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
  });
});

describe('why an item is closed is for platform admins alone', () => {
  it('a member who is not an admin never receives reasons, even if the database leaked them', async () => {
    start();
    h.rpc.script('payment_card_catalog', rpcOk({ open: true, is_admin: false, items: [open(PACK_A), closed(PACK_B, 'item_not_enabled')] }));
    expect(value(await cardMethods(h.env, principal(), 'credit_pack', MAIN))).not.toHaveProperty('reasons');
  });

  it('an admin gets the database\'s token for each closed item, and the Worker\'s own for an item it closed', async () => {
    start();
    h.rpc.script('payment_card_catalog', rpcOk({ open: true, is_admin: true, items: [open(PACK_A), closed(PACK_B, 'item_not_enabled')] }));
    expect(value(await cardMethods(h.env, principal(), 'credit_pack', MAIN)).reasons).toEqual({ [PACK_B]: 'item_not_enabled' });
    expect(value(await cardMethods(h.env, principal(), 'credit_pack', null)).reasons).toEqual({ [PACK_A]: 'worker_origin', [PACK_B]: 'item_not_enabled' });
  });

  it('an admin sees that the secrets are missing as a reason', async () => {
    start({ webhookSecret: null });
    h.rpc.script('payment_card_catalog', rpcOk({ open: true, is_admin: true, items: [open(PACK_A)] }));
    expect(value(await cardMethods(h.env, principal(), 'credit_pack', MAIN))).toMatchObject({ card: { open: false }, reasons: { [PACK_A]: 'worker_not_configured' } });
  });

  it('a reason that is not a plain token is dropped', async () => {
    start();
    h.rpc.script('payment_card_catalog', rpcOk({ open: false, is_admin: true, items: [closed(PACK_A, 'Robert"); DROP TABLE')] }));
    expect(value(await cardMethods(h.env, principal(), 'credit_pack', MAIN))).not.toHaveProperty('reasons');
  });
});

describe('a failure is never "open"', () => {
  it.each([
    ['not an object', 'ok'],
    ['no items list', { open: true, is_admin: false }],
    ['an item with an id that is not a uuid', { open: true, is_admin: false, items: [open('pack-1')] }],
    ['an open item with no price', { open: true, is_admin: false, items: [{ item_id: PACK_A, open: true, amount_minor: null, currency: 'usd', reason: null }] }],
    ['an open item with a fractional price', { open: true, is_admin: false, items: [open(PACK_A, 14.99)] }],
    ['an open item priced at zero', { open: true, is_admin: false, items: [open(PACK_A, 0)] }],
    ['an upper-case currency', { open: true, is_admin: false, items: [open(PACK_A, 1499, 'USD')] }],
    ['no is_admin flag', { open: true, items: [open(PACK_A)] }],
  ])('an answer with %s is not an answer: 503', async (_name, answer) => {
    start();
    h.rpc.script('payment_card_catalog', rpcOk(answer));
    expect(await cardMethods(h.env, principal(), 'credit_pack', MAIN)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
  });

  it.each([
    ['missing', undefined],
    ['not an object', 'none'],
    ['with a plan id that is not a uuid', { ...noSubscription, plan_id: 'plus' }],
    ['with a period end that is not a date', { ...noSubscription, current_period_end: 'soon' }],
    ['with card_active not a boolean', { ...noSubscription, card_active: 1 }],
  ])('a plan answer whose subscription is %s is not an answer', async (_name, subscription) => {
    start();
    catalog([open(PLAN)], subscription === undefined ? {} : { subscription });
    expect(await cardMethods(h.env, principal(), 'ai_plan', MAIN)).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
  });

  it.each([
    ['a rejected session', rpcRaise('42501', 'unauthorized', 403), { code: 'unauthorized', status: 401 }],
    ['an invalid argument', rpcRaise('PT400', 'invalid_argument'), { code: 'invalid_request', status: 400 }],
    ['a missing row', rpcRaise('PT404', 'not_found', 404), { code: 'not_found', status: 404 }],
    ['a database error', rpcRaise('XX000', 'boom', 500), { code: 'provider_unavailable', status: 503 }],
  ])('%s -> %j', async (_name, reply, expected) => {
    start();
    h.rpc.script('payment_card_catalog', reply);
    expect(await cardMethods(h.env, principal(), 'credit_pack', MAIN)).toEqual({ ok: false, ...expected });
  });

  it('a purpose that has no catalogue is refused before any call', async () => {
    start();
    expect(await cardMethods(h.env, principal(), 'ad_deposit' as never, MAIN)).toEqual({ ok: false, code: 'invalid_request', status: 400 });
    expect(h.outbound).toHaveLength(0);
  });

  it('knows exactly two purposes', () => {
    expect(['credit_pack', 'ai_plan', 'ad_deposit', 'donation', '', null].map(isMethodsPurpose)).toEqual([true, true, false, false, false, false]);
  });
});
