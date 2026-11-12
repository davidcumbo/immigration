/**
 * The payments sweep (worker/billing/payments/): one pass every five minutes, from the Worker's cron
 * (`3-59/5 * * * *`, worker/index.ts), that finishes what the webhook, the member's return and the staff left
 * undone. Nothing here is the only way a payment completes; everything here is the net under the other ways.
 *
 *   a  spill        parked webhook deliveries are claimed into the database (no HandyPay request)
 *   b  outbox       `payment_tasks`: tell HandyPay to cancel a subscription we closed                quota 1
 *   c  checkouts    open rows the database lists (rows the member came back to first)               quota 4
 *   d  subscriptions card subscriptions whose period needs a decision                               quota 2
 *   e  events       claimed events that are due again, through the SAME processor as the webhook   quota 3
 *   g  health       every 3rd tick: is our webhook endpoint registered, active and not failing?
 *   h  reconcile    every 288th tick (daily): HandyPay's subscriptions against ours, on what is left
 *   i  purge        hourly: old finished events
 *
 * THE BUDGET IS STRICT. Steps b to e and h share the `background` lane: 10 HandyPay requests per window. The
 * quotas are 1 / 4 / 2 / 3, and what a step does not use flows forward to the next in that order. A step
 * stops starting candidates when its allowance is spent and the allowance is also enforced on the requests
 * themselves (a request over it is refused locally, as `budget_exhausted`, which is OUR limit and never a
 * provider failure), so one candidate that needs two requests cannot borrow from the next step. A step that
 * needs no HandyPay request (an event that names an id that is not ours) spends nothing. The health poll has
 * its own bucket (`health`, 1 per window) so nothing can starve it. After a real 429 the lane is drained
 * (process.ts) and the pass sends nothing more.
 *
 * Without the signing secret nothing runs. Without the API key only the spill drain runs: the webhook still
 * claims events then, and they wait, deferred, until the key is back.
 *
 * Each step fails alone: a database error in one is logged, payload-free, and the next step still runs.
 */

import { resolveHandyPayConfig, resolveWebhookSecrets, type HandyPayConfig } from '../handypay/config';
import { HandyPayError } from '../handypay/errors';
import { CORE_WEBHOOK_EVENTS, REQUIRED_WEBHOOK_EVENTS } from '../handypay/events';
import type { HandyPayFetch } from '../handypay/client';
import { isCheckoutSessionId, isPaymentIntentId, isSubscriptionId } from '../handypay/ids';
import type { HandyPaySubscriptionPage, HandyPayWebhookEndpoint } from '../handypay/responses';
import { isRecord } from '../handypay/untrusted';
import { HP_BUCKETS } from './budget';
import type { PaymentsDeps, PaymentsEnv, ProviderDeps } from './env';
import {
  applyPaymentIntentFromProvider,
  applySessionFromProvider,
  applySubscriptionFromProvider,
  handyPayClientFor,
  isUuid,
  noteProviderFailure,
  processClaimedEvent,
  PROVIDER_READ_TIMEOUT_MS,
  type ClaimedEvent,
} from './process';
import { drainSpill } from './spill';
import { paymentsServiceRpc } from './service';

export interface SweepDeps {
  allowRateLimit: PaymentsDeps['allowRateLimit'];
  now(): number;
  /** The cron's scheduled time in epoch milliseconds: the tick number and the hourly purge come from it. */
  scheduledTime: number;
  fetch?: HandyPayFetch;
}

export interface SweepResult {
  readonly enabled: boolean;
  readonly counts: { spill: number; tasks: number; events: number; checkouts: number; subscriptions: number; reconciled: number };
}

/** HandyPay requests each step may start, of the 10 a window gives the lane. Their sum is the lane's maximum. */
export const SWEEP_QUOTA = { tasks: 1, checkouts: 4, subscriptions: 2, events: 3 } as const;
/** Candidates fetched from the database per step per tick (and parked deliveries drained). */
export const SWEEP_FETCH = { tasks: 5, checkouts: 10, subscriptions: 10, events: 20, spill: 20 } as const;
export const HEALTH_EVERY_N_TICKS = 3;
export const RECONCILE_EVERY_N_TICKS = 288;
const TICK_MS = 300_000;
/** The purge runs on the first staggered minute of each hour (minute 3); the cron's other minutes are 8 and later. */
const PURGE_BEFORE_MINUTE = 8;
/** HandyPay's list of subscriptions, a page at a time, at most this many pages in a daily pass. */
const RECONCILE_PAGE_SIZE = 100;
export const RECONCILE_MAX_PAGES = 10;

