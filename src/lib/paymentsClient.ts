import { freshAccessToken } from './freshAccessToken';
import {
  CHECKOUT_STATUSES,
  PAYMENT_ERROR_CODES,
  isPaymentPurpose,
  toCheckoutState,
  type CancelResponse,
  type CardItemQuote,
  type CardSubscriptionState,
  type CheckoutState,
  type CheckoutView,
  type ConfirmResponse,
  type MethodsResponse,
  type PaymentErrorCode,
  type StartCheckoutResponse,
} from './paymentContract';
import { fetchWithin } from './timeoutSignal';

/**
 * The member's side of the card payment routes of the Worker (worker/billing/payments/). The browser
 * only ever names an item (a pack or a plan) or one of OUR checkout ids; the price, the currency, the
 * return links and everything that decides whether card is open are the server's. Activation never
 * happens here: it follows the signed webhook, or a confirm that asks HandyPay on the member's behalf.
 *
 * Every failure is a `PaymentRequestError` carrying a `PaymentErrorCode`. Callers map the CODE to their
 * own words; the sentence in the body (kept in Portuguese for old tabs) is never read, so no server
 * text can reach a member and no wording change on the server can change what the page does.
 */

export class PaymentRequestError extends Error {
  readonly code: PaymentErrorCode;
  /** Seconds the server asked the member to wait; only with `rate_limited`. */
  readonly retryAfter: number | null;

  constructor(code: PaymentErrorCode, retryAfter: number | null = null) {
    super(code);
    this.name = 'PaymentRequestError';
    this.code = code;
    this.retryAfter = retryAfter;
  }
}

/** The methods check runs beside the page's own loading and never delays it. */
export const METHODS_TIMEOUT_MS = 10_000;
/** Creating a hosted checkout waits for HandyPay (15 s on the Worker) plus our own database. */
export const START_TIMEOUT_MS = 30_000;
export const CONFIRM_TIMEOUT_MS = 20_000;
export const CANCEL_TIMEOUT_MS = 30_000;

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

const ERROR_CODES: ReadonlySet<string> = new Set<string>(PAYMENT_ERROR_CODES);
const CHECKOUT_STATES: readonly CheckoutState[] = CHECKOUT_STATUSES.map(toCheckoutState);

function isErrorCode(value: unknown): value is PaymentErrorCode {
  return typeof value === 'string' && ERROR_CODES.has(value);
}

/** What an answer without a usable `code` means, by its status alone (an old Worker, a gateway page). */
function codeFromStatus(status: number): PaymentErrorCode {
  if (status === 401) return 'unauthorized';
  if (status === 403) return 'forbidden';
  if (status === 404) return 'not_found';
  if (status === 413) return 'too_large';
  if (status === 429) return 'rate_limited';
  if (status >= 400 && status < 500) return 'invalid_request';
  return 'provider_unavailable';
}

function waitSeconds(value: unknown): number | null {
  const seconds = typeof value === 'string' ? Number(value) : value;
  return typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? Math.ceil(seconds) : null;
}

function failureOf(response: Response, body: unknown): PaymentRequestError {
  const code = isRecord(body) && isErrorCode(body.code) ? body.code : codeFromStatus(response.status);
  if (code !== 'rate_limited') return new PaymentRequestError(code);
  const fromBody = isRecord(body) ? waitSeconds(body.retry_after) : null;
  return new PaymentRequestError(code, fromBody ?? waitSeconds(response.headers.get('Retry-After')));
}

export interface PaymentCall<T> {
  method: 'GET' | 'POST';
  path: string;
  body?: unknown;
  /** The account the answer will be filed under: a session that belongs to anyone else is `unauthorized`. */
  userId?: string;
  timeoutMs: number;
  /** The typed value inside a 200 answer, or null when the body is not what the contract says. */
  parse: (body: unknown) => T | null;
}

/**
 * One authenticated call to a payment route. The member client and the staff client both go through
 * it, so the token handling, the clock, the error mapping and the "a 200 that is not the contract is a
 * failure" rule exist once. Anything that is not a well-formed success throws a `PaymentRequestError`.
 */
