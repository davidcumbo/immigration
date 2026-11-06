/**
 * The HIMMIH Business variants of the card flow (worker/billing/payments/): a plan, or a pack of Panfilo.ai for business
 * credits, paid by card for an organization, exactly as HIMMIH Ads deposits are (ads.ts). Business has its own origin,
 * cookie session and routes (worker/business/api.ts), which have already authenticated the member (same-origin write,
 * CSRF, a fresh identity check), applied the per-member and per-IP limits and parsed the body. What Business adds to the
 * shared flow is only WHERE the buyer comes back to and WHAT is bought, so these three functions are thin on purpose:
 *
 *   - `startBusinessCardCheckout`: the shared `createCardCheckout` with the Business purpose and its constant return
 *     target (the Plan page for a plan, the Panfilo.ai page for credits). The member names an organization and a plan's
 *     or pack's code; the database (`payment_begin_business_checkout`) checks the role, the switches and the
 *     verification, and its answer is the only price.
 *   - `businessCardMethods`: the database's verdict for THIS organization (`payment_card_catalog_business`) joined with
 *     the Worker's half (secrets, live key or admin caller, the Business origin). Closed means `card.open = false`, never
 *     an error.
 *   - `confirmBusinessCheckout`: the shared `confirmCheckout`, refusing a checkout that is not a Business one, so the
 *     Business session cannot be used to read a member's other payments.
 *
 * Nothing here writes, and nothing here talks to HandyPay except through `createCardCheckout` and `confirmCheckout`.
 */

import {
  isBusinessItemCode,
  isBusinessPaymentPurpose,
  type BusinessMethodsResponse,
  type BusinessPaymentPurpose,
  type CardItemQuote,
  type PaymentErrorCode,
} from '../../../src/lib/paymentContract';
import { isCurrencyCode, isMachineToken, isRecord } from '../handypay/untrusted';
import { createCardCheckout, type CheckoutOutcome, type CheckoutPrincipal } from './checkout';
import { confirmCheckout, type ConfirmOutcome } from './confirm';
import type { PaymentsDeps, PaymentsEnv } from './env';
import { businessReturnTarget, workerCardVerdict } from './gate';
import { isUuid, memberReadRefusal } from './process';
import { memberRpc, PaymentRpcError } from './service';

export type BusinessMethodsOutcome =
  | { readonly ok: true; readonly value: BusinessMethodsResponse }
  | { readonly ok: false; readonly code: PaymentErrorCode; readonly status: number };

const invalidRequest = { ok: false, code: 'invalid_request', status: 400 } as const;

export function startBusinessCardCheckout(
  env: PaymentsEnv,
  deps: PaymentsDeps,
  principal: CheckoutPrincipal,
  input: { readonly purpose: BusinessPaymentPurpose; readonly organizationId: string; readonly code: string },
): Promise<CheckoutOutcome> {
  // The route validated the body; a value that is not what the types say is refused here too, before any call.
  if (!isBusinessPaymentPurpose(input.purpose) || !isUuid(input.organizationId) || !isBusinessItemCode(input.code)) return Promise.resolve(invalidRequest);
  return createCardCheckout(env, deps, principal, { purpose: input.purpose, organizationId: input.organizationId, code: input.code },
    businessReturnTarget(input.purpose));
}

// ---------------------------------------------------------------------------------------------
// What the Plan and Panfilo.ai pages read before they offer the card
// ---------------------------------------------------------------------------------------------

interface CatalogItem {
  readonly code: string;
  readonly quote: CardItemQuote | null;
  readonly reason: string | null;
}

interface Catalog {
  readonly isAdmin: boolean;
  readonly items: readonly CatalogItem[];
}

function parseItem(raw: unknown): CatalogItem | null {
  if (!isRecord(raw) || !isBusinessItemCode(raw.code) || typeof raw.open !== 'boolean') return null;
  const reason = isMachineToken(raw.reason) ? raw.reason : null;
  if (!raw.open) return { code: raw.code, quote: null, reason };
  const amount = raw.amount_minor;
  const currency = raw.currency;
  // An item that claims to be open without a price this Worker can read is not open.
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 1 || !isCurrencyCode(currency)) return null;
  return { code: raw.code, quote: { amount_minor: amount, currency }, reason: null };
}

function parseCatalog(answer: unknown): Catalog | null {
  if (!isRecord(answer) || typeof answer.open !== 'boolean' || typeof answer.is_admin !== 'boolean' || !Array.isArray(answer.items)) return null;
  const items: CatalogItem[] = [];
  for (const raw of answer.items) {
    const item = parseItem(raw);
    if (item === null) return null;
    items.push(item);
  }
  return { isAdmin: answer.is_admin, items };
}

export async function businessCardMethods(
  env: PaymentsEnv,
  principal: CheckoutPrincipal,
  input: { readonly purpose: BusinessPaymentPurpose; readonly organizationId: string },
): Promise<BusinessMethodsOutcome> {
  if (!isBusinessPaymentPurpose(input.purpose) || !isUuid(input.organizationId)) return invalidRequest;
  let answer: unknown;
  try {
    answer = await memberRpc(env, principal.accessToken, 'payment_card_catalog_business', { p_purpose: input.purpose, p_org_id: input.organizationId });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return { ok: false, ...memberReadRefusal(error) };
  }
  const catalog = parseCatalog(answer);
  // A failure is not "open": the page treats a non-200 as card closed (the bank transfer stays).
  if (catalog === null) return { ok: false, code: 'provider_unavailable', status: 503 };

  const verdict = workerCardVerdict(env, businessReturnTarget(input.purpose), catalog.isAdmin);
  const items: Record<string, CardItemQuote> = {};
  const reasons: Record<string, string> = {};
  for (const item of catalog.items) {
    if (item.quote !== null && verdict.open) items[item.code] = item.quote;
    // Why an item is not offered, for platform admins alone: the database's token, or the Worker's own half.
    if (!catalog.isAdmin) continue;
    if (item.quote === null) {
      if (item.reason !== null) reasons[item.code] = item.reason;
    } else if (!verdict.open) {
      reasons[item.code] = `worker_${verdict.reason}`;
    }
  }
  return {
    ok: true,
    value: {
      organization_id: input.organizationId,
      purpose: input.purpose,
      card: { open: Object.keys(items).length > 0, items },
      ...(Object.keys(reasons).length === 0 ? {} : { reasons }),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The member's return from the hosted page
// ---------------------------------------------------------------------------------------------

export async function confirmBusinessCheckout(env: PaymentsEnv, deps: PaymentsDeps, principal: CheckoutPrincipal, checkoutId: string): Promise<ConfirmOutcome> {
  const confirmed = await confirmCheckout(env, deps, principal, checkoutId);
  // Another purpose's checkout is not found here, in the words of a row that does not exist.
  return confirmed.ok && !isBusinessPaymentPurpose(confirmed.value.checkout.purpose) ? { ok: false, code: 'not_found', status: 404 } : confirmed;
}