/** The URL our endpoint is registered under at HandyPay. */
const WEBHOOK_ENDPOINT_URL = 'https://immitrip.com/api/credits/webhook';
/** An endpoint that failed this many deliveries in a row is failing; HandyPay deactivates it at ten. */
const FAILING_FROM_CONSECUTIVE_FAILURES = 3;

const EVENT_ID = /^[A-Za-z0-9_-]{6,200}$/;

// ---------------------------------------------------------------------------------------------
// The lane's allowance for one pass
// ---------------------------------------------------------------------------------------------

interface RunBudget {
  /** The limiter every HandyPay request of the pass asks; it enforces the step's allowance on the background lane. */
  readonly allowRateLimit: PaymentsDeps['allowRateLimit'];
  /** Starts a step that may spend `calls` requests. */
  begin(calls: number): void;
  /** What the current step may still spend; 0 once the lane was drained after a 429. */
  remaining(): number;
}

function createRunBudget(limiter: PaymentsDeps['allowRateLimit']): RunBudget {
  let allowance = 0;
  let spent = 0;
  let drained = false;
  return {
    allowRateLimit: async (subject, bucket, windowSeconds, max, cost = 1) => {
      if (bucket !== HP_BUCKETS.background) return limiter(subject, bucket, windowSeconds, max, cost);
      // A request costs 1. A larger ask is the drain after a 429 (budget.ts): it goes straight to the shared counter, and the pass is over.
      if (cost > 1) {
        drained = true;
        return limiter(subject, bucket, windowSeconds, max, cost);
      }
      if (drained || spent >= allowance) return false;
      const granted = await limiter(subject, bucket, windowSeconds, max, cost);
      if (granted) spent += 1;
      return granted;
    },
    begin(calls) {
      allowance = calls;
      spent = 0;
    },
    remaining: () => (drained ? 0 : allowance - spent),
  };
}

/** What the processors of process.ts use from a sweep: its budgeted limiter, its clock and its fetch. */
function providerDeps(sweep: SweepDeps, allowRateLimit: PaymentsDeps['allowRateLimit']): ProviderDeps {
  return {
    allowRateLimit,
    now: () => sweep.now(),
    ...(sweep.fetch === undefined ? {} : { fetch: sweep.fetch }),
  };
}

/** The rows of a list answer that are objects; anything else is dropped (a list that is not a list is an empty one). */
function rowsOf(answer: unknown): Record<string, unknown>[] {
  return Array.isArray(answer) ? answer.filter(isRecord) : [];
}

// ---------------------------------------------------------------------------------------------
// b  the outbox: cancel what we closed
// ---------------------------------------------------------------------------------------------

type CancelVerdict = { readonly ok: boolean; readonly code: string | null } | 'not_attempted';

/**
 * `sameMode` is true only when the task KNOWS it belongs to the mode of the key in use. HandyPay answers 404 both for a
 * subscription that is gone and for one that this key's account has never had (a test key against a live
 * subscription, a rotated key), so "not found" counts as "already cancelled" only then (L4-4).
 */
async function cancelAtProvider(env: PaymentsEnv, deps: ProviderDeps, config: HandyPayConfig, subscriptionId: string, atPeriodEnd: boolean, sameMode: boolean): Promise<CancelVerdict> {
  try {
    await handyPayClientFor(config, deps, 'background', PROVIDER_READ_TIMEOUT_MS).cancelSubscription(subscriptionId, { atPeriodEnd });
    return { ok: true, code: null };
  } catch (error) {
    if (!(error instanceof HandyPayError)) throw error;
    await noteProviderFailure(env, deps, error);
    switch (error.kind) {
      case 'budget_exhausted':
      case 'rate_limited':
        // Not a failed attempt: the request was not made. The task stays as it is and is due again.
        return 'not_attempted';
      case 'not_found':
        // Gone at HandyPay: what the task was for has happened. With the mode unproven it stays a failed attempt, so it is retried and, in the end, rings the staff.
        return sameMode ? { ok: true, code: 'not_found' } : { ok: false, code: 'not_found_unverified' };
      case 'unauthorized':
        return { ok: false, code: 'key_refused' };
      default:
        return { ok: false, code: error.kind };
    }
  }
}

