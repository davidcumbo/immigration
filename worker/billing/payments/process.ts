/**
 * Provider facts become payment_apply_* calls HERE and nowhere else (worker/billing/payments/). The webhook,
 * the member's return-confirm, the stale-attempt check of a new checkout and the sweeper all end up in this
 * file, so "is this paid, and how much" has exactly one implementation.
 *
 * The rules it keeps, each one a test:
 *
 *   - OURS FIRST. The id an event, a browser or a candidate list names is resolved in OUR tables
 *     (`payment_resolve_subject`, one indexed lookup) before any HandyPay request exists. A foreign or
 *     forged id spends nothing, and the id that is then read is the one OUR row stores, never the one the
 *     caller sent.
 *   - THE PROVIDER'S ANSWER IS THE ONLY SOURCE OF "PAID" AND "HOW MUCH". A signed event is a trigger. The
 *     session (or subscription) is fetched with our key, and what comes back goes to the database as-is;
 *     the database compares it with the amount and currency STORED on the row. The Worker never states an
 *     amount of its own and never reads one out of an event.
 *   - THE SESSION MUST BE OURS. The metadata we put on it at creation (`order_id`, `purpose`) must come
 *     back equal to the row's; a session that names another order or another purpose is never applied.
 *   - THE MODE IS THE KEY'S. `p_livemode` is the mode of the key that made the GET, read from its prefix,
 *     never from an event field.
 *   - BUDGET AND HEALTH. Every HandyPay request is charged to a lane (budget.ts). A denied request says
 *     nothing about HandyPay's health and is never counted as a failure; a real 429, 5xx, timeout or
 *     refused key is, through `noteProviderFailure`.
 *   - FAIL CLOSED, RETRY LATER. Whatever cannot be decided now is `deferred` (the sweeper retries it);
 *     nothing is ever applied on a guess.
 *
 * Logging is payload-free: event types, our checkout ids, status words and the HandyPay request id. No key,
 * secret, URL, body or provider id.
 */

import { isUuid } from '../../../src/lib/isUuid';
import { CHECKOUT_STATUSES, isPaymentPurpose, type CheckoutStatus, type PaymentErrorCode, type PaymentPurpose } from '../../../src/lib/paymentContract';
import { createHandyPayClient, type HandyPayClient } from '../handypay/client';
import { resolveHandyPayConfig, type HandyPayConfig } from '../handypay/config';
import { HandyPayError } from '../handypay/errors';
import { isHandyPayEventType } from '../handypay/events';
import { isChargeId, isCheckoutSessionId, isCustomerId, isDisputeId, isPaymentIntentId, isSubscriptionId } from '../handypay/ids';
import type { HandyPayCheckoutSession, HandyPaySubscription } from '../handypay/responses';
import { isMachineToken, isRecord, isUnixSeconds, own } from '../handypay/untrusted';
import { createPaymentBudget, drainPaymentBudget, type BudgetLane } from './budget';
import type { PaymentsEnv, ProviderDeps } from './env';
import { PaymentRpcError, paymentsServiceRpc } from './service';

export type ProcessResult = 'done' | 'ignored' | 'unmatched' | 'deferred' | 'failed';

export interface ClaimedEvent {
  readonly eventId: string;
  readonly type: string;
  /** The ids the claim stored, snake_case: session_id, subscription_id, payment_intent_id, dispute_id, charge_id, order_id. */
  readonly subject: Readonly<Record<string, unknown>>;
  /** How many times the event was taken BEFORE this call (the claim stores 0). */
  readonly attempts: number;
  /** Stored with the claim; never used to decide a mode (the key's prefix does). */
  readonly livemode: boolean | null;
  /** The provider's `created`, Unix seconds. Without it an unknown subscription is deferred until the attempts run out. */
  readonly created?: number | null;
}

/** Reads (a GET, and the second GET of a paid plan) and every management call: HandyPay's own reply must come within this. */
export const PROVIDER_READ_TIMEOUT_MS = 10_000;
/** Held while one event is processed: a few HandyPay reads and a database call. The database clamps it to 30..300. */
const EVENT_LEASE_SECONDS = 120;
/** A thrown or refused apply is counted in the event row; this many in a row and the event is `failed` (the sweeper moves its checkout to review). */
const APPLY_ERROR_ATTEMPTS = 3;
/** A `session_not_found` that persists is a session read with the wrong key mode (D23), not a delay: unmatched after this many tries. */
const NOT_FOUND_ATTEMPTS = 3;
/** An out-of-order subscription event waits for its checkout this long. */
const SUBSCRIPTION_GRACE_SECONDS = 24 * 3600;

const RETRY_SECONDS = { notReady: 60, provider: 120, notPaid: 120, closed: 600, rateLimited: 300, awaitingEvidence: 1800 } as const;

const WORD = /^[a-z_]{1,32}$/;

// The payments modules take the one uuid test from here (it lives in the wire contract, shared with the browser, L7-1).
export { isUuid };

