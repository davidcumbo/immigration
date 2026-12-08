// The "country of residence" a community group belongs under ("Angolanos em Portugal" → Portugal).
// Since 20261009245000 the database holds it: community_groups.host_country_code (ISO), set for
// every group from its name by a trigger, or explicitly — and NULL for a group with no single
// country ("… no Exterior", "Comunidade Global"). That link is the answer whenever the row carries
// it. Only a row from before the link (a page or cache older than the column) falls back to the
// old suffix match on the free-text `name` below.

import { officialGeoLanguage } from './i18n/officialLanguageFallback';
import { countryName, geoLanguage } from './geo/countries';

export const OTHER_DESTINATION_KEY = 'OTHER';

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .trim();
}

interface DestinationInfo {
  key: string;
  label: string;
  flag: string;
  matchers: string[];
  /** Name as stored in the `countries` table, only set when it differs from `label`. */
  dbName?: string;
}

const DESTINATIONS: DestinationInfo[] = [
  { key: 'PT', label: 'Portugal', flag: '🇵🇹', matchers: ['portugal'] },
  { key: 'FR', label: 'França', flag: '🇫🇷', matchers: ['franca', 'france', 'francia'] },
  { key: 'DE', label: 'Alemanha', flag: '🇩🇪', matchers: ['alemanha', 'allemagne', 'alemania'] },
  { key: 'BE', label: 'Bélgica', flag: '🇧🇪', matchers: ['belgica', 'belgique'] },
  { key: 'CH', label: 'Suíça', flag: '🇨🇭', matchers: ['suica', 'suisse', 'suiza'] },
  { key: 'BR', label: 'Brasil', flag: '🇧🇷', matchers: ['brasil', 'brazil'] },
  { key: 'CA', label: 'Canadá', flag: '🇨🇦', matchers: ['canada'] },
  { key: 'LU', label: 'Luxemburgo', flag: '🇱🇺', matchers: ['luxemburgo'] },
  { key: 'GB', label: 'Reino Unido', flag: '🇬🇧', matchers: ['reino unido', 'royaume-uni', 'uk'] },
  { key: 'US', label: 'Estados Unidos', flag: '🇺🇸', matchers: ['eua', 'usa', 'estados unidos'] },
  { key: 'ES', label: 'Espanha', flag: '🇪🇸', matchers: ['espanha', 'espagne', 'espana'] },
  { key: 'IT', label: 'Itália', flag: '🇮🇹', matchers: ['italia', 'italie'] },
  { key: 'JP', label: 'Japão', flag: '🇯🇵', matchers: ['japao', 'japon'] },
  { key: 'PL', label: 'Polónia', flag: '🇵🇱', matchers: ['polonia'] },
  { key: 'NA', label: 'Namíbia', flag: '🇳🇦', matchers: ['namibia'] },
  { key: 'TR', label: 'Turquia', flag: '🇹🇷', matchers: ['turquia'] },
  { key: 'AR', label: 'Argentina', flag: '🇦🇷', matchers: ['argentina'] },
  { key: 'AU', label: 'Austrália', flag: '🇦🇺', matchers: ['australia'] },
  { key: 'CL', label: 'Chile', flag: '🇨🇱', matchers: ['chile'] },
  { key: 'CN', label: 'China', flag: '🇨🇳', matchers: ['china'] },
  { key: 'AE', label: 'Dubai / Emirados Árabes Unidos', flag: '🇦🇪', matchers: ['dubai', 'uae', 'emirados arabes unidos'], dbName: 'Emirados Árabes Unidos' },
  { key: 'NL', label: 'Holanda', flag: '🇳🇱', matchers: ['holanda', 'pays-bas', 'paises baixos'], dbName: 'Países Baixos (Holanda)' },
  { key: 'IE', label: 'Irlanda', flag: '🇮🇪', matchers: ['irlanda'] },
  { key: 'ZA', label: 'África do Sul', flag: '🇿🇦', matchers: ['africa do sul', 'afrique du sud', 'south africa'] },
  { key: 'AO', label: 'Angola', flag: '🇦🇴', matchers: ['angola'] },
  { key: 'CG', label: 'Congo-Brazzaville', flag: '🇨🇬', matchers: ['congo-brazzaville'] },
  { key: 'SN', label: 'Senegal', flag: '🇸🇳', matchers: ['senegal'] },
  { key: 'CI', label: 'Costa do Marfim', flag: '🇨🇮', matchers: ["cote d'ivoire", 'costa do marfim'] },
  { key: 'MX', label: 'México', flag: '🇲🇽', matchers: ['mexico'] },
  { key: 'SA', label: 'Arábia Saudita', flag: '🇸🇦', matchers: ['saudi arabia', 'arabia saudita'] },
  { key: 'SG', label: 'Singapura', flag: '🇸🇬', matchers: ['singapore', 'singapura'] },
  { key: 'SE', label: 'Suécia', flag: '🇸🇪', matchers: ['suecia', 'sweden'] },
  { key: 'NO', label: 'Noruega', flag: '🇳🇴', matchers: ['noruega', 'norway'] },
  { key: 'DK', label: 'Dinamarca', flag: '🇩🇰', matchers: ['dinamarca', 'denmark'] },
  { key: 'AT', label: 'Áustria', flag: '🇦🇹', matchers: ['austria'] },
  { key: 'FI', label: 'Finlândia', flag: '🇫🇮', matchers: ['finlandia', 'finland'] },
  { key: 'GR', label: 'Grécia', flag: '🇬🇷', matchers: ['grecia', 'greece'] },
  { key: 'CZ', label: 'República Checa', flag: '🇨🇿', matchers: ['republica checa', 'czech republic', 'chequia'] },
  { key: 'IL', label: 'Israel', flag: '🇮🇱', matchers: ['israel'] },
  { key: 'QA', label: 'Qatar', flag: '🇶🇦', matchers: ['qatar', 'catar'] },
  { key: 'KW', label: 'Kuwait', flag: '🇰🇼', matchers: ['kuwait'] },
  { key: 'BH', label: 'Bahrein', flag: '🇧🇭', matchers: ['bahrein', 'bahrain'] },
  { key: 'OM', label: 'Omã', flag: '🇴🇲', matchers: ['oma', 'oman'] },
  { key: 'KR', label: 'Coreia do Sul', flag: '🇰🇷', matchers: ['coreia do sul', 'south korea'] },
  { key: 'NZ', label: 'Nova Zelândia', flag: '🇳🇿', matchers: ['nova zelandia', 'new zealand'] },
  { key: 'IN', label: 'Índia', flag: '🇮🇳', matchers: ['india'] },
  { key: 'MY', label: 'Malásia', flag: '🇲🇾', matchers: ['malasia', 'malaysia'] },
  { key: 'TH', label: 'Tailândia', flag: '🇹🇭', matchers: ['tailandia', 'thailand'] },
  { key: 'ID', label: 'Indonésia', flag: '🇮🇩', matchers: ['indonesia'] },
  { key: 'VN', label: 'Vietname', flag: '🇻🇳', matchers: ['vietname', 'vietnam'] },
  { key: 'PH', label: 'Filipinas', flag: '🇵🇭', matchers: ['filipinas', 'philippines'] },
  { key: 'EG', label: 'Egito', flag: '🇪🇬', matchers: ['egito', 'egypt'] },
  { key: 'MA', label: 'Marrocos', flag: '🇲🇦', matchers: ['marrocos', 'morocco', 'maroc'] },
  { key: 'KE', label: 'Quénia', flag: '🇰🇪', matchers: ['quenia', 'kenya'] },
  { key: 'NG', label: 'Nigéria', flag: '🇳🇬', matchers: ['nigeria'] },
  { key: 'GH', label: 'Gana', flag: '🇬🇭', matchers: ['gana', 'ghana'] },
  { key: 'CO', label: 'Colômbia', flag: '🇨🇴', matchers: ['colombia'] },
  { key: 'PE', label: 'Peru', flag: '🇵🇪', matchers: ['peru'] },
  { key: 'PA', label: 'Panamá', flag: '🇵🇦', matchers: ['panama'] },
  { key: 'DO', label: 'República Dominicana', flag: '🇩🇴', matchers: ['republica dominicana', 'dominican republic'] },
  { key: 'CV', label: 'Cabo Verde', flag: '🇨🇻', matchers: ['cabo verde', 'cape verde'] },
];

