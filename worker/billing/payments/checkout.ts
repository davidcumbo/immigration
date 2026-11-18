/**
 * Creating a card checkout (worker/billing/payments/): steps 2 and 6 to 9 of the sequence in the design,
 * the same for a credit pack, an AI plan, an Ads deposit and a HIMMIH Business plan or credits pack.
 *
 * The CALLER (api.ts, or the Ads router) has already authenticated the member, applied the per-user and
 * per-IP limits, parsed and validated the body and chosen the return target from the page's origin. What
 * is decided here, in this order:
 *
 *   1. the HandyPay secrets exist (else `card_unavailable`, with no database or HandyPay call);
 *   2. `payment_begin_checkout`, AS THE MEMBER: the database gate (switch, purpose, item, currency,
 *      provider health, caps) and the row. Its answer is the ONLY source of the price, the currency and
 *      the line item: a client-sent amount does not exist here;
 *   3. an open attempt is returned again, or - when it is older than the reuse window - READ at HandyPay
 *      before anything else (never abandon a payable session): still open -> its URL, paid -> the normal
 *      completion and "in progress", expired -> only then a new attempt;
 *   4. the session is created with the lane `create` budget, a fixed line-item name (names.ts), the
 *      checkout id in the return URLs and `{order_id, purpose}` as its only metadata;
 *   5. the session id and URL are attached to the row with the service key, and ONLY THEN is the URL
 *      returned, after `trustedCheckoutHref`: an orphan session can never reach a customer.
 *
 * Every failure after the row exists marks it `failed` right away (best effort), so a member who clicks
 * again is not locked out by their own half-made attempt. HandyPay sees no e-mail address: the hosted page
 * collects it.
 */

import {
  isBusinessItemCode,
  isPaymentPurpose,
  type BusinessPaymentPurpose,
  type PaymentErrorCode,
  type PaymentPurpose,
  type StartCheckoutResponse,
} from '../../../src/lib/paymentContract';
import { trustedCheckoutHref } from '../../../src/lib/trustedCheckout';
import { resolveHandyPayConfig, type HandyPayConfig } from '../handypay/config';
import { HandyPayError } from '../handypay/errors';
import {
  isCheckoutSessionId,
  isPaymentIntentClientSecret,
  isPaymentIntentId,
  isStripeAccountId,
  isStripePublishableKey,
} from '../handypay/ids';
import type { SubscriptionInterval } from '../handypay/requests';
import type { CreatedCheckoutSession, CreatedPaymentIntent } from '../handypay/responses';
import { isCurrencyCode, isRecord, own } from '../handypay/untrusted';
import { HP_BUDGET_WINDOW_SECONDS, takeMemberShare } from './budget';
import type { PaymentsDeps, PaymentsEnv } from './env';
import { returnUrls, type ReturnTarget } from './gate';
import { lineItemName, type NameKey } from './names';
import {
  applyPaymentIntentFromProvider,
  applySessionFromProvider,
  handyPayClientFor,
  isUuid,
  noteProviderFailure,
} from './process';
import { memberRpc, PaymentRpcError, paymentsServiceRpc } from './service';

/**
 * Hosted Checkout for every purpose (owner, 2026-11-12): the member leaves for the payment page.
 * Payment Element code stays in the tree, but nothing opens it until this returns true again.
 */
function usesEmbeddedElement(_purpose: PaymentPurpose): boolean {
  return false;
}

export interface CheckoutPrincipal {
  readonly userId: string;
  readonly accessToken: string;
}

export type CheckoutRequest =
  | { readonly purpose: 'credit_pack' | 'ai_plan'; readonly itemId: string }
  | { readonly purpose: 'service_booking'; readonly itemId: string }
  | { readonly purpose: 'ad_deposit'; readonly accountId: string; readonly amountMinor: number }
  | { readonly purpose: BusinessPaymentPurpose; readonly organizationId: string; readonly code: string };

