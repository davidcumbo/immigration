/**
 * Advertising plans — the priced packages the administration sells to business pages.
 *
 * A plan is a quote, not a payment: it fixes what a placement costs and how long it runs, and
 * an approved submission copies its `duration_days` into the campaign's expiry (done in
 * Postgres by `review_advertisement`, so the length cannot be forged from a browser). Money
 * is settled outside the platform for now — when online payment arrives it gets its own
 * table rather than overloading this one.
 */

export interface AdPlan {
  id: string;
  name: string;
  placement: string;
  duration_days: number;
  price_cents: number;
  currency: string;
  display_seconds: number | null;
  sort_order: number;
}

/** Columns every plan reader selects. Kept here so the admin list and the composer agree. */
export const AD_PLAN_COLUMNS =
  'id, name, placement, duration_days, price_cents, currency, display_seconds, sort_order';

/**
 * A plan's or a legacy ad's placement, for display: feed and Shorts by name, anything else —
 * a 'cover' row left from before the cover ads were removed (2026-10-17; the column's check
 * still allows it) — as a neutral dash rather than mislabelled as one of the two.
 */
export function adPlacementLabel(placement: string | null | undefined, t: (key: string) => string): string {
  if (placement === 'feed') return t('feedPlacement');
  if (placement === 'shorts') return t('shortsPlacement');
  return '—';
}

/**
 * Money for display. Stored in cents so no arithmetic ever happens in floats; formatted
 * through Intl so a euro price reads correctly in every locale the platform ships.
 */
export function formatAdPrice(cents: number, currency = 'EUR', locale = 'pt-PT'): string {
  const amount = Number(cents);
  if (!Number.isFinite(amount)) return '—';
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency }).format(amount / 100);
  } catch {
    // An unknown currency code must not blank the price out.
    return `${(amount / 100).toFixed(2)} ${currency}`;
  }
}

/** Parses a price typed as "20", "20,50" or "20.50" into cents. Returns null if unusable. */
export function parseAdPriceToCents(input: string): number | null {
  const normalized = String(input).trim().replace(/\s/g, '').replace(',', '.');
  if (!normalized || !/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  return Math.round(Number(normalized) * 100);
}