/**
 * What a refused or failed READ as the member (`payment_my_checkout`, `payment_card_catalog`) means for the
 * route that asked: one table for confirm and methods, so the two never answer the same database signal
 * in different words. An absent row and a row that is not the caller's are the same `not_found`.
 */
export function memberReadRefusal(error: PaymentRpcError): { readonly code: PaymentErrorCode; readonly status: number } {
  switch (error.kind) {
    case 'not_found':
      return { code: 'not_found', status: 404 };
    case 'unauthorized':
      return { code: 'unauthorized', status: 401 };
    case 'refused':
      return { code: 'invalid_request', status: 400 };
    case 'unavailable':
      return { code: 'provider_unavailable', status: 503 };
  }
}

/** A status word of the provider as the database stores it: lower-case letters and underscores, short; anything else is "unknown". */
function wordOf(value: string): string {
  return WORD.test(value) ? value : 'unknown';
}

function isoOf(seconds: number | null): string | null {
  return isUnixSeconds(seconds) ? new Date(seconds * 1000).toISOString() : null;
}

/** The HandyPay client for one lane. The key lives in the client's closure; every request is charged to the lane's bucket. */
export function handyPayClientFor(config: HandyPayConfig, deps: ProviderDeps, lane: BudgetLane, timeoutMs: number): HandyPayClient {
  return createHandyPayClient({ apiKey: config.apiKey, fetch: deps.fetch, budget: createPaymentBudget(deps.allowRateLimit, lane), timeoutMs });
}

/**
 * What a failed HandyPay request means for the provider's health (D46). A denied budget is OUR limit and says
 * nothing about HandyPay, so it records nothing. A 429 spends what is left of every lane and degrades the
 * provider for its Retry-After; a 5xx or a timeout counts toward three-in-five-minutes; a refused key closes
 * the card flow at once. Anything else (a rejected request, a conflict, an unusable answer) is about THAT
 * request. Never throws: a counter that cannot be written must not turn a payment into an error.
 */
export async function noteProviderFailure(env: PaymentsEnv, deps: ProviderDeps, error: HandyPayError): Promise<void> {
  const report = async (code: string, retrySeconds: number | null): Promise<void> => {
    try {
      await paymentsServiceRpc(env, 'payment_record_provider_failure', { p_code: code, p_retry_seconds: retrySeconds });
    } catch {
      console.error(JSON.stringify({ msg: 'payment_provider_failure_unrecorded', code }));
    }
  };
  switch (error.kind) {
    case 'rate_limited':
      await drainPaymentBudget(deps.allowRateLimit).catch(() => undefined);
      // A 429 without Retry-After is still a 429: the database reads a missing number as "no 429 at all" and would leave
      // card open while every request keeps being refused, so the wait we use for events is told to it (L4-2).
      await report('rate_limited', error.retryAfterSeconds ?? RETRY_SECONDS.rateLimited);
      return;
    case 'unavailable':
    case 'timeout':
      await report(error.kind, null);
      return;
    case 'unauthorized':
      await report('key_refused', null);
      return;
    default:
      return;
  }
}

// ---------------------------------------------------------------------------------------------
// Our side: who does this id belong to?
// ---------------------------------------------------------------------------------------------

interface ResolvedCheckout {
  readonly checkoutId: string;
  readonly purpose: PaymentPurpose;
  readonly status: CheckoutStatus;
  readonly providerSessionId: string | null;
  readonly providerSubscriptionId: string | null;
  readonly providerPaymentIntent: string | null;
}

type SubjectKey =
  | { readonly session: string }
  | { readonly subscription: string }
  | { readonly order: string }
  | { readonly paymentIntent: string };

function subjectArgs(key: SubjectKey): Record<string, string> {
  if ('session' in key) return { p_session_id: key.session };
  if ('subscription' in key) return { p_subscription_id: key.subscription };
  if ('order' in key) return { p_order_id: key.order };
  return { p_payment_intent: key.paymentIntent };
}

function statusOf(value: unknown): CheckoutStatus | null {
  return CHECKOUT_STATUSES.find((status) => status === value) ?? null;
}

/** One indexed lookup in our own tables. Null = not ours. Throws PaymentRpcError when the database cannot answer or answers something else. */
async function resolveSubject(env: PaymentsEnv, key: SubjectKey): Promise<ResolvedCheckout | null> {
  const answer = await paymentsServiceRpc(env, 'payment_resolve_subject', subjectArgs(key));
  if (!isRecord(answer)) throw new PaymentRpcError('payment_resolve_subject', 'unavailable');
  if (answer.found === false) return null;
  const purpose = answer.purpose;
  const status = statusOf(answer.status);
  const sessionId = answer.provider_session_id;
  const subscriptionId = answer.provider_subscription_id;
  const paymentIntentId = answer.provider_payment_intent;
  if (answer.found !== true || !isUuid(answer.checkout_id) || !isPaymentPurpose(purpose) || status === null) {
    throw new PaymentRpcError('payment_resolve_subject', 'unavailable');
  }
  return {
    checkoutId: answer.checkout_id,
    purpose,
    status,
    providerSessionId: isCheckoutSessionId(sessionId) ? sessionId : null,
    providerSubscriptionId: isSubscriptionId(subscriptionId) ? subscriptionId : null,
    providerPaymentIntent: isPaymentIntentId(paymentIntentId) ? paymentIntentId : null,
  };
}

