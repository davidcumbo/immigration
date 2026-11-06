/**
 * The member's own cancel of a card subscription (worker/billing/payments/): `POST /api/billing/cancel`.
 *
 * Recurring billing without a way to stop it is a consumer-law and chargeback exposure, so the member does
 * not need staff (gate G4 of the go-live). The cancel is AT THE END OF THE PERIOD: what was paid is kept
 * until it runs out, and HandyPay simply does not charge again.
 *
 * The CALLER (api.ts) has authenticated the member, applied the per-member limit and read the (empty) body.
 * What is decided here:
 *
 *   - WHOSE SUBSCRIPTION: the user id is the one the token proved, never a request field, and the database
 *     answers with the subscription id of THAT member's active card row (`payment_provider_subscription_for_user`).
 *     No such row -> `no_card_subscription`. The id is not read from the request, so there is no id to forge.
 *   - THE KEY MUST BE ABLE TO SEE IT: a subscription made in the other mode is not reachable with this key.
 *   - ONE CALL TO HANDYPAY, charged to the `manage` lane, and the answer must say the cancel took effect
 *     (`cancelAtPeriodEnd`); a "success" that did not schedule it is not shown to the member as one.
 *   - THE FLAG IS MIRRORED THROUGH THE SAME FUNCTION EVERYTHING ELSE USES (`applySubscriptionFromProvider`), so
 *     there is one writer of `cancel_at_period_end`. That mirror is best effort here: HandyPay has already
 *     been told, and its `customer.subscription.updated` event and the sweeper converge the row if it fails.
 *
 * The staff cancel and the replacement of a card plan never come through here: they are written in the
 * database in the same transaction as the state change, as a `payment_tasks` row, and the sweeper tells
 * HandyPay (sweeper.ts).
 */

import type { CancelResponse, PaymentErrorCode } from '../../../src/lib/paymentContract';
import { resolveHandyPayConfig } from '../handypay/config';
import { HandyPayError } from '../handypay/errors';
import { isSubscriptionId } from '../handypay/ids';
import type { HandyPaySubscription } from '../handypay/responses';
import { isRecord, isUnixSeconds } from '../handypay/untrusted';
import type { CheckoutPrincipal } from './checkout';
import type { PaymentsDeps, PaymentsEnv } from './env';
import { applySubscriptionFromProvider, handyPayClientFor, noteProviderFailure, PROVIDER_READ_TIMEOUT_MS } from './process';
import { PaymentRpcError, paymentsServiceRpc } from './service';

export type CancelOutcome =
  | { readonly ok: true; readonly value: CancelResponse }
  | { readonly ok: false; readonly code: PaymentErrorCode; readonly status: number };

const refusal = (code: PaymentErrorCode, status: number): CancelOutcome => ({ ok: false, code, status });

interface OwnSubscription {
  readonly subscriptionId: string;
  readonly livemode: boolean;
}

/** The member's active card subscription, from the database. Null = they have none. */
async function ownSubscription(env: PaymentsEnv, userId: string): Promise<OwnSubscription | null | 'unreadable'> {
  let answer: unknown;
  try {
    answer = await paymentsServiceRpc(env, 'payment_provider_subscription_for_user', { p_user_id: userId });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return 'unreadable';
  }
  if (!isRecord(answer)) return 'unreadable';
  if (answer.found === false) return null;
  const subscriptionId = answer.provider_subscription_id;
  if (answer.found !== true || !isSubscriptionId(subscriptionId) || typeof answer.livemode !== 'boolean') return 'unreadable';
  return { subscriptionId, livemode: answer.livemode };
}

function refusalOfProvider(error: HandyPayError): CancelOutcome {
  switch (error.kind) {
    case 'budget_exhausted':
    case 'rate_limited':
    case 'unavailable':
    case 'timeout':
      return refusal('provider_unavailable', 503);
    default:
      return refusal('provider_unavailable', 502);
  }
}

export async function cancelMyCardSubscription(env: PaymentsEnv, deps: PaymentsDeps, principal: CheckoutPrincipal): Promise<CancelOutcome> {
  const config = resolveHandyPayConfig(env);
  if (config === null) return refusal('card_unavailable', 503);

  const own = await ownSubscription(env, principal.userId);
  if (own === 'unreadable') return refusal('provider_unavailable', 503);
  if (own === null) return refusal('no_card_subscription', 404);
  // A subscription made with the other kind of key cannot be reached with this one; asking would only be refused.
  if (own.livemode !== (config.mode === 'live')) return refusal('card_unavailable', 409);

  let cancelled: HandyPaySubscription;
  try {
    cancelled = await handyPayClientFor(config, deps, 'manage', PROVIDER_READ_TIMEOUT_MS).cancelSubscription(own.subscriptionId, { atPeriodEnd: true });
  } catch (error) {
    if (!(error instanceof HandyPayError)) throw error;
    await noteProviderFailure(env, deps, error);
    console.error(JSON.stringify({ msg: 'payment_cancel_failed', code: error.code ?? error.kind, status: error.status, request_id: error.requestId }));
    return refusalOfProvider(error);
  }
  // The call went through but the subscription is not scheduled to end: the member must not be told it is.
  if (!cancelled.cancelAtPeriodEnd) {
    console.error(JSON.stringify({ msg: 'payment_cancel_failed', code: 'not_scheduled', status: null, request_id: null }));
    return refusal('provider_unavailable', 502);
  }

  try {
    await applySubscriptionFromProvider(env, deps, own.subscriptionId, 'manage');
  } catch (error) {
    console.error(JSON.stringify({ msg: 'payment_cancel_unmirrored', error: error instanceof Error ? error.name : 'unknown' }));
  }
  const periodEnd = cancelled.currentPeriodEnd;
  return { ok: true, value: { ok: true, cancel_at_period_end: true, current_period_end: isUnixSeconds(periodEnd) ? new Date(periodEnd * 1000).toISOString() : null } };
}
