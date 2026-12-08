/**
 * Profiles and some feeds still store country names in Portuguese.
 * Resolve them to the reader's language via ISO code when possible.
 */

import { countryCodeByName, countryName, geoLanguage } from './geo/countries';

export function localizedCountryName(
  storedName: string | null | undefined,
  uiLanguage: string | null | undefined,
): string {
  const raw = String(storedName ?? '').trim();
  if (!raw) return '';
  const code = countryCodeByName(raw);
  if (!code) return raw;
  return countryName(code, geoLanguage(uiLanguage)) || raw;
}

/** "City, Country" with the country localized; city stays as stored (place names). */
export function localizedCityCountry(
  city: string | null | undefined,
  country: string | null | undefined,
  uiLanguage: string | null | undefined,
): string {
  const parts = [city, localizedCountryName(country, uiLanguage)].filter(Boolean);
  return parts.join(', ');
}