// ---------------------------------------------------------------------------------------------
// A checkout session: GET it, check it is ours, hand the facts to payment_apply_session
// ---------------------------------------------------------------------------------------------

const APPLIED_RESULTS = ['completed', 'already_completed', 'already_handled', 'expired', 'not_paid'] as const;
type AppliedResult = (typeof APPLIED_RESULTS)[number];

function appliedResultOf(value: unknown): AppliedResult | null {
  return APPLIED_RESULTS.find((result) => result === value) ?? null;
}

type Settlement =
  | { readonly kind: 'applied'; readonly result: AppliedResult }
  /** The database put the row in review (or it already was): nothing was credited. `reason` is the stored token. */
  | { readonly kind: 'review'; readonly reason: string | null }
  | { readonly kind: 'not_ready' }
  | { readonly kind: 'unknown' }
  | { readonly kind: 'unconfigured' }
  | { readonly kind: 'provider'; readonly error: HandyPayError }
  /** The database REFUSED the apply, or answered something that is not an answer: the same call will fail the same way. */
  | { readonly kind: 'apply_failed' }
  /** The database could not be reached or timed out, which says nothing about the payment: it waits, it is never counted against it. */
  | { readonly kind: 'database_unavailable' };

/** A GET that failed: the health counters hear about it, the caller decides what it means for its row. */
async function providerFailed(env: PaymentsEnv, deps: ProviderDeps, error: unknown): Promise<Extract<Settlement, { readonly kind: 'provider' }>> {
  if (!(error instanceof HandyPayError)) throw error;
  await noteProviderFailure(env, deps, error);
  return { kind: 'provider', error };
}

function isOurs(session: HandyPayCheckoutSession, checkout: ResolvedCheckout): boolean {
  const orderId = Object.hasOwn(session.metadata, 'order_id') ? session.metadata.order_id : undefined;
  const purpose = Object.hasOwn(session.metadata, 'purpose') ? session.metadata.purpose : undefined;
  return orderId === checkout.checkoutId && purpose === checkout.purpose;
}

function reviewTokenOf(value: unknown): string | null {
  return isMachineToken(value) ? value : null;
}

/** What payment_apply_session answered, as a settlement. A shape we do not know is a failed apply, never a success. */
function settlementOfApply(answer: unknown): Settlement {
  if (!isRecord(answer)) return { kind: 'apply_failed' };
  if (answer.ok === true) {
    const result = appliedResultOf(answer.result);
    return result === null ? { kind: 'apply_failed' } : { kind: 'applied', result };
  }
  if (answer.reason === 'mismatch') return { kind: 'review', reason: reviewTokenOf(answer.review_reason) };
  if (answer.reason === 'not_ready') return { kind: 'not_ready' };
  if (answer.reason === 'unknown_session' || answer.reason === 'unknown_intent') return { kind: 'unknown' };
  return { kind: 'apply_failed' };
}

/**
 * What a thrown apply means. A refusal (a constraint, an invalid argument) is about THIS payment and repeats, so it counts toward the
 * apply attempts of the event; a timeout, a lock wait, a deadlock or a 5xx is about the moment, and counting it would turn a paid
 * checkout into a review after three bad minutes of the database (L1-9).
 */
function failedApply(error: PaymentRpcError): Extract<Settlement, { readonly kind: 'apply_failed' | 'database_unavailable' }> {
  return error.kind === 'refused' ? { kind: 'apply_failed' } : { kind: 'database_unavailable' };
}

/** The first read of a paid plan's subscription gives the period; if it cannot be read the activation still proceeds with a computed one. */
async function readSubscriptionOf(env: PaymentsEnv, deps: ProviderDeps, client: HandyPayClient, subscriptionId: string): Promise<HandyPaySubscription | null> {
  try {
    return await client.getSubscription(subscriptionId);
  } catch (error) {
    if (!(error instanceof HandyPayError)) throw error;
    await noteProviderFailure(env, deps, error);
    return null;
  }
}

