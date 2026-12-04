// No DOM, no Worker global, no React, no Supabase, no i18n. Wire JSON is snake_case.

export const PAYMENT_PURPOSES = ['credit_pack', 'ai_plan', 'ad_deposit', 'business_plan', 'business_credits', 'service_booking'] as const;
export type PaymentPurpose = (typeof PAYMENT_PURPOSES)[number];
const PURPOSES: ReadonlySet<string> = new Set<string>(PAYMENT_PURPOSES);
export function isPaymentPurpose(value: unknown): value is PaymentPurpose {
  return typeof value === 'string' && PURPOSES.has(value);
}

/** The HIMMIH Business purposes: a plan or a Panfilo.ai credits pack, named by its code and bought for an organization. */
export const BUSINESS_PAYMENT_PURPOSES = ['business_plan', 'business_credits'] as const;
export type BusinessPaymentPurpose = (typeof BUSINESS_PAYMENT_PURPOSES)[number];
export function isBusinessPaymentPurpose(value: unknown): value is BusinessPaymentPurpose {
  return value === 'business_plan' || value === 'business_credits';
}
/** A Business plan's or pack's code, as the database's CHECK writes it (business_plans.code, business_ai_credit_packs.code). */
const BUSINESS_ITEM_CODE = /^[a-z][a-z0-9_]{1,30}$/;
export function isBusinessItemCode(value: unknown): value is string {
  return typeof value === 'string' && BUSINESS_ITEM_CODE.test(value);
}

export const PAYMENT_ERROR_CODES = [
  'unauthorized', 'invalid_request', 'too_large', 'forbidden', 'not_found', 'no_card_subscription',
  'card_unavailable', 'already_subscribed', 'checkout_in_progress', 'rate_limited', 'provider_unavailable',
] as const;
export type PaymentErrorCode = (typeof PAYMENT_ERROR_CODES)[number];

/** Every non-2xx answer of every payment route (Ads wraps successes in { data }, never errors). */
export interface PaymentErrorBody {
  error: string;            // legacy Portuguese sentence for old tabs; the new client ignores it
  code: PaymentErrorCode;
  retry_after?: number;     // seconds, only with 'rate_limited'
}

/** The server row status. */
export const CHECKOUT_STATUSES = ['creating', 'open', 'completed', 'expired', 'failed', 'review', 'refunded', 'closed'] as const;
export type CheckoutStatus = (typeof CHECKOUT_STATUSES)[number];
/** What a browser shows: the server's 'open' is 'processing'; 'refunded' and 'closed' are both 'closed' (handled by staff). */
export type CheckoutState = 'creating' | 'processing' | 'completed' | 'expired' | 'failed' | 'review' | 'closed';
export function toCheckoutState(status: CheckoutStatus): CheckoutState {
  if (status === 'open') return 'processing';
  if (status === 'refunded') return 'closed';
  return status;
}
export function isTerminalCheckoutState(state: CheckoutState): boolean {
  return state === 'completed' || state === 'expired' || state === 'failed' || state === 'review' || state === 'closed';
}

/** The client-safe projection of payment_checkouts (no provider id, no user id, no url). */
export interface CheckoutView {
  id: string;                         // uuid, OUR id
  purpose: PaymentPurpose;
  state: CheckoutState;
  amount_minor: number;               // integer minor units
  currency: string;                   // lower-case ISO 4217
  completed_at: string | null;        // ISO 8601
  failure_code: string | null;        // ^[a-z0-9_]{1,64}$, for display mapping only
  superseded_request: boolean;        // a pending bank-transfer request for the same item was cancelled by this payment (O7)
}

