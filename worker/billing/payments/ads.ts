/**
 * The Ads variants of the card flow (worker/billing/payments/): HIMMIH Ads has its own origin, cookie
 * session and routes (worker/ads/api.ts), which have already authenticated the advertiser (`requireSession`
 * or `requireSessionWrite`), applied the per-user and per-IP limits and parsed the body. What the Ads app
 * adds to the shared flow is only WHERE the buyer comes back to and WHAT is bought, so these three
 * functions are thin on purpose:
 *
 *   - `startAdsCardDeposit`: the shared `createCardCheckout` with the Ads purpose and the constant Ads
 *     return target. The amount is the advertiser's request; the database (`ads_begin_deposit`, called
 *     inside `payment_begin_checkout`) checks the role and the bounds, and its answer is the only price.
 *   - `adsBillingMethods`: the database's verdict for THIS account (`payment_card_catalog`) joined with the
 *     Worker's half (secrets, live key or admin caller, the Ads origin), and the state of the bank
 *     transfer switch, which the same call reports. Closed means `card.open = false`, never an error.
 *   - `confirmAdsCheckout`: the shared `confirmCheckout`, refusing a checkout that is not an Ads deposit,
 *     so the Ads session cannot be used to read a member's credit purchase.
 *
 * Nothing here writes, and nothing here talks to HandyPay except through `createCardCheckout` and
 * `confirmCheckout`.
 */

import type { AdsMethodsResponse, PaymentErrorCode } from '../../../src/lib/paymentContract';
import { isRecord } from '../handypay/untrusted';
import { createCardCheckout, type CheckoutOutcome, type CheckoutPrincipal } from './checkout';
import { confirmCheckout, type ConfirmOutcome } from './confirm';
import type { PaymentsDeps, PaymentsEnv } from './env';
import { ADS_RETURN_TARGET, workerCardVerdict } from './gate';
import { isUuid, memberReadRefusal } from './process';
import { memberRpc, PaymentRpcError } from './service';

export type AdsMethodsOutcome =
  | { readonly ok: true; readonly value: AdsMethodsResponse }
  | { readonly ok: false; readonly code: PaymentErrorCode; readonly status: number };

const CURRENCY = /^[a-z]{3}$/;
const REASON = /^[a-z0-9_]{1,64}$/;

const invalidRequest = { ok: false, code: 'invalid_request', status: 400 } as const;

export function startAdsCardDeposit(
  env: PaymentsEnv,
  deps: PaymentsDeps,
  principal: CheckoutPrincipal,
  input: { readonly accountId: string; readonly amountCents: number },
): Promise<CheckoutOutcome> {
  // The route validated the body; a value that is not what the types say is refused here too, before any call.
  if (!isUuid(input.accountId) || !Number.isSafeInteger(input.amountCents) || input.amountCents < 1) return Promise.resolve(invalidRequest);
  return createCardCheckout(env, deps, principal, { purpose: 'ad_deposit', accountId: input.accountId, amountMinor: input.amountCents }, ADS_RETURN_TARGET);
}

// ---------------------------------------------------------------------------------------------
// What the Billing page reads before it offers a way to pay
// ---------------------------------------------------------------------------------------------

interface AdsCatalog {
  readonly isAdmin: boolean;
  /** The database's card verdict for this account. `currency` is set only while it is open. */
  readonly card: { readonly open: boolean; readonly currency: string | null; readonly reason: string | null };
  readonly minCents: number;
  readonly maxCents: number;
  readonly manualOpen: boolean;
}

function wholeCents(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 1 ? value : null;
}

/** The pseudo item the catalogue answers with for an Ads account: its `item_id` is the account. */
function parseCardItem(items: readonly unknown[], accountId: string): AdsCatalog['card'] | null {
  const item = items.find((candidate) => isRecord(candidate) && candidate.item_id === accountId);
  // No item for the account: the database did not offer card for it.
  if (item === undefined) return { open: false, currency: null, reason: null };
  if (!isRecord(item) || typeof item.open !== 'boolean') return null;
  const reason = typeof item.reason === 'string' && REASON.test(item.reason) ? item.reason : null;
  if (!item.open) return { open: false, currency: null, reason };
  // An item that claims to be open without a currency this Worker can read is not open.
  return typeof item.currency === 'string' && CURRENCY.test(item.currency) ? { open: true, currency: item.currency, reason: null } : null;
}

function parseCatalog(answer: unknown, accountId: string): AdsCatalog | null {
  if (!isRecord(answer) || typeof answer.is_admin !== 'boolean' || !Array.isArray(answer.items) || !isRecord(answer.ads)) return null;
  const minCents = wholeCents(answer.ads.min_cents);
  const maxCents = wholeCents(answer.ads.max_cents);
  const card = parseCardItem(answer.items, accountId);
  if (minCents === null || maxCents === null || minCents > maxCents || card === null || typeof answer.ads.manual_open !== 'boolean') return null;
  return { isAdmin: answer.is_admin, card, minCents, maxCents, manualOpen: answer.ads.manual_open };
}

export async function adsBillingMethods(
  env: PaymentsEnv,
  _deps: PaymentsDeps,
  principal: CheckoutPrincipal,
  accountId: string,
): Promise<AdsMethodsOutcome> {
  if (!isUuid(accountId)) return invalidRequest;
  let answer: unknown;
  try {
    answer = await memberRpc(env, principal.accessToken, 'payment_card_catalog', { p_purpose: 'ad_deposit', p_ad_account_id: accountId });
  } catch (error) {
    if (!(error instanceof PaymentRpcError)) throw error;
    return { ok: false, ...memberReadRefusal(error) };
  }
  const catalog = parseCatalog(answer, accountId);
  // A failure is not "open": the page treats a non-200 as both ways closed.
  if (catalog === null) return { ok: false, code: 'provider_unavailable', status: 503 };

  const verdict = workerCardVerdict(env, ADS_RETURN_TARGET, catalog.isAdmin);
  const cardOpen = verdict.open && catalog.card.open;
  // Why card is closed, for platform admins alone: the database's token, or the Worker's own half.
  const reason = !catalog.isAdmin ? null : catalog.card.open && !verdict.open ? `worker_${verdict.reason}` : catalog.card.reason;
  return {
    ok: true,
    value: {
      account_id: accountId,
      card: { open: cardOpen, currency: cardOpen ? catalog.card.currency : null },
      manual: { open: catalog.manualOpen },
      min_cents: catalog.minCents,
      max_cents: catalog.maxCents,
      ...(reason === null ? {} : { reasons: { [accountId]: reason } }),
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The advertiser's return from the hosted page
// ---------------------------------------------------------------------------------------------

export async function confirmAdsCheckout(env: PaymentsEnv, deps: PaymentsDeps, principal: CheckoutPrincipal, checkoutId: string): Promise<ConfirmOutcome> {
  const confirmed = await confirmCheckout(env, deps, principal, checkoutId);
  // Another purpose's checkout is not found here, in the words of a row that does not exist.
  return confirmed.ok && confirmed.value.checkout.purpose !== 'ad_deposit' ? { ok: false, code: 'not_found', status: 404 } : confirmed;
}