async function settleResolved(
  env: PaymentsEnv,
  deps: ProviderDeps,
  checkout: ResolvedCheckout,
  sessionId: string,
  lane: BudgetLane,
  paymentIntentId: string | null,
): Promise<Settlement> {
  // A row that is already settled needs no HandyPay request: the database answers the same on every path.
  if (checkout.status === 'completed') return { kind: 'applied', result: 'already_completed' };
  if (checkout.status === 'refunded' || checkout.status === 'closed') return { kind: 'applied', result: 'already_handled' };
  if (checkout.status === 'review') return { kind: 'review', reason: null };

  const config = resolveHandyPayConfig(env);
  if (config === null) return { kind: 'unconfigured' };
  const client = handyPayClientFor(config, deps, lane, PROVIDER_READ_TIMEOUT_MS);

  let session: HandyPayCheckoutSession;
  try {
    session = await client.getPaymentSession(sessionId);
  } catch (error) {
    return providerFailed(env, deps, error);
  }
  // A session that does not carry our order is still handed to the database, flagged: it refuses to deliver it, but a paid
  // one is moved to review with the staff told, instead of being dropped here and polled for ever (L1-4).
  const ours = isOurs(session, checkout);
  if (!ours) {
    console.error(JSON.stringify({ msg: 'payment_alert', code: 'payment_mismatch', reason: 'foreign_session', checkout_id: checkout.checkoutId }));
  }

  const subscription =
    ours && checkout.purpose === 'ai_plan' && session.paymentStatus === 'paid' && session.subscriptionId !== null
      ? await readSubscriptionOf(env, deps, client, session.subscriptionId)
      : null;

  let answer: unknown;
  try {
    answer = await paymentsServiceRpc(env, 'payment_apply_session', {
      p_provider_session_id: sessionId,
      p_payment_status: wordOf(session.paymentStatus),
      p_session_status: session.status === null ? null : wordOf(session.status),
      p_amount_total: session.amountTotal,
      p_currency: session.currency,
      // The key's mode, not the event's: the session object carries no flag of its own.
      p_livemode: config.mode === 'live',
      p_provider_subscription_id: session.subscriptionId,
      p_provider_customer_id: isCustomerId(session.customerId) ? session.customerId : null,
      p_provider_payment_intent: paymentIntentId,
      p_period_start: subscription === null ? null : isoOf(subscription.currentPeriodStart),
      p_period_end: subscription === null ? null : isoOf(subscription.currentPeriodEnd),
      p_metadata_ok: ours,
    });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return failedApply(error);
  }
  const settlement = settlementOfApply(answer);
  if (settlement.kind === 'review') {
    console.error(JSON.stringify({ msg: 'payment_review_opened', purpose: checkout.purpose, reason: settlement.reason }));
  }
  return settlement;
}

/** The pair (checkout, session) must be one our tables hold together; anything else is not ours and costs no request. */
async function settleSession(env: PaymentsEnv, deps: ProviderDeps, checkoutId: string, sessionId: string, lane: BudgetLane): Promise<Settlement> {
  if (!isUuid(checkoutId) || !isCheckoutSessionId(sessionId)) return { kind: 'unknown' };
  let checkout: ResolvedCheckout | null;
  try {
    checkout = await resolveSubject(env, { session: sessionId });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return { kind: 'apply_failed' };
  }
  if (checkout === null || checkout.checkoutId !== checkoutId) return { kind: 'unknown' };
  return settleResolved(env, deps, checkout, sessionId, lane, null);
}

/**
 * Reads one session of OURS from HandyPay and applies it: the call the member's return, the verification of a
 * stale attempt, a staff re-check and the sweeper make. `deferred` is every "could not decide now" (the
 * provider or the database did not answer, the budget was denied, the session is not ready); the caller keeps
 * the row and a later pass settles it.
 */
export async function applySessionFromProvider(
  env: PaymentsEnv,
  deps: ProviderDeps,
  checkoutId: string,
  sessionId: string,
  lane: BudgetLane,
): Promise<'completed' | 'expired' | 'not_paid' | 'review' | 'deferred'> {
  const settlement = await settleSession(env, deps, checkoutId, sessionId, lane);
  switch (settlement.kind) {
    case 'applied':
      if (settlement.result === 'expired') return 'expired';
      return settlement.result === 'not_paid' ? 'not_paid' : 'completed';
    case 'review':
      return 'review';
    default:
      return 'deferred';
  }
}

/** Maps Stripe PaymentIntent.status onto the payment_status / intent_status words payment_apply_payment_intent expects. */
function intentPaymentWords(status: string): { paymentStatus: string; intentStatus: string } {
  if (status === 'succeeded') return { paymentStatus: 'paid', intentStatus: 'succeeded' };
  if (status === 'canceled' || status === 'cancelled') return { paymentStatus: 'unpaid', intentStatus: 'canceled' };
  return { paymentStatus: 'unpaid', intentStatus: status.length <= 40 ? status : 'unknown' };
}

function isOurIntent(metadata: Readonly<Record<string, string>>, checkout: ResolvedCheckout): boolean {
  return metadata.order_id === checkout.checkoutId && metadata.purpose === checkout.purpose;
}

