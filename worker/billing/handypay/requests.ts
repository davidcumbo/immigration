/**
 * What may be sent to HandyPay (worker/billing/handypay/): the inputs the client accepts, checked
 * BEFORE anything leaves the Worker, and turned into the JSON bodies the API takes.
 *
 * Our names are camelCase and one vocabulary for every endpoint (`amount` is minor units whether
 * the wire calls it `amount` or `amount_cents`, hazard H7); the bodies are the wire's snake_case.
 * An input that breaks a rule is refused with a HandyPayError of kind "rejected" whose `status` is
 * null and whose `code` names the rule (`invalid_amount`, `invalid_url`, …) — no request is made, no
 * request budget is spent. The rules are the OpenAPI's, tightened where the OpenAPI is silent
 * (names, metadata lengths) to values we are certain the vendor will not refuse.
 *
 * Text is VALIDATED here, never repaired: textSecurity's normaliser would quietly strip a control
 * character and send a different string than the caller meant. What HandyPay shows on its checkout
 * page, and screens for prohibited content (five violations in 24 hours suspend the API keys, hazard
 * H5), must be a FIXED catalogue name chosen by us — this layer cannot tell a catalogue name from
 * something a member typed, so callers must never pass the second.
 */

import { safeHttpsHref } from '../../../src/lib/safeUrl';
import { HandyPayError } from './errors';
import { isCheckoutSessionId, isDisputeId, isPaymentIntentId, isSubscriptionId } from './ids';
import { isRecord, METADATA_LIMITS, UNSAFE_KEYS } from './untrusted';

/** Largest line-item or subscription amount, in minor units (the OpenAPI's maximum for a line item). */
export const MAX_AMOUNT = 99_999_999;
const MAX_QUANTITY = 1000;
const MAX_LINE_ITEMS = 20;
const MAX_NAME_LENGTH = 120;
const MAX_EMAIL_LENGTH = 254;
const MAX_INTERVAL_COUNT = 52;
/** A refund can cover a whole session: the largest amount times the largest quantity. */
const MAX_REFUND_AMOUNT = MAX_AMOUNT * MAX_QUANTITY;

/** The exact text HandyPay replaces with the session id in a success URL. */
const SESSION_ID_PLACEHOLDER = '{CHECKOUT_SESSION_ID}';
/**
 * Every way a caller might have spelled that placeholder: with its braces, percent-encoded, or encoded
 * again (`%257B` is what URLSearchParams makes of a `%7B` somebody had already written), in either case
 * (global: only ever used with matchAll).
 */
const PLACEHOLDER_SPELLINGS = /(?:%(?:25)*7B|\{)CHECKOUT_SESSION_ID(?:%(?:25)*7D|\})/gi;

const CURRENCY = /^[A-Za-z]{3}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Letters, marks, numbers, punctuation, symbols and ordinary spaces — no controls, no format characters, no separators. */
const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}\p{Zs}]+$/u;

export type RequestProblem =
  | 'invalid_line_items'
  | 'invalid_amount'
  | 'invalid_currency'
  | 'invalid_quantity'
  | 'invalid_name'
  | 'invalid_url'
  | 'invalid_metadata'
  | 'invalid_email'
  | 'invalid_interval'
  | 'invalid_interval_count'
  | 'invalid_id'
  | 'invalid_refund_target'
  | 'invalid_refund_reason'
  | 'invalid_option';

export interface LineItemInput {
  /** What the checkout page shows: a fixed catalogue name, 1 to 120 printable characters. */
  name: string;
  /** Minor units (cents), an integer from 1 to 99 999 999. */
  amount: number;
  /** Three letters, any case; sent lower-cased. */
  currency: string;
  quantity: number;
}

export interface CreatePaymentSessionInput {
  lineItems: readonly LineItemInput[];
  /** https. May contain the literal `{CHECKOUT_SESSION_ID}`, which HandyPay replaces — build the string, never run it through URLSearchParams. */
  successUrl: string;
  cancelUrl: string;
  /** The only correlation carrier HandyPay has (no client_reference_id): put the order id here. May be empty. */
  metadata: Readonly<Record<string, string>>;
  customerEmail?: string;
}

/** POST /v1/payment-intents — embedded Payment Element (no hosted page). */
export interface CreatePaymentIntentInput {
  amount: number;
  currency: string;
  /** Fixed catalogue line name, same rules as a session line item. */
  description?: string;
  metadata: Readonly<Record<string, string>>;
  customerEmail?: string;
}

export type SubscriptionInterval = 'day' | 'week' | 'month' | 'year';

