/**
 * What comes back from HandyPay (worker/billing/handypay/): the response envelope, and one mapper
 * per endpoint that turns `data` into a typed model or refuses it.
 *
 * The vendor is inconsistent about names (`amount` here, `amount_cents` there; snake_case objects
 * next to camelCase ones, hazard H7), so no model mirrors the wire: each mapper is written by hand,
 * once, and the models speak one vocabulary — camelCase, `amount` always in minor units, ids as
 * `…Id`. Every value is untrusted and is validated positively: ids with ids.ts, URLs with the
 * checkout allowlist, numbers as safe integers, enumerations against their values. A required field
 * that is missing or wrong makes the WHOLE response unusable (the mapper returns null and the
 * client raises "invalid_response") — never a half-filled model.
 *
 * Two kinds of field are read more loosely, on purpose: `metadata` keeps only what can be trusted
 * (untrusted.ts), because the vendor reserves internal keys that may arrive with other value types,
 * and a status or payment_status is a short token whose value set the vendor does not document — it
 * is returned as written for the caller to compare against an allow-list, never interpreted here.
 */

import { safeHttpsHref } from '../../../src/lib/safeUrl';
import { trustedCheckoutHref } from '../../../src/lib/trustedCheckout';
import { sanitizeErrorCode, sanitizeRequestId } from './errors';
import {
  isChargeId,
  isCheckoutSessionId,
  isCustomerId,
  isDisputeId,
  isPaymentIntentClientSecret,
  isPaymentIntentId,
  isRefundId,
  isStripeAccountId,
  isStripePublishableKey,
  isSubscriptionId,
} from './ids';
import { CURSOR_AFTER_PREFIX, CURSOR_PAGE_PREFIX, PAGE_TOKEN } from './requests';
import { isRecord, isUnixSeconds, own, readMetadata } from './untrusted';

export type ParsedEnvelope =
  | { readonly success: true; readonly data: unknown; readonly requestId: string }
  | { readonly success: false; readonly code: string | null; readonly requestId: string | null };

/**
 * `{ "success": true, "data": …, "request_id": "<uuid>" }` or
 * `{ "success": false, "error": { "code", "message" }, "request_id" }`. Null for anything else.
 * A success needs all three keys (the OpenAPI requires them); a failure is read leniently, since it
 * is only used to name the error — the vendor's message text is never read.
 */
