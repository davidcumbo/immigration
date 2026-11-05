const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * True for a string in the canonical 8-4-4-4-12 form. The shape check for every id the payment screens take from
 * an address or a form (our checkout id on the return link, the bank claim id staff type): one place, so a later
 * tightening reaches all of them. It has no imports, so the Ads bundle can take it.
 */
export function isUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID.test(value);
}
