/**
 * Countries for a picker: every inhabited country by ISO code, named in the reader's language.
 *
 * The list is generated (countries.generated.ts) from the same source as the database reference
 * (public.countries + path_country_codes) and the Ads targeting list, so a code chosen here is a
 * code the database accepts — the profile trigger refuses any other. Import this module only from a
 * screen that edits a country: it is ~25 KB of names, and nothing on a browsing path needs it
 * (display reads the Portuguese name the database keeps in step).
 */

import { GEO_COUNTRIES } from './countries.generated';
import { normalizeGeoText } from './cities';
import type { GeoContinent, GeoCountry, GeoLanguage } from './types';

export const GEO_CONTINENTS: readonly GeoContinent[] = ['africa', 'america', 'asia', 'europe', 'oceania'];

/** The platform's stored continent names (public.continents), for profiles saved before codes. */
const STORED_CONTINENT: Readonly<Record<string, GeoContinent>> = {
  'África': 'africa', 'América': 'america', 'Ásia': 'asia', 'Europa': 'europe', 'Oceania': 'oceania',
};

const BY_CODE: ReadonlyMap<string, GeoCountry> = new Map(GEO_COUNTRIES.map((country) => [country.code, country]));

export function geoLanguage(language: string | null | undefined): GeoLanguage {
  const base = String(language ?? '').slice(0, 2).toLowerCase();
  // Kiswahili has no country-name column yet: English names read closer to the Swahili ones
  // (Kenya, Tanzania, Uganda…) than the Portuguese default would.
  if (base === 'sw') return 'en';
  return base === 'en' || base === 'es' || base === 'fr' ? base : 'pt';
}

export function countryByCode(code: string | null | undefined): GeoCountry | null {
  return code ? BY_CODE.get(code) ?? null : null;
}

export function countryName(code: string | null | undefined, language: GeoLanguage): string {
  return countryByCode(code)?.names[language] ?? '';
}

let codeByName: ReadonlyMap<string, string> | null = null;

/**
 * The ISO code of a country known by its NAME in any of the four languages, ignoring case and accents ("Portugal",
 * "Espanha", "Espagne"): the bridge from a place the database keeps by name (an event's country row) to the code the city
 * files are named by. None when no country has that name.
 */
export function countryCodeByName(name: string | null | undefined): string | null {
  if (!codeByName) {
    const index = new Map<string, string>();
    for (const country of GEO_COUNTRIES) {
      for (const language of ['pt', 'en', 'es', 'fr'] as const) index.set(normalizeGeoText(country.names[language]), country.code);
    }
    codeByName = index;
  }
  return codeByName.get(normalizeGeoText(String(name ?? ''))) ?? null;
}

/** The continent a stored name ("Europa") stands for, or null for anything else. */
export function continentFromStoredName(name: string | null | undefined): GeoContinent | null {
  return name ? STORED_CONTINENT[name] ?? null : null;
}

/** A continent's countries, alphabetical in the reader's language. */
export function countriesOf(continent: GeoContinent | null, language: GeoLanguage): GeoCountry[] {
  if (!continent) return [];
  const collator = new Intl.Collator(language);
  return GEO_COUNTRIES
    .filter((country) => country.continent === continent)
    .sort((a, b) => collator.compare(a.names[language], b.names[language]));
}