export function parseEnvelope(text: string): ParsedEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed)) return null;
  const success = own(parsed, 'success');
  const requestId = sanitizeRequestId(own(parsed, 'request_id'));
  if (success === true) {
    return Object.hasOwn(parsed, 'data') && requestId !== null ? { success: true, data: own(parsed, 'data'), requestId } : null;
  }
  if (success === false) {
    const error = own(parsed, 'error');
    return { success: false, code: sanitizeErrorCode(isRecord(error) ? own(error, 'code') : undefined), requestId };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------
// Models
// ---------------------------------------------------------------------------------------------

/** A Checkout Session: what POST /payment-sessions, POST /subscription-sessions and GET /payment-sessions/{id} return. */
export interface HandyPayCheckoutSession {
  /** `cs_…`. */
  readonly id: string;
  /** Where to send the customer while the session is open; null once it is complete or expired — or when the vendor's URL is not on the checkout allowlist, which is never exposed. */
  readonly url: string | null;
  /** Written as the vendor sends it ("open", "complete", "expired" are expected); undocumented. */
  readonly status: string | null;
  /** Written as the vendor sends it ("paid", "unpaid", "no_payment_required" are expected): compare with an allow-list, never with "not unpaid". */
  readonly paymentStatus: string;
  /** What the customer is charged, minor units. Compare it with the order's own price — it is the vendor's figure, not ours. */
  readonly amountTotal: number | null;
  /** Lower-case ISO 4217. */
  readonly currency: string | null;
  readonly customerId: string | null;
  /** `sub_…`, once a subscription-mode session has completed. */
  readonly subscriptionId: string | null;
  readonly metadata: Readonly<Record<string, string>>;
  /** Unix seconds. */
  readonly created: number;
}

/** A session just created: its `url` is present and is on the checkout allowlist, or it would not have been returned. */
export interface CreatedCheckoutSession extends HandyPayCheckoutSession {
  readonly url: string;
}

/**
 * Embedded PaymentIntent for Stripe Elements. Create answers include the client secret once;
 * GET never returns it. Secrets are validated before leaving the Worker and must never be logged.
 */
export interface HandyPayPaymentIntent {
  readonly id: string;
  /** Stripe PaymentIntent status token (requires_payment_method, succeeded, canceled, …). */
  readonly status: string;
  readonly amount: number;
  readonly currency: string;
  readonly metadata: Readonly<Record<string, string>>;
  readonly clientSecret: string | null;
  readonly publishableKey: string | null;
  readonly stripeAccount: string | null;
}

export interface CreatedPaymentIntent extends HandyPayPaymentIntent {
  readonly clientSecret: string;
  readonly publishableKey: string;
  readonly stripeAccount: string;
}

export type HandyPaySubscriptionInterval = 'day' | 'week' | 'month' | 'year';

export interface HandyPaySubscription {
  /** `sub_…`. */
  readonly id: string;
  /** Written as the vendor sends it (active, trialing, past_due, unpaid, canceled, incomplete, … are expected). */
  readonly status: string;
  readonly customerId: string | null;
  readonly currentPeriodStart: number | null;
  /** Unix seconds: the end of the period the customer has paid for — access ends here. */
  readonly currentPeriodEnd: number;
  readonly cancelAtPeriodEnd: boolean;
  readonly cancelAt: number | null;
  readonly canceledAt: number | null;
  readonly trialEnd: number | null;
  readonly currency: string | null;
  /** What is charged every interval, minor units, quantity applied. */
  readonly amount: number | null;
  readonly interval: HandyPaySubscriptionInterval | null;
  readonly intervalCount: number | null;
  /** The primary item's quantity; null when the API does not return one. A change in it must never extend a period. */
  readonly quantity: number | null;
  readonly metadata: Readonly<Record<string, string>>;
  readonly created: number | null;
}

/** One page of GET /subscriptions. */
export interface HandyPaySubscriptionPage {
  readonly items: readonly HandyPaySubscription[];
  /** Hand it back as the next call's `cursor`; null on the last page. Opaque to the caller. */
  readonly nextCursor: string | null;
}

export interface HandyPayRefund {
  /** `re_…`. */
  readonly id: string;
  readonly status: string;
  /** Minor units (the wire calls it `amount_cents`). */
  readonly amount: number;
  readonly currency: string;
}

/**
 * A dispute (chargeback) as far as we use it: the only REST object that links the payment intent and the charge,
 * which is how a `charge.dispute.*` event is matched to our own checkout. Every link is optional: a dispute that
 * cannot be matched is reported, never guessed.
 */
export interface HandyPayDispute {
  /** `dp_…`. */
  readonly id: string;
  readonly paymentIntentId: string | null;
  readonly chargeId: string | null;
  /** Written as the vendor sends it (needs_response, under_review, won, lost, … are expected). */
  readonly status: string | null;
  /** Minor units (the wire calls it `amount_cents`). */
  readonly amount: number | null;
  readonly currency: string | null;
}

/** One webhook endpoint's health, from GET /webhook-endpoints. The signing secret is never part of it. */
export interface HandyPayWebhookEndpoint {
  readonly id: string;
  readonly url: string;
  /** False once HandyPay has deactivated it, silently, after 10 consecutive failed deliveries. */
  readonly isActive: boolean;
  readonly consecutiveFailures: number;
  /** The event types it is subscribed to: an endpoint registered with the wrong list looks healthy while it never hears of a payment. */
  readonly events: readonly string[];
}

// ---------------------------------------------------------------------------------------------
// Field readers — each throws Malformed; `lenient` turns that into null at the edge
// ---------------------------------------------------------------------------------------------

class Malformed extends Error {}

/**
 * A created session whose https URL is outside TRUSTED_CHECKOUT_HOSTS. The one failure `lenient`
 * lets through: the client turns it into an `invalid_response` error that names the host (and nothing
 * else about the URL), so the first real checkout settles which hosts HandyPay really serves.
 */
export class UntrustedCheckoutHost extends Error {
  readonly host: string;

  constructor(host: string) {
    super('checkout url on an untrusted host');
    this.name = 'UntrustedCheckoutHost';
    this.host = host;
  }
}

function malformed(): never {
  throw new Malformed('unusable HandyPay response');
}

type IdPredicate = (value: unknown) => value is string;
type Fields = Readonly<Record<string, unknown>>;

const LABEL = /^[A-Za-z0-9_.-]{1,64}$/;
const CURRENCY = /^[A-Za-z]{3}$/;
const ENDPOINT_ID = /^[A-Za-z0-9_-]{1,200}$/;
const MAX_ENDPOINTS = 100;
/** The list's own `limit` ceiling: a longer answer is not the page that was asked for. */
const MAX_LIST_ITEMS = 100;
const MAX_EVENTS = 50;
const EVENT_LABEL = /^[a-z0-9_.]{1,80}$/;

function recordOf(data: unknown): Fields {
  return isRecord(data) ? data : malformed();
}

function absent(value: unknown): boolean {
  return value === undefined || value === null;
}

function requiredId(fields: Fields, key: string, isKind: IdPredicate): string {
  const value = own(fields, key);
  return isKind(value) ? value : malformed();
}

function optionalId(fields: Fields, key: string, isKind: IdPredicate): string | null {
  const value = own(fields, key);
  if (absent(value)) return null;
  return isKind(value) ? value : malformed();
}

function requiredLabel(fields: Fields, key: string): string {
  const value = own(fields, key);
  return typeof value === 'string' && LABEL.test(value) ? value : malformed();
}

function optionalLabel(fields: Fields, key: string): string | null {
  return absent(own(fields, key)) ? null : requiredLabel(fields, key);
}

function requiredCurrency(fields: Fields, key: string): string {
  const value = own(fields, key);
  return typeof value === 'string' && CURRENCY.test(value) ? value.toLowerCase() : malformed();
}

function optionalCurrency(fields: Fields, key: string): string | null {
  return absent(own(fields, key)) ? null : requiredCurrency(fields, key);
}

/** An amount in minor units: a safe integer, zero allowed (a trial session charges nothing now). */
function requiredAmount(fields: Fields, key: string): number {
  const value = own(fields, key);
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : malformed();
}

function optionalAmount(fields: Fields, key: string): number | null {
  return absent(own(fields, key)) ? null : requiredAmount(fields, key);
}

function requiredTimestamp(fields: Fields, key: string): number {
  const value = own(fields, key);
  return isUnixSeconds(value) ? value : malformed();
}

function optionalTimestamp(fields: Fields, key: string): number | null {
  return absent(own(fields, key)) ? null : requiredTimestamp(fields, key);
}

function requiredFlag(fields: Fields, key: string): boolean {
  const value = own(fields, key);
  return typeof value === 'boolean' ? value : malformed();
}

function optionalPositiveInteger(fields: Fields, key: string): number | null {
  const value = own(fields, key);
  if (absent(value)) return null;
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : malformed();
}

function optionalInterval(fields: Fields, key: string): HandyPaySubscriptionInterval | null {
  const value = own(fields, key);
  if (absent(value)) return null;
  if (value === 'day' || value === 'week' || value === 'month' || value === 'year') return value;
  return malformed();
}

/** The session's URL when it is on the checkout allowlist; null when absent; an untrusted host is dropped, not passed on. */
function optionalCheckoutUrl(fields: Fields, key: string): string | null {
  const value = own(fields, key);
  if (absent(value)) return null;
  return typeof value === 'string' ? (trustedCheckoutHref(value) ?? null) : malformed();
}

// ---------------------------------------------------------------------------------------------
// Mappers
// ---------------------------------------------------------------------------------------------

function sessionOf(data: unknown): HandyPayCheckoutSession {
  const fields = recordOf(data);
  return {
    id: requiredId(fields, 'id', isCheckoutSessionId),
    url: optionalCheckoutUrl(fields, 'url'),
    status: optionalLabel(fields, 'status'),
    paymentStatus: requiredLabel(fields, 'payment_status'),
    amountTotal: optionalAmount(fields, 'amount_total'),
    currency: optionalCurrency(fields, 'currency'),
    customerId: optionalId(fields, 'customer', isCustomerId),
    subscriptionId: optionalId(fields, 'subscription', isSubscriptionId),
    metadata: readMetadata(own(fields, 'metadata')),
    created: requiredTimestamp(fields, 'created'),
  };
}

function createdSessionOf(data: unknown): CreatedCheckoutSession {
  const session = sessionOf(data);
  // A session that cannot be redirected to is useless, and one redirecting to an unknown host is dangerous.
  if (session.url === null) {
    // A well-formed https URL that the allowlist refused is not garbage: its HOST is what the owner needs to extend the list.
    const href = safeHttpsHref(own(recordOf(data), 'url'));
    if (href !== undefined) throw new UntrustedCheckoutHost(new URL(href).hostname);
    return malformed();
  }
  return { ...session, url: session.url };
}

function subscriptionOf(data: unknown): HandyPaySubscription {
  const fields = recordOf(data);
  return {
    id: requiredId(fields, 'id', isSubscriptionId),
    status: requiredLabel(fields, 'status'),
    customerId: optionalId(fields, 'customer', isCustomerId),
    currentPeriodStart: optionalTimestamp(fields, 'current_period_start'),
    currentPeriodEnd: requiredTimestamp(fields, 'current_period_end'),
    cancelAtPeriodEnd: requiredFlag(fields, 'cancel_at_period_end'),
    cancelAt: optionalTimestamp(fields, 'cancel_at'),
    canceledAt: optionalTimestamp(fields, 'canceled_at'),
    trialEnd: optionalTimestamp(fields, 'trial_end'),
    currency: optionalCurrency(fields, 'currency'),
    amount: optionalAmount(fields, 'amount'),
    interval: optionalInterval(fields, 'interval'),
    intervalCount: optionalPositiveInteger(fields, 'interval_count'),
    quantity: primaryItemQuantity(fields),
    metadata: readMetadata(own(fields, 'metadata')),
    created: optionalTimestamp(fields, 'created'),
  };
}

/** `items[0].quantity` (the item `amount` is computed from): null when the answer carries no items or no quantity; present but unusable is malformed. */
function primaryItemQuantity(fields: Fields): number | null {
  const items = own(fields, 'items');
  if (absent(items)) return null;
  if (!Array.isArray(items)) return malformed();
  return items.length === 0 ? null : optionalPositiveInteger(recordOf(items[0]), 'quantity');
}

/**
 * `{ data, has_more, next_page }`: the list is required (an answer without one must never read as "nothing to
 * reconcile"), and one unusable subscription makes the whole page unusable. The page continues when the vendor
 * sends `next_page` or says `has_more`; a `has_more` with nothing to continue from cannot be followed, so it is malformed.
 */
function subscriptionPageOf(data: unknown): HandyPaySubscriptionPage {
  const fields = recordOf(data);
  const list = own(fields, 'data');
  if (!Array.isArray(list) || list.length > MAX_LIST_ITEMS) return malformed();
  const items = list.map(subscriptionOf);
  const hasMore = own(fields, 'has_more');
  if (!absent(hasMore) && typeof hasMore !== 'boolean') return malformed();
  const nextPage = own(fields, 'next_page');
  if (!absent(nextPage)) {
    return typeof nextPage === 'string' && PAGE_TOKEN.test(nextPage) ? { items, nextCursor: `${CURSOR_PAGE_PREFIX}${nextPage}` } : malformed();
  }
  if (hasMore !== true) return { items, nextCursor: null };
  const last = items.at(-1);
  return last === undefined ? malformed() : { items, nextCursor: `${CURSOR_AFTER_PREFIX}${last.id}` };
}

function refundOf(data: unknown): HandyPayRefund {
  const fields = recordOf(data);
  return {
    id: requiredId(fields, 'id', isRefundId),
    status: requiredLabel(fields, 'status'),
    amount: requiredAmount(fields, 'amount_cents'),
    currency: requiredCurrency(fields, 'currency'),
  };
}

function disputeOf(data: unknown): HandyPayDispute {
  const fields = recordOf(data);
  return {
    id: requiredId(fields, 'id', isDisputeId),
    paymentIntentId: optionalId(fields, 'payment_intent', isPaymentIntentId),
    chargeId: optionalId(fields, 'charge', isChargeId),
    status: optionalLabel(fields, 'status'),
    amount: optionalAmount(fields, 'amount_cents'),
    currency: optionalCurrency(fields, 'currency'),
  };
}

function endpointsOf(data: unknown): readonly HandyPayWebhookEndpoint[] {
  if (!Array.isArray(data) || data.length > MAX_ENDPOINTS) return malformed();
  return data.map((entry: unknown): HandyPayWebhookEndpoint => {
    const fields = recordOf(entry);
    const id = own(fields, 'id');
    const url = safeHttpsHref(own(fields, 'url'));
    if (typeof id !== 'string' || !ENDPOINT_ID.test(id) || url === undefined) return malformed();
    const consecutiveFailures = own(fields, 'consecutiveFailures');
    if (typeof consecutiveFailures !== 'number' || !Number.isSafeInteger(consecutiveFailures) || consecutiveFailures < 0) return malformed();
    return { id, url, isActive: requiredFlag(fields, 'isActive'), consecutiveFailures, events: eventsOf(fields) };
  });
}

/** The subscribed event types: a list is required, an entry that is not a plain type label is dropped, and no more than MAX_EVENTS are kept. */
function eventsOf(fields: Fields): readonly string[] {
  const events = own(fields, 'events');
  if (!Array.isArray(events)) return malformed();
  const kept: string[] = [];
  for (const entry of events) {
    if (typeof entry === 'string' && EVENT_LABEL.test(entry) && kept.length < MAX_EVENTS) kept.push(entry);
  }
  return kept;
}

/** A mapper that answers null, instead of throwing, for a response it cannot use. */
function lenient<T>(map: (data: unknown) => T): (data: unknown) => T | null {
  return (data: unknown): T | null => {
    try {
      return map(data);
    } catch (error) {
      if (error instanceof Malformed) return null;
      throw error;
    }
  };
}

function paymentIntentOf(data: unknown): HandyPayPaymentIntent {
  const fields = recordOf(data);
  const clientSecretRaw = own(fields, 'client_secret');
  const publishableKeyRaw = own(fields, 'publishable_key');
  const stripeAccountRaw = own(fields, 'stripe_account');
  const clientSecret =
    absent(clientSecretRaw) ? null : isPaymentIntentClientSecret(clientSecretRaw) ? clientSecretRaw : malformed();
  const publishableKey =
    absent(publishableKeyRaw) ? null : isStripePublishableKey(publishableKeyRaw) ? publishableKeyRaw : malformed();
  const stripeAccount =
    absent(stripeAccountRaw) ? null : isStripeAccountId(stripeAccountRaw) ? stripeAccountRaw : malformed();
  return {
    id: requiredId(fields, 'id', isPaymentIntentId),
    status: requiredLabel(fields, 'status'),
    amount: requiredAmount(fields, 'amount'),
    currency: requiredCurrency(fields, 'currency'),
    metadata: readMetadata(own(fields, 'metadata')),
    clientSecret,
    publishableKey,
    stripeAccount,
  };
}

function createdPaymentIntentOf(data: unknown): CreatedPaymentIntent {
  const intent = paymentIntentOf(data);
  if (intent.clientSecret === null || intent.publishableKey === null || intent.stripeAccount === null) {
    return malformed();
  }
  return {
    ...intent,
    clientSecret: intent.clientSecret,
    publishableKey: intent.publishableKey,
    stripeAccount: intent.stripeAccount,
  };
}

export const parseCheckoutSession = lenient(sessionOf);
export const parseCreatedCheckoutSession = lenient(createdSessionOf);
export const parsePaymentIntent = lenient(paymentIntentOf);
export const parseCreatedPaymentIntent = lenient(createdPaymentIntentOf);
export const parseSubscription = lenient(subscriptionOf);
export const parseSubscriptionPage = lenient(subscriptionPageOf);
export const parseRefund = lenient(refundOf);
export const parseDispute = lenient(disputeOf);
export const parseWebhookEndpoints = lenient(endpointsOf);