export interface CreateSubscriptionSessionInput {
  name: string;
  /** What is charged every interval, in minor units. */
  amount: number;
  currency: string;
  interval: SubscriptionInterval;
  /** Intervals between charges, 1 to 52; default 1. */
  intervalCount?: number;
  /** Default 1. */
  quantity?: number;
  successUrl: string;
  cancelUrl: string;
  metadata: Readonly<Record<string, string>>;
  customerEmail?: string;
}

export type RefundReason = 'duplicate' | 'fraudulent' | 'requested_by_customer';

/** Exactly one of a checkout session or a PaymentIntent — the OpenAPI's `oneOf`; both is as invalid as neither. */
export type CreateRefundInput = (
  | { sessionId: string; paymentIntentId?: undefined }
  | { paymentIntentId: string; sessionId?: undefined }
) & {
  /** Minor units; omit for a full refund. */
  amount?: number;
  reason?: RefundReason;
};

export interface CancelSubscriptionOptions {
  /** true (the default): the customer keeps access until the period ends. false: ends now. */
  atPeriodEnd?: boolean;
}

function refuse(endpoint: string, problem: RequestProblem): never {
  throw new HandyPayError('rejected', endpoint, { code: problem });
}

function integerIn(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max;
}

function printable(value: unknown, maxLength: number): value is string {
  return typeof value === 'string' && value.length <= maxLength && PRINTABLE.test(value) && value.trim().length > 0;
}

function requireObject(endpoint: string, input: unknown): void {
  if (!isRecord(input)) refuse(endpoint, 'invalid_option');
}

function amountOf(endpoint: string, value: unknown): number {
  if (!integerIn(value, 1, MAX_AMOUNT)) refuse(endpoint, 'invalid_amount');
  return value;
}

function quantityOf(endpoint: string, value: unknown): number {
  if (!integerIn(value, 1, MAX_QUANTITY)) refuse(endpoint, 'invalid_quantity');
  return value;
}

function currencyOf(endpoint: string, value: unknown): string {
  if (typeof value !== 'string' || !CURRENCY.test(value)) refuse(endpoint, 'invalid_currency');
  return value.toLowerCase();
}

function nameOf(endpoint: string, value: unknown): string {
  if (!printable(value, MAX_NAME_LENGTH)) refuse(endpoint, 'invalid_name');
  return value;
}

function emailOf(endpoint: string, value: unknown): string {
  if (!printable(value, MAX_EMAIL_LENGTH) || !EMAIL.test(value)) refuse(endpoint, 'invalid_email');
  return value;
}

/**
 * A return URL exactly as the caller wrote it. `safeHttpsHref` is the shared validator (https, no
 * userinfo, no control characters, a length bound); it is used to CHECK the string, never to rewrite
 * it, because the parser would percent-encode a placeholder that sits in a path. The string sent is
 * the string given, so `{CHECKOUT_SESSION_ID}` reaches HandyPay as the literal it substitutes. A
 * placeholder spelled any other way — percent-encoded, half-encoded, another case — would be sent
 * and never replaced, and the customer would land on a page that cannot find their session: refused.
 */
function returnUrlOf(endpoint: string, value: unknown): string {
  if (typeof value !== 'string' || !value.startsWith('https://') || /\s/u.test(value) || safeHttpsHref(value) === undefined) {
    refuse(endpoint, 'invalid_url');
  }
  for (const spelling of value.matchAll(PLACEHOLDER_SPELLINGS)) {
    if (spelling[0] !== SESSION_ID_PLACEHOLDER) refuse(endpoint, 'invalid_url');
  }
  return value;
}

/** 0 to 50 entries, every key 1 to 40 and every value 1 to 500 printable characters; no key JavaScript itself uses. */
function metadataOf(endpoint: string, value: unknown): Record<string, string> {
  if (!isRecord(value)) refuse(endpoint, 'invalid_metadata');
  const keys = Object.keys(value);
  if (keys.length > METADATA_LIMITS.maxEntries) refuse(endpoint, 'invalid_metadata');
  const metadata: Record<string, string> = {};
  for (const key of keys) {
    const entry = value[key];
    if (UNSAFE_KEYS.has(key) || !printable(key, METADATA_LIMITS.maxKeyLength) || !printable(entry, METADATA_LIMITS.maxValueLength)) {
      refuse(endpoint, 'invalid_metadata');
    }
    metadata[key] = entry;
  }
  return metadata;
}

