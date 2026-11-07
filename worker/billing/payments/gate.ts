/**
 * The Worker's half of "may a member pay by card here?" (worker/billing/payments/).
 *
 * The other half is the database (`payment_card_gate`: the master switch, the purpose, the provider's
 * health, the account's age, the item, the currency). The Worker answers what only it can know, and
 * every condition fails CLOSED:
 *
 *   1. the HandyPay secrets are configured (config.ts: a key of the right shape AND a signing secret);
 *   2. the key's mode is live, or the caller is a platform admin (a test key never sells to the public);
 *   3. the page the member is on is one of the two origins the card flow may return to.
 *
 * The return origin matters because the member's Supabase session lives in `localStorage` of the origin
 * they started on: coming back to another origin would sign them out of the payment they just made, and a
 * preview host or localhost cannot be a return URL at all. The Ads app and HIMMIH Business have their own fixed targets.
 */

import { isUuid } from '../../../src/lib/isUuid';
import type { BusinessPaymentPurpose } from '../../../src/lib/paymentContract';
import { canUseHandyPayMode, resolveHandyPayConfig, type HandyPayConfig, type HandyPayEnv } from '../handypay/config';

export interface ReturnTarget {
  readonly origin: 'https://immitrip.com' | 'https://www.immitrip.com' | 'https://ads.immitrip.com' | 'https://business.immitrip.com';
  readonly path: '/credits' | '/billing' | '/plan' | '/panfilo';
}

export const ADS_RETURN_TARGET: ReturnTarget = Object.freeze({ origin: 'https://ads.immitrip.com', path: '/billing' });

/** HIMMIH Business: a plan is bought on its Plan page, credits on the Panfilo.ai page, each on the Business origin. */
const BUSINESS_RETURN_TARGETS: Readonly<Record<BusinessPaymentPurpose, ReturnTarget>> = Object.freeze({
  business_plan: Object.freeze({ origin: 'https://business.immitrip.com', path: '/plan' }),
  business_credits: Object.freeze({ origin: 'https://business.immitrip.com', path: '/panfilo' }),
});

export function businessReturnTarget(purpose: BusinessPaymentPurpose): ReturnTarget {
  return BUSINESS_RETURN_TARGETS[purpose];
}

/** Where a member of the main app comes back to after paying. */
const MAIN_RETURN_PATH = '/credits';

/** The main app's origins; compared with `URL.origin`, so a port, a userinfo or a look-alike host never matches. */
function mainOriginOf(origin: string): ReturnTarget['origin'] | null {
  if (origin === 'https://immitrip.com') return 'https://immitrip.com';
  if (origin === 'https://www.immitrip.com') return 'https://www.immitrip.com';
  return null;
}

/** The return target for a request to the main app, or null for any other origin (previews, `immi7.pages.dev`, localhost, plain http). */
export function returnTargetFor(requestUrl: URL): ReturnTarget | null {
  const origin = mainOriginOf(requestUrl.origin);
  return origin === null ? null : Object.freeze({ origin, path: MAIN_RETURN_PATH });
}


/**
 * The success and cancel URLs of a checkout: `${origin}${path}?payment=return&checkout=${id}` and
 * `?payment=cancelled&checkout=${id}`. Built as a string from a uuid that is checked first — no
 * URLSearchParams, nothing a caller could use to add a parameter or change the host. A checkout id that is
 * not a uuid is a bug in the caller, not a request to answer, so it throws.
 */
export function returnUrls(target: ReturnTarget, checkoutId: string): { successUrl: string; cancelUrl: string } {
  if (!isUuid(checkoutId)) throw new TypeError('payments: the checkout id of a return URL must be a uuid');
  const base = `${target.origin}${target.path}`;
  return { successUrl: `${base}?payment=return&checkout=${checkoutId}`, cancelUrl: `${base}?payment=cancelled&checkout=${checkoutId}` };
}

/** Why the Worker half is closed. Names for logs and tests; the member only ever sees `card_unavailable`. */
export type CardClosedReason = 'not_configured' | 'test_key' | 'origin';

export type CardVerdict =
  | { readonly open: true; readonly config: HandyPayConfig; readonly target: ReturnTarget; readonly livemode: boolean }
  | { readonly open: false; readonly reason: CardClosedReason; readonly status: 409 | 503 };

/**
 * The Worker's verdict for one request. `target` is null when the page is not an allowed origin. Status
 * 503 is "this Worker is not configured" (the secrets are missing), 409 is "not for this caller, here".
 */
export function workerCardVerdict(env: HandyPayEnv, target: ReturnTarget | null, isPlatformAdmin: boolean): CardVerdict {
  const config = resolveHandyPayConfig(env);
  if (config === null) return { open: false, reason: 'not_configured', status: 503 };
  if (!canUseHandyPayMode(config.mode, isPlatformAdmin)) return { open: false, reason: 'test_key', status: 409 };
  if (target === null) return { open: false, reason: 'origin', status: 409 };
  return { open: true, config, target, livemode: config.mode === 'live' };
}
