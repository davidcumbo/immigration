/**
 * Formats one amount in one currency, in major units (49.9 is forty-nine euros ninety).
 *
 * There is deliberately no helper that sums a list of amounts: an event fixes a single
 * currency, but a country-wide view or a specialist's catalogue can span several, and adding
 * those together would produce a number that means nothing. Callers render one line per
 * currency instead.
 *
 * It never throws. Labels written before currencies were ISO codes ('Dólar', 'Kwanza') still
 * reach the browser from caches for a while, and Intl throws on them: a code that is not three
 * capital letters, or that Intl (or the locale) rejects, renders the amount followed by the raw
 * code. `minorUnits` fixes the decimals (XOF and XAF have none); without it Intl uses the
 * currency's own.
 */
export function formatMoney(amount: number, currency: string, locale?: string, minorUnits?: number): string {
  const digits = minorUnits === undefined ? {} : { minimumFractionDigits: minorUnits, maximumFractionDigits: minorUnits };
  if (/^[A-Z]{3}$/.test(currency)) {
    try {
      return new Intl.NumberFormat(locale, { style: 'currency', currency, ...digits }).format(amount);
    } catch {
      // An unknown code or locale falls through to the plain rendering below.
    }
  }
  return [amount.toFixed(minorUnits ?? 2), currency].filter(Boolean).join(' ');
}