async function settlePaymentIntent(
  env: PaymentsEnv,
  deps: ProviderDeps,
  checkout: ResolvedCheckout,
  paymentIntentId: string,
  lane: BudgetLane,
): Promise<Settlement> {
  if (checkout.status === 'completed') return { kind: 'applied', result: 'already_completed' };
  if (checkout.status === 'refunded' || checkout.status === 'closed') return { kind: 'applied', result: 'already_handled' };
  if (checkout.status === 'review') return { kind: 'review', reason: null };

  const config = resolveHandyPayConfig(env);
  if (config === null) return { kind: 'unconfigured' };
  const client = handyPayClientFor(config, deps, lane, PROVIDER_READ_TIMEOUT_MS);

  let intent;
  try {
    intent = await client.getPaymentIntent(paymentIntentId);
  } catch (error) {
    return providerFailed(env, deps, error);
  }

  const ours = isOurIntent(intent.metadata, checkout);
  if (!ours) {
    console.error(JSON.stringify({ msg: 'payment_alert', code: 'payment_mismatch', reason: 'foreign_intent', checkout_id: checkout.checkoutId }));
  }
  const words = intentPaymentWords(intent.status);

  let answer: unknown;
  try {
    answer = await paymentsServiceRpc(env, 'payment_apply_payment_intent', {
      p_provider_payment_intent: paymentIntentId,
      p_payment_status: words.paymentStatus,
      p_intent_status: words.intentStatus,
      p_amount_total: intent.amount,
      p_currency: intent.currency,
      p_livemode: config.mode === 'live',
      p_metadata_ok: ours,
    });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return failedApply(error);
  }
  const settlement = settlementOfApply(answer);
  if (settlement.kind === 'review') {
    console.error(JSON.stringify({ msg: 'payment_review_opened', purpose: checkout.purpose, reason: settlement.reason }));
  }
  return settlement;
}

/**
 * Reads one PaymentIntent of OURS from HandyPay and applies it: confirm, stale-verify, webhook and sweeper.
 */
export async function applyPaymentIntentFromProvider(
  env: PaymentsEnv,
  deps: ProviderDeps,
  checkoutId: string,
  paymentIntentId: string,
  lane: BudgetLane,
): Promise<'completed' | 'expired' | 'not_paid' | 'review' | 'deferred'> {
  if (!isUuid(checkoutId) || !isPaymentIntentId(paymentIntentId)) return 'deferred';
  let checkout: ResolvedCheckout | null;
  try {
    checkout = await resolveSubject(env, { paymentIntent: paymentIntentId });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return 'deferred';
  }
  if (checkout === null || checkout.checkoutId !== checkoutId) return 'deferred';
  if (checkout.providerPaymentIntent !== paymentIntentId) return 'deferred';
  const settlement = await settlePaymentIntent(env, deps, checkout, paymentIntentId, lane);
  switch (settlement.kind) {
    case 'applied':
      if (settlement.result === 'expired') return 'expired';
      return settlement.result === 'not_paid' ? 'not_paid' : 'completed';
    case 'review':
      return 'review';
    default:
      return 'deferred';
  }
}

// ---------------------------------------------------------------------------------------------
// A subscription: GET it, hand the facts to payment_apply_subscription
// ---------------------------------------------------------------------------------------------

const SUBSCRIPTION_RESULTS = ['renewed', 'updated', 'ended', 'reopened', 'cancel_enqueued', 'awaiting_evidence'] as const;
type SubscriptionResult = (typeof SUBSCRIPTION_RESULTS)[number];

type Undecided = Exclude<Settlement, { readonly kind: 'applied' }>;
type SubscriptionSettlement = { readonly kind: 'applied'; readonly result: SubscriptionResult } | Undecided;

function settlementOfSubscriptionApply(answer: unknown): SubscriptionSettlement {
  if (!isRecord(answer)) return { kind: 'apply_failed' };
  if (answer.ok === true) {
    const result = SUBSCRIPTION_RESULTS.find((candidate) => candidate === answer.result);
    return result === undefined ? { kind: 'apply_failed' } : { kind: 'applied', result };
  }
  if (answer.reason === 'mismatch') return { kind: 'review', reason: reviewTokenOf(answer.review_reason) };
  if (answer.reason === 'unknown_subscription') return { kind: 'unknown' };
  return { kind: 'apply_failed' };
}

/** The subscription id here is the one OUR row stores (the caller resolved it), never one an event carried. */
async function settleSubscription(env: PaymentsEnv, deps: ProviderDeps, subscriptionId: string, lane: BudgetLane): Promise<SubscriptionSettlement> {
  const config = resolveHandyPayConfig(env);
  if (config === null) return { kind: 'unconfigured' };
  let subscription: HandyPaySubscription;
  try {
    subscription = await handyPayClientFor(config, deps, lane, PROVIDER_READ_TIMEOUT_MS).getSubscription(subscriptionId);
  } catch (error) {
    return providerFailed(env, deps, error);
  }
  let answer: unknown;
  try {
    answer = await paymentsServiceRpc(env, 'payment_apply_subscription', {
      p_provider_subscription_id: subscriptionId,
      p_status: wordOf(subscription.status),
      p_period_start: isoOf(subscription.currentPeriodStart),
      p_period_end: isoOf(subscription.currentPeriodEnd),
      p_cancel_at_period_end: subscription.cancelAtPeriodEnd,
      p_amount_minor: subscription.amount,
      p_currency: subscription.currency,
      p_quantity: subscription.quantity,
      p_livemode: config.mode === 'live',
    });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return failedApply(error);
  }
  const settlement = settlementOfSubscriptionApply(answer);
  if (settlement.kind === 'review') {
    console.error(JSON.stringify({ msg: 'payment_review_opened', purpose: 'ai_plan', reason: settlement.reason }));
  }
  return settlement;
}

