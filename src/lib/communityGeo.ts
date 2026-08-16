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
  ao: 'Angolanos',
  br: 'Brasileiros',
  cd: 'Congoleses (RDC)',
  cg: 'Congoleses (Brazzaville)',
  cn: 'Chineses',
  cu: 'Cubanos',
  cv: 'Cabo-verdianos',
  gw: 'Guineenses',
  in: 'Indianos',
  ke: 'Quenianos',
  ma: 'Marroquinos',
  mx: 'Mexicanos',
  mz: 'Moçambicanos',
  ng: 'Nigerianos',
  pt: 'Portugueses',
  st: 'Santomenses',
  za: 'Sul-Africanos',
};

export function getNationalityLabel(countryCode: string | null | undefined): string {
  if (!countryCode) return '';
  const code = countryCode.toLowerCase();
  return NATIONALITY_LABELS[code] || countryCode.toUpperCase();
}
