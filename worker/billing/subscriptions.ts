/**
 * Stripe subscription events for the AI plans (20261022120000_ai_subscription_stripe.sql).
 *
 * Called from the credits webhook in worker/index.ts AFTER the signature was verified, with the
 * parsed event and a service-role RPC caller. Every effect goes through one database function
 * (activate, renew, sync, expire) and every delivery is claimed first by its event id
 * (ai_stripe_event_begin): a redelivery finds the claim and does nothing, a delivery that failed
 * half-way (claimed, never finished) is taken up again. "retry" asks Stripe to deliver again.
 *
 * Nothing here trusts the event beyond its shape: user and plan ids are UUIDs in the session's
 * metadata, the subscription and invoice ids match Stripe's own formats, and an event that is not
 * about an AI subscription is handed back ("not_subscription") to the credits and Ads flows.
 */

export interface SubscriptionBillingDeps {
  serviceRpc(fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: any }>;
  log?(event: string, details: Record<string, unknown>): void;
}

export type SubscriptionEventOutcome = "handled" | "retry" | "not_subscription";

export const AI_SUBSCRIPTION_PURPOSE = "ai_subscription";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SUBSCRIPTION_RE = /^sub_[A-Za-z0-9]{8,}$/;
const CUSTOMER_RE = /^cus_[A-Za-z0-9]{8,}$/;
const SESSION_RE = /^cs_[A-Za-z0-9_]{8,}$/;
const INVOICE_RE = /^in_[A-Za-z0-9]{8,}$/;
const EVENT_RE = /^evt_[A-Za-z0-9]{8,}$/;

/** A Checkout Session the Worker created for an AI plan (mode=subscription, our purpose marker). */
export function isAiSubscriptionCheckout(obj: any): boolean {
  return obj?.object === "checkout.session" && obj?.mode === "subscription" && obj?.metadata?.purpose === AI_SUBSCRIPTION_PURPOSE;
}

/** Stripe sends related objects either expanded (an object with an id) or as their id. */
function idOf(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object" && typeof (value as { id?: unknown }).id === "string") return (value as { id: string }).id;
  return null;
}

/** A Unix timestamp (seconds) as an ISO string, or null when absent or malformed. */
function unixToIso(value: unknown): string | null {
  return typeof value === "number" && Number.isFinite(value) && value > 0 ? new Date(value * 1000).toISOString() : null;
}

/** The subscription an invoice bills: the classic field, or the 2025 API's parent block. */
function invoiceSubscriptionId(invoice: any): string | null {
  return idOf(invoice?.subscription) ?? idOf(invoice?.parent?.subscription_details?.subscription) ?? null;
}

/** The period end of a subscription object: the classic field, or the item's in newer API versions. */
function subscriptionPeriodEnd(subscription: any): string | null {
  return unixToIso(subscription?.current_period_end) ?? unixToIso(subscription?.items?.data?.[0]?.current_period_end);
}

type Action = { fn: string; args: Record<string, unknown> };

/** Which database function this event maps to, or why it is not ours. */
export function planSubscriptionAction(event: any): Action | "handled" | "not_subscription" {
  const type: string = typeof event?.type === "string" ? event.type : "";
  const obj = event?.data?.object ?? {};

  if (type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") {
    if (!isAiSubscriptionCheckout(obj)) return "not_subscription";
    // A subscription with a trial has nothing to pay now; anything else must have been paid.
    if (obj.payment_status !== "paid" && obj.payment_status !== "no_payment_required") return "handled";
    const userId = typeof obj.metadata?.user_id === "string" ? obj.metadata.user_id : obj.client_reference_id;
    const planId = obj.metadata?.plan_id;
    const subscriptionId = idOf(obj.subscription);
    const customerId = idOf(obj.customer);
    if (!UUID_RE.test(String(userId ?? "")) || !UUID_RE.test(String(planId ?? "")) || !subscriptionId || !SUBSCRIPTION_RE.test(subscriptionId) || !SESSION_RE.test(String(obj.id ?? ""))) {
      return "handled";
    }
    return {
      fn: "ai_stripe_activate_subscription",
      args: {
        p_session_id: obj.id,
        p_user_id: userId,
        p_plan_id: planId,
        p_stripe_subscription_id: subscriptionId,
        p_stripe_customer_id: customerId && CUSTOMER_RE.test(customerId) ? customerId : null,
        // The session does not carry the period; the first invoice (below) sets it precisely.
        p_period_end: null,
      },
    };
  }

  if (type === "checkout.session.expired") {
    if (!isAiSubscriptionCheckout(obj)) return "not_subscription";
    if (!SESSION_RE.test(String(obj.id ?? ""))) return "handled";
    return { fn: "ai_stripe_expire_checkout", args: { p_session_id: obj.id } };
  }

  if (type === "invoice.paid" || type === "invoice.payment_succeeded") {
    const subscriptionId = invoiceSubscriptionId(obj);
    if (!subscriptionId || !SUBSCRIPTION_RE.test(subscriptionId)) return "not_subscription";
    return {
      fn: "ai_stripe_renew_subscription",
      args: {
        p_stripe_subscription_id: subscriptionId,
        p_invoice_id: INVOICE_RE.test(String(obj.id ?? "")) ? obj.id : null,
        p_period_end: unixToIso(obj.lines?.data?.[0]?.period?.end),
        // The first invoice belongs to the activation, which already granted the period's credits.
        p_grant_credits: obj.billing_reason !== "subscription_create",
      },
    };
  }

  if (type === "customer.subscription.updated" || type === "customer.subscription.deleted") {
    if (!SUBSCRIPTION_RE.test(String(obj.id ?? ""))) return "not_subscription";
    return {
      fn: "ai_stripe_sync_subscription",
      args: {
        p_stripe_subscription_id: obj.id,
        p_status: type === "customer.subscription.deleted" ? "canceled" : String(obj.status ?? ""),
        p_cancel_at_period_end: typeof obj.cancel_at_period_end === "boolean" ? obj.cancel_at_period_end : null,
        p_period_end: subscriptionPeriodEnd(obj),
      },
    };
  }

  return "not_subscription";
}

export async function handleSubscriptionStripeEvent(event: any, deps: SubscriptionBillingDeps): Promise<SubscriptionEventOutcome> {
  const action = planSubscriptionAction(event);
  if (action === "handled" || action === "not_subscription") {
    if (action === "handled") deps.log?.("ai_subscription_event_ignored", { type: String(event?.type ?? "") });
    return action;
  }

  // Claim the delivery by Stripe's event id before touching anything else.
  const eventId = String(event?.id ?? "");
  if (!EVENT_RE.test(eventId)) {
    deps.log?.("ai_subscription_event_malformed", { type: String(event?.type ?? "") });
    return "handled";
  }
  const claim = await deps.serviceRpc("ai_stripe_event_begin", { p_event_id: eventId, p_type: String(event?.type ?? "") });
  if (!claim.ok) return "retry";
  if (claim.data?.fresh === false) return "handled";

  const result = await deps.serviceRpc(action.fn, action.args);
  if (!result.ok) return "retry";
  const outcome = result.data && typeof result.data === "object" ? result.data : {};
  await deps.serviceRpc("ai_stripe_event_finish", { p_event_id: eventId, p_outcome: outcome });

  // A subscription this product never created (another Stripe product on the same account).
  if (outcome.success === false && outcome.reason === "unknown_subscription") return "not_subscription";
  if (outcome.success === false) deps.log?.("ai_subscription_not_applied", { fn: action.fn, reason: outcome.reason });
  return "handled";
}
