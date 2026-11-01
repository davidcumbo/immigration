/**
 * What HandyPay's checkout page calls the thing being bought (worker/billing/payments/).
 *
 * The name is shown to the customer AND screened by the processor for prohibited content — five
 * violations in 24 hours suspend the API keys — so it is never text a person typed. Pack and plan names
 * are staff-editable columns, and a plan called "Visa" is also a card brand; none of them is used. Each
 * name is a fixed template whose only variable is a number or a tier the database itself computed
 * (`payment_card_gate`'s `name_key` and `snapshot`).
 *
 * `null` is a refusal: a key this code does not know, or a snapshot that does not hold what the template
 * needs, means no checkout is created. It never falls back to some other text.
 */

export type NameKey = 'ai_credits' | 'ai_plus' | 'ai_premium' | 'ads_balance';

/** More credits than any pack holds; a larger number is a corrupted snapshot, not a product. */
const MAX_CREDITS = 1_000_000;

const PLAN_NAMES = { ai_plus: { tier: 'plus', name: 'HIMMIH AI Plus' }, ai_premium: { tier: 'premium', name: 'HIMMIH AI Premium' } } as const;

function creditsOf(snapshot: Readonly<Record<string, unknown>>): number | null {
  const credits = Object.hasOwn(snapshot, 'credits') ? snapshot.credits : undefined;
  return typeof credits === 'number' && Number.isSafeInteger(credits) && credits >= 1 && credits <= MAX_CREDITS ? credits : null;
}

export function lineItemName(nameKey: NameKey, snapshot: Readonly<Record<string, unknown>>): string | null {
  if (typeof snapshot !== 'object' || snapshot === null || Array.isArray(snapshot)) return null;
  switch (nameKey) {
    case 'ai_credits': {
      const credits = creditsOf(snapshot);
      return credits === null ? null : `HIMMIH AI credits - ${credits}`;
    }
    case 'ai_plus':
    case 'ai_premium': {
      const plan = PLAN_NAMES[nameKey];
      // The tier is the database's; when the snapshot carries one it must be the tier of the key, or the two disagree and nothing is sold.
      const tier = Object.hasOwn(snapshot, 'tier') ? snapshot.tier : plan.tier;
      return tier === plan.tier ? plan.name : null;
    }
    case 'ads_balance':
      return 'HIMMIH Ads prepaid balance';
    default:
      // A key the type does not know can still arrive at run time, from a database newer than this Worker.
      return null;
  }
}
