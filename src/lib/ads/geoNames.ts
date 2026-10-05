/**
 * Country and language names → ISO codes, for ad targeting.
 *
 * Advertisers target ISO codes (`PT`, `pt`); the platform stores what people typed: a profile's
 * country and a journey's destination are free text ("Portugal", "Usa", "França", "Estados
 * Unidos"), and spoken languages are Portuguese names ("Português", "Mandarim"). This module is
 * the bridge, and it is deliberately conservative: a name it cannot resolve with certainty gives
 * null — which targeting treats as "unknown", so a targeted ad is NOT shown — rather than a guess
 * that would show an ad to the wrong person and bill the advertiser for it.
 *
 * Names come from Intl.DisplayNames in the four app languages (European and Brazilian Portuguese,
 * English, Spanish, French), so ~250 countries and the targetable languages need no hand-kept
 * translation table; the synonym lists below cover what people actually write that Intl does not
 * ("Usa", "EUA", "Reino Unido" → GB, "Holanda", "Mandarim").
 */

/** ISO 3166-1 alpha-2, plus XK (Kosovo), which the Ads Manager offers. */
export const COUNTRY_CODES = (
  'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW '
  + 'BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI '
  + 'FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN '
  + 'IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME '
  + 'MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF '
  + 'PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV '
  + 'SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK '
  + 'YE YT ZA ZM ZW'
).split(' ');

/** The languages the Ads Manager lets an advertiser target (src/ads/format.ts LANGUAGE_CODES). */
const LANGUAGE_CODES = (
  'pt en es fr ar zh hi bn ru de it nl pl uk ro tr fa ur sw am yo ig ha zu tl vi th ko ja id ms ln kg wo ff ne si ta te el sv'
).split(' ');

const NAME_LOCALES = ['pt-PT', 'pt-BR', 'en', 'es', 'fr'];

/** What people write that Intl.DisplayNames does not produce. Keys are already normalized. */
const COUNTRY_SYNONYMS: Record<string, string> = {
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

const LANGUAGE_SYNONYMS: Record<string, string> = {
  mandarim: 'zh', mandarin: 'zh', 'chines mandarim': 'zh', cantones: 'zh', cantonese: 'zh',
  tagalo: 'tl', tagalog: 'tl', filipino: 'tl',
  farsi: 'fa', persa: 'fa', persian: 'fa',
  kiswahili: 'sw', suaili: 'sw',
  quicongo: 'kg', kikongo: 'kg', kongo: 'kg',
  fula: 'ff', fulani: 'ff', peul: 'ff', fulfulde: 'ff',
  ioruba: 'yo', amarico: 'am', amharic: 'am',
  bahasa: 'id', 'bahasa indonesia': 'id', indonesio: 'id', malaio: 'ms',
  brasileiro: 'pt', 'portugues do brasil': 'pt', 'portugues brasileiro': 'pt', 'portugues europeu': 'pt',
  castelhano: 'es', castellano: 'es',
  'ingles americano': 'en', 'ingles britanico': 'en',
};

const COMBINING_MARKS = /[̀-ͯ]/g;
const LEADING_ARTICLE = /^(?:o|a|os|as|the|el|la|los|las|le|les|l)\s+/;

/**
 * Lowercase, accents removed, punctuation as spaces, one space between words, and a leading
 * article dropped — so "Os Estados Unidos", "estados-unidos" and "ESTADOS UNIDOS" are one key.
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

function displayNames(type: 'region' | 'language', locale: string): Intl.DisplayNames | null {
  try {
    return new Intl.DisplayNames([locale], { type });
  } catch {
    return null;
  }
}

/**
 * name → code, built once. A name two different codes both claim is dropped (ambiguous), and the
 * synonyms are applied last so they always win.
 */
function buildIndex(
  type: 'region' | 'language',
  codes: string[],
  synonyms: Record<string, string>,
  codeKey: (code: string) => string,
): Map<string, string> {
  const claims = new Map<string, Set<string>>();
  const claim = (name: string, code: string) => {
    const key = normalizePlaceName(name);
    if (!key) return;
    const set = claims.get(key) ?? new Set<string>();
    set.add(code);
    claims.set(key, set);
  };
  for (const locale of NAME_LOCALES) {
    const names = displayNames(type, locale);
    if (!names) continue;
    for (const code of codes) {
      let name: string | undefined;
      try {
        name = names.of(code);
      } catch {
        name = undefined;
      }
      // Intl answers the code itself for anything it does not know; that is not a name.
      if (name && name.toLowerCase() !== code.toLowerCase()) claim(name, code);
    }
  }
  const index = new Map<string, string>();
  for (const [name, set] of claims) if (set.size === 1) index.set(name, [...set][0]);
  for (const code of codes) index.set(codeKey(code), code);
  for (const [name, code] of Object.entries(synonyms)) index.set(name, code);
  return index;
}

let countryIndex: Map<string, string> | null = null;
let languageIndex: Map<string, string> | null = null;

/** ISO 3166-1 alpha-2 for a typed country name or code, or null when it is not certain. */
export function countryCodeFromText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const key = normalizePlaceName(value);
  if (!key || key.length > 60) return null;
  countryIndex ??= buildIndex('region', COUNTRY_CODES, COUNTRY_SYNONYMS, (code) => code.toLowerCase());
  // A bare two-letter code is accepted only when it is a real one ("pt" → PT), never "xx".
  return countryIndex.get(key) ?? null;
}

/** ISO 639-1 for a typed language name or code, or null when it is not one advertisers target. */
export function languageCodeFromText(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // "pt-BR", "en_US": the language part is what targeting is about.
  const raw = value.trim().replace(/^([a-z]{2})[-_][a-z]{2,4}$/i, '$1');
  const key = normalizePlaceName(raw);
  if (!key || key.length > 40) return null;
  languageIndex ??= buildIndex('language', LANGUAGE_CODES, LANGUAGE_SYNONYMS, (code) => code);
  return languageIndex.get(key) ?? null;
}