/** Reads one subscription of OURS from HandyPay and applies it: the sweeper's subscription step. */
export async function applySubscriptionFromProvider(
  env: PaymentsEnv,
  deps: ProviderDeps,
  subscriptionId: string,
  lane: BudgetLane,
): Promise<'updated' | 'awaiting_evidence' | 'review' | 'unknown' | 'deferred'> {
  if (!isSubscriptionId(subscriptionId)) return 'unknown';
  let checkout: ResolvedCheckout | null;
  try {
    checkout = await resolveSubject(env, { subscription: subscriptionId });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return 'deferred';
  }
  if (checkout === null || checkout.providerSubscriptionId !== subscriptionId) return 'unknown';
  const settlement = await settleSubscription(env, deps, subscriptionId, lane);
  switch (settlement.kind) {
    case 'applied':
      return settlement.result === 'awaiting_evidence' ? 'awaiting_evidence' : 'updated';
    case 'review':
      return 'review';
    case 'unknown':
      return 'unknown';
    default:
      return 'deferred';
  }
}

// ---------------------------------------------------------------------------------------------
// Events: what each type asks for, and how the answer is recorded on the event row
// ---------------------------------------------------------------------------------------------

interface Verdict {
  readonly status: ProcessResult;
  readonly outcome: Readonly<Record<string, string>> | null;
  /** Seconds until the event is due again (deferred only); null = the database's own backoff. */
  readonly retryAfter: number | null;
}

const settled = (outcome: Readonly<Record<string, string>> | null = null): Verdict => ({ status: 'done', outcome, retryAfter: null });
const ignored = (reason: string): Verdict => ({ status: 'ignored', outcome: { reason }, retryAfter: null });
const unmatched = (reason: string): Verdict => ({ status: 'unmatched', outcome: { reason }, retryAfter: null });
const deferred = (reason: string, retryAfter: number | null): Verdict => ({ status: 'deferred', outcome: { reason }, retryAfter });

function idOf(subject: Readonly<Record<string, unknown>>, key: string, isKind: (value: unknown) => boolean): string | null {
  const value = own(subject, key);
  return typeof value === 'string' && isKind(value) ? value : null;
}

function attemptNumber(event: ClaimedEvent): number {
  return event.attempts + 1;
}

function alert(code: string, event: ClaimedEvent): void {
  console.error(JSON.stringify({ msg: 'payment_alert', code, type: event.type }));
}

/** A HandyPay failure while serving an event: what to do with the row. The health counters were already told. */
function verdictOfProviderError(event: ClaimedEvent, error: HandyPayError): Verdict {
  switch (error.kind) {
    case 'not_found':
      return attemptNumber(event) <= NOT_FOUND_ATTEMPTS ? deferred('provider_not_found', RETRY_SECONDS.provider) : unmatched('provider_not_found');
    case 'rate_limited':
      return deferred('rate_limited', error.retryAfterSeconds ?? RETRY_SECONDS.rateLimited);
    case 'unauthorized':
      return deferred('key_refused', RETRY_SECONDS.closed);
    case 'budget_exhausted':
      // OUR limit, not the provider's: the database hands the attempt back, so waiting for budget never exhausts the event.
      return deferred('budget_exhausted', RETRY_SECONDS.provider);
    default:
      // timeout, unavailable and every answer we cannot use: the database's own backoff (1, 2, 4 ... minutes), so the twelve
      // attempts last days and not one hour of provider trouble (L4-3).
      return deferred(error.kind, null);
  }
}

/** Everything a settlement can say except "done" and the two answers only one event family can give. */
function verdictOfUndecided(event: ClaimedEvent, checkoutId: string | null, settlement: Undecided): Verdict {
  switch (settlement.kind) {
    case 'review':
      alert('payment_mismatch', event);
      return settled({ result: 'review', reason: settlement.reason ?? 'review' });
    case 'not_ready':
      return deferred('not_ready', RETRY_SECONDS.notReady);
    case 'unknown':
      return unmatched('unknown_session');
    case 'unconfigured':
      return deferred('not_configured', RETRY_SECONDS.closed);
    case 'provider':
      return verdictOfProviderError(event, settlement.error);
    case 'database_unavailable':
      // Not an apply attempt: the event waits with the database's own growing backoff (payment_event_finish caps the takes at 12).
      return deferred('database_unavailable', null);
    case 'apply_failed':
      // The sweeper turns a checkout named by an `apply_error` event into a review (the member paid, we cannot apply).
      return attemptNumber(event) >= APPLY_ERROR_ATTEMPTS
        ? { status: 'failed', outcome: { reason: 'apply_error', ...(checkoutId === null ? {} : { checkout_id: checkoutId }) }, retryAfter: null }
        : deferred('apply_failed', null);
  }
}