async function runTasks(env: PaymentsEnv, deps: ProviderDeps, config: HandyPayConfig, budget: RunBudget): Promise<number> {
  const due = rowsOf(await paymentsServiceRpc(env, 'payment_task_due', { p_limit: SWEEP_FETCH.tasks }));
  const live = config.mode === 'live';
  let finished = 0;
  for (const task of due) {
    if (budget.remaining() < 1) break;
    const { task_id: taskId, provider_subscription_id: subscriptionId, at_period_end: atPeriodEnd, livemode } = task;
    if (task.kind !== 'cancel_subscription' || !isUuid(taskId) || !isSubscriptionId(subscriptionId) || typeof atPeriodEnd !== 'boolean') continue;
    if (livemode !== null && typeof livemode !== 'boolean') continue;
    if (livemode !== null && livemode !== live) {
      // This key cannot see that subscription: no request is made, but the attempt is counted so a key that stays wrong ends as a staff notification.
      await paymentsServiceRpc(env, 'payment_task_finish', { p_task_id: taskId, p_ok: false, p_code: 'mode_mismatch' });
      finished += 1;
      continue;
    }
    const verdict = await cancelAtProvider(env, deps, config, subscriptionId, atPeriodEnd, livemode === live);
    if (verdict === 'not_attempted') break;
    await paymentsServiceRpc(env, 'payment_task_finish', { p_task_id: taskId, p_ok: verdict.ok, p_code: verdict.code });
    finished += 1;
  }
  return finished;
}

// ---------------------------------------------------------------------------------------------
// c, d, e  checkouts, subscriptions, events
// ---------------------------------------------------------------------------------------------

async function runCheckouts(env: PaymentsEnv, deps: ProviderDeps, config: HandyPayConfig, budget: RunBudget): Promise<number> {
  const candidates = rowsOf(await paymentsServiceRpc(env, 'payment_sweep_candidates', { p_limit: SWEEP_FETCH.checkouts }));
  const live = config.mode === 'live';
  let checked = 0;
  for (const candidate of candidates) {
    if (budget.remaining() < 1) break;
    const { checkout_id: checkoutId, provider_session_id: sessionId, provider_payment_intent: paymentIntentId } = candidate;
    // A row of the other mode cannot be read with this key (the request would be a 404): the call is not spent on it.
    if (!isUuid(checkoutId) || candidate.livemode !== live) continue;
    if (isCheckoutSessionId(sessionId)) {
      await applySessionFromProvider(env, deps, checkoutId, sessionId, 'background');
    } else if (typeof paymentIntentId === 'string' && isPaymentIntentId(paymentIntentId)) {
      await applyPaymentIntentFromProvider(env, deps, checkoutId, paymentIntentId, 'background');
    } else {
      continue;
    }
    checked += 1;
  }
  return checked;
}

async function runSubscriptions(env: PaymentsEnv, deps: ProviderDeps, config: HandyPayConfig, budget: RunBudget): Promise<number> {
  const candidates = rowsOf(await paymentsServiceRpc(env, 'payment_subscription_candidates', { p_limit: SWEEP_FETCH.subscriptions }));
  const live = config.mode === 'live';
  let checked = 0;
  for (const candidate of candidates) {
    if (budget.remaining() < 1) break;
    const subscriptionId = candidate.provider_subscription_id;
    if (!isSubscriptionId(subscriptionId) || candidate.livemode !== live) continue;
    await applySubscriptionFromProvider(env, deps, subscriptionId, 'background');
    checked += 1;
  }
  return checked;
}

/** A due event row as the processor takes it; null when the row is not one (it is left for the next pass, untouched). */
function claimedEventOf(row: Record<string, unknown>): ClaimedEvent | null {
  const { event_id: eventId, type, subject, attempts, livemode, provider_created_at: createdAt } = row;
  if (typeof eventId !== 'string' || !EVENT_ID.test(eventId) || typeof type !== 'string' || !isRecord(subject)) return null;
  if (typeof attempts !== 'number' || !Number.isSafeInteger(attempts) || attempts < 0 || (livemode !== null && typeof livemode !== 'boolean')) return null;
  const created = typeof createdAt === 'string' ? Date.parse(createdAt) / 1000 : Number.NaN;
  return { eventId, type, subject, attempts, livemode, created: Number.isFinite(created) ? Math.floor(created) : null };
}

