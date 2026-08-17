// Derives "country of residence" grouping for community_groups purely from the
// existing free-text `name` column (e.g. "Angolanos em Portugal", "Indians in USA").
// There is no destination-country column in the DB — every seeded group name ends
// with its destination phrase, so matching is done by normalized SUFFIX check.
// If a new nationality/group naming convention is ever introduced that doesn't end
// with one of these phrases, it will simply fall into the OTHER bucket below.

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

export function matchDestinationCountry(groupName: string): { key: string; label: string; flag: string } | null {
  if (!groupName) return null;
  const normalized = normalize(groupName);
  const match = DESTINATIONS.find((d) => d.matchers.some((m) => normalized.endsWith(m)));
  return match ? { key: match.key, label: match.label, flag: match.flag } : null;
}

export function getDestinationLabel(key: string): string {
  const dest = DESTINATIONS.find((d) => d.key === key);
  return dest?.label || key;
}

/** Name to match against `countries.name` for this destination key, if any. */
export function getDestinationDbName(key: string): string | undefined {
  const dest = DESTINATIONS.find((d) => d.key === key);
  return dest ? (dest.dbName || dest.label) : undefined;
}

// Nationality demonym shown next to a group's own flag once it's nested under its
// destination country (e.g. "Angolanos em Portugal" -> "🇦🇴 Angolanos" under "Portugal").
const NATIONALITY_LABELS: Record<string, string> = {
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

export function getNationalityLabel(countryCode: string | null | undefined): string {
  if (!countryCode) return '';
  const code = countryCode.toLowerCase();
  return NATIONALITY_LABELS[code] || countryCode.toUpperCase();
}