export type CheckoutOutcome =
  | { readonly ok: true; readonly value: StartCheckoutResponse }
  | { readonly ok: false; readonly code: PaymentErrorCode; readonly status: number; readonly retryAfter?: number };

type Refusal = Extract<CheckoutOutcome, { readonly ok: false }>;

/** Creating a session is the one slow call (the hosted page is prepared): the foundation's own default, named here. */
export const CREATE_TIMEOUT_MS = 15_000;
/** What a member who hit the database's per-purpose cap is told to wait: the cap is per hour. */
const TOO_MANY_ATTEMPTS_RETRY_SECONDS = 3600;

const refusal = (code: PaymentErrorCode, status: number, retryAfter?: number): Refusal =>
  retryAfter === undefined ? { ok: false, code, status } : { ok: false, code, status, retryAfter };

/** What `payment_begin_checkout` raised, as the answer of the route (the table of Appendix 12.6). */
function refusalOfRpc(error: PaymentRpcError): Refusal {
  switch (error.kind) {
    case 'unauthorized':
      return refusal('unauthorized', 401);
    case 'not_found':
      return refusal('not_found', 404);
    case 'unavailable':
      return refusal('provider_unavailable', 503);
    case 'refused':
      switch (error.token) {
        case 'already_subscribed':
          return refusal('already_subscribed', 409);
        case 'checkout_in_progress':
          return refusal('checkout_in_progress', 409);
        case 'too_many_attempts':
          return refusal('rate_limited', 429, TOO_MANY_ATTEMPTS_RETRY_SECONDS);
        case 'invalid_argument':
          return refusal('invalid_request', 400);
        default:
          // card_unavailable, and every token this Worker does not know: the gate said no, so there is no card.
          return refusal('card_unavailable', 409);
      }
  }
}

// ---------------------------------------------------------------------------------------------
// What payment_begin_checkout answers
// ---------------------------------------------------------------------------------------------

interface Begun {
  readonly kind: 'begun';
  readonly checkoutId: string;
  readonly purpose: PaymentPurpose;
  readonly amountMinor: number;
  readonly currency: string;
  readonly nameKey: NameKey;
  readonly snapshot: Readonly<Record<string, unknown>>;
  readonly reused: boolean;
  readonly checkoutUrl: string | null;
}

interface NeedsVerify {
  readonly kind: 'needs_verify';
  readonly checkoutId: string;
  readonly providerSessionId: string | null;
  readonly providerPaymentIntent: string | null;
  readonly checkoutUrl: string | null;
}

const NAME_KEYS = ['ai_credits', 'ai_plus', 'ai_premium', 'ads_balance', 'business_plan', 'business_credits', 'service_booking'] as const;

function parseBegin(answer: unknown): Begun | NeedsVerify | null {
  if (!isRecord(answer)) return null;
  const checkoutId = answer.checkout_id;
  const checkoutUrl = answer.checkout_url === null || answer.checkout_url === undefined ? null : answer.checkout_url;
  if (!isUuid(checkoutId) || (checkoutUrl !== null && typeof checkoutUrl !== 'string')) return null;
  if (answer.needs_verify === true) {
    const sessionId = answer.provider_session_id;
    const intentId = answer.provider_payment_intent;
    const providerSessionId = isCheckoutSessionId(sessionId) ? sessionId : null;
    const providerPaymentIntent = isPaymentIntentId(intentId) ? intentId : null;
    if (providerSessionId === null && providerPaymentIntent === null) return null;
    return { kind: 'needs_verify', checkoutId, providerSessionId, providerPaymentIntent, checkoutUrl };
  }
  const nameKey = NAME_KEYS.find((key) => key === answer.name_key);
  const amount = answer.amount_minor;
  const currency = answer.currency;
  const snapshot = answer.snapshot;
  const purpose = answer.purpose;
  if (
    nameKey === undefined ||
    !isPaymentPurpose(purpose) ||
    typeof amount !== 'number' ||
    !Number.isSafeInteger(amount) ||
    amount < 1 ||
    !isCurrencyCode(currency) ||
    !isRecord(snapshot) ||
    typeof answer.reused !== 'boolean'
  ) {
    return null;
  }
  return { kind: 'begun', checkoutId, purpose, amountMinor: amount, currency, nameKey, snapshot, reused: answer.reused, checkoutUrl };
}