// POST /api/credits/checkout, POST /api/billing/subscribe, POST /api/ads/billing/deposit
export interface StartPackCheckoutRequest { package_id: string }
export interface StartPlanCheckoutRequest { plan_id: string }
export interface StartAdsDepositRequest { account_id: string; amount_cents: number }
/** Hosted HandyPay page (subscriptions / Ads deposits). */
export interface StartHostedCheckoutResponse {
  mode: 'hosted';
  url: string;                        // already passed trustedCheckoutHref in the Worker; the browser checks again
  checkout_id: string;
  reused: boolean;
}
/**
 * In-app Stripe Payment Element. Secrets are short-lived, never logged, and never enough to
 * charge alone — settlement still requires our webhook/confirm path with ownership checks.
 */
export interface StartEmbeddedCheckoutResponse {
  mode: 'embedded';
  checkout_id: string;
  reused: boolean;
  client_secret: string;
  publishable_key: string;
  stripe_account: string;
  amount_minor: number;
  currency: string;
}
export type StartCheckoutResponse = StartHostedCheckoutResponse | StartEmbeddedCheckoutResponse;

// POST /api/billing/confirm, POST /api/ads/billing/confirm
export interface ConfirmRequest { checkout_id: string }
export interface ConfirmResponse { checkout: CheckoutView; settled: boolean }

// GET /api/billing/methods?purpose=credit_pack|ai_plan
export interface CardItemQuote { amount_minor: number; currency: string }
export interface CardSubscriptionState {
  card_active: boolean;
  plan_id: string | null;
  current_period_end: string | null;
  cancel_at_period_end: boolean | null;
}
export interface MethodsResponse {
  purpose: 'credit_pack' | 'ai_plan' | 'service_booking';
  card: { open: boolean; items: Record<string, CardItemQuote> };   // only items that are open
  subscription?: CardSubscriptionState;                            // ai_plan only
  reasons?: Record<string, string>;                                // platform admins only (the database returns nothing else)
}

// GET /api/ads/billing/methods?account_id=
export interface AdsMethodsResponse {
  account_id: string;
  card: { open: boolean; currency: string | null };
  manual: { open: boolean };                                       // billing.manual_deposits_enabled
  min_cents: number;
  max_cents: number;
  reasons?: Record<string, string>;                                // platform admins only; keyed by the ACCOUNT id (the one pseudo item of the Ads catalogue)
}
export interface AdsEnvelope<T> { data: T }

// POST /api/biz/billing/card, GET /api/biz/billing/methods?org_id=&purpose=, POST /api/biz/billing/confirm (HIMMIH Business;
// successes wrapped in { data } like the rest of /api/biz)
export interface StartBusinessCheckoutRequest { org_id: string; purpose: BusinessPaymentPurpose; code: string }
export interface BusinessMethodsResponse {
  organization_id: string;
  purpose: BusinessPaymentPurpose;
  card: { open: boolean; items: Record<string, CardItemQuote> };   // keyed by the plan's or pack's code; only items that are open
  reasons?: Record<string, string>;                                // platform admins only, keyed by code
}

// POST /api/billing/cancel (the member's own card subscription, at period end)
export interface CancelResponse { ok: true; cancel_at_period_end: boolean; current_period_end: string | null }

// Staff (console). HTTP 200 even for a refused security code: the failure is data.
export type SwitchRefusal = 'no_code' | 'invalid_code' | 'locked';
export type AdminWriteResult = { ok: true } | { ok: false; reason: SwitchRefusal };
export type CardMode = 'off' | 'admin' | 'on';
export interface AdminSwitchRequest {
  mode: CardMode;
  purposes?: PaymentPurpose[];
  min_account_age_hours?: number;
  code?: string;                    // security code 'card_payments'
}
export interface AdminItemsRequest {
  purpose: 'credit_pack' | 'ai_plan';
  item_ids: string[];
  enabled: boolean;
  code?: string;
}
export type CreditsAction = 'claw_back_unspent' | 'keep';
export interface AdminRefundRequest {
  checkout_id: string;
  amount_minor?: number;
  reason?: 'duplicate' | 'fraudulent' | 'requested_by_customer';
  credits_action?: CreditsAction;   // default 'claw_back_unspent'
  code: string;                     // security code 'card_payments'
}
export type AdminRefundRefusal = SwitchRefusal | 'not_found' | 'not_refundable' | 'refund_in_progress' | 'nothing_refundable' | 'invalid_amount';
export type AdminRefundResult =
  | { ok: true; refund_id: string; state: 'done' | 'unknown' | 'rejected'; reversed_minor: number }
  | { ok: false; reason: AdminRefundRefusal };