async function sessionEvent(env: PaymentsEnv, deps: ProviderDeps, event: ClaimedEvent, lane: BudgetLane): Promise<Verdict> {
  const sessionId = idOf(event.subject, 'session_id', isCheckoutSessionId);
  const orderId = idOf(event.subject, 'order_id', isUuid);
  const key: SubjectKey | null = sessionId !== null ? { session: sessionId } : orderId !== null ? { order: orderId } : null;
  if (key === null) return unmatched('no_subject');

  const checkout = await resolveSubject(env, key);
  if (checkout === null) return unmatched('unknown_subject');
  // The session that is read is the one our row stores.
  if (checkout.providerSessionId === null) return deferred('not_ready', RETRY_SECONDS.notReady);

  const settlement = await settleResolved(env, deps, checkout, checkout.providerSessionId, lane, idOf(event.subject, 'payment_intent_id', isPaymentIntentId));
  if (settlement.kind !== 'applied') return verdictOfUndecided(event, checkout.checkoutId, settlement);
  return settlement.result === 'not_paid' ? deferred('not_paid', RETRY_SECONDS.notPaid) : settled({ result: settlement.result });
}

async function subscriptionEvent(env: PaymentsEnv, deps: ProviderDeps, event: ClaimedEvent, lane: BudgetLane): Promise<Verdict> {
  const subscriptionId = idOf(event.subject, 'subscription_id', isSubscriptionId);
  if (subscriptionId === null) return unmatched('no_subject');

  const checkout = await resolveSubject(env, { subscription: subscriptionId });
  if (checkout === null || checkout.providerSubscriptionId !== subscriptionId) {
    // A subscription event can overtake the session event that makes the subscription ours; only an old one is given up on.
    const young = typeof event.created !== 'number' || deps.now() / 1000 - event.created < SUBSCRIPTION_GRACE_SECONDS;
    return young ? deferred('out_of_order', null) : unmatched('unknown_subject');
  }

  const settlement = await settleSubscription(env, deps, subscriptionId, lane);
  if (settlement.kind === 'applied') {
    return settlement.result === 'awaiting_evidence' ? deferred('awaiting_evidence', RETRY_SECONDS.awaitingEvidence) : settled({ result: settlement.result });
  }
  if (settlement.kind === 'unknown') return deferred('unknown_subscription', null);
  return verdictOfUndecided(event, checkout.checkoutId, settlement);
}

/** Whichever of the order id and the payment intent finds the checkout first; neither spends a request. */
async function resolveByPayment(env: PaymentsEnv, event: ClaimedEvent): Promise<ResolvedCheckout | null> {
  const orderId = idOf(event.subject, 'order_id', isUuid);
  if (orderId !== null) {
    const byOrder = await resolveSubject(env, { order: orderId });
    if (byOrder !== null) return byOrder;
  }
  const paymentIntentId = idOf(event.subject, 'payment_intent_id', isPaymentIntentId);
  return paymentIntentId === null ? null : resolveSubject(env, { paymentIntent: paymentIntentId });
}

async function refundEvent(env: PaymentsEnv, event: ClaimedEvent): Promise<Verdict> {
  const checkout = await resolveByPayment(env, event);
  if (checkout === null) return unmatched('unknown_subject');
  const reference = idOf(event.subject, 'charge_id', isChargeId) ?? idOf(event.subject, 'payment_intent_id', isPaymentIntentId);
  return flagReversal(env, checkout, 'refund', reference);
}

async function flagReversal(env: PaymentsEnv, checkout: ResolvedCheckout, kind: 'refund' | 'dispute_opened' | 'dispute_closed', reference: string | null): Promise<Verdict> {
  const answer = await paymentsServiceRpc(env, 'payment_flag_reversal', { p_checkout_id: checkout.checkoutId, p_kind: kind, p_provider_ref: reference });
  if (!isRecord(answer)) throw new PaymentRpcError('payment_flag_reversal', 'unavailable');
  if (answer.ok === true) return settled({ result: kind });
  if (answer.reason === 'unknown_checkout') return unmatched('unknown_checkout');
  throw new PaymentRpcError('payment_flag_reversal', 'unavailable');
}