/** The begin function and its arguments: Ads names an account and an amount, Business an organization and a code, the others an item. */
function beginCall(request: CheckoutRequest, livemode: boolean): { fn: string; args: Record<string, unknown> } {
  switch (request.purpose) {
    case 'ad_deposit':
      return { fn: 'payment_begin_checkout', args: { p_purpose: request.purpose, p_ad_account_id: request.accountId, p_amount_minor: request.amountMinor, p_livemode: livemode } };
    case 'business_plan':
    case 'business_credits':
      return { fn: 'payment_begin_business_checkout', args: { p_purpose: request.purpose, p_org_id: request.organizationId, p_code: request.code, p_livemode: livemode } };
    case 'credit_pack':
    case 'ai_plan':
      return { fn: 'payment_begin_checkout', args: { p_purpose: request.purpose, p_item_id: request.itemId, p_livemode: livemode } };
    case 'service_booking':
      return { fn: 'payment_begin_service_booking_checkout', args: { p_booking_id: request.itemId, p_livemode: livemode } };
  }
}

/** The database's begin (`payment_begin_checkout` or `payment_begin_business_checkout`), as the member. */
async function begin(env: PaymentsEnv, principal: CheckoutPrincipal, request: CheckoutRequest, livemode: boolean): Promise<Begun | NeedsVerify | Refusal> {
  const { fn, args } = beginCall(request, livemode);
  let answer: unknown;
  try {
    answer = await memberRpc(env, principal.accessToken, fn, args);
  } catch (error) {
    if (error instanceof PaymentRpcError) return refusalOfRpc(error);
    throw error;
  }
  // An answer this Worker cannot read is not a checkout: nothing is created from it.
  return parseBegin(answer) ?? refusal('provider_unavailable', 503);
}

// ---------------------------------------------------------------------------------------------
// The session at HandyPay
// ---------------------------------------------------------------------------------------------

/** Why the attempt ended before a customer could be sent anywhere: the code stored on the row, and the answer of the route. */
interface Failed {
  readonly failureCode: string;
  readonly refusal: Refusal;
}

const INTERVALS: readonly SubscriptionInterval[] = ['day', 'week', 'month', 'year'];

function planTermsOf(snapshot: Readonly<Record<string, unknown>>): { interval: SubscriptionInterval; intervalCount: number } | null {
  const interval = INTERVALS.find((candidate) => candidate === own(snapshot, 'interval'));
  const count = own(snapshot, 'interval_count');
  return interval !== undefined && typeof count === 'number' && Number.isInteger(count) ? { interval, intervalCount: count } : null;
}

function failedByProvider(error: HandyPayError): Failed {
  switch (error.kind) {
    case 'budget_exhausted':
      return { failureCode: 'budget', refusal: refusal('provider_unavailable', 503) };
    case 'rate_limited':
    case 'unavailable':
    case 'timeout':
      return { failureCode: error.kind, refusal: refusal('provider_unavailable', 503) };
    case 'unauthorized':
      return { failureCode: 'key_refused', refusal: refusal('provider_unavailable', 502) };
    default:
      return { failureCode: error.kind, refusal: refusal('provider_unavailable', 502) };
  }
}