export interface AdminRefundResolveRequest {
  refund_id: string;
  outcome: 'succeeded' | 'rejected';
  amount_minor?: number;            // the real amount read from the HandyPay dashboard, with 'succeeded'
  note: string;                     // 5..500 chars
  code: string;
}
export interface AdminResolveRequest { checkout_id: string; note: string }       // note 5..500 chars
export interface AdminRecheckRequest { checkout_id: string }
export interface AdminRecheckResponse { ok: true; checkout: CheckoutView }

export interface AdminItemRow {
  purpose: 'credit_pack' | 'ai_plan';
  item_id: string;
  name: string;
  amount_minor: number | null;      // null when not representable
  currency: string;
  enabled: boolean;
  eligible: boolean;                // would the gate open for it today
  reason: string | null;            // gate token, e.g. 'currency_not_allowed'
}
export interface AdminStateResponse {
  settings: { card_mode: CardMode; card_purposes: PaymentPurpose[]; card_currencies: string[]; min_account_age_hours: number; updated_at: string };
  provider: {
    status: 'unknown' | 'ok' | 'degraded' | 'down';
    code: string | null;
    webhook_active: boolean | null;
    webhook_consecutive_failures: number | null;
    checked_at: string | null;
    degraded_until: string | null;
    previous_secret_since: string | null;
  };
  counts: {
    open: number; review: number; failed_events: number; unmatched_events: number; unusable_deliveries_24h: number;
    pending_tasks: number; failed_tasks: number; unknown_refunds: number;
  };
  ages: { oldest_paid_unconfirmed_minutes: number | null; oldest_review_minutes: number | null };   // red beyond 60 / 1440
  items: AdminItemRow[];
  shapes: { type: string; shape: string[] }[];                  // first captured fingerprints, 4.11
}
export interface AdminPaymentRow {
  id: string;
  purpose: PaymentPurpose;
  user_id: string | null;            // staff only: links to AdminUserDetail
  display_name: string | null;       // the member's public name, never e-mail
  summary: string | null;            // '75 credits' | 'Passaporte (monthly)' | the Ads account name | 'Org · VISA (12 months)' | 'Org · 2500 Panfilo.ai credits'
  amount_minor: number;
  currency: string;
  livemode: boolean;
  status: CheckoutStatus;
  review_reason: string | null;
  failure_code: string | null;
  last_provider_status: string | null;
  last_provider_payment_status: string | null;
  reversed_minor: number;
  refund_state: 'pending' | 'unknown' | null;
  /** The id of the refund whose state is `refund_state`: what staff need to reconcile an unanswered refund after a reload. */
  refund_id: string | null;
  superseded_request_id: string | null;
  has_verified_claim: boolean | null;
  created_at: string;
  completed_at: string | null;
}
export interface AdminPaymentsResponse { items: AdminPaymentRow[]; next_before: string | null }
export interface AdminEventRow {
  event_id: string;
  type: string;
  status: 'received' | 'processing' | 'done' | 'deferred' | 'unmatched' | 'ignored' | 'failed';
  received_at: string;
  attempts: number;
  outcome_reason: string | null;
  subject: Record<string, string>;   // ids only
}
export interface AdminEventsResponse { items: AdminEventRow[] }

// Return URL contract (read by src/lib/paymentReturn.ts)
export type PaymentReturnKind = 'return' | 'cancelled';
export interface PaymentReturn { kind: PaymentReturnKind; checkoutId: string }
