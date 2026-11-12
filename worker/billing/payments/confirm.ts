/**
 * The member's return from the hosted page (worker/billing/payments/): `POST /api/billing/confirm`, and the
 * Ads app's twin.
 *
 * The browser asks "how is my payment?" a handful of times after it comes back, and the answer is almost
 * always our own state. The rules:
 *
 *   - THE OWNER CHECK IS THE DATABASE'S, BY PRIMARY KEY: `payment_my_checkout` is called with the member's
 *     own token and answers "not found" for a row that is absent and for a row that is someone else's, in
 *     the same words, so an id cannot be probed.
 *   - A SETTLED ROW COSTS NOTHING: completed, failed, expired, review or closed is returned as it is.
 *   - AN OPEN ROW COSTS AT MOST ONE HANDYPAY READ PER CHECKOUT PER 10 SECONDS, decided by the DATABASE
 *     (`payment_touch_check`), not by this isolate: every isolate and every tab share the one throttle. The
 *     same call records that the member came back, so the sweeper polls rows with that evidence first.
 *   - THE READ IS THE SHARED ONE: `applySessionFromProvider` (process.ts), the function the webhook uses.
 *     Whatever it decides, the answer to the browser is a fresh read of our own row, never the provider's
 *     words.
 *   - NO PROVIDER ERROR REACHES THE BROWSER. A denied budget, a 429, a timeout or an unusable answer leave
 *     the row as it is and answer `settled: false`; the webhook and the sweeper finish the job.
 *
 * What the browser gets is `CheckoutView`: no provider id, no user id, no URL.
 */

import {
  CHECKOUT_STATUSES,
  isPaymentPurpose,
  isTerminalCheckoutState,
  toCheckoutState,
  type CheckoutStatus,
  type CheckoutView,
  type ConfirmResponse,
  type PaymentErrorCode,
} from '../../../src/lib/paymentContract';
import { isCheckoutSessionId, isPaymentIntentId } from '../handypay/ids';
import { isCurrencyCode, isMachineToken, isRecord } from '../handypay/untrusted';
import { takeMemberShare } from './budget';
import type { PaymentsDeps, PaymentsEnv } from './env';
import type { CheckoutPrincipal } from './checkout';
import { applyPaymentIntentFromProvider, applySessionFromProvider, isUuid, memberReadRefusal } from './process';
import { memberRpc, PaymentRpcError, paymentsServiceRpc } from './service';

export type ConfirmOutcome =
  | { readonly ok: true; readonly value: ConfirmResponse }
  | { readonly ok: false; readonly code: PaymentErrorCode; readonly status: number };

/** One HandyPay read per checkout per this many seconds, however many tabs, browsers or isolates ask. */
const CONFIRM_THROTTLE_SECONDS = 10;

const refusal = (code: PaymentErrorCode, status: number): ConfirmOutcome => ({ ok: false, code, status });

interface MyCheckout {
  readonly view: CheckoutView;
  readonly status: CheckoutStatus;
}

function parseMine(answer: unknown): MyCheckout | null {
  if (!isRecord(answer)) return null;
  const status = CHECKOUT_STATUSES.find((candidate) => candidate === answer.status);
  const completedAt = answer.completed_at;
  const failureCode = answer.failure_code;
  const amount = answer.amount_minor;
  const currency = answer.currency;
  const purpose = answer.purpose;
  if (
    status === undefined ||
    !isUuid(answer.id) ||
    !isPaymentPurpose(purpose) ||
    typeof amount !== 'number' ||
    !Number.isSafeInteger(amount) ||
    !isCurrencyCode(currency)
  ) {
    return null;
  }
  return {
    status,
    // Built field by field: whatever else the row carries, the browser gets these eight and nothing more.
    view: {
      id: answer.id,
      purpose,
      state: toCheckoutState(status),
      amount_minor: amount,
      currency,
      completed_at: typeof completedAt === 'string' && Number.isFinite(Date.parse(completedAt)) ? completedAt : null,
      failure_code: isMachineToken(failureCode) ? failureCode : null,
      superseded_request: answer.superseded_request === true,
    },
  };
}

/** The member's own row, or the refusal the route answers with. */
async function readMine(env: PaymentsEnv, principal: CheckoutPrincipal, checkoutId: string): Promise<MyCheckout | ConfirmOutcome> {
  let answer: unknown;
  try {
    answer = await memberRpc(env, principal.accessToken, 'payment_my_checkout', { p_checkout_id: checkoutId });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    const { code, status } = memberReadRefusal(error);
    return refusal(code, status);
  }
  const mine = parseMine(answer);
  // A row that is not the one asked for is not an answer to this question.
  return mine === null || mine.view.id !== checkoutId ? refusal('provider_unavailable', 503) : mine;
}

/**
 * Asks HandyPay about an open row if the database allows it now, and re-reads our row afterwards. Null means
 * "nothing changed that we know of": throttled, not allowed, unreadable, or HandyPay would not say.
 */
async function refresh(env: PaymentsEnv, deps: PaymentsDeps, principal: CheckoutPrincipal, checkoutId: string): Promise<MyCheckout | null> {
  // The member's own share of the confirm lane comes first, before the database slot and before the lane: one account that
  // keeps pressing cannot spend what every other buyer's return needs, and the answer falls back to the webhook's state (L1-2).
  if (!(await takeMemberShare(deps.allowRateLimit, principal.userId, 'confirm'))) return null;
  let touch: unknown;
  try {
    touch = await paymentsServiceRpc(env, 'payment_touch_check', { p_checkout_id: checkoutId, p_min_interval_seconds: CONFIRM_THROTTLE_SECONDS, p_evidence: true });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return null;
  }
  if (!isRecord(touch) || touch.allowed !== true) return null;
  if (isCheckoutSessionId(touch.provider_session_id)) {
    await applySessionFromProvider(env, deps, checkoutId, touch.provider_session_id, 'confirm');
  } else if (isPaymentIntentId(touch.provider_payment_intent)) {
    await applyPaymentIntentFromProvider(env, deps, checkoutId, touch.provider_payment_intent, 'confirm');
  } else {
    return null;
  }
  const fresh = await readMine(env, principal, checkoutId);
  return 'view' in fresh ? fresh : null;
}

export async function confirmCheckout(env: PaymentsEnv, deps: PaymentsDeps, principal: CheckoutPrincipal, checkoutId: string): Promise<ConfirmOutcome> {
  if (!isUuid(checkoutId)) return refusal('invalid_request', 400);
  const first = await readMine(env, principal, checkoutId);
  if (!('view' in first)) return first;
  const mine = first.status === 'open' ? ((await refresh(env, deps, principal, checkoutId)) ?? first) : first;
  return { ok: true, value: { checkout: mine.view, settled: isTerminalCheckoutState(mine.view.state) } };
}