/** The flag emoji of an ISO code, from the code itself (regional indicator letters). */
function flagOf(code: string): string {
  return String.fromCodePoint(...[...code].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65));
}

/** A country's name from the browser / geo tables, or the code itself. */
function regionLabel(code: string, uiLanguage?: string | null): string {
  const geo = geoLanguage(uiLanguage);
  const fromTable = countryName(code, geo);
  if (fromTable) return fromTable;
  const locale =
    geo === 'fr' ? 'fr' :
    geo === 'en' ? 'en' :
    geo === 'es' ? 'es' :
    geo === 'sw' ? 'sw' :
    'pt-PT';
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(code) || code;
  } catch {
    return code;
  }
}

function destinationByCode(code: string): { key: string; label: string; flag: string } | null {
  const iso = code.trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(iso)) return null;
  const known = DESTINATIONS.find((d) => d.key === iso);
  return known ? { key: known.key, label: known.label, flag: known.flag } : { key: iso, label: regionLabel(iso), flag: flagOf(iso) };
}

/**
 * Where a group is. `hostCode` is the row's community_groups.host_country_code: when the row
 * carries the field it decides — a code is the country, NULL is "no single country" — and the name
 * is not read. Without the field (undefined: a row from before the link) the name decides, as it
 * always did. Called with a country's own name (AdminLeadershipTab), it matches that name.
 */
