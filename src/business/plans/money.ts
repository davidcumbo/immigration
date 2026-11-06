import { activeBusinessLocale } from '../i18n/runtime';

/** Whole US cents as the reader writes dollars ("$29", "29 US$"); cents only when there are some. */
export function formatUsd(cents: number, locale = activeBusinessLocale()): string {
  const value = Math.round(cents) / 100;
  const whole = Math.round(cents) % 100 === 0;
  return new Intl.NumberFormat(locale, {
    style: 'currency', currency: 'USD', minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2,
  }).format(value);
}

/** What a plan comes to per month, in cents (rounded to the cent). */
export function monthlyCents(priceCents: number, months: number): number {
  return months > 0 ? Math.round(priceCents / months) : priceCents;
}

/**
 * How much less a longer plan costs per month than the shortest one on sale, in whole percent;
 * 0 when it is not cheaper (or there is nothing to compare it with).
 */
export function savingPercent(plan: { price_cents: number; duration_months: number }, plans: ReadonlyArray<{ price_cents: number; duration_months: number }>): number {
  const shortest = [...plans].filter((p) => p.duration_months > 0).sort((a, b) => a.duration_months - b.duration_months)[0];
  if (!shortest || shortest.duration_months >= plan.duration_months) return 0;
  const base = shortest.price_cents / shortest.duration_months;
  const mine = plan.price_cents / plan.duration_months;
  const percent = Math.floor(((base - mine) / base) * 100);
  return percent > 0 ? percent : 0;
}

/** Whole days from now until an ISO time (0 once it has passed). */
export function daysLeft(iso: string | null | undefined, now = Date.now()): number {
  if (!iso) return 0;
  const end = new Date(iso).getTime();
  if (Number.isNaN(end) || end <= now) return 0;
  return Math.ceil((end - now) / 86_400_000);
}
