import type { AdminEventRow, CheckoutStatus } from '../lib/paymentContract';

/**
 * The words of the card-payments panel for the tokens the database and the provider put in a row. The
 * owner reads this screen in his own language, and it is the one where a refund or "Mark as handled" is
 * decided, so a status or a reason is a sentence here, never a snake_case token.
 */

export const CHECKOUT_STATUS_KEYS: Record<CheckoutStatus, string> = {
  creating: 'adminCardStatusCreating',
  open: 'adminCardStatusOpen',
  completed: 'adminCardStatusCompleted',
  expired: 'adminCardStatusExpired',
  failed: 'adminCardStatusFailed',
  review: 'adminCardStatusReview',
  refunded: 'adminCardStatusRefunded',
  closed: 'adminCardStatusClosed',
};

export const EVENT_STATUS_KEYS: Record<AdminEventRow['status'], string> = {
  received: 'adminCardEventStatusReceived',
  processing: 'adminCardEventStatusProcessing',
  done: 'adminCardEventStatusDone',
  deferred: 'adminCardEventStatusDeferred',
  unmatched: 'adminCardEventStatusUnmatched',
  ignored: 'adminCardEventStatusIgnored',
  failed: 'adminCardEventStatusFailed',
};

/** The reasons a payment waits for a person (the database's `review_reason`, a lower-case token). */
const REVIEW_REASON_KEYS: ReadonlyMap<string, string> = new Map([
  ['livemode_mismatch', 'adminCardReasonLivemodeMismatch'],
  ['incomplete_facts', 'adminCardReasonIncompleteFacts'],
  ['amount_mismatch', 'adminCardReasonAmountMismatch'],
  ['currency_mismatch', 'adminCardReasonCurrencyMismatch'],
  ['user_gone', 'adminCardReasonUserGone'],
  ['item_gone', 'adminCardReasonItemGone'],
  ['plan_gone', 'adminCardReasonPlanGone'],
  ['subscription_missing', 'adminCardReasonSubscriptionMissing'],
  ['period_invalid', 'adminCardReasonPeriodInvalid'],
  ['duplicate_subscription', 'adminCardReasonDuplicateSubscription'],
  ['manual_overlap', 'adminCardReasonManualOverlap'],
  ['duplicate_payment', 'adminCardReasonDuplicatePayment'],
  ['dispute_opened', 'adminCardReasonDisputeOpened'],
  ['apply_error', 'adminCardReasonApplyError'],
  ['ads_reversal_failed', 'adminCardReasonAdsReversalFailed'],
]);

/** A review reason as a sentence; a token this screen has no words for (the Ads reasons, a new one) is shown as it is rather than hidden. */
export function reviewReasonLabel(token: string, t: (key: string) => string): string {
  const key = REVIEW_REASON_KEYS.get(token);
  return key === undefined ? token : t(key);
}

/** The provider's own state, as the console words it. */
export const PROVIDER_STATUS_KEYS: Record<'unknown' | 'ok' | 'degraded' | 'down', string> = {
  unknown: 'adminCardProviderUnknown',
  ok: 'adminCardHealthOk',
  degraded: 'adminCardProviderDegraded',
  down: 'adminCardProviderDown',
};

/** Why the provider reads as down: what the health poll writes. */
const PROVIDER_CODE_KEYS: ReadonlyMap<string, string> = new Map([
  ['webhook_missing', 'adminCardCodeWebhookMissing'],
  ['webhook_inactive', 'adminCardCodeWebhookInactive'],
  ['webhook_failing', 'adminCardCodeWebhookFailing'],
  ['unauthorized', 'adminCardCodeUnauthorized'],
  ['rate_limited', 'adminCardCodeRateLimited'],
]);

/** A provider code as a sentence; a code this screen has no words for is shown as it is. */
export function providerCodeLabel(code: string, t: (key: string) => string): string {
  const key = PROVIDER_CODE_KEYS.get(code);
  return key === undefined ? code : t(key);
}