async function createSession(
  env: PaymentsEnv,
  deps: PaymentsDeps,
  config: HandyPayConfig,
  target: ReturnTarget,
  begun: Begun,
): Promise<CreatedCheckoutSession | Failed> {
  const name = lineItemName(begun.nameKey, begun.snapshot);
  if (name === null) return { failureCode: 'name_refused', refusal: refusal('card_unavailable', 409) };
  const { successUrl, cancelUrl } = returnUrls(target, begun.checkoutId);
  const metadata = { order_id: begun.checkoutId, purpose: begun.purpose };
  const client = handyPayClientFor(config, deps, 'create', CREATE_TIMEOUT_MS);
  try {
    if (begun.purpose !== 'ai_plan') {
      return await client.createPaymentSession({ lineItems: [{ name, amount: begun.amountMinor, currency: begun.currency, quantity: 1 }], successUrl, cancelUrl, metadata });
    }
    const terms = planTermsOf(begun.snapshot);
    if (terms === null) return { failureCode: 'snapshot_invalid', refusal: refusal('card_unavailable', 409) };
    return await client.createSubscriptionSession({ name, amount: begun.amountMinor, currency: begun.currency, ...terms, successUrl, cancelUrl, metadata });
  } catch (error) {
    if (!(error instanceof HandyPayError)) throw error;
    await noteProviderFailure(env, deps, error);
    console.error(
      JSON.stringify({
        msg: 'payment_checkout_failed',
        purpose: begun.purpose,
        code: error.code ?? error.kind,
        status: error.status,
        request_id: error.requestId,
        // The one fact the owner needs to extend the checkout allowlist from a real observation: a host name, never a URL.
        ...(error.host === null ? {} : { host: error.host }),
      }),
    );
    return failedByProvider(error);
  }
}

/** Marks the row failed so the member can start again at once. Best effort: the sweeper fails an unattached row after two minutes anyway. */
async function failCheckout(env: PaymentsEnv, checkoutId: string, code: string): Promise<void> {
  try {
    await paymentsServiceRpc(env, 'payment_fail_checkout', { p_checkout_id: checkoutId, p_code: code });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    console.error(JSON.stringify({ msg: 'payment_checkout_unfailed', code }));
  }
}

function reusedOutcome(checkoutId: string, url: string | null): CheckoutOutcome {
  const href = trustedCheckoutHref(url);
  // A stored URL the allowlist no longer accepts is not followed, and not guessed at either.
  return href === undefined
    ? refusal('provider_unavailable', 502)
    : { ok: true, value: { mode: 'hosted', url: href, checkout_id: checkoutId, reused: true } };
}

function embeddedOutcome(begun: Begun, created: CreatedPaymentIntent, reused: boolean): CheckoutOutcome {
  if (
    !isPaymentIntentClientSecret(created.clientSecret)
    || !isStripePublishableKey(created.publishableKey)
    || !isStripeAccountId(created.stripeAccount)
  ) {
    return refusal('provider_unavailable', 502);
  }
  return {
    ok: true,
    value: {
      mode: 'embedded',
      checkout_id: begun.checkoutId,
      reused,
      client_secret: created.clientSecret,
      publishable_key: created.publishableKey,
      stripe_account: created.stripeAccount,
      amount_minor: begun.amountMinor,
      currency: begun.currency,
    },
  };
}

async function createIntent(
  env: PaymentsEnv,
  deps: PaymentsDeps,
  config: HandyPayConfig,
  begun: Begun,
): Promise<CreatedPaymentIntent | Failed> {
  const name = lineItemName(begun.nameKey, begun.snapshot);
  if (name === null) return { failureCode: 'name_refused', refusal: refusal('card_unavailable', 409) };
  const client = handyPayClientFor(config, deps, 'create', CREATE_TIMEOUT_MS);
  try {
    return await client.createPaymentIntent({
      amount: begun.amountMinor,
      currency: begun.currency,
      description: name,
      metadata: { order_id: begun.checkoutId, purpose: begun.purpose },
    });
  } catch (error) {
    if (!(error instanceof HandyPayError)) throw error;
    await noteProviderFailure(env, deps, error);
    console.error(
      JSON.stringify({
        msg: 'payment_checkout_failed',
        purpose: begun.purpose,
        code: error.code ?? error.kind,
        status: error.status,
        request_id: error.requestId,
      }),
    );
    return failedByProvider(error);
  }
}