function lineItemOf(endpoint: string, item: unknown): Record<string, unknown> {
  if (!isRecord(item)) refuse(endpoint, 'invalid_line_items');
  return {
    amount: amountOf(endpoint, item.amount),
    currency: currencyOf(endpoint, item.currency),
    name: nameOf(endpoint, item.name),
    quantity: quantityOf(endpoint, item.quantity),
  };
}

const INTERVALS: ReadonlySet<string> = new Set<string>(['day', 'week', 'month', 'year']);
const REFUND_REASONS: ReadonlySet<string> = new Set<string>(['duplicate', 'fraudulent', 'requested_by_customer']);

/** POST /v1/payment-intents. Fees stay on the merchant (`pass_fees_to_customer: false`), same as sessions. */
export function paymentIntentBody(input: CreatePaymentIntentInput): Record<string, unknown> {
  const endpoint = 'createPaymentIntent';
  requireObject(endpoint, input);
  return {
    amount: amountOf(endpoint, input.amount),
    currency: currencyOf(endpoint, input.currency),
    pass_fees_to_customer: false,
    metadata: metadataOf(endpoint, input.metadata),
    ...(input.description === undefined ? {} : { description: nameOf(endpoint, input.description) }),
    ...(input.customerEmail === undefined ? {} : { customer_email: emailOf(endpoint, input.customerEmail) }),
  };
}

/** POST /v1/payment-sessions. */
export function paymentSessionBody(input: CreatePaymentSessionInput): Record<string, unknown> {
  const endpoint = 'createPaymentSession';
  requireObject(endpoint, input);
  const items: unknown = input.lineItems;
  if (!Array.isArray(items) || items.length < 1 || items.length > MAX_LINE_ITEMS) refuse(endpoint, 'invalid_line_items');
  return {
    // Array.from, not items.map: map skips the holes of a sparse array unchecked, and JSON.stringify would send each as null.
    line_items: Array.from(items, (item: unknown) => lineItemOf(endpoint, item)),
    success_url: returnUrlOf(endpoint, input.successUrl),
    cancel_url: returnUrlOf(endpoint, input.cancelUrl),
    // Always false. True adds HandyPay's fees to what the customer pays, so amount_total would no
    // longer equal the catalogue price and the amount could not be compared exactly (hazard H4).
    pass_fees_to_customer: false,
    metadata: metadataOf(endpoint, input.metadata),
    ...(input.customerEmail === undefined ? {} : { customer_email: emailOf(endpoint, input.customerEmail) }),
  };
}

/**
 * POST /v1/subscription-sessions, the inline form (no catalogue price). `pass_fees_to_customer`,
 * `trial_period_days` and `customer_id` are NOT sent: the documentation says they apply only to
 * catalogue prices, the OpenAPI says otherwise, and the default of the first is already false.
 */
export function subscriptionSessionBody(input: CreateSubscriptionSessionInput): Record<string, unknown> {
  const endpoint = 'createSubscriptionSession';
  requireObject(endpoint, input);
  if (typeof input.interval !== 'string' || !INTERVALS.has(input.interval)) refuse(endpoint, 'invalid_interval');
  const intervalCount = input.intervalCount ?? 1;
  if (!integerIn(intervalCount, 1, MAX_INTERVAL_COUNT)) refuse(endpoint, 'invalid_interval_count');
  return {
    amount_cents: amountOf(endpoint, input.amount),
    currency: currencyOf(endpoint, input.currency),
    interval: input.interval,
    interval_count: intervalCount,
    name: nameOf(endpoint, input.name),
    quantity: quantityOf(endpoint, input.quantity ?? 1),
    success_url: returnUrlOf(endpoint, input.successUrl),
    cancel_url: returnUrlOf(endpoint, input.cancelUrl),
    metadata: metadataOf(endpoint, input.metadata),
    ...(input.customerEmail === undefined ? {} : { customer_email: emailOf(endpoint, input.customerEmail) }),
  };
}

/** POST /v1/refunds. */
export function refundBody(input: CreateRefundInput): Record<string, unknown> {
  const endpoint = 'createRefund';
  requireObject(endpoint, input);
  const { sessionId, paymentIntentId, amount, reason } = input;
  if ((sessionId === undefined) === (paymentIntentId === undefined)) refuse(endpoint, 'invalid_refund_target');
  if (sessionId !== undefined && !isCheckoutSessionId(sessionId)) refuse(endpoint, 'invalid_id');
  if (paymentIntentId !== undefined && !isPaymentIntentId(paymentIntentId)) refuse(endpoint, 'invalid_id');
  if (amount !== undefined && !integerIn(amount, 1, MAX_REFUND_AMOUNT)) refuse(endpoint, 'invalid_amount');
  if (reason !== undefined && !(typeof reason === 'string' && REFUND_REASONS.has(reason))) refuse(endpoint, 'invalid_refund_reason');
  return {
    ...(sessionId === undefined ? { payment_intent: paymentIntentId } : { session_id: sessionId }),
    ...(amount === undefined ? {} : { amount }),
    ...(reason === undefined ? {} : { reason }),
  };
}