export function matchDestinationCountry(
  groupName: string,
  hostCode?: string | null,
): { key: string; label: string; flag: string } | null {
  if (hostCode !== undefined) return hostCode ? destinationByCode(hostCode) : null;
  if (!groupName) return null;
  const normalized = normalize(groupName);
  const match = DESTINATIONS.find((d) => d.matchers.some((m) => normalized.endsWith(m)));
  return match ? { key: match.key, label: match.label, flag: match.flag } : null;
}

export function getDestinationLabel(key: string, uiLanguage?: string | null): string {
  if (/^[A-Z]{2}$/.test(key)) {
    const localized = regionLabel(key, uiLanguage);
    if (localized && localized !== key) return localized;
  }
  const dest = DESTINATIONS.find((d) => d.key === key);
  if (dest) {
    // Hardcoded labels are Portuguese; prefer the geo table when a UI language is set.
    if (uiLanguage) {
      const localized = regionLabel(dest.key, uiLanguage);
      if (localized) return localized;
    }
    return dest.label;
  }
  // A country linked in the database that the list above never needed (a newer group).
  return /^[A-Z]{2}$/.test(key) ? regionLabel(key, uiLanguage) : key;
}

/** Name to match against `countries.name` for this destination key, if any. */
export function getDestinationDbName(key: string): string | undefined {
  const dest = DESTINATIONS.find((d) => d.key === key);
  return dest ? (dest.dbName || dest.label) : undefined;
}

// Nationality demonym shown next to a group's own flag once it's nested under its
// destination country (e.g. "Angolanos em Portugal" -> "🇦🇴 Angolanos" under "Portugal").
// African UI locales pick the demonym map of that country's official language (ln → fr, umb → pt).
const NATIONALITY_LABELS_PT: Record<string, string> = {
  af: 'Afegãos',
  al: 'Albaneses',
  ao: 'Angolanos',
  bd: 'Bangladeshianos',
  bo: 'Bolivianos',
  br: 'Brasileiros',
  cd: 'Congoleses (RDC)',
  cg: 'Congoleses (Brazzaville)',
  ci: 'Marfinenses',
  cm: 'Camaroneses',
  cn: 'Chineses',
  co: 'Colombianos',
  cu: 'Cubanos',
  cv: 'Cabo-verdianos',
  dz: 'Argelinos',
  ec: 'Equatorianos',
  ee: 'Estonianos',
  er: 'Eritreus',
  es: 'Espanhóis',
  et: 'Etíopes',
  fr: 'Franceses',
  gh: 'Ganenses',
  gw: 'Guineenses',
  ht: 'Haitianos',
  id: 'Indonésios',
  in: 'Indianos',
  iq: 'Iraquianos',
  jp: 'Japoneses',
  ke: 'Quenianos',
  kh: 'Cambojanos',
  kr: 'Coreanos',
  ma: 'Marroquinos',
  mm: 'Mianmarenses',
  mx: 'Mexicanos',
  mz: 'Moçambicanos',
  ne: 'Nigerinos',
  ng: 'Nigerianos',
  ni: 'Nicaraguenses',
  np: 'Nepaleses',
  ph: 'Filipinos',
  pk: 'Paquistaneses',
  pl: 'Poloneses',
  ps: 'Palestinianos',
  pt: 'Portugueses',
  rs: 'Sérvios',
  ru: 'Russos',
  sd: 'Sudaneses',
  sk: 'Eslovacos',
  sn: 'Senegaleses',
  so: 'Somalis',
  st: 'Santomenses',
  sy: 'Sírios',
  tg: 'Togoleses',
  tr: 'Turcos',
  ua: 'Ucranianos',
  ug: 'Ugandeses',
  us: 'Americanos',
  ve: 'Venezuelanos',
  vn: 'Vietnamitas',
  za: 'Sul-Africanos',
};

const NATIONALITY_LABELS_FR: Record<string, string> = {
  af: 'Afghans',
  al: 'Albanais',
  ao: 'Angolais',
  bd: 'Bangladais',
  bo: 'Boliviens',
  br: 'Brésiliens',
  cd: 'Congolais (RDC)',
  cg: 'Congolais (Brazzaville)',
  ci: 'Ivoiriens',
  cm: 'Camerounais',
  cn: 'Chinois',
  co: 'Colombiens',
  cu: 'Cubains',
  cv: 'Cap-verdiens',
  dz: 'Algériens',
  ec: 'Équatoriens',
  ee: 'Estoniens',
  er: 'Érythréens',
  es: 'Espagnols',
  et: 'Éthiopiens',
  fr: 'Français',
  gh: 'Ghanéens',
  gw: 'Bissau-Guinéens',
  ht: 'Haïtiens',
  id: 'Indonésiens',
  in: 'Indiens',
  iq: 'Iraquiens',
  jp: 'Japonais',
  ke: 'Kényans',
  kh: 'Cambodgiens',
  kr: 'Coréens',
  ma: 'Marocains',
  mm: 'Birmans',
  mx: 'Mexicains',
  mz: 'Mozambicains',
  ne: 'Nigériens',
  ng: 'Nigérians',
  ni: 'Nicaraguayens',
  np: 'Népalais',
  ph: 'Philippins',
  pk: 'Pakistanais',
  pl: 'Polonais',
  ps: 'Palestiniens',
  pt: 'Portugais',
  rs: 'Serbes',
  ru: 'Russes',
  sd: 'Soudanais',
  sk: 'Slovaques',
  sn: 'Sénégalais',
  so: 'Somaliens',
  st: 'Santoméens',
  sy: 'Syriens',
  tg: 'Togolais',
  tr: 'Turcs',
  ua: 'Ukrainiens',
  ug: 'Ougandais',
  us: 'Américains',
  ve: 'Vénézuéliens',
  vn: 'Vietnamiens',
  za: 'Sud-Africains',
};

const NATIONALITY_LABELS_EN: Record<string, string> = {
  af: 'Afghans',
  al: 'Albanians',
  ao: 'Angolans',
  bd: 'Bangladeshis',
  bo: 'Bolivians',
  br: 'Brazilians',
  cd: 'Congolese (DRC)',
  cg: 'Congolese (Brazzaville)',
  ci: 'Ivorians',
  cm: 'Cameroonians',
  cn: 'Chinese',
  co: 'Colombians',
  cu: 'Cubans',
  cv: 'Cape Verdeans',
  dz: 'Algerians',
  ec: 'Ecuadorians',
  ee: 'Estonians',
  er: 'Eritreans',
  es: 'Spanish',
  et: 'Ethiopians',
  fr: 'French',
  gh: 'Ghanaians',
  gw: 'Bissau-Guineans',
  ht: 'Haitians',
  id: 'Indonesians',
  in: 'Indians',
  iq: 'Iraqis',
  jp: 'Japanese',
  ke: 'Kenyans',
  kh: 'Cambodians',
  kr: 'Koreans',
  ma: 'Moroccans',
  mm: 'Myanmar',
  mx: 'Mexicans',
  mz: 'Mozambicans',
  ne: 'Nigeriens',
  ng: 'Nigerians',
  ni: 'Nicaraguans',
  np: 'Nepalis',
  ph: 'Filipinos',
  pk: 'Pakistanis',
  pl: 'Poles',
  ps: 'Palestinians',
  pt: 'Portuguese',
  rs: 'Serbians',
  ru: 'Russians',
  sd: 'Sudanese',
  sk: 'Slovaks',
  sn: 'Senegalese',
  so: 'Somalis',
  st: 'São Toméans',
  sy: 'Syrians',
  tg: 'Togolese',
  tr: 'Turks',
  ua: 'Ukrainians',
  ug: 'Ugandans',
  us: 'Americans',
  ve: 'Venezuelans',
  vn: 'Vietnamese',
  za: 'South Africans',
};

export function getNationalityLabel(
  countryCode: string | null | undefined,
  uiLanguage?: string | null,
): string {
  if (!countryCode) return '';
  const code = countryCode.toLowerCase();
  const official = officialGeoLanguage(uiLanguage);
  const map =
    official === 'fr' ? NATIONALITY_LABELS_FR :
    official === 'en' ? NATIONALITY_LABELS_EN :
    NATIONALITY_LABELS_PT;
  return map[code] || NATIONALITY_LABELS_PT[code] || countryCode.toUpperCase();
}
