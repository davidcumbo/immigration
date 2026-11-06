/**
 * Bank-transfer references on HIMMIH TRIP, with the member's name (20261106170000): HP- for a plan, HK- for a credit pack, HT- for
 * another payment HIMMIH asks for in the support conversation. Small helpers shared by the member's
 * screens (credits, "Pagar") and the staff queues that find a payment by its reference.
 */

/**
 * A reference reduced to what a bank statement keeps of it: capitals and digits, no accents, no spaces or
 * hyphens ("ha ana lopes 7f3k" and "HA-ANA-LOPES-7F3K" are the same search).
 */
export function normalizeReferenceQuery(query: string): string {
  return query.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/[^A-Z0-9]+/g, '');
}

/**
 * Whether a staff search matches a row: part of its reference (with or without the prefix, in any case),
 * or part of one of the other fields given (a name, an e-mail). An empty search matches everything.
 */
export function matchesPaymentSearch(query: string, reference: string | null | undefined, ...fields: Array<string | null | undefined>): boolean {
  const trimmed = query.trim();
  if (!trimmed) return true;
  const ref = normalizeReferenceQuery(trimmed);
  if (reference && ref && normalizeReferenceQuery(reference).includes(ref)) return true;
  const text = trimmed.toLocaleLowerCase();
  return fields.some((field) => Boolean(field) && field!.toLocaleLowerCase().includes(text));
}

/** An amount in a currency's major unit, in the reader's locale; the code itself when Intl cannot. */
export function formatReferenceAmount(amount: number, currency: string, locale: string): string {
  try {
    return new Intl.NumberFormat(locale, { style: 'currency', currency: currency.toUpperCase() }).format(amount);
  } catch {
    return `${amount.toFixed(2)} ${currency.toUpperCase()}`;
  }
}