async function runEvents(env: PaymentsEnv, deps: ProviderDeps, budget: RunBudget): Promise<number> {
  const due = rowsOf(await paymentsServiceRpc(env, 'payment_event_due', { p_limit: SWEEP_FETCH.events }));
  let processed = 0;
  for (const row of due) {
    // An event that finds its checkout costs a request or two; one that is not ours costs none, but the allowance still gates the start.
    if (budget.remaining() < 1) break;
    const event = claimedEventOf(row);
    if (event === null) continue;
    await processClaimedEvent(env, deps, event, 'background');
    processed += 1;
  }
  return processed;
}

// ---------------------------------------------------------------------------------------------
// g  health: is the endpoint still alive?
// ---------------------------------------------------------------------------------------------

interface Health {
  readonly status: 'ok' | 'down';
  readonly code: 'webhook_missing' | 'webhook_inactive' | 'webhook_failing' | null;
  readonly active: boolean;
  readonly failures: number | null;
  /** Event types the healthy endpoint is not subscribed to. They do not close card (the two core events are there) but are told to the staff (L4-11). */
  readonly missing: readonly string[];
}

function isOurUrl(endpoint: HandyPayWebhookEndpoint): boolean {
  try {
    return new URL(endpoint.url).href === new URL(WEBHOOK_ENDPOINT_URL).href;
  } catch {
    return false;
  }
}

const hasCoreEvents = (endpoint: HandyPayWebhookEndpoint): boolean => CORE_WEBHOOK_EVENTS.every((type) => endpoint.events.includes(type));

/**
 * Healthy iff some endpoint on OUR url is active, has failed fewer than three deliveries in a row and is
 * subscribed to every core event. Otherwise the card flow closes (the database's gate reads this), and the code
 * says which part is wrong.
 */
export function judgeEndpoints(endpoints: readonly HandyPayWebhookEndpoint[]): Health {
  const ours = endpoints.filter(isOurUrl);
  if (ours.length === 0) return { status: 'down', code: 'webhook_missing', active: false, failures: null, missing: [] };
  const healthy = ours.find((endpoint) => endpoint.isActive && endpoint.consecutiveFailures < FAILING_FROM_CONSECUTIVE_FAILURES && hasCoreEvents(endpoint));
  if (healthy !== undefined) {
    return { status: 'ok', code: null, active: true, failures: healthy.consecutiveFailures, missing: REQUIRED_WEBHOOK_EVENTS.filter((type) => !healthy.events.includes(type)) };
  }
  const active = ours.filter((endpoint) => endpoint.isActive);
  if (active.length === 0) return { status: 'down', code: 'webhook_inactive', active: false, failures: Math.min(...ours.map((endpoint) => endpoint.consecutiveFailures)), missing: [] };
  const fewestFailures = Math.min(...active.map((endpoint) => endpoint.consecutiveFailures));
  // Active and not failing but missing a core event is a registration that will never hear of a payment: the endpoint is, in effect, missing.
  const code = fewestFailures < FAILING_FROM_CONSECUTIVE_FAILURES ? 'webhook_missing' : 'webhook_failing';
  return { status: 'down', code, active: true, failures: fewestFailures, missing: [] };
}

async function pollHealth(env: PaymentsEnv, deps: ProviderDeps, config: HandyPayConfig): Promise<void> {
  let endpoints: readonly HandyPayWebhookEndpoint[];
  try {
    endpoints = await handyPayClientFor(config, deps, 'health', PROVIDER_READ_TIMEOUT_MS).listWebhookEndpoints();
  } catch (error) {
    if (!(error instanceof HandyPayError)) throw error;
    // A refused key closes the card flow and a 429 degrades it for its Retry-After; a single timeout or 5xx must not close card for an hour.
    if (error.kind === 'unauthorized' || error.kind === 'rate_limited') await noteProviderFailure(env, deps, error);
    return;
  }
  const health = judgeEndpoints(endpoints);
  if (health.status === 'down') console.error(JSON.stringify({ msg: 'payment_alert', code: 'endpoint_inactive', reason: health.code }));
  await paymentsServiceRpc(env, 'payment_record_provider_health', {
    p_status: health.status,
    p_code: health.code,
    p_webhook_active: health.active,
    p_webhook_failures: health.failures,
    p_livemode: config.mode === 'live',
    // A previous secret that is still configured: the panel warns when it has been there for more than a week.
    p_previous_secret: resolveWebhookSecrets(env).length > 1,
    p_missing_events: health.missing,
  });
}

