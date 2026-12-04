import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createHandyPayClient } from '../handypay/client';
import { CORE_WEBHOOK_EVENTS, REQUIRED_WEBHOOK_EVENTS } from '../handypay/events';
import type { HandyPayWebhookEndpoint } from '../handypay/responses';
import { REST_FIXTURES, TEST_API_KEY, TEST_LIVE_API_KEY, TEST_WEBHOOK_SECRET_PREVIOUS } from '../handypay/testkit';
import { HP_BUCKETS, HP_BUDGET_MAX } from './budget';
import { SPILL_PREFIX } from './spill';
import {
  HEALTH_EVERY_N_TICKS,
  judgeEndpoints,
  RECONCILE_EVERY_N_TICKS,
  runPaymentSweep,
  SWEEP_FETCH,
  SWEEP_QUOTA,
  type SweepDeps,
  type SweepResult,
} from './sweeper';
import { createWindowLimiter, paymentsHarness, rpcOk, rpcRaise, TEST_NOW_MS, type PaymentsHarness, type PaymentsHarnessOptions, type WindowLimiter } from './testkit';

let h: PaymentsHarness;
let window: WindowLimiter;
let logged: string[];
/** What `payment_resolve_subject` knows: a session or a subscription id -> the row of the checkout that owns it. */
let subjects: Map<string, Record<string, unknown>>;

const TICK_MS = 300_000;
const CRON_BASE = Date.UTC(2026, 10, 1, 0, 3, 0);
const uuid = (n: number): string => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const subId = (n: number): string => `sub_SweepTest${String(n).padStart(6, '0')}`;
const OUR_URL = 'https://immitrip.com/api/credits/webhook';

/** The first scheduled time (minutes 3, 8, 13 ...) with the asked-for properties. */
function scheduled(want: { health?: boolean; reconcile?: boolean; purge?: boolean }): number {
  for (let k = 0; k < 2000; k += 1) {
    const time = CRON_BASE + k * TICK_MS;
    const tick = Math.floor(time / TICK_MS);
    const flags = { health: tick % HEALTH_EVERY_N_TICKS === 0, reconcile: tick % RECONCILE_EVERY_N_TICKS === 0, purge: new Date(time).getUTCMinutes() < 8 };
    if ((want.health === undefined || want.health === flags.health) && (want.reconcile === undefined || want.reconcile === flags.reconcile) && (want.purge === undefined || want.purge === flags.purge)) return time;
  }
  throw new Error('no such tick');
}

const QUIET = { health: false, reconcile: false, purge: false } as const;

