/**
 * Official-language fallback for African (and Arabic) UI locales.
 *
 * Product rule: translate into the UI language first. When a technological or rare
 * term has no solid native wording, combine with / fall back to an official language
 * of a country where that language is spoken (e.g. Lingala → French in the DRC).
 *
 * Country-name tables only carry pt/en/es/fr/sw today — `geoLanguage` maps every UI
 * language onto one of those via this helper.
 */

export type OfficialGeoLanguage = 'pt' | 'en' | 'es' | 'fr' | 'sw';

/** UI locale id → geography / fill dictionary language. */
const FALLBACK: Readonly<Record<string, OfficialGeoLanguage>> = {
  // Core UI languages map to themselves when the geo tables carry them.
  en: 'en',
  pt: 'pt',
  fr: 'fr',
  es: 'es',
  sw: 'sw',
  // Angola / Cabinda — Portuguese is official.
  umb: 'pt',
  ibinda: 'pt',
  // Congo basin / West Africa Francophone — French is official.
  ln: 'fr',
  kg: 'fr',
  fon: 'fr',
  wo: 'fr',
  ff: 'fr',
  // Maghreb / Horn — French or Arabic for official/tech wording in UI tables.
  zgh: 'fr',
  ha: 'fr',
  so: 'fr',
  ti: 'fr',
  // Southern / East Africa — English is an official working language.
  zu: 'en',
  om: 'en',
  // Arabic UI — French is not the fill; country tables use Arabic-less CLDR via fr/en.
  // Prefer French Maghreb country naming where Arabic script names are not in the geo table.
  ar: 'fr',
};

/**
 * The language to use for country lists, city names, and any other asset that only
 * exists in pt/en/es/fr/sw when the UI is in an African (or other) locale.
 *
 * Same mapping the database uses as `platform_delivery_language` for notifications
 * and e-mails when a catalogue row only exists in those five languages.
 */
export function officialGeoLanguage(uiLanguage: string | null | undefined): OfficialGeoLanguage {
  const base = String(uiLanguage ?? '').split(/[-_]/)[0]?.toLowerCase() ?? '';
  return FALLBACK[base] ?? 'pt';
}

/** Alias kept for call sites that talk about notification / e-mail delivery. */
export const deliveryLanguage = officialGeoLanguage;

/** True when the UI language should prefer French-style official wording for gaps. */
export function prefersFrenchOfficial(uiLanguage: string | null | undefined): boolean {
  return officialGeoLanguage(uiLanguage) === 'fr';
}