// ---------------------------------------------------------------------------------------------
// h  the daily reconciliation
// ---------------------------------------------------------------------------------------------

async function reconcile(env: PaymentsEnv, deps: ProviderDeps, config: HandyPayConfig, budget: RunBudget): Promise<number> {
  const client = handyPayClientFor(config, deps, 'background', PROVIDER_READ_TIMEOUT_MS);
  let reconciled = 0;
  let cursor: string | null = null;
  for (let page = 0; page < RECONCILE_MAX_PAGES && budget.remaining() >= 1; page += 1) {
    let listed: HandyPaySubscriptionPage;
    try {
      listed = await client.listSubscriptions({ status: 'all', limit: RECONCILE_PAGE_SIZE, ...(cursor === null ? {} : { cursor }) });
    } catch (error) {
      if (!(error instanceof HandyPayError)) throw error;
      await noteProviderFailure(env, deps, error);
      break;
    }
    const items = listed.items.map((subscription) => {
      const orderId = Object.hasOwn(subscription.metadata, 'order_id') ? subscription.metadata.order_id : null;
      return { provider_subscription_id: subscription.id, status: subscription.status, order_id: isUuid(orderId) ? orderId.toLowerCase() : null };
    });
    await paymentsServiceRpc(env, 'payment_reconcile_subscriptions', { p_items: items });
    reconciled += items.length;
    cursor = listed.nextCursor;
    if (cursor === null) break;
  }
  return reconciled;
}

// ---------------------------------------------------------------------------------------------
// The pass
// ---------------------------------------------------------------------------------------------

/** Runs one step; a failure is logged (payload-free) and counts as nothing done, so the next step still runs. */
async function guarded(step: string, run: () => Promise<number>): Promise<number> {
  try {
    return await run();
  } catch (error) {
    console.error(JSON.stringify({ msg: 'payment_sweep_step_failed', step, error: error instanceof Error ? error.name : 'unknown' }));
    return 0;
  }
}

export async function runPaymentSweep(env: PaymentsEnv, deps: SweepDeps): Promise<SweepResult> {
  const counts = { spill: 0, tasks: 0, events: 0, checkouts: 0, subscriptions: 0, reconciled: 0 };
  if (resolveWebhookSecrets(env).length === 0) return { enabled: false, counts };

  // a: needs no HandyPay request, so it runs without the API key too.
  counts.spill = await guarded('spill', () => drainSpill(env, SWEEP_FETCH.spill));
  const config = resolveHandyPayConfig(env);
  if (config === null) return { enabled: true, counts };

  const budget = createRunBudget(deps.allowRateLimit);
  const pdeps = providerDeps(deps, budget.allowRateLimit);
  const tick = Math.floor(deps.scheduledTime / TICK_MS);

  // b to e: the quotas, with what a step leaves flowing to the next one in this order.
  let carry = 0;
  const steps: { name: keyof typeof SWEEP_QUOTA; run: () => Promise<number> }[] = [
    { name: 'tasks', run: () => runTasks(env, pdeps, config, budget) },
    { name: 'checkouts', run: () => runCheckouts(env, pdeps, config, budget) },
    { name: 'subscriptions', run: () => runSubscriptions(env, pdeps, config, budget) },
    { name: 'events', run: () => runEvents(env, pdeps, budget) },
  ];
  for (const step of steps) {
    budget.begin(SWEEP_QUOTA[step.name] + carry);
    counts[step.name] = await guarded(step.name, step.run);
    carry = budget.remaining();
  }

  // g: its own bucket, so nothing above can starve it.
  if (tick % HEALTH_EVERY_N_TICKS === 0) {
    await guarded('health', async () => {
      await pollHealth(env, pdeps, config);
      return 0;
    });
  }
  // h: what is left of the lane's allowance, once a day.
  if (tick % RECONCILE_EVERY_N_TICKS === 0) {
    budget.begin(carry);
    counts.reconciled = await guarded('reconcile', () => reconcile(env, pdeps, config, budget));
  }
  // i: hourly.
  if (new Date(deps.scheduledTime).getUTCMinutes() < PURGE_BEFORE_MINUTE) {
    await guarded('purge', async () => {
      await paymentsServiceRpc(env, 'payment_purge_events', {});
      return 0;
    });
  }
  return { enabled: true, counts };
}