async function openNewSession(env: PaymentsEnv, deps: PaymentsDeps, config: HandyPayConfig, target: ReturnTarget, begun: Begun): Promise<CheckoutOutcome> {
  const created = await createSession(env, deps, config, target, begun);
  if ('failureCode' in created) {
    await failCheckout(env, begun.checkoutId, created.failureCode);
    return created.refusal;
  }
  const href = trustedCheckoutHref(created.url);
  if (href === undefined) {
    await failCheckout(env, begun.checkoutId, 'untrusted_url');
    return refusal('provider_unavailable', 502);
  }
  let attached: unknown;
  try {
    attached = await paymentsServiceRpc(env, 'payment_attach_session', { p_checkout_id: begun.checkoutId, p_session_id: created.id, p_checkout_url: href });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    attached = null;
  }
  if (!isRecord(attached) || attached.ok !== true || attached.status !== 'open') {
    // The session exists at HandyPay but our row cannot point at it: the customer is never told where it is.
    await failCheckout(env, begun.checkoutId, 'attach_failed');
    return refusal('provider_unavailable', 503);
  }
  console.log(JSON.stringify({ msg: 'payment_checkout_created', purpose: begun.purpose, mode: 'hosted', reused: false }));
  return { ok: true, value: { mode: 'hosted', url: href, checkout_id: begun.checkoutId, reused: false } };
}

async function openNewIntent(env: PaymentsEnv, deps: PaymentsDeps, config: HandyPayConfig, begun: Begun): Promise<CheckoutOutcome> {
  const created = await createIntent(env, deps, config, begun);
  if ('failureCode' in created) {
    await failCheckout(env, begun.checkoutId, created.failureCode);
    return created.refusal;
  }
  let attached: unknown;
  try {
    attached = await paymentsServiceRpc(env, 'payment_attach_payment_intent', {
      p_checkout_id: begun.checkoutId,
      p_payment_intent: created.id,
    });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    attached = null;
  }
  if (!isRecord(attached) || attached.ok !== true || attached.status !== 'open') {
    await failCheckout(env, begun.checkoutId, 'attach_failed');
    return refusal('provider_unavailable', 503);
  }
  console.log(JSON.stringify({ msg: 'payment_checkout_created', purpose: begun.purpose, mode: 'embedded', reused: false }));
  const outcome = embeddedOutcome(begun, created, false);
  if (!outcome.ok) {
    await failCheckout(env, begun.checkoutId, 'untrusted_elements');
  }
  return outcome;
}

/**
 * The attempt the database says may be older than the reuse window: HandyPay is asked once (lane `confirm`)
 * before anything else. Only an `expired` attempt allows a new one, and only once.
 * Embedded intents never reuse a client secret (GET never returns it) — unpaid → again.
 */
async function resolveStale(env: PaymentsEnv, deps: PaymentsDeps, principal: CheckoutPrincipal, stale: NeedsVerify): Promise<'reuse' | 'again' | Refusal> {
  // The same per-member share of the confirm lane as the member's return (L1-2).
  if (!(await takeMemberShare(deps.allowRateLimit, principal.userId, 'confirm'))) return refusal('provider_unavailable', 503);
  if (stale.providerSessionId !== null) {
    switch (await applySessionFromProvider(env, deps, stale.checkoutId, stale.providerSessionId, 'confirm')) {
      case 'not_paid':
        return 'reuse';
      case 'expired':
        return 'again';
      case 'completed':
      case 'review':
        return refusal('checkout_in_progress', 409);
      case 'deferred':
        return refusal('provider_unavailable', 503);
    }
  }
  if (stale.providerPaymentIntent === null) return refusal('provider_unavailable', 503);
  switch (await applyPaymentIntentFromProvider(env, deps, stale.checkoutId, stale.providerPaymentIntent, 'confirm')) {
    case 'not_paid':
    case 'expired':
      // Client secrets are not re-issued by GET: expire the row's attempt path by starting fresh.
      await failCheckout(env, stale.checkoutId, 'intent_recreate');
      return 'again';
    case 'completed':
    case 'review':
      return refusal('checkout_in_progress', 409);
    case 'deferred':
      return refusal('provider_unavailable', 503);
  }
}

