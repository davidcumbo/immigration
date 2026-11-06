/**
 * HIMMIH Business plans paid by card (20261106120000_himmih_business_plans.sql), the way HIMMIH Ads
 * deposits are paid (worker/ads/api.ts):
 *
 *   1. the database fixes the attempt — plan, price, length — for a member allowed to pay
 *      (business_plan_begin_checkout, called with the member's own Business token);
 *   2. the Worker opens a Stripe Checkout Session for exactly that amount (businessPlanCheckoutForm)
 *      and attaches the session to the attempt (service role);
 *   3. only Stripe's signed webhook (worker/index.ts, handleCreditsWebhook) records the payment,
 *      through the service-role functions below — each idempotent on its own, so a redelivery
 *      adds nothing. Refunds and disputes are matched back by the PaymentIntent.
 *
 * The browser never sends an amount; an event is trusted for its shape only (UUIDs, Stripe ids,
 * an integer amount), and the database compares the amount with the one it fixed.
 */

export const BUSINESS_PLAN_PURPOSE = "business_plan";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SESSION_RE = /^cs_[A-Za-z0-9_]{8,}$/;
const INTENT_RE = /^pi_[A-Za-z0-9_]{8,}$/;

/** What business_plan_begin_checkout hands back: the attempt and its authoritative amount. */
export interface PlanCheckout {
  checkout_id: string;
  plan_name: string;
  duration_months: number;
  amount_cents: number;
  currency: string;
}

/** The attempt as the database returned it, or null when anything is off. */
export function readPlanCheckout(data: unknown): PlanCheckout | null {
  const value = data as Partial<PlanCheckout> | null;
  if (!value || typeof value !== "object") return null;
  if (typeof value.checkout_id !== "string" || !UUID_RE.test(value.checkout_id)) return null;
  if (!Number.isSafeInteger(value.amount_cents) || (value.amount_cents as number) <= 0) return null;
  if (!Number.isSafeInteger(value.duration_months) || (value.duration_months as number) < 1) return null;
  if (typeof value.currency !== "string" || !/^[A-Za-z]{3}$/.test(value.currency)) return null;
  if (typeof value.plan_name !== "string" || value.plan_name.length < 1) return null;
  return value as PlanCheckout;
}

/** The Checkout Session form: one line for the plan, our purpose on the session and on its PaymentIntent. */
export function businessPlanCheckoutForm(checkout: PlanCheckout, organizationId: string, origin: string): URLSearchParams {
  const months = checkout.duration_months === 1 ? "1 month" : `${checkout.duration_months} months`;
  return new URLSearchParams({
    mode: "payment",
    "line_items[0][quantity]": "1",
    "line_items[0][price_data][currency]": checkout.currency.toLowerCase(),
    "line_items[0][price_data][unit_amount]": String(checkout.amount_cents),
    "line_items[0][price_data][product_data][name]": `HIMMIH Business ${checkout.plan_name.slice(0, 40)} (${months})`,
    client_reference_id: checkout.checkout_id,
    "metadata[purpose]": BUSINESS_PLAN_PURPOSE,
    "metadata[business_plan_checkout_id]": checkout.checkout_id,
    "metadata[organization_id]": organizationId,
    // Carried onto the PaymentIntent so refunds and disputes can be matched back.
    "payment_intent_data[metadata][purpose]": BUSINESS_PLAN_PURPOSE,
    "payment_intent_data[metadata][business_plan_checkout_id]": checkout.checkout_id,
    success_url: `${origin}/plan?checkout=success`,
    cancel_url: `${origin}/plan?checkout=cancelled`,
  });
}

export interface BusinessPlanBillingDeps {
  serviceRpc(fn: string, args: Record<string, unknown>): Promise<{ ok: boolean; status: number; data: any }>;
  log?(event: string, details: Record<string, unknown>): void;
}

export type BusinessPlanEventOutcome = "handled" | "retry" | "not_business";

function isPlanSession(obj: any): boolean {
  return obj?.object === "checkout.session" && obj?.metadata?.purpose === BUSINESS_PLAN_PURPOSE;
}

/**
 * One Stripe event (signature already verified). "not_business" hands it on to the credits flow,
 * unchanged; "retry" makes the webhook answer 500 so Stripe delivers it again.
 */
export async function handleBusinessPlanStripeEvent(event: any, deps: BusinessPlanBillingDeps): Promise<BusinessPlanEventOutcome> {
  const type: string = typeof event?.type === "string" ? event.type : "";
  const obj = event?.data?.object ?? {};

  if ((type === "checkout.session.completed" || type === "checkout.session.async_payment_succeeded") && isPlanSession(obj)) {
    // An asynchronous method settles later and arrives as async_payment_succeeded.
    if (obj.payment_status !== "paid") return "handled";
    const checkoutId = obj.metadata?.business_plan_checkout_id;
    if (!UUID_RE.test(String(checkoutId ?? "")) || !SESSION_RE.test(String(obj.id ?? "")) || !Number.isSafeInteger(obj.amount_total) || typeof obj.currency !== "string") {
      deps.log?.("business_plan_webhook_malformed", { type });
      return "handled";
    }
    const result = await deps.serviceRpc("business_plan_complete_checkout", {
      p_checkout_id: checkoutId,
      p_session_id: obj.id,
      p_amount_cents: obj.amount_total,
      p_currency: obj.currency,
      p_payment_intent: typeof obj.payment_intent === "string" && INTENT_RE.test(obj.payment_intent) ? obj.payment_intent : null,
    });
    if (!result.ok) return "retry";
    if (result.data?.ok === false) deps.log?.("business_plan_payment_not_applied", { reason: String(result.data?.reason ?? "") });
    return "handled";
  }

  if (type === "checkout.session.expired" && isPlanSession(obj)) {
    if (!SESSION_RE.test(String(obj.id ?? ""))) return "handled";
    const result = await deps.serviceRpc("business_plan_expire_checkout", { p_session_id: obj.id });
    return result.ok ? "handled" : "retry";
  }

  if ((type === "charge.refunded" || type === "charge.dispute.created") && typeof obj.payment_intent === "string" && INTENT_RE.test(obj.payment_intent)) {
    const total = type === "charge.refunded" ? obj.amount_refunded : obj.amount;
    if (!Number.isSafeInteger(total) || total <= 0) return "not_business";
    const result = await deps.serviceRpc("business_plan_record_reversal", {
      p_payment_intent: obj.payment_intent,
      p_total_reversed_cents: total,
      p_kind: type === "charge.refunded" ? "refund" : "dispute",
      p_provider_ref: String(obj.id ?? "").slice(0, 200),
    });
    if (!result.ok) return "retry";
    return result.data?.reason === "unknown_payment" ? "not_business" : "handled";
  }

  return "not_business";
}
