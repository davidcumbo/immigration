/**
 * Bank-transfer references on HIMMIH TRIP, with the member's name (20261106170000) and the moment and place of the request
 * (20261106170400): HP- for a plan, HK- for a credit pack, HT- for another payment HIMMIH TRIP asks for in the support
 * conversation, HA- for an HIMMIH Ads deposit, HB- / HC- for an HIMMIH Business plan / Panfilo.ai credits, HS- for a
 * mentoring/service booking. Small helpers shared by the member's screens (credits, "Pagar", booking pay) and the staff
 * queues that find a payment by its reference. Framework-free: HIMMIH Ads and HIMMIH Business import it too.
 */

/**
 * A reference reduced to what a bank statement keeps of it: capitals and digits, no accents, no spaces or
 * hyphens ("ha 7f3k2q ana lopes" and "HA-7F3K2Q-ANA-LOPES" are the same search).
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

/** What a reference says, part by part (parseTransferReference). */
export interface ParsedTransferReference {
  prefix: string;
  /** The name part as written in it ("MARIA-SANTOS"); null when the member had no name. */
  name: string | null;
  /** The moment of the request (UTC, to the second); null on a reference from before 20261106170400. */
  at: Date | null;
  /** The place HIMMIH TRIP recorded, to 4 decimals (about 10 m); null when it had none. */
  latitude: number | null;
  longitude: number | null;
  code: string;
}

/**
 * PREFIX-CODE-NAME-STAMP (20261106170400): the unique code right after the prefix, so a bank that cuts the description at
 * 18–35 characters still keeps PREFIX-CODE; the member's complete name, of any length; STAMP is YYYYMMDDHHMMSS (UTC)
 * immediately followed, when there is one, by the location — N|S + 6 digits (|lat| x 10000), E|W + 7 digits
 * (|lng| x 10000) — with no separator in between. The forms issued before still read (no moment, no place):
 * PREFIX-NAME-CODE (20261106170000) and PREFIX-CODE (20261106160300). Spaces and lower case, as a reference is copied
 * from a statement, are fine.
 */
const STAMPED = /^(H[ABCKPST])-([0-9A-Z]{6,8})((?:-[A-Z]+)*)-([0-9]{4})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})([0-9]{2})(?:([NS])([0-9]{6})([EW])([0-9]{7}))?$/;
const ISSUED_BEFORE = /^(H[ABCKPST])((?:-[A-Z]+)*)-([0-9A-Z]{6,8})$/;

/** The longest reference there is (a bank's remittance field; the database's own check is the same). */
export const TRANSFER_REFERENCE_MAX_LENGTH = 140;

/** Splits a reference into its parts; null when it is not a HIMMIH TRIP reference. */
export function parseTransferReference(reference: string | null | undefined): ParsedTransferReference | null {
  const text = (reference ?? '').trim().toUpperCase();
  const before = ISSUED_BEFORE.exec(text);
  if (before) return { prefix: before[1], name: before[2] ? before[2].slice(1) : null, at: null, latitude: null, longitude: null, code: before[3] };
  const match = STAMPED.exec(text);
  if (!match) return null;
  const [, prefix, code, name, year, month, day, hour, minute, second, ns, lat, ew, lng] = match;
  let at: Date | null = null;
  if (year) {
    const parts = [year, month, day, hour, minute, second].map(Number);
    const candidate = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], parts[3], parts[4], parts[5]));
    // A stamp that is not a real moment (month 13, 25 h) is not read as one.
    const real = candidate.getUTCFullYear() === parts[0] && candidate.getUTCMonth() === parts[1] - 1 && candidate.getUTCDate() === parts[2]
      && candidate.getUTCHours() === parts[3] && candidate.getUTCMinutes() === parts[4] && candidate.getUTCSeconds() === parts[5];
    at = real ? candidate : null;
  }
  const latitude = lat ? (ns === 'S' ? -1 : 1) * Number(lat) / 10_000 : null;
  const longitude = lng ? (ew === 'W' ? -1 : 1) * Number(lng) / 10_000 : null;
  const placed = latitude !== null && longitude !== null && Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  return {
    prefix,
    name: name ? name.slice(1) : null,
    at,
    latitude: placed ? latitude : null,
    longitude: placed ? longitude : null,
    code,
  };
}

/** The OpenStreetMap page of a point (opened only through safeUrl's checks by the screens that link to it). */
export function openStreetMapHref(latitude: number, longitude: number): string {
  const lat = latitude.toFixed(4);
  const lng = longitude.toFixed(4);
  return `https://www.openstreetmap.org/?mlat=${lat}&mlon=${lng}#map=17/${lat}/${lng}`;
}
