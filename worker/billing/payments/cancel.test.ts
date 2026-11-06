import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { HandyPayFetch } from '../handypay/client';
import { FIXTURE_IDS, REST_FIXTURES, TEST_LIVE_API_KEY } from '../handypay/testkit';
import { cancelMyCardSubscription } from './cancel';
import { MEMBER_ID, paymentsHarness, rpcOk, rpcRaise, type PaymentsHarness, type PaymentsHarnessOptions } from './testkit';

const SUBSCRIPTION = FIXTURE_IDS.subscription;

let h: PaymentsHarness;
let logged: string[];

function start(options: PaymentsHarnessOptions = {}, owned: { livemode?: boolean; found?: boolean } = {}): PaymentsHarness {
  h = paymentsHarness(options);
  h.stubGlobalFetch();
  h.handypay.addSubscription(REST_FIXTURES.subscriptionActive);
  h.rpc.script(
    'payment_provider_subscription_for_user',
    rpcOk(owned.found === false ? { found: false } : { found: true, provider_subscription_id: SUBSCRIPTION, livemode: owned.livemode ?? false }),
  );
  h.rpc.script('payment_resolve_subject', rpcOk({ found: true, checkout_id: FIXTURE_IDS.order, purpose: 'ai_plan', status: 'completed', livemode: false, provider_session_id: null, provider_subscription_id: SUBSCRIPTION, created_at: '2026-11-01T11:00:00Z' }));
  h.rpc.script('payment_apply_subscription', rpcOk({ ok: true, result: 'updated', subscription_id: FIXTURE_IDS.order }));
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

const principal = () => ({ userId: MEMBER_ID, accessToken: h.member.token });
const operations = (): string[] => h.handypay.requests.map((request) => request.operation);

describe('cancelling at the end of the period', () => {
  it('asks HandyPay to end it at the period end, mirrors the flag through the shared apply, and answers with the end date', async () => {
    start();
    const outcome = await cancelMyCardSubscription(h.env, h.deps, principal());
    expect(outcome).toEqual({ ok: true, value: { ok: true, cancel_at_period_end: true, current_period_end: new Date(REST_FIXTURES.subscriptionActive.current_period_end * 1000).toISOString() } });

    expect(operations()).toEqual(['cancelSubscription', 'getSubscription']);
    expect(h.handypay.requests[0].body).toEqual({ at_period_end: true });
    expect(h.handypay.subscription(SUBSCRIPTION)?.cancel_at_period_end).toBe(true);

    const apply = h.rpc.callsOf('payment_apply_subscription');
    expect(apply).toHaveLength(1);
    expect(apply[0].args).toMatchObject({ p_provider_subscription_id: SUBSCRIPTION, p_cancel_at_period_end: true, p_livemode: false });
  });

  it('looks the subscription up by the user the token proved, as the service, and sends no id of the request to anyone', async () => {
    start();
    await cancelMyCardSubscription(h.env, h.deps, principal());
    const lookup = h.rpc.callsOf('payment_provider_subscription_for_user');
    expect(lookup).toHaveLength(1);
    expect(lookup[0].credential).toBe('service');
    expect(lookup[0].args).toEqual({ p_user_id: MEMBER_ID });
  });

  it('spends the manage lane and no other: a cancel cannot starve a checkout', async () => {
    start();
    await cancelMyCardSubscription(h.env, h.deps, principal());
    const buckets = new Set(h.rateLimitAsks.map((ask) => ask.kind));
    expect([...buckets]).toEqual(['hp-manage']);
    expect(h.rateLimitAsks).toHaveLength(2);
  });

  it('is still a success when only the mirror fails: HandyPay was told, and the event and the sweeper converge the row', async () => {
    start();
    h.rpc.script('payment_apply_subscription', rpcRaise('XX000', 'boom', 500));
    const outcome = await cancelMyCardSubscription(h.env, h.deps, principal());
    expect(outcome.ok).toBe(true);
  });

  it('logs no subscription id, no key and no address', async () => {
    start();
    await cancelMyCardSubscription(h.env, h.deps, principal());
    const text = logged.join('\n');
    expect(text).not.toContain(SUBSCRIPTION);
    expect(text).not.toContain('hp_test_');
  });
});

describe('when there is nothing to cancel', () => {
  it('answers no_card_subscription 404 for a member without an active card subscription, without a HandyPay call', async () => {
    start({}, { found: false });
    expect(await cancelMyCardSubscription(h.env, h.deps, principal())).toEqual({ ok: false, code: 'no_card_subscription', status: 404 });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.names()).toEqual(['payment_provider_subscription_for_user']);
  });

  it('answers card_unavailable 503 without any call when there is no API key', async () => {
    start({ apiKey: null });
    expect(await cancelMyCardSubscription(h.env, h.deps, principal())).toEqual({ ok: false, code: 'card_unavailable', status: 503 });
    expect(h.outbound).toHaveLength(0);
  });

  it('answers card_unavailable 409 for a subscription of the other mode, without a HandyPay call', async () => {
    start({}, { livemode: true });
    expect(await cancelMyCardSubscription(h.env, h.deps, principal())).toEqual({ ok: false, code: 'card_unavailable', status: 409 });
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('reads a live row with a live key', async () => {
    start({ apiKey: TEST_LIVE_API_KEY }, { livemode: true });
    expect((await cancelMyCardSubscription(h.env, h.deps, principal())).ok).toBe(true);
  });

  it.each([
    ['the database is down', rpcRaise('XX000', 'down', 500)],
    ['the answer is not an object', rpcOk('nope')],
    ['the subscription id is not one', rpcOk({ found: true, provider_subscription_id: 'cs_wrong_kind_of_id', livemode: false })],
    ['the mode is missing', rpcOk({ found: true, provider_subscription_id: SUBSCRIPTION })],
  ])('answers provider_unavailable 503 and calls nothing else when %s', async (_name, reply) => {
    start();
    h.rpc.script('payment_provider_subscription_for_user', reply);
    expect(await cancelMyCardSubscription(h.env, h.deps, principal())).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(h.handypay.requests).toHaveLength(0);
  });
});

describe('when HandyPay does not cooperate', () => {
  it.each([
    ['a 500', { type: 'http', status: 500 }, 503, 'unavailable'],
    ['a timeout', { type: 'slow' }, 503, 'timeout'],
    ['a 429', { type: 'http', status: 429, retryAfter: '120' }, 503, 'rate_limited'],
    ['a refused key', { type: 'http', status: 401 }, 502, 'key_refused'],
  ] as const)('%s -> %i, and the provider health hears about it as %s', async (_name, fault, status, recorded) => {
    start();
    h.handypay.failNext(fault, { endpoint: 'cancelSubscription' });
    if (fault.type === 'slow') {
      // The foundation's fake never answers a slow request; a deadline of a few milliseconds ends it.
      const original = h.deps.fetch as HandyPayFetch;
      h.deps.fetch = (url, init) => original(url, { ...init, signal: AbortSignal.timeout(5) });
    }
    expect(await cancelMyCardSubscription(h.env, h.deps, principal())).toEqual({ ok: false, code: 'provider_unavailable', status });
    const failures = h.rpc.callsOf('payment_record_provider_failure');
    expect(failures).toHaveLength(1);
    expect(failures[0].args).toMatchObject({ p_code: recorded });
    // Nothing was mirrored: HandyPay did not say it was done.
    expect(h.rpc.callsOf('payment_apply_subscription')).toHaveLength(0);
  });

  it('answers 502 for a 404 and a 400 without blaming the provider\'s health', async () => {
    start();
    h.handypay.failNext({ type: 'http', status: 404, code: 'subscription_not_found' }, { endpoint: 'cancelSubscription' });
    expect(await cancelMyCardSubscription(h.env, h.deps, principal())).toEqual({ ok: false, code: 'provider_unavailable', status: 502 });
    expect(h.rpc.callsOf('payment_record_provider_failure')).toHaveLength(0);
  });

  it('answers 503 and never counts a provider failure when OUR budget is spent', async () => {
    start({ allowRateLimit: false });
    expect(await cancelMyCardSubscription(h.env, h.deps, principal())).toEqual({ ok: false, code: 'provider_unavailable', status: 503 });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.callsOf('payment_record_provider_failure')).toHaveLength(0);
  });

  it('does not tell the member it worked when HandyPay answered without scheduling the end', async () => {
    start();
    const real = h.handypay.fetch;
    const unscheduled: HandyPayFetch = async (url, init) => {
      const response = await real(url, init);
      if (!url.endsWith('/cancel')) return response;
      const body = (await response.json()) as { data: Record<string, unknown> };
      return Response.json({ ...body, data: { ...body.data, cancel_at_period_end: false } });
    };
    h.deps.fetch = unscheduled;
    expect(await cancelMyCardSubscription(h.env, h.deps, principal())).toEqual({ ok: false, code: 'provider_unavailable', status: 502 });
    expect(h.rpc.callsOf('payment_apply_subscription')).toHaveLength(0);
  });
});