async function disputeEvent(env: PaymentsEnv, deps: ProviderDeps, event: ClaimedEvent, lane: BudgetLane): Promise<Verdict> {
  const kind = event.type === 'charge.dispute.created' ? 'dispute_opened' : 'dispute_closed';
  let checkout = await resolveByPayment(env, event);
  const disputeId = idOf(event.subject, 'dispute_id', isDisputeId);
  if (checkout === null && disputeId !== null) {
    // The event alone does not link a dispute to a payment: the dispute object does (amendment A9).
    const config = resolveHandyPayConfig(env);
    if (config === null) return deferred('not_configured', RETRY_SECONDS.closed);
    try {
      const dispute = await handyPayClientFor(config, deps, lane, PROVIDER_READ_TIMEOUT_MS).getDispute(disputeId);
      checkout = dispute.paymentIntentId === null ? null : await resolveSubject(env, { paymentIntent: dispute.paymentIntentId });
    } catch (error) {
      if (!(error instanceof HandyPayError)) throw error;
      await noteProviderFailure(env, deps, error);
      return verdictOfProviderError(event, error);
    }
  }
  if (checkout === null) {
    alert('dispute_unmatched', event);
    return unmatched('unknown_subject');
  }
  return flagReversal(env, checkout, kind, disputeId);
}

async function decide(env: PaymentsEnv, deps: ProviderDeps, event: ClaimedEvent, lane: BudgetLane): Promise<Verdict> {
  if (!isHandyPayEventType(event.type)) return ignored('unknown_type');
  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded':
    case 'checkout.session.async_payment_failed':
    case 'checkout.session.expired':
      return sessionEvent(env, deps, event, lane);
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
    case 'invoice.paid':
    case 'invoice.payment_failed':
      return subscriptionEvent(env, deps, event, lane);
    case 'charge.refunded':
      return refundEvent(env, event);
    case 'charge.dispute.created':
    case 'charge.dispute.closed':
      return disputeEvent(env, deps, event, lane);
    case 'payment_intent.succeeded':
    case 'payment_intent.payment_failed':
      return paymentIntentEvent(env, deps, event, lane);
    default:
      // customer.subscription.trial_will_end: no flow needs it.
      return ignored('not_used');
  }
}

async function paymentIntentEvent(env: PaymentsEnv, deps: ProviderDeps, event: ClaimedEvent, lane: BudgetLane): Promise<Verdict> {
  const paymentIntentId = idOf(event.subject, 'payment_intent_id', isPaymentIntentId);
  const orderId = idOf(event.subject, 'order_id', isUuid);
  const key: SubjectKey | null =
    paymentIntentId !== null ? { paymentIntent: paymentIntentId } : orderId !== null ? { order: orderId } : null;
  if (key === null) return unmatched('no_subject');
  const checkout = await resolveSubject(env, key);
  if (checkout === null) return unmatched('unknown_subject');
  if (checkout.providerPaymentIntent === null) return deferred('not_ready', RETRY_SECONDS.notReady);
  const settlement = await settlePaymentIntent(env, deps, checkout, checkout.providerPaymentIntent, lane);
  if (settlement.kind !== 'applied') return verdictOfUndecided(event, checkout.checkoutId, settlement);
  return settlement.result === 'not_paid' ? deferred('not_paid', RETRY_SECONDS.notPaid) : settled({ result: settlement.result });
}

/** Records the verdict on the event row. False when the database would not take it: the lease then runs out and the event is due again. */
async function finishEvent(env: PaymentsEnv, event: ClaimedEvent, verdict: Verdict): Promise<boolean> {
  try {
    await paymentsServiceRpc(env, 'payment_event_finish', {
      p_event_id: event.eventId,
      p_status: verdict.status,
      p_outcome: verdict.outcome,
      p_retry_after_seconds: verdict.retryAfter,
    });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return false;
  }
  const reason = verdict.outcome?.reason ?? verdict.outcome?.result ?? null;
  if (verdict.status === 'done') console.log(JSON.stringify({ msg: 'payment_event_applied', type: event.type, result: reason }));
  else if (verdict.status === 'deferred') console.log(JSON.stringify({ msg: 'payment_event_deferred', type: event.type, attempts: attemptNumber(event) }));
  else if (verdict.status === 'unmatched') console.log(JSON.stringify({ msg: 'payment_event_unmatched', type: event.type, reason }));
  else if (verdict.status === 'failed') alert('event_failed_terminal', event);
  return true;
}

async function takeEvent(env: PaymentsEnv, event: ClaimedEvent): Promise<boolean> {
  try {
    return (await paymentsServiceRpc(env, 'payment_event_take', { p_event_id: event.eventId, p_lease_seconds: EVENT_LEASE_SECONDS })) === true;
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return false;
  }
}

/**
 * Serves one claimed event: lease it, decide what it asks for, record the verdict. The same function for the
 * webhook (lane `hook`) and the sweeper (lane `background`). A lease somebody else holds, or a database that
 * cannot answer, leaves the row as it is — `deferred` here means "not finished", and the row is due again.
 */
export async function processClaimedEvent(env: PaymentsEnv, deps: ProviderDeps, event: ClaimedEvent, lane: BudgetLane): Promise<ProcessResult> {
  if (!(await takeEvent(env, event))) return 'deferred';
  let verdict: Verdict;
  try {
    verdict = await decide(env, deps, event, lane);
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    verdict = deferred('database_unavailable', null);
  }
  return (await finishEvent(env, event, verdict)) ? verdict.status : 'deferred';
}