function start(options: PaymentsHarnessOptions = {}): PaymentsHarness {
  window = createWindowLimiter();
  subjects = new Map();
  h = paymentsHarness({ ...options, allowRateLimit: undefined });
  h.stubGlobalFetch();
  // Nothing is due, nothing is open, unless a test says so.
  h.rpc.script('payment_task_due', rpcOk([]));
  h.rpc.script('payment_sweep_candidates', rpcOk([]));
  h.rpc.script('payment_subscription_candidates', rpcOk([]));
  h.rpc.script('payment_event_due', rpcOk([]));
  h.rpc.script('payment_purge_events', rpcOk(0));
  h.rpc.script('payment_record_provider_failure', rpcOk({ ok: true, status: 'ok', degraded_until: null }));
  h.rpc.script('payment_record_provider_health', rpcOk({ ok: true }));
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

function sweep(scheduledTime: number, overrides: Partial<SweepDeps> = {}, env = h.env): Promise<SweepResult> {
  return runPaymentSweep(env, { allowRateLimit: window.limiter, now: () => TEST_NOW_MS, scheduledTime, fetch: h.handypay.fetch, ...overrides });
}

const operations = (): string[] => h.handypay.requests.map((request) => request.operation);
const spent = (bucket: string): number => window.used(bucket);

// ---------------------------------------------------------------------------------------------
// A world with open checkouts, subscriptions and events that all need a HandyPay request
// ---------------------------------------------------------------------------------------------

const own = (id: string, row: Record<string, unknown>): void => void subjects.set(id, row);

interface World {
  readonly sessions: string[];
  readonly subscriptions: string[];
}

/** `count` open sessions at HandyPay, each the session of checkout uuid(n), and `subs` subscriptions of checkout uuid(100 + n). */
async function populate(count: number, subs = 0): Promise<World> {
  const client = createHandyPayClient({ apiKey: TEST_API_KEY, fetch: h.handypay.fetch });
  const sessions: string[] = [];
  for (let n = 1; n <= count; n += 1) {
    const created = await client.createPaymentSession({
      lineItems: [{ name: 'HIMMIH AI credits - 75', amount: 1499, currency: 'usd', quantity: 1 }],
      successUrl: 'https://immitrip.com/credits?payment=return',
      cancelUrl: 'https://immitrip.com/credits?payment=cancelled',
      metadata: { order_id: uuid(n), purpose: 'credit_pack' },
    });
    sessions.push(created.id);
  }
  const subscriptions: string[] = [];
  for (let n = 1; n <= subs; n += 1) {
    h.handypay.addSubscription({ ...REST_FIXTURES.subscriptionActive, id: subId(n) });
    subscriptions.push(subId(n));
  }
  h.handypay.requests.length = 0;
  sessions.forEach((id, index) => own(id, { found: true, checkout_id: uuid(index + 1), purpose: 'credit_pack', status: 'open', livemode: false, provider_session_id: id, provider_subscription_id: null, created_at: '2026-11-01T11:00:00Z' }));
  subscriptions.forEach((id, index) => own(id, { found: true, checkout_id: uuid(100 + index + 1), purpose: 'ai_plan', status: 'completed', livemode: false, provider_session_id: null, provider_subscription_id: id, created_at: '2026-11-01T11:00:00Z' }));
  h.rpc.script('payment_resolve_subject', (args) => rpcOk(subjects.get(String(args.p_session_id ?? args.p_subscription_id)) ?? { found: false }));
  h.rpc.script('payment_apply_session', rpcOk({ ok: true, result: 'not_paid' }));
  h.rpc.script('payment_apply_subscription', rpcOk({ ok: true, result: 'updated', subscription_id: uuid(999) }));
  h.rpc.script('payment_event_take', rpcOk(true));
  h.rpc.script('payment_event_finish', rpcOk({ ok: true, status: 'done' }));
  h.rpc.script('payment_task_finish', rpcOk({ ok: true, status: 'done' }));
  return { sessions, subscriptions };
}

const candidateRows = (world: World, count = world.sessions.length, livemode = false): unknown[] =>
  world.sessions.slice(0, count).map((id, index) => ({ checkout_id: uuid(index + 1), provider_session_id: id, purpose: 'credit_pack', livemode, evidence: true }));
const subscriptionRows = (world: World, livemode = false): unknown[] => world.subscriptions.map((id) => ({ provider_subscription_id: id, livemode }));
const taskRows = (count: number, atPeriodEnd = false, livemode: boolean | null = false): unknown[] =>
  Array.from({ length: count }, (_value, index) => ({ task_id: uuid(500 + index), kind: 'cancel_subscription', provider_subscription_id: subId(index + 1), at_period_end: atPeriodEnd, livemode }));
const eventRows = (world: World, from = 0, count = world.sessions.length - from): unknown[] =>
  world.sessions.slice(from, from + count).map((id, index) => ({
    event_id: `evt_SweepEvent${String(from + index).padStart(6, '0')}`,
    type: 'checkout.session.completed',
    subject: { session_id: id },
    attempts: 0,
    livemode: false,
    provider_created_at: '2026-11-01T11:00:00Z',
  }));

describe('when it runs at all', () => {
  it('does nothing without the signing secret: not even a database call', async () => {
    start({ webhookSecret: null });
    expect(await sweep(scheduled(QUIET))).toEqual({ enabled: false, counts: { spill: 0, tasks: 0, events: 0, checkouts: 0, subscriptions: 0, reconciled: 0 } });
    expect(h.outbound).toHaveLength(0);
  });

  it('drains the spill and nothing else without the API key', async () => {
    start({ apiKey: null });
    await h.kv.put(`${SPILL_PREFIX}evt_Parked00000001`, JSON.stringify({ event_id: 'evt_Parked00000001', type: 'checkout.session.completed', livemode: null, created: 1_793_448_000, sha256: 'a'.repeat(64), subject: { session_id: 'cs_test_parked000001' } }));
    h.rpc.script('payment_event_claim', rpcOk({ claimed: true, status: 'received' }));
    const result = await sweep(scheduled({ health: true, reconcile: true, purge: true }));
    expect(result).toEqual({ enabled: true, counts: { spill: 1, tasks: 0, events: 0, checkouts: 0, subscriptions: 0, reconciled: 0 } });
    expect(h.rpc.names()).toEqual(['payment_event_claim']);
    expect(h.kv.keys()).toEqual([]);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('asks each list in order, at the fetch sizes of the plan, and nothing else on an ordinary tick', async () => {
    start();
    await sweep(scheduled(QUIET));
    expect(h.rpc.calls.map((call) => [call.fn, call.args])).toEqual([
      ['payment_task_due', { p_limit: SWEEP_FETCH.tasks }],
      ['payment_sweep_candidates', { p_limit: SWEEP_FETCH.checkouts }],
      ['payment_subscription_candidates', { p_limit: SWEEP_FETCH.subscriptions }],
      ['payment_event_due', { p_limit: SWEEP_FETCH.events }],
    ]);
    expect(h.rpc.calls.every((call) => call.credential === 'service')).toBe(true);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('the quotas add up to the lane: 10 requests a window', () => {
    expect(Object.values(SWEEP_QUOTA).reduce((sum, quota) => sum + quota, 0)).toBe(HP_BUDGET_MAX.background);
    expect(SWEEP_FETCH).toEqual({ tasks: 5, checkouts: 10, subscriptions: 10, events: 20, spill: 20 });
  });

  it('a step that fails does not stop the next ones, and the log says which and nothing else', async () => {
    start();
    const world = await populate(2);
    h.rpc.script('payment_task_due', rpcRaise('XX000', 'boom', 500));
    h.rpc.script('payment_sweep_candidates', rpcOk(candidateRows(world)));
    const result = await sweep(scheduled(QUIET));
    expect(result.counts.tasks).toBe(0);
    expect(result.counts.checkouts).toBe(2);
    expect(logged.some((line) => line.includes('payment_sweep_step_failed') && line.includes('"step":"tasks"'))).toBe(true);
    expect(h.rpc.names()).toContain('payment_event_due');
  });
});

describe('the quotas of the background lane', () => {
  it('splits 10 requests as 1 / 4 / 2 / 3 when every step has more candidates than it may serve, in that order', async () => {
    start();
    const world = await populate(14, 5);
    h.rpc.script('payment_task_due', rpcOk(taskRows(5)));
    h.rpc.script('payment_sweep_candidates', rpcOk(candidateRows(world, 10)));
    h.rpc.script('payment_subscription_candidates', rpcOk(subscriptionRows(world)));
    h.rpc.script('payment_event_due', rpcOk(eventRows(world, 10, 4)));
    const result = await sweep(scheduled(QUIET));
    expect(result.counts).toEqual({ spill: 0, tasks: 1, checkouts: 4, subscriptions: 2, events: 3, reconciled: 0 });
    expect(operations()).toEqual([
      'cancelSubscription',
      'getPaymentSession', 'getPaymentSession', 'getPaymentSession', 'getPaymentSession',
      'getSubscription', 'getSubscription',
      'getPaymentSession', 'getPaymentSession', 'getPaymentSession',
    ]);
    expect(spent(HP_BUCKETS.background)).toBe(10);
  });

  it('what a step does not use flows forward in the order tasks, checkouts, subscriptions, events', async () => {
    start();
    const world = await populate(14);
    // No outbox work and no subscriptions: the checkouts may use 4 + 1, the events 3 + the 2 of the subscriptions.
    h.rpc.script('payment_sweep_candidates', rpcOk(candidateRows(world, 10)));
    h.rpc.script('payment_event_due', rpcOk(eventRows(world, 10, 4)));
    const result = await sweep(scheduled(QUIET));
    expect(result.counts).toMatchObject({ tasks: 0, checkouts: 5, subscriptions: 0, events: 4 });
    expect(operations()).toHaveLength(9);
    expect(spent(HP_BUCKETS.background)).toBeLessThanOrEqual(HP_BUDGET_MAX.background);
  });

  it('gives all ten to the events when nothing else is waiting, and never more than ten however many are due', async () => {
    start();
    const world = await populate(20);
    h.rpc.script('payment_event_due', rpcOk(eventRows(world, 0, 20)));
    const result = await sweep(scheduled(QUIET));
    expect(result.counts.events).toBe(10);
    expect(operations()).toHaveLength(10);
    expect(spent(HP_BUCKETS.background)).toBe(10);
    // Run again in the same window: the shared counter is spent, so a second pass sends nothing.
    h.handypay.requests.length = 0;
    await sweep(scheduled(QUIET));
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('a step that needs no HandyPay request spends nothing: twenty events that are not ours are all served', async () => {
    start();
    const world = await populate(0);
    h.rpc.script('payment_event_due', rpcOk(Array.from({ length: 20 }, (_value, index) => ({
      event_id: `evt_NotOurs${String(index).padStart(8, '0')}`, type: 'checkout.session.completed', subject: { session_id: `cs_test_foreign${String(index).padStart(6, '0')}` }, attempts: 0, livemode: false, provider_created_at: '2026-11-01T11:00:00Z',
    }))));
    expect(world.sessions).toHaveLength(0);
    const result = await sweep(scheduled(QUIET));
    expect(result.counts.events).toBe(20);
    expect(h.handypay.requests).toHaveLength(0);
    expect(spent(HP_BUCKETS.background)).toBe(0);
  });

  it('a candidate that needs two requests cannot borrow the second from the next step', async () => {
    start();
    const world = await populate(6, 2);
    const client = createHandyPayClient({ apiKey: TEST_API_KEY, fetch: h.handypay.fetch });
    const plans: string[] = [];
    for (let n = 1; n <= 2; n += 1) {
      const created = await client.createSubscriptionSession({
        name: 'HIMMIH AI Plus', amount: 1499, currency: 'usd', interval: 'month',
        successUrl: 'https://immitrip.com/credits?payment=return', cancelUrl: 'https://immitrip.com/credits?payment=cancelled',
        metadata: { order_id: uuid(200 + n), purpose: 'ai_plan' },
      });
      h.handypay.pay(created.id);
      plans.push(created.id);
      own(created.id, { found: true, checkout_id: uuid(200 + n), purpose: 'ai_plan', status: 'open', livemode: false, provider_session_id: created.id, provider_subscription_id: null, created_at: '2026-11-01T11:00:00Z' });
    }
    h.handypay.requests.length = 0;
    h.rpc.script('payment_task_due', rpcOk(taskRows(1)));
    // One plain row (1 request), then two paid plan sessions (2 requests each): the allowance of 4 ends in the middle of the last one.
    h.rpc.script('payment_sweep_candidates', rpcOk([candidateRows(world, 1)[0], { checkout_id: uuid(201), provider_session_id: plans[0], livemode: false }, { checkout_id: uuid(202), provider_session_id: plans[1], livemode: false }]));
    h.rpc.script('payment_subscription_candidates', rpcOk(subscriptionRows(world)));
    h.rpc.script('payment_event_due', rpcOk(eventRows(world, 1, 5)));
    const result = await sweep(scheduled(QUIET));
    expect(result.counts).toMatchObject({ tasks: 1, checkouts: 3, subscriptions: 2, events: 3 });
    expect(operations()).toEqual([
      'cancelSubscription',
      'getPaymentSession', 'getPaymentSession', 'getSubscription', 'getPaymentSession',
      'getSubscription', 'getSubscription',
      'getPaymentSession', 'getPaymentSession', 'getPaymentSession',
    ]);
    expect(spent(HP_BUCKETS.background)).toBe(10);
  });

  it('after a real 429 the pass sends nothing more, the health poll included', async () => {
    start();
    const world = await populate(6);
    h.rpc.script('payment_sweep_candidates', rpcOk(candidateRows(world, 6)));
    h.rpc.script('payment_event_due', rpcOk(eventRows(world, 0, 3)));
    h.handypay.failNext({ type: 'http', status: 429, retryAfter: '120' }, { endpoint: 'getPaymentSession' });
    await sweep(scheduled({ health: true, reconcile: false, purge: false }));
    expect(h.handypay.requests).toHaveLength(1);
    const failures = h.rpc.callsOf('payment_record_provider_failure');
    expect(failures).toHaveLength(1);
    expect(failures[0].args).toMatchObject({ p_code: 'rate_limited', p_retry_seconds: 120 });
    // Every lane was drained, so the poll of the endpoint is also silent until the window turns.
    expect(h.rpc.callsOf('payment_record_provider_health')).toHaveLength(0);
    // And no event is taken to be refused by a counter that is already empty: that would burn one of its attempts for nothing.
    expect(h.rpc.callsOf('payment_event_take')).toHaveLength(0);
  });

  it('a request refused by the shared counter is OUR limit: deferred, never a provider failure', async () => {
    start();
    const world = await populate(3);
    h.rpc.script('payment_sweep_candidates', rpcOk(candidateRows(world, 3)));
    await sweep(scheduled(QUIET), { allowRateLimit: async () => false });
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.callsOf('payment_record_provider_failure')).toHaveLength(0);
  });

  it('skips a candidate of the other mode, and rows that are not candidates, without a request', async () => {
    start();
    const world = await populate(3);
    h.rpc.script('payment_sweep_candidates', rpcOk([...candidateRows(world, 1, true), { checkout_id: 'nope', provider_session_id: world.sessions[1], livemode: false }, { checkout_id: uuid(3), provider_session_id: 'pi_wrong_kind_000000', livemode: false }, 'text', null]));
    const result = await sweep(scheduled(QUIET));
    expect(result.counts.checkouts).toBe(0);
    expect(h.handypay.requests).toHaveLength(0);
  });

  it('a mode key of live reads live rows and skips test ones', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    const rows = [{ checkout_id: uuid(1), provider_session_id: 'cs_live_aaaaaaaaaaaa', livemode: false }];
    h.rpc.script('payment_sweep_candidates', rpcOk(rows));
    expect((await sweep(scheduled(QUIET))).counts.checkouts).toBe(0);
  });
});

describe('the outbox', () => {
  it.each([false, true])('tells HandyPay to cancel (at the period end: %s), one task a pass, and records the success', async (atPeriodEnd) => {
    start();
    await populate(0, 2);
    h.rpc.script('payment_task_due', rpcOk(taskRows(2, atPeriodEnd)));
    await sweep(scheduled(QUIET));
    // Quota 1: one task per pass, the first.
    expect(h.handypay.requests.map((request) => [request.operation, request.body])).toEqual([['cancelSubscription', { at_period_end: atPeriodEnd }]]);
    expect(h.rpc.callsOf('payment_task_finish').map((call) => call.args)).toEqual([{ p_task_id: uuid(500), p_ok: true, p_code: null }]);
  });

  it.each([
    ['a server error', { type: 'http', status: 500 }, { p_ok: false, p_code: 'unavailable' }],
    ['a refused key', { type: 'http', status: 401 }, { p_ok: false, p_code: 'key_refused' }],
    ['a 400', { type: 'http', status: 400, code: 'invalid_request' }, { p_ok: false, p_code: 'rejected' }],
    ['a subscription HandyPay no longer has', { type: 'http', status: 404, code: 'subscription_not_found' }, { p_ok: true, p_code: 'not_found' }],
  ] as const)('%s is written back on the task: %j', async (_name, fault, expected) => {
    start();
    await populate(0, 1);
    h.rpc.script('payment_task_due', rpcOk(taskRows(1)));
    h.rpc.script('payment_task_finish', rpcOk({ ok: true, status: 'pending' }));
    h.handypay.failNext(fault, { endpoint: 'cancelSubscription' });
    expect((await sweep(scheduled(QUIET))).counts.tasks).toBe(1);
    expect(h.rpc.callsOf('payment_task_finish')[0].args).toMatchObject(expected);
  });

  it('does not burn an attempt when the request was not made: a 429 or OUR spent budget leaves the task untouched', async () => {
    start();
    await populate(0, 1);
    h.rpc.script('payment_task_due', rpcOk(taskRows(1)));
    h.handypay.failNext({ type: 'http', status: 429, retryAfter: '60' }, { endpoint: 'cancelSubscription' });
    expect((await sweep(scheduled(QUIET))).counts.tasks).toBe(0);
    expect(h.rpc.callsOf('payment_task_finish')).toHaveLength(0);

    window.reset();
    h.handypay.requests.length = 0;
    expect((await sweep(scheduled(QUIET), { allowRateLimit: async () => false })).counts.tasks).toBe(0);
    expect(h.rpc.callsOf('payment_task_finish')).toHaveLength(0);
  });

  // L4-4: HandyPay answers 404 for a subscription another account owns just as for one that is gone.
  it('never calls a subscription of the other mode: no request, and the attempt is counted so the staff are told in the end', async () => {
    start({ apiKey: TEST_LIVE_API_KEY });
    h.rpc.script('payment_task_due', rpcOk(taskRows(1, false, false)));
    h.rpc.script('payment_task_finish', rpcOk({ ok: true, status: 'pending' }));
    expect((await sweep(scheduled(QUIET))).counts.tasks).toBe(1);
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.callsOf('payment_task_finish').map((call) => call.args)).toEqual([{ p_task_id: uuid(500), p_ok: false, p_code: 'mode_mismatch' }]);
  });

  it('does the same for a live subscription while the key is a test key', async () => {
    start();
    h.rpc.script('payment_task_due', rpcOk(taskRows(1, false, true)));
    h.rpc.script('payment_task_finish', rpcOk({ ok: true, status: 'pending' }));
    await sweep(scheduled(QUIET));
    expect(h.handypay.requests).toHaveLength(0);
    expect(h.rpc.callsOf('payment_task_finish')[0].args).toMatchObject({ p_ok: false, p_code: 'mode_mismatch' });
  });

  it('does not take a 404 for "already cancelled" when the mode of the task is not known', async () => {
    start();
    await populate(0, 1);
    h.rpc.script('payment_task_due', rpcOk(taskRows(1, false, null)));
    h.rpc.script('payment_task_finish', rpcOk({ ok: true, status: 'pending' }));
    h.handypay.failNext({ type: 'http', status: 404, code: 'subscription_not_found' }, { endpoint: 'cancelSubscription' });
    await sweep(scheduled(QUIET));
    expect(h.rpc.callsOf('payment_task_finish')[0].args).toEqual({ p_task_id: uuid(500), p_ok: false, p_code: 'not_found_unverified' });
  });

  it('still cancels a task whose mode is not known (a success is a success)', async () => {
    start();
    await populate(0, 1);
    h.rpc.script('payment_task_due', rpcOk(taskRows(1, false, null)));
    await sweep(scheduled(QUIET));
    expect(h.handypay.requests.map((request) => request.operation)).toEqual(['cancelSubscription']);
    expect(h.rpc.callsOf('payment_task_finish')[0].args).toEqual({ p_task_id: uuid(500), p_ok: true, p_code: null });
  });

  it('ignores rows that are not cancel tasks', async () => {
    start();
    h.rpc.script('payment_task_due', rpcOk([{ task_id: uuid(1), kind: 'other', provider_subscription_id: subId(1), at_period_end: true }, { task_id: 'x', kind: 'cancel_subscription', provider_subscription_id: subId(1), at_period_end: true }, { task_id: uuid(2), kind: 'cancel_subscription', provider_subscription_id: 'cs_wrong_kind_0000', at_period_end: true }, { task_id: uuid(3), kind: 'cancel_subscription', provider_subscription_id: subId(1), at_period_end: 'yes' }]));
    expect((await sweep(scheduled(QUIET))).counts.tasks).toBe(0);
    expect(h.handypay.requests).toHaveLength(0);
  });
});

describe('the health poll', () => {
  const endpoint = (overrides: Partial<HandyPayWebhookEndpoint> = {}): HandyPayWebhookEndpoint => ({
    id: 'we_Sweep0000001', url: OUR_URL, isActive: true, consecutiveFailures: 0, events: [...REQUIRED_WEBHOOK_EVENTS], ...overrides,
  });
  const health = () => h.rpc.callsOf('payment_record_provider_health').map((call) => call.args);

  it('runs every third tick only, in its own bucket, and records a healthy endpoint', async () => {
    start();
    h.handypay.setWebhookEndpoints([endpoint({ consecutiveFailures: 2 })]);
    await sweep(scheduled({ health: false, reconcile: false, purge: false }));
    expect(health()).toEqual([]);
    expect(operations()).not.toContain('listWebhookEndpoints');

    await sweep(scheduled({ health: true, reconcile: false, purge: false }));
    expect(health()).toEqual([{ p_status: 'ok', p_code: null, p_webhook_active: true, p_webhook_failures: 2, p_livemode: false, p_previous_secret: false, p_missing_events: [] }]);
    expect(operations()).toEqual(['listWebhookEndpoints']);
    expect(spent(HP_BUCKETS.health)).toBe(1);
    expect(spent(HP_BUCKETS.background)).toBe(0);
  });

  it('records that a previous secret is still configured, and the key\'s mode', async () => {
    start({ webhookSecretPrevious: TEST_WEBHOOK_SECRET_PREVIOUS, apiKey: TEST_LIVE_API_KEY });
    h.handypay.setWebhookEndpoints([endpoint()]);
    await sweep(scheduled({ health: true, reconcile: false, purge: false }));
    expect(health()[0]).toMatchObject({ p_status: 'ok', p_previous_secret: true, p_livemode: true });
  });

  it.each([
    ['no endpoint on our URL', [endpoint({ url: 'https://example.com/hook' })], 'webhook_missing', false, null],
    ['no endpoint at all', [], 'webhook_missing', false, null],
    ['an endpoint HandyPay deactivated', [endpoint({ isActive: false, consecutiveFailures: 10 })], 'webhook_inactive', false, 10],
    ['an endpoint that keeps failing', [endpoint({ consecutiveFailures: 3 })], 'webhook_failing', true, 3],
    ['an endpoint without the core events', [endpoint({ events: ['checkout.session.completed'] })], 'webhook_missing', true, 0],
  ] as const)('%s closes the card flow: down, %s', async (_name, endpoints, code, active, failures) => {
    start();
    h.handypay.setWebhookEndpoints(endpoints.map((item) => ({ ...item, events: [...item.events] })));
    await sweep(scheduled({ health: true, reconcile: false, purge: false }));
    expect(health()).toEqual([{ p_status: 'down', p_code: code, p_webhook_active: active, p_webhook_failures: failures, p_livemode: false, p_previous_secret: false, p_missing_events: [] }]);
    expect(logged.some((line) => line.includes('endpoint_inactive'))).toBe(true);
  });

  // L4-11: the two core events are enough to keep card open, but an endpoint without the other twelve would never hear of a
  // refund, a dispute, an invoice, an expiry or an embedded PaymentIntent: the staff are told which ones.
  it('an endpoint with only the two core events is ok, and the twelve it does not listen to are reported', async () => {
    start();
    h.handypay.setWebhookEndpoints([endpoint({ events: [...CORE_WEBHOOK_EVENTS] })]);
    await sweep(scheduled({ health: true, reconcile: false, purge: false }));
    const [call] = health();
    expect(call).toMatchObject({ p_status: 'ok', p_code: null });
    expect(call.p_missing_events).toEqual(REQUIRED_WEBHOOK_EVENTS.filter((type) => !CORE_WEBHOOK_EVENTS.includes(type)));
    expect((call.p_missing_events as string[]).length).toBe(12);
  });

  it('reports exactly the event types a healthy endpoint lacks', () => {
    const lacking = REQUIRED_WEBHOOK_EVENTS.filter((type) => type !== 'charge.refunded' && type !== 'charge.dispute.created');
    expect(judgeEndpoints([endpoint({ events: [...lacking] })]).missing).toEqual(['charge.refunded', 'charge.dispute.created'].sort((a, b) => REQUIRED_WEBHOOK_EVENTS.indexOf(a as never) - REQUIRED_WEBHOOK_EVENTS.indexOf(b as never)));
    expect(judgeEndpoints([endpoint()]).missing).toEqual([]);
    expect(judgeEndpoints([endpoint({ isActive: false })]).missing).toEqual([]);
  });

  it('compares the URL after normalising it, and does not take a look-alike', () => {
    expect(judgeEndpoints([endpoint({ url: 'https://IMMITRIP.com:443/api/credits/webhook' })]).status).toBe('ok');
    expect(judgeEndpoints([endpoint({ url: 'https://immitrip.com/api/credits/webhook/' })]).code).toBe('webhook_missing');
    expect(judgeEndpoints([endpoint({ url: 'https://immitrip.com.evil.example/api/credits/webhook' })]).code).toBe('webhook_missing');
    expect(judgeEndpoints([endpoint({ url: 'not a url' })]).code).toBe('webhook_missing');
  });

  it('one healthy endpoint among broken ones on our URL is enough', () => {
    expect(judgeEndpoints([endpoint({ isActive: false }), endpoint({ id: 'we_Sweep0000002' })]).status).toBe('ok');
  });

  it.each([
    ['a refused key', { type: 'http', status: 401 }, 'key_refused'],
    ['a 429', { type: 'http', status: 429, retryAfter: '90' }, 'rate_limited'],
  ] as const)('%s feeds the failure counter and records no health', async (_name, fault, code) => {
    start();
    h.handypay.failNext(fault, { endpoint: 'listWebhookEndpoints' });
    await sweep(scheduled({ health: true, reconcile: false, purge: false }));
    expect(health()).toEqual([]);
    expect(h.rpc.callsOf('payment_record_provider_failure')[0].args).toMatchObject({ p_code: code });
  });

  it.each([
    ['a 500', { type: 'http', status: 500 }],
    ['a timeout', { type: 'network_error' }],
  ] as const)('%s leaves the state alone: one transient failure must not close card for an hour', async (_name, fault) => {
    start();
    h.handypay.failNext(fault, { endpoint: 'listWebhookEndpoints' });
    await sweep(scheduled({ health: true, reconcile: false, purge: false }));
    expect(health()).toEqual([]);
    expect(h.rpc.callsOf('payment_record_provider_failure')).toHaveLength(0);
  });
});

describe('the daily reconciliation and the hourly purge', () => {
  it('lists every subscription page by page, with the order id lower-cased, on what the lane has left', async () => {
    start();
    for (let n = 1; n <= 120; n += 1) {
      h.handypay.addSubscription({ ...REST_FIXTURES.subscriptionActive, id: subId(n), metadata: n === 1 ? { order_id: uuid(1).toUpperCase() } : {} });
    }
    h.rpc.script('payment_reconcile_subscriptions', rpcOk({ enqueued: 0, alerts: 0, owned: 0 }));
    const result = await sweep(scheduled({ reconcile: true }));
    expect(result.counts.reconciled).toBe(120);
    const calls = h.rpc.callsOf('payment_reconcile_subscriptions');
    expect(calls).toHaveLength(2);
    const first = calls[0].args.p_items as { provider_subscription_id: string; status: string; order_id: string | null }[];
    expect(first).toHaveLength(100);
    expect(first[0]).toEqual({ provider_subscription_id: subId(1), status: 'active', order_id: uuid(1) });
    expect(first[1].order_id).toBeNull();
    expect((calls[1].args.p_items as unknown[]).length).toBe(20);
    const pages = h.handypay.requests.filter((request) => request.operation === 'listSubscriptions');
    expect(pages).toHaveLength(2);
    expect(pages[0].url).toContain('status=all');
    expect(pages[0].url).toContain('limit=100');
  });

  it('does not run on other ticks, and takes only what the steps before it left', async () => {
    start();
    h.handypay.addSubscription({ ...REST_FIXTURES.subscriptionActive, id: subId(1) });
    await sweep(scheduled({ reconcile: false, purge: false }));
    expect(h.rpc.callsOf('payment_reconcile_subscriptions')).toHaveLength(0);

    // The lane already spent on this window: nothing is left for the reconciliation.
    await window.limiter('global', HP_BUCKETS.background, 300, HP_BUDGET_MAX.background, HP_BUDGET_MAX.background);
    h.rpc.script('payment_reconcile_subscriptions', rpcOk({ enqueued: 0, alerts: 0, owned: 0 }));
    const result = await sweep(scheduled({ reconcile: true }));
    expect(result.counts.reconciled).toBe(0);
    expect(h.rpc.callsOf('payment_reconcile_subscriptions')).toHaveLength(0);
  });

  it('purges once an hour, on the first staggered minute, with the database\'s own retention', async () => {
    start();
    await sweep(scheduled({ purge: true, reconcile: false }));
    expect(h.rpc.callsOf('payment_purge_events').map((call) => call.args)).toEqual([{}]);
    h.rpc.calls.length = 0;
    await sweep(scheduled({ purge: false, health: false, reconcile: false }));
    expect(h.rpc.callsOf('payment_purge_events')).toHaveLength(0);
  });
});

describe('events and subscriptions go through the same processors as everything else', () => {
  it('an event is taken under a lease and finished by the processor, with the lane background', async () => {
    start();
    const world = await populate(1);
    h.rpc.script('payment_event_due', rpcOk(eventRows(world)));
    await sweep(scheduled(QUIET));
    const names = h.rpc.names();
    expect(names.slice(-4)).toEqual(['payment_event_take', 'payment_resolve_subject', 'payment_apply_session', 'payment_event_finish']);
    expect(h.rpc.callsOf('payment_event_take')[0].args).toMatchObject({ p_event_id: 'evt_SweepEvent000000' });
    expect(h.rateLimitAsks).toHaveLength(0);
    expect(window.asks.every((ask) => ask.bucket === HP_BUCKETS.background)).toBe(true);
  });

  it('a due row that is not an event is left alone', async () => {
    start();
    h.rpc.script('payment_event_due', rpcOk([{ event_id: 'x', type: 'checkout.session.completed', subject: {}, attempts: 0, livemode: null }, { event_id: 'evt_Valid0000001', type: 'checkout.session.completed', subject: 'text', attempts: 0, livemode: null }, { event_id: 'evt_Valid0000002', type: 'checkout.session.completed', subject: {}, attempts: -1, livemode: null }, null]));
    expect((await sweep(scheduled(QUIET))).counts.events).toBe(0);
    expect(h.rpc.callsOf('payment_event_take')).toHaveLength(0);
  });

  it('a subscription candidate reads the subscription once and applies it', async () => {
    start();
    const world = await populate(0, 1);
    h.rpc.script('payment_subscription_candidates', rpcOk(subscriptionRows(world)));
    expect((await sweep(scheduled(QUIET))).counts.subscriptions).toBe(1);
    expect(operations()).toEqual(['getSubscription']);
    expect(h.rpc.callsOf('payment_apply_subscription')).toHaveLength(1);
  });

  it('never logs an id, a key or a secret', async () => {
    start();
    const world = await populate(2, 1);
    h.rpc.script('payment_sweep_candidates', rpcOk(candidateRows(world)));
    h.rpc.script('payment_subscription_candidates', rpcOk(subscriptionRows(world)));
    await sweep(scheduled({ health: true, reconcile: false, purge: false }));
    const text = logged.join('\n');
    for (const secret of [TEST_API_KEY, ...world.sessions, ...world.subscriptions]) expect(text).not.toContain(secret);
  });
});