export async function callPayments<T>(call: PaymentCall<T>): Promise<T> {
  let token: string | null;
  try {
    token = await freshAccessToken(call.userId);
  } catch {
    token = null;
  }
  if (!token) throw new PaymentRequestError('unauthorized');
  const response = await fetchWithin(call.path, {
    method: call.method,
    headers: { Authorization: `Bearer ${token}`, ...(call.body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: call.body === undefined ? undefined : JSON.stringify(call.body),
    cache: 'no-store',
  }, call.timeoutMs, () => new PaymentRequestError('provider_unavailable'));
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) throw failureOf(response, body);
  const parsed = call.parse(body);
  if (parsed === null) throw new PaymentRequestError('provider_unavailable');
  return parsed;
}

// --- Reading the answers: a field the page relies on is checked, not assumed ---------------

/** The text, or null where the contract allows null; undefined for anything else (this project's app config does not narrow `unknown` on `=== null`). */
function textOrNull(value: unknown): string | null | undefined {
  if (typeof value === 'string') return value;
  return value === null ? null : undefined;
}

function flagOrNull(value: unknown): boolean | null | undefined {
  if (typeof value === 'boolean') return value;
  return value === null ? null : undefined;
}

export function parseCheckoutView(value: unknown): CheckoutView | null {
  if (!isRecord(value)) return null;
  const { id, purpose, amount_minor: amount, currency, superseded_request: superseded } = value;
  const state = CHECKOUT_STATES.find((known) => known === value.state);
  const completedAt = textOrNull(value.completed_at);
  const failureCode = textOrNull(value.failure_code);
  if (typeof id !== 'string' || id === '' || !isPaymentPurpose(purpose) || state === undefined) return null;
  if (typeof amount !== 'number' || !Number.isFinite(amount) || typeof currency !== 'string') return null;
  if (completedAt === undefined || failureCode === undefined || typeof superseded !== 'boolean') return null;
  return { id, purpose, state, amount_minor: amount, currency, completed_at: completedAt, failure_code: failureCode, superseded_request: superseded };
}

function parseStart(body: unknown): StartCheckoutResponse | null {
  if (!isRecord(body)) return null;
  const { checkout_id: checkoutId, reused } = body;
  if (typeof checkoutId !== 'string' || checkoutId === '' || typeof reused !== 'boolean') return null;
  if (body.mode === 'embedded') {
    const {
      client_secret: clientSecret,
      publishable_key: publishableKey,
      stripe_account: stripeAccount,
      amount_minor: amountMinor,
      currency,
    } = body;
    if (
      typeof clientSecret !== 'string' || clientSecret === ''
      || typeof publishableKey !== 'string' || publishableKey === ''
      || typeof stripeAccount !== 'string' || stripeAccount === ''
      || typeof amountMinor !== 'number' || !Number.isSafeInteger(amountMinor) || amountMinor < 1
      || typeof currency !== 'string' || currency === ''
    ) {
      return null;
    }
    return {
      mode: 'embedded',
      checkout_id: checkoutId,
      reused,
      client_secret: clientSecret,
      publishable_key: publishableKey,
      stripe_account: stripeAccount,
      amount_minor: amountMinor,
      currency,
    };
  }
  const { url } = body;
  if (typeof url !== 'string' || url === '') return null;
  // Hosted is the default when `mode` is omitted (older Workers) or explicitly `hosted`.
  if (body.mode !== undefined && body.mode !== 'hosted') return null;
  return { mode: 'hosted', url, checkout_id: checkoutId, reused };
}

function parseConfirm(body: unknown): ConfirmResponse | null {
  if (!isRecord(body)) return null;
  const checkout = parseCheckoutView(body.checkout);
  return checkout !== null && typeof body.settled === 'boolean' ? { checkout, settled: body.settled } : null;
}

function parseCancel(body: unknown): CancelResponse | null {
  if (!isRecord(body) || body.ok !== true || typeof body.cancel_at_period_end !== 'boolean') return null;
  const periodEnd = textOrNull(body.current_period_end);
  return periodEnd === undefined ? null : { ok: true, cancel_at_period_end: body.cancel_at_period_end, current_period_end: periodEnd };
}

function parseQuote(value: unknown): CardItemQuote | null {
  if (!isRecord(value)) return null;
  const { amount_minor: amount, currency } = value;
  return typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0 && typeof currency === 'string' && currency !== ''
    ? { amount_minor: amount, currency }
    : null;
}

function parseSubscription(value: unknown): CardSubscriptionState | null {
  if (!isRecord(value) || typeof value.card_active !== 'boolean') return null;
  const planId = textOrNull(value.plan_id);
  const periodEnd = textOrNull(value.current_period_end);
  const cancelling = flagOrNull(value.cancel_at_period_end);
  if (planId === undefined || periodEnd === undefined || cancelling === undefined) return null;
  return { card_active: value.card_active, plan_id: planId, current_period_end: periodEnd, cancel_at_period_end: cancelling };
}

/**
 * Closed means closed: whatever the server listed under a closed card is dropped, and one item that is
 * not a well-formed quote makes the whole answer unusable rather than silently shorter.
 */
function parseMethods(body: unknown, purpose: MethodsResponse['purpose']): MethodsResponse | null {
  if (!isRecord(body) || body.purpose !== purpose || !isRecord(body.card) || typeof body.card.open !== 'boolean' || !isRecord(body.card.items)) return null;
  const quotes: Array<[string, CardItemQuote]> = [];
  if (body.card.open) {
    for (const [itemId, raw] of Object.entries(body.card.items)) {
      const quote = parseQuote(raw);
      if (quote === null) return null;
      quotes.push([itemId, quote]);
    }
  }
  // fromEntries defines plain own properties, so an item id such as __proto__ stays data.
  const result: MethodsResponse = { purpose, card: { open: body.card.open, items: Object.fromEntries(quotes) } };
  if (body.subscription !== undefined) {
    const subscription = parseSubscription(body.subscription);
    if (subscription === null) return null;
    result.subscription = subscription;
  }
  if (isRecord(body.reasons)) {
    result.reasons = Object.fromEntries(Object.entries(body.reasons).filter((entry): entry is [string, string] => typeof entry[1] === 'string'));
  }
  return result;
}

// --- The calls ------------------------------------------------------------------------------

/**
 * Which items the member can pay for by card right now. `null` is "card is closed" and covers every way
 * of not knowing: no session, a timeout, a non-200, an answer that is not the contract. The caller then
 * shows today's manual-only screen, with no banner and no dead button.
 */
export async function getCardMethods(purpose: 'credit_pack' | 'ai_plan' | 'service_booking', userId: string | undefined): Promise<MethodsResponse | null> {
  try {
    return await callPayments({
      method: 'GET',
      path: `/api/billing/methods?purpose=${purpose}`,
      userId,
      timeoutMs: METHODS_TIMEOUT_MS,
      parse: (body) => parseMethods(body, purpose),
    });
  } catch {
    return null;
  }
}

/** Starts card checkout: packs, plans, or a held service booking. */
export function startCardCheckout(
  purpose: 'credit_pack' | 'ai_plan' | 'service_booking',
  itemId: string,
  userId: string | undefined,
): Promise<StartCheckoutResponse> {
  const path = purpose === 'credit_pack'
    ? '/api/credits/checkout'
    : purpose === 'ai_plan'
      ? '/api/billing/subscribe'
      : '/api/bookings/checkout';
  const body = purpose === 'credit_pack'
    ? { package_id: itemId }
    : purpose === 'ai_plan'
      ? { plan_id: itemId }
      : { booking_id: itemId };
  return callPayments({
    method: 'POST',
    path,
    body,
    userId,
    timeoutMs: START_TIMEOUT_MS,
    parse: parseStart,
  });
}

/** Asks the server where one of the member's own checkouts stands; it may settle it first. */
export function confirmCardCheckout(checkoutId: string, userId: string | undefined): Promise<ConfirmResponse> {
  return callPayments({
    method: 'POST',
    path: '/api/billing/confirm',
    body: { checkout_id: checkoutId },
    userId,
    timeoutMs: CONFIRM_TIMEOUT_MS,
    parse: parseConfirm,
  });
}

/** Ends the member's own card subscription at the end of the paid period. */
export function cancelCardSubscription(userId: string | undefined): Promise<CancelResponse> {
  return callPayments({
    method: 'POST',
    path: '/api/billing/cancel',
    body: {},
    userId,
    timeoutMs: CANCEL_TIMEOUT_MS,
    parse: parseCancel,
  });
}
