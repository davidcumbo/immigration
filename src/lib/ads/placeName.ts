const COMBINING_MARKS = /[̀-ͯ]/g;
const LEADING_ARTICLE = /^(?:o|a|os|as|the|el|la|los|las|le|les|l)\s+/;

/**
 * Lowercase, accents removed, punctuation as spaces, one space between words, and a leading
 * article dropped — so "Os Estados Unidos", "estados-unidos" and "ESTADOS UNIDOS" are one key.
 * scripts/generate-ad-geo-names.mjs applies exactly this to build the name tables; keep the two
 * identical.
 */
export function normalizePlaceName(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(COMBINING_MARKS, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(LEADING_ARTICLE, '')
    .trim();
}
