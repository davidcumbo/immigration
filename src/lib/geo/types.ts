/**
 * The platform's geography: every inhabited country by its ISO 3166-1 code, and its cities by their
 * GeoNames id. A profile stores the CODES; names are looked up in the reader's language when drawn.
 * Nothing about a place is ever typed by a person, which is what makes "Portugal + Luanda" or a
 * country entered as a city impossible.
 */

export type GeoLanguage = 'pt' | 'en' | 'es' | 'fr' | 'sw';

/** The platform's five continents, derived from the country — never asked separately. */
export type GeoContinent = 'africa' | 'america' | 'asia' | 'europe' | 'oceania';

export interface GeoCountry {
  /** ISO 3166-1 alpha-2 (plus XK, Kosovo). */
  code: string;
  continent: GeoContinent | null;
  /** Unicode CLDR names — the ones the reader's phone uses. */
  names: Record<GeoLanguage, string>;
}

/**
 * One row of a country's city file (public/geo/v1/cities/<CC>.json):
 * [GeoNames id, default name, first-level division, population, localized names or 0, search terms or 0].
 */
export type GeoCityRow = [
  number,
  string,
  string,
  number,
  Partial<Record<GeoLanguage, string>> | 0,
  string[] | 0,
];

export interface GeoCity {
  id: number;
  countryCode: string;
  /** In the reader's language when GeoNames has a preferred name for it, else the default. */
  name: string;
  /** Province / state / district, to tell two places of the same name apart. */
  region: string;
  population: number;
}
