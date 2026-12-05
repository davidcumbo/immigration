/**
 * Compact engagement counts for the whole platform (likes, comments, views,
 * companions, members, shares): Instagram-style `k` / `M` / `B`.
 *
 * Examples (pt): 999 → "999", 2000 → "2k", 2500 → "2,5k", 15400 → "15,4k",
 * 2_400_000 → "2,4M". English uses a dot: "2.5k".
 */

export type CountLocale = string;

function decimalSeparator(locale: CountLocale): ',' | '.' {
  const tag = (locale || 'pt').toLowerCase();
  // English keeps the dot; every other platform language uses a comma.
  if (tag === 'en' || tag.startsWith('en-')) return '.';
  return ',';
}

/**
 * One significant decimal, truncated (never rounded up past what the count holds),
 * with the trailing ",0" / ".0" stripped so whole thousands read as "2k".
 */
function formatScaled(scaled: number, sep: ',' | '.'): string {
  const truncated = Math.floor(scaled * 10 + Number.EPSILON) / 10;
  if (Number.isInteger(truncated)) return String(truncated);
  return truncated.toFixed(1).replace('.', sep);
}

/** Compact counter for feed chrome and profile stats. */
export function formatCount(value: number | null | undefined, locale: CountLocale = 'pt'): string {
  const n = Math.max(0, Math.floor(Number(value) || 0));
  if (n < 1000) return String(n);

  const sep = decimalSeparator(locale);

  if (n < 1_000_000) {
    return `${formatScaled(n / 1000, sep)}k`;
  }
  if (n < 1_000_000_000) {
    return `${formatScaled(n / 1_000_000, sep)}M`;
  }
  return `${formatScaled(n / 1_000_000_000, sep)}B`;
}