/** A request that is what its type says, checked at run time too: the routes validated it, this refuses it again before any call. */
function wellFormed(request: CheckoutRequest): boolean {
  switch (request.purpose) {
    case 'ad_deposit':
      return isUuid(request.accountId) && Number.isSafeInteger(request.amountMinor) && request.amountMinor >= 1;
    case 'business_plan':
    case 'business_credits':
      return isUuid(request.organizationId) && isBusinessItemCode(request.code);
    case 'credit_pack':
    case 'ai_plan':
    case 'service_booking':
      return isUuid(request.itemId);
    default:
      return false;
  }
}

export async function createCardCheckout(
  env: PaymentsEnv,
  deps: PaymentsDeps,
  principal: CheckoutPrincipal,
  request: CheckoutRequest,
  target: ReturnTarget,
): Promise<CheckoutOutcome> {
  // The caller validated the body; a request that is not what the types say is refused here too, before any call.
  if (!wellFormed(request)) return refusal('invalid_request', 400);
  const config = resolveHandyPayConfig(env);
  if (config === null) return refusal('card_unavailable', 503);
  // A test key is for platform admins: the database refuses anyone else when it sees livemode false (D23).
  const livemode = config.mode === 'live';

  // This member's share of the create lane, before the database counts the attempt (a refused attempt must not use up the
  // member's ten per hour) and before the shared lane is touched (L1-2).
  if (!(await takeMemberShare(deps.allowRateLimit, principal.userId, 'create'))) return refusal('rate_limited', 429, HP_BUDGET_WINDOW_SECONDS);

  let answer = await begin(env, principal, request, livemode);
  if ('ok' in answer) return answer;
  if (answer.kind === 'needs_verify') {
    const verdict = await resolveStale(env, deps, principal, answer);
    if (typeof verdict !== 'string') return verdict;
    if (verdict === 'reuse' && !usesEmbeddedElement(request.purpose)) return reusedOutcome(answer.checkoutId, answer.checkoutUrl);
    if (verdict === 'reuse') {
      // An unpaid hosted session must not send a pack off-site now that packs use Payment Element.
      await failCheckout(env, answer.checkoutId, 'hosted_superseded');
    }
    answer = await begin(env, principal, request, livemode);
    if ('ok' in answer) return answer;
    // A second stale attempt right after an expired one cannot be: whatever it is, it is not ours to guess at.
    if (answer.kind === 'needs_verify') return refusal('checkout_in_progress', 409);
  }

  if (answer.reused && !usesEmbeddedElement(answer.purpose)) {
    console.log(JSON.stringify({ msg: 'payment_checkout_created', purpose: answer.purpose, mode: 'hosted', reused: true }));
    return reusedOutcome(answer.checkoutId, answer.checkoutUrl);
  }
  if (answer.reused) {
    await failCheckout(env, answer.checkoutId, 'hosted_superseded');
    answer = await begin(env, principal, request, livemode);
    if ('ok' in answer) return answer;
    if (answer.kind === 'needs_verify' || answer.reused) return refusal('checkout_in_progress', 409);
  }
  if (usesEmbeddedElement(answer.purpose)) {
    return openNewIntent(env, deps, config, answer);
  }
  return openNewSession(env, deps, config, target, answer);
}
