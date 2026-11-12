/**
 * The identifiers HandyPay hands out (worker/billing/handypay/).
 *
 * The vendor documents the PREFIX of each kind (cs_, sub_, cus_, pi_, dp_, re_, evt_) and
 * nothing about what follows: not the alphabet, not the length. Its own samples disagree with the
 * formats this code base pins for Stripe (`^sub_[A-Za-z0-9]{8,}$` and friends): `evt_abc123` has
 * six characters after the prefix, and a session id carries a mode marker (`cs_live_…`,
 * `cs_test_…`) that puts an underscore in the middle. The processor underneath is Stripe, so the
 * real ids are probably base62 — but "probably" is not a contract, and a Stripe-shaped pattern that
 * refuses a perfectly good id turns a PAID event into an order that never completes.
 *
 * These are therefore deliberately broader than any Stripe format: the prefix, then 6 to 200 of the
 * URL-safe characters [A-Za-z0-9_-] (hyphens pass). What they still guarantee is what the rest of
 * the code relies on: an id is ONE printable token — no whitespace, slash, dot, quote, control or
 * non-ASCII character — so it can sit in a URL path, a log line and a database key without
 * escaping, and a value read out of a webhook can never smuggle a path segment into the request
 * made with it.
 *
 * Each pattern is a single anchored character class with a bounded repeat: no nested or
 * overlapping quantifiers, so a hostile megabyte of "a" is refused in one pass.
 */

const ID_BODY = '[A-Za-z0-9_-]{6,200}';

function idPredicate(prefix: string): (value: unknown) => value is string {
  const pattern = new RegExp(`^${prefix}${ID_BODY}$`);
  return (value: unknown): value is string => typeof value === 'string' && pattern.test(value);
}

/** A Checkout Session (`cs_…`): what a payment or subscription checkout returns and a webhook names. */
export const isCheckoutSessionId = idPredicate('cs_');
export const isSubscriptionId = idPredicate('sub_');
export const isCustomerId = idPredicate('cus_');
export const isPaymentIntentId = idPredicate('pi_');
/** A charge (`ch_…`): not in the OpenAPI as a path parameter, but refund and dispute events name one. */
export const isChargeId = idPredicate('ch_');
export const isDisputeId = idPredicate('dp_');
export const isRefundId = idPredicate('re_');
export const isEventId = idPredicate('evt_');

/** Stripe Connect account id returned for Elements (`acct_…`). */
export const isStripeAccountId = idPredicate('acct_');

/** Stripe publishable key for Elements (`pk_test_…` / `pk_live_…`). Never a secret key. */
const PUBLISHABLE_KEY = /^pk_(test|live)_[A-Za-z0-9]{16,200}$/;
export function isStripePublishableKey(value: unknown): value is string {
  return typeof value === 'string' && PUBLISHABLE_KEY.test(value);
}

/**
 * Short-lived PaymentIntent client secret for Stripe.js (`pi_…_secret_…`).
 * Validated before it ever reaches the browser; never logged.
 */
const CLIENT_SECRET = /^pi_[A-Za-z0-9_-]{6,200}_secret_[A-Za-z0-9_-]{6,200}$/;
export function isPaymentIntentClientSecret(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 500 && CLIENT_SECRET.test(value);
}
