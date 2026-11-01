/**
 * What the screens read to decide whether to offer "pay by card" beside the bank transfer
 * (worker/billing/payments/): `GET /api/billing/methods?purpose=credit_pack|ai_plan`.
 *
 * The CALLER (api.ts) has already authenticated the member, applied the per-member limit, validated the
 * `purpose` query value and chosen the return target from the page's origin. What is decided here:
 *
 *   - THE DATABASE'S VERDICT COMES FIRST, AS THE MEMBER: `payment_card_catalog` evaluates the same gate that
 *     `payment_begin_checkout` will evaluate (switch, purpose, provider health, account age, item, currency),
 *     item by item, and says whether the caller is a platform admin. The price shown is the price that will
 *     be charged: the same function reads it.
 *   - THEN THE WORKER'S HALF (gate.ts): secrets configured, a live key or an admin caller, an allowed origin.
 *     Closed means `card.open = false` and no items - the member sees exactly today's manual-only screen,
 *     never an error and never a dead button.
 *   - ONLY WHAT IS OPEN IS LISTED. An item the gate closed is simply absent, and the reason it was closed
 *     goes to platform admins alone (the database strips it for everyone else, and this file drops it again).
 *   - A FAILURE IS NOT "OPEN". An unreadable answer or a database error is a refusal the route turns into a
 *     non-200, which the client treats as `card.open = false`.
 *
 * Nothing here calls HandyPay and nothing here writes.
 */

import type { CardItemQuote, CardSubscriptionState, MethodsResponse, PaymentErrorCode } from '../../../src/lib/paymentContract';
import { isRecord } from '../handypay/untrusted';
import type { CheckoutPrincipal } from './checkout';
import type { PaymentsEnv } from './env';
import { workerCardVerdict, type CardVerdict, type ReturnTarget } from './gate';
import { isUuid, memberReadRefusal } from './process';
import { memberRpc, PaymentRpcError } from './service';

export type MethodsPurpose = MethodsResponse['purpose'];

export type MethodsOutcome =
  | { readonly ok: true; readonly value: MethodsResponse }
  | { readonly ok: false; readonly code: PaymentErrorCode; readonly status: number };

/** The two purposes that have a catalogue of items; the Ads deposit has its own answer (ads.ts). */
export function isMethodsPurpose(value: unknown): value is MethodsPurpose {
  return value === 'credit_pack' || value === 'ai_plan';
}

const CURRENCY = /^[a-z]{3}$/;
const REASON = /^[a-z0-9_]{1,64}$/;

interface CatalogItem {
  readonly itemId: string;
  readonly quote: CardItemQuote | null;
  readonly reason: string | null;
}

interface Catalog {
  readonly open: boolean;
  readonly isAdmin: boolean;
  readonly items: readonly CatalogItem[];
  readonly subscription: CardSubscriptionState | null;
}

function parseItem(raw: unknown): CatalogItem | null {
  if (!isRecord(raw) || !isUuid(raw.item_id) || typeof raw.open !== 'boolean') return null;
  const reason = typeof raw.reason === 'string' && REASON.test(raw.reason) ? raw.reason : null;
  if (!raw.open) return { itemId: raw.item_id, quote: null, reason };
  const amount = raw.amount_minor;
  const currency = raw.currency;
  // An item that claims to be open without a price this Worker can read is not open.
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1 || typeof currency !== 'string' || !CURRENCY.test(currency)) return null;
  return { itemId: raw.item_id, quote: { amount_minor: amount, currency }, reason: null };
}

function parseSubscription(raw: unknown): CardSubscriptionState | null {
  if (!isRecord(raw)) return null;
  const planId = raw.plan_id;
  const periodEnd = raw.current_period_end;
  const cancelAtEnd = raw.cancel_at_period_end;
  if (
    typeof raw.card_active !== 'boolean' ||
    !(planId === null || isUuid(planId)) ||
    !(periodEnd === null || (typeof periodEnd === 'string' && Number.isFinite(Date.parse(periodEnd)))) ||
    !(cancelAtEnd === null || typeof cancelAtEnd === 'boolean')
  ) {
    return null;
  }
  return { card_active: raw.card_active, plan_id: planId, current_period_end: periodEnd, cancel_at_period_end: cancelAtEnd };
}

function parseCatalog(answer: unknown, purpose: MethodsPurpose): Catalog | null {
  if (!isRecord(answer) || typeof answer.open !== 'boolean' || typeof answer.is_admin !== 'boolean' || !Array.isArray(answer.items)) return null;
  const items: CatalogItem[] = [];
  for (const raw of answer.items) {
    const item = parseItem(raw);
    if (item === null) return null;
    items.push(item);
  }
  // The card subscription is part of the plan screen's answer, so a plan answer without a readable one is not an answer.
  const subscription = purpose === 'ai_plan' ? parseSubscription(answer.subscription) : null;
  if (purpose === 'ai_plan' && subscription === null) return null;
  return { open: answer.open, isAdmin: answer.is_admin, items, subscription };
}

/**
 * Why an item is not offered, for a platform admin only: the database's token, or the Worker's own half
 * (`worker_not_configured`, `worker_origin`) for an item the database would have opened.
 */
function reasonsFor(catalog: Catalog, verdict: CardVerdict): Record<string, string> {
  const reasons: Record<string, string> = {};
  for (const item of catalog.items) {
    if (item.quote === null) {
      if (item.reason !== null) reasons[item.itemId] = item.reason;
    } else if (!verdict.open) {
      reasons[item.itemId] = `worker_${verdict.reason}`;
    }
  }
  return reasons;
}

export async function cardMethods(
  env: PaymentsEnv,
  principal: CheckoutPrincipal,
  purpose: MethodsPurpose,
  target: ReturnTarget | null,
): Promise<MethodsOutcome> {
  // The caller validated the query value; a value that is not one of the two purposes is refused here too, before any call.
  if (!isMethodsPurpose(purpose)) return { ok: false, code: 'invalid_request', status: 400 };
  let answer: unknown;
  try {
    answer = await memberRpc(env, principal.accessToken, 'payment_card_catalog', { p_purpose: purpose });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return { ok: false, ...memberReadRefusal(error) };
  }
  const catalog = parseCatalog(answer, purpose);
  if (catalog === null) return { ok: false, code: 'provider_unavailable', status: 503 };

  const verdict = workerCardVerdict(env, target, catalog.isAdmin);
  const items: Record<string, CardItemQuote> = {};
  if (verdict.open && catalog.open) {
    for (const item of catalog.items) {
      if (item.quote !== null) items[item.itemId] = item.quote;
    }
  }
  const reasons = catalog.isAdmin ? reasonsFor(catalog, verdict) : {};
  return {
    ok: true,
    value: {
      purpose,
      card: { open: Object.keys(items).length > 0, items },
      ...(catalog.subscription === null ? {} : { subscription: catalog.subscription }),
      ...(Object.keys(reasons).length === 0 ? {} : { reasons }),
    },
  };
}
