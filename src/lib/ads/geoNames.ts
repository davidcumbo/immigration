/**
 * Country names → ISO codes, for ad targeting.
 *
 * Advertisers target ISO codes (`PT`); the platform stores what people typed: a journey's
 * destination is free text ("Portugal", "Usa", "França", "Estados Unidos"). This module is the
 * bridge, and it is deliberately conservative: a name it cannot resolve with certainty gives null —
 * "unknown" to targeting, so a destination-targeted ad is NOT shown — rather than a guess that would
 * show an ad to the wrong person and bill the advertiser for it.
 *
 * The name table (countryNames.generated.ts, pt-PT/pt-BR/en/es/fr) is generated ahead of time by
 * scripts/generate-ad-geo-names.mjs: building it from Intl.DisplayNames in the browser cost ~0.5 s
 * of main-thread time on first use. Import this module dynamically (viewer.ts does), so the table
 * downloads only when a reader's destination is actually read.
 */

import { COUNTRY_NAMES } from './countryNames.generated';
import { normalizePlaceName } from './placeName';

export { normalizePlaceName } from './placeName';
export { languageCodeFromText } from './languageNames';

/** ISO 3166-1 alpha-2 codes known to the table, so a bare "pt" resolves and "xx" does not. */
const KNOWN_CODES = new Set(Object.values(COUNTRY_NAMES));

/** ISO 3166-1 alpha-2, plus XK (Kosovo): every code the table was generated from (the Professional Profile's country list). */
export const COUNTRY_CODES: readonly string[] = [...KNOWN_CODES].sort();

/** What people write that Intl does not produce. Keys are already normalized. */
const COUNTRY_SYNONYMS: Readonly<Record<string, string>> = {
  usa: 'US', eua: 'US', us: 'US', 'u s a': 'US', 'e u a': 'US', 'estados unidos da america': 'US',
  'estados unidos de america': 'US', 'united states of america': 'US', 'etats unis d amerique': 'US',
  uk: 'GB', 'u k': 'GB', 'reino unido': 'GB', 'gra bretanha': 'GB', 'great britain': 'GB', britain: 'GB',
  inglaterra: 'GB', england: 'GB', angleterre: 'GB', escocia: 'GB', scotland: 'GB', ecosse: 'GB',
  'pais de gales': 'GB', wales: 'GB', 'irlanda do norte': 'GB', 'northern ireland': 'GB', 'gran bretana': 'GB',
  holanda: 'NL', holland: 'NL', hollande: 'NL', 'paises baixos': 'NL', 'pays bas': 'NL', 'paises bajos': 'NL',
  'republica checa': 'CZ', 'czech republic': 'CZ', 'republique tcheque': 'CZ', tchequia: 'CZ',
  'coreia do sul': 'KR', 'south korea': 'KR', 'corea del sur': 'KR', 'coree du sud': 'KR',
  'coreia do norte': 'KP', 'north korea': 'KP',
  russia: 'RU', 'federacao russa': 'RU',
  'emirados arabes unidos': 'AE', eau: 'AE', uae: 'AE', dubai: 'AE', 'abu dhabi': 'AE',
  'cabo verde': 'CV', 'cape verde': 'CV', 'cap vert': 'CV',
  'sao tome': 'ST', 'sao tome e principe': 'ST', 'sao tome and principe': 'ST',
  'guine bissau': 'GW', 'guinea bissau': 'GW', 'guinee bissau': 'GW',
  'guine equatorial': 'GQ', 'equatorial guinea': 'GQ', 'guinee equatoriale': 'GQ',
  'guine conacri': 'GN', 'guine conakry': 'GN', 'guinea conakry': 'GN',
  'timor leste': 'TL', timor: 'TL', 'east timor': 'TL',
  macau: 'MO', macao: 'MO', 'hong kong': 'HK',
  'costa do marfim': 'CI', 'ivory coast': 'CI', 'cote d ivoire': 'CI', 'costa de marfil': 'CI',
  rdc: 'CD', 'rd congo': 'CD', 'r d congo': 'CD', drc: 'CD', 'republica democratica do congo': 'CD',
  'democratic republic of the congo': 'CD', 'congo kinshasa': 'CD', 'republique democratique du congo': 'CD',
  'congo brazzaville': 'CG', 'republica do congo': 'CG',
  suazilandia: 'SZ', swaziland: 'SZ', essuatini: 'SZ', eswatini: 'SZ',
  birmania: 'MM', burma: 'MM',
  turquia: 'TR', turkey: 'TR', turkiye: 'TR', turquie: 'TR',
  palestina: 'PS', palestine: 'PS',
  vaticano: 'VA', vatican: 'VA', 'santa se': 'VA',
  bosnia: 'BA', 'bosnia herzegovina': 'BA', 'bosnia e herzegovina': 'BA',
  macedonia: 'MK', 'macedonia do norte': 'MK', 'north macedonia': 'MK',
  moldavia: 'MD', bielorrussia: 'BY', 'arabia saudita': 'SA', irao: 'IR', ira: 'IR',
  'africa do sul': 'ZA', deutschland: 'DE', espana: 'ES', schweiz: 'CH', formosa: 'TW',
};

/** ISO 3166-1 alpha-2 for a typed country name or code, or null when it is not certain. */
export function countryCodeFromText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const key = normalizePlaceName(value);
  if (!key || key.length > 60) return null;
  const synonym = COUNTRY_SYNONYMS[key];
  if (synonym) return synonym;
  if (key.length === 2 && KNOWN_CODES.has(key.toUpperCase())) return key.toUpperCase();
  return COUNTRY_NAMES[key] ?? null;
}