/** POST /v1/subscriptions/{id}/cancel. The OpenAPI marks the body required, so it is always sent, with the default spelled out. */
export function cancelBody(options: CancelSubscriptionOptions): { at_period_end: boolean } {
  requireObject('cancelSubscription', options);
  const atPeriodEnd = options.atPeriodEnd ?? true;
  if (typeof atPeriodEnd !== 'boolean') refuse('cancelSubscription', 'invalid_option');
  return { at_period_end: atPeriodEnd };
}

/** The statuses the list filter documents (`all` shows the non-active ones too; the default hides them). */
const SUBSCRIPTION_LIST_STATUSES: ReadonlySet<string> = new Set([
  'active',
  'trialing',
  'past_due',
  'unpaid',
  'canceled',
  'incomplete',
  'incomplete_expired',
  'paused',
  'all',
]);
const MAX_LIST_LIMIT = 100;

/**
 * The list answers with two continuation styles (hazard H8): `next_page` goes back as `page`, and a bare
 * cursor is the last id, sent as `starting_after`. A cursor handed to the caller says which one it is, so
 * that sending it back can never mean the other.
 */
export const CURSOR_PAGE_PREFIX = 'page:';
export const CURSOR_AFTER_PREFIX = 'after:';
/** What `next_page` may look like: a token, never anything that needs escaping. */
export const PAGE_TOKEN = /^[A-Za-z0-9._~+/=-]{1,500}$/;

export interface ListSubscriptionsInput {
  /** One of the documented statuses; omitted = the vendor's default, which is `active` only. */
  status?: string;
  /** 1 to 100; omitted = the vendor's default (10). */
  limit?: number;
  /** The `nextCursor` of the previous page. */
  cursor?: string;
}

/** The query string of GET /subscriptions: empty, or `?` and the pairs. */
export function listSubscriptionsQuery(input: ListSubscriptionsInput): string {
  requireObject('listSubscriptions', input);
  const { status, limit, cursor } = input;
  if (status !== undefined && !(typeof status === 'string' && SUBSCRIPTION_LIST_STATUSES.has(status))) refuse('listSubscriptions', 'invalid_option');
  if (limit !== undefined && !integerIn(limit, 1, MAX_LIST_LIMIT)) refuse('listSubscriptions', 'invalid_option');
  const query = new URLSearchParams();
  if (status !== undefined) query.set('status', status);
  if (limit !== undefined) query.set('limit', String(limit));
  if (cursor !== undefined) {
    if (typeof cursor === 'string' && cursor.startsWith(CURSOR_AFTER_PREFIX) && isSubscriptionId(cursor.slice(CURSOR_AFTER_PREFIX.length))) {
      query.set('starting_after', cursor.slice(CURSOR_AFTER_PREFIX.length));
    } else if (typeof cursor === 'string' && cursor.startsWith(CURSOR_PAGE_PREFIX) && PAGE_TOKEN.test(cursor.slice(CURSOR_PAGE_PREFIX.length))) {
      query.set('page', cursor.slice(CURSOR_PAGE_PREFIX.length));
    } else {
      refuse('listSubscriptions', 'invalid_option');
    }
  }
  const text = query.toString();
  return text === '' ? '' : `?${text}`;
}

/** An id that is about to become a path segment: it must be the right kind, which also makes it URL-safe. */
export function requireSessionId(endpoint: string, id: unknown): string {
  if (!isCheckoutSessionId(id)) refuse(endpoint, 'invalid_id');
  return id;
}

export function requirePaymentIntentId(endpoint: string, id: unknown): string {
  if (!isPaymentIntentId(id)) refuse(endpoint, 'invalid_id');
  return id;
}

export function requireSubscriptionId(endpoint: string, id: unknown): string {
  if (!isSubscriptionId(id)) refuse(endpoint, 'invalid_id');
  return id;
}

export function requireDisputeId(endpoint: string, id: unknown): string {
  if (!isDisputeId(id)) refuse(endpoint, 'invalid_id');
  return id;
}