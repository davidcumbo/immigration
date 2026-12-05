/**
 * The address of a country's own page, and the list of every country that has one.
 *
 * Tiny on purpose: the sitemap (functions/sitemap.xml.ts) needs only the codes, and the page itself
 * (src/lib/countryPage.ts) needs the same rule for a code — one definition, so a country listed in
 * the sitemap is always a country the page answers 200 for (src/lib/countryPage.test.ts proves it
 * for all of them).
 */

import { GEO_COUNTRIES } from './geo/countries.generated';

/** An ISO 3166-1 alpha-2 code in either case — the only shape /countries/<code> accepts. */
export const COUNTRY_CODE_PATTERN = /^[A-Za-z]{2}$/;

/** The one canonical address of a country: its code in lower case. */
export function countryPagePath(code: string): string {
  return `/countries/${code.toLowerCase()}`;
}

/** Country Turismo tab — Visitas visitors for this country. */
export function countryTurismoPath(code: string): string {
  return `${countryPagePath(code)}?tab=turismo`;
}

/** Every country of the platform's ISO list, as the lower-case codes its pages use. */
export const COUNTRY_PAGE_CODES: readonly string[] = Object.freeze(GEO_COUNTRIES.map((country) => country.code.toLowerCase()));
