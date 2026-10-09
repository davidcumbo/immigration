/**
 * Every passport stamp of the platform, one entry per stamp, by code (ISO 3166 alpha-2, or EU,
 * APPROVED, VISA-STAMPS) and by its country's name in Portuguese — the owner's stamp folder
 * (2026-10-09: "sempre que eu precisar de carimbo, mando buscar lá"). Drawn by PassportStamp; the
 * list, with each one's shape and colour, is in README.md beside this file.
 *
 * Each is written in its own country's language and inked in its own colour, its lettering white.
 * Africa's (`africa: true`) are the platform's own, drawn bigger where they appear together.
 */
export type StampKind =
  | 'hexWide'
  | 'tri'
  | 'square'
  | 'square2'
  | 'band'
  | 'ring'
  | 'stars'
  | 'oval'
  | 'dashed'
  | 'hexTall'
  | 'roundSquare'
  | 'ticket'
  | 'rect'
  | 'circle'
  | 'label';
export type DateStyle = 'mon' | 'slash' | 'dot' | 'space';
export type IconKind = 'plane' | 'ship' | 'car' | 'crescent' | 'star';

export interface StampSpec {
  /** ISO 3166 alpha-2 (EU for the Union; APPROVED and VISA-STAMPS for the two word stamps). */
  code: string;
  /** The country, in Portuguese. */
  country: string;
  kind: StampKind;
  /** Template variant: tri band|plain, oval planes|globes, hexTall plane|emblem, rect depart|stripes. */
  v?: string;
  ink: string;
  /** Second ink: the bars of Romania's date, Ukraine's signature, the US outline. */
  ink2?: string;
  lang: string;
  name: string;
  name2?: string;
  top?: string;
  sub?: string;
  sub2?: string;
  entry?: string;
  city?: string;
  codes?: [string, string?];
  num?: string;
  hand?: string;
  strike?: string;
  labels?: [string, string];
  inOut?: [string, string?];
  ring?: string;
  map?: string;
  date?: DateStyle;
  handDate?: boolean;
  icon?: IconKind;
  sign?: boolean;
  eu?: boolean;
  africa?: boolean;
  /** i18n key: the two plain word stamps of the sheet, in the reader's language. */
  label?: string;
}

/* ── The stamps ─────────────────────────────────────────────────────────────────────────── */

export const AFRICAN_STAMPS: StampSpec[] = [
  { code: 'AO', country: 'Angola', kind: 'hexWide', africa: true, ink: '#ff6159', lang: 'pt-AO', top: 'REPÚBLICA DE ANGOLA', name: 'ANGOLA', sub: 'CONTROLO DE FRONTEIRA', codes: ['LAD', 'FNLU'], icon: 'plane', sign: true, map: 'AO' },
  { code: 'CD', country: 'RD Congo', kind: 'ring', africa: true, ink: '#4fb3e9', lang: 'fr-CD', ring: 'RÉPUBLIQUE DÉMOCRATIQUE DU CONGO', name: 'RD CONGO', codes: ['FIH', 'KIN'], sign: true, map: 'CD' },
  { code: 'ZA', country: 'África do Sul', kind: 'square2', africa: true, ink: '#3fbf7a', lang: 'en-ZA', top: 'REPUBLIC OF SOUTH AFRICA', sub: 'IMMIGRATION OFFICER', num: '(4127)', name: 'JOHANNESBURG', hand: 'admitted' },
  { code: 'NA', country: 'Namíbia', kind: 'oval', v: 'planes', africa: true, ink: '#4f8fe0', lang: 'en-NA', city: 'WINDHOEK', sub: 'HOSEA KUTAKO AIRPORT', name: 'NAMIBIA', codes: ['WDH', 'ERS'], inOut: ['IN', 'OUT'], map: 'NA' },
  { code: 'ET', country: 'Etiópia', kind: 'tri', v: 'plain', africa: true, ink: '#3fbf7a', lang: 'am-ET', city: 'አዲስ አበባ', sub: 'ኢሚግሬሽን', name: 'ኢትዮጵያ', icon: 'plane', date: 'slash', sign: true },
  { code: 'MZ', country: 'Moçambique', kind: 'band', africa: true, ink: '#ff8a4c', lang: 'pt-MZ', entry: 'CHEGADA', sub: 'AEROPORTO INTERNACIONAL DE MAPUTO', name: 'MOÇAMBIQUE', city: 'MAPUTO', codes: ['MPM'], date: 'slash', map: 'MZ' },
  { code: 'SN', country: 'Senegal', kind: 'circle', africa: true, ink: '#3fbf7a', lang: 'fr-SN', entry: 'ARRIVÉE', name: 'SÉNÉGAL', handDate: true, sub: 'AÉROPORT BLAISE DIAGNE', codes: ['GOBD - 1204'], map: 'SN' },
  { code: 'KE', country: 'Quénia', kind: 'dashed', africa: true, ink: '#e0457f', lang: 'sw-KE', codes: ['IATA: NBO', 'ICAO: HKJK'], top: 'JAMHURI YA KENYA', name: 'NAIROBI', entry: 'KUWASILI' },
  { code: 'MA', country: 'Marrocos', kind: 'hexTall', v: 'emblem', africa: true, ink: '#ff6159', lang: 'ar-MA', name: 'المغرب', name2: 'مطار محمد الخامس', codes: ['CMN', 'GMMN'], entry: 'دخول', icon: 'star' },
  { code: 'NG', country: 'Nigéria', kind: 'rect', v: 'depart', africa: true, ink: '#3fbf7a', lang: 'en-NG', entry: 'ARRIVAL', name: 'NIGERIA', handDate: true, codes: ['IATA: LOS', 'ICAO: DNMM'], map: 'NG' },
  { code: 'CV', country: 'Cabo Verde', kind: 'oval', v: 'planes', africa: true, ink: '#4f8fe0', lang: 'pt-CV', city: 'PRAIA', sub: 'CONTROLO DE FRONTEIRA', name: 'CABO VERDE', codes: ['RAI', 'SID'], inOut: ['ENTRADA', 'SAÍDA'], map: 'CV' },
  { code: 'GH', country: 'Gana', kind: 'roundSquare', africa: true, ink: '#c97b4f', lang: 'en-GH', entry: 'ARRIVAL', top: 'WELCOME TO THE REPUBLIC OF', name: 'GHANA', labels: ['TIME:', 'DATE:'], strike: 'DEPARTURE', date: 'slash', map: 'GH' },
  { code: 'BF', country: 'Burkina Faso', kind: 'ticket', africa: true, ink: '#ff6159', lang: 'fr-BF', inOut: ['ENTRÉE/SORTIE'], top: 'BIENVENUE AU', name: 'BURKINA FASO', sub: 'AÉROPORT INTERNATIONAL DE OUAGADOUGOU', entry: 'ARRIVÉE', date: 'slash' },
];

export const WORLD_STAMPS: StampSpec[] = [
  { code: 'ES', country: 'Espanha', kind: 'hexWide', ink: '#4fb3d9', lang: 'es-ES', top: 'REINO DE ESPAÑA', name: 'ESPAÑA', sub: 'CONTROL TURÍSTICO', eu: true, icon: 'car', sign: true, map: 'ES' },
  { code: 'GR', country: 'Grécia', kind: 'tri', v: 'band', ink: '#4a9be0', lang: 'el-GR', entry: 'ΑΝΑΧΩΡΗΣΗ', top: 'ΕΠΙΒΕΒΑΙΩΣΗ ΚΑΤΑΧΩΡΙΣΗΣ', name: 'ΕΛΛΑΔΑ', sub: 'ΛΙΜΑΝΙ ΠΕΙΡΑΙΑ', codes: ['ΠΥΛΗ: Α, Β, Γ'], icon: 'ship' },
  { code: 'RU', country: 'Rússia', kind: 'square', ink: '#e0457f', lang: 'ru-RU', name: 'РОССИЯ', sub: 'ИММИГРАЦИЯ', city: 'МОСКВА', entry: 'ПРИБЫТИЕ' },
  { code: 'GB', country: 'Reino Unido', kind: 'square2', ink: '#c97b4f', lang: 'en-GB', top: 'UNITED KINGDOM', sub: 'IMMIGRATION OFFICER', num: '(5028)', name: 'HEATHROW', hand: 'approved' },
  { code: 'DE', country: 'Alemanha', kind: 'band', ink: '#cfd2d6', lang: 'de-DE', entry: 'ANKUNFT', sub: 'FLUGHAFEN BERLIN BRANDENBURG', name: 'DEUTSCHLAND', city: 'BERLIN', codes: ['BER'], date: 'dot', map: 'DE' },
  { code: 'BE', country: 'Bélgica', kind: 'ring', ink: '#f0508f', lang: 'fr-BE', ring: 'ROYAUME DE BELGIQUE ✦ KONINKRIJK BELGIË', name: 'BELGIQUE', codes: ['BRU', 'ZAV'], sign: true, map: 'BE' },
  { code: 'RO', country: 'Roménia', kind: 'dashed', ink: '#cfd2d6', ink2: '#ff6159', lang: 'ro-RO', codes: ['IATA: OTP', 'ICAO: LROP'], top: 'ROMÂNIA', name: 'BUCUREȘTI', entry: 'SOSIRE' },
  { code: 'TR', country: 'Turquia', kind: 'hexTall', v: 'emblem', ink: '#ff6159', lang: 'tr-TR', name: 'TÜRKİYE', name2: 'CUMHURİYETİ', codes: ['0256', 'R280'], entry: 'VİZE', icon: 'crescent', map: 'TR' },
  { code: 'IT', country: 'Itália', kind: 'oval', v: 'planes', ink: '#3fbf7a', lang: 'it-IT', city: 'MILANO', sub: 'CONTROLLO AEROPORTUALE', name: 'ITALIA', codes: ['MXP', 'LIN'], inOut: ['ENTRATA', 'USCITA'], map: 'IT' },
  { code: 'PT', country: 'Portugal', kind: 'hexTall', v: 'plane', ink: '#4f8fe0', lang: 'pt-PT', codes: ['IATA: LIS', 'ICAO: LPPT'], name: 'PORTUGAL', sub: 'LISBOA PORTELA', sub2: 'AEROPORTO', date: 'space', map: 'PT' },
  { code: 'AT', country: 'Áustria', kind: 'rect', v: 'stripes', ink: '#a66be0', lang: 'de-AT', top: 'REPUBLIK', name: 'ÖSTERREICH', entry: 'ANGEKOMMEN', date: 'dot', map: 'AT' },
  { code: 'EU', country: 'União Europeia', kind: 'stars', ink: '#4f8fe8', lang: 'en', name: 'EU', entry: 'VISA FREE' },
  { code: 'CH', country: 'Suíça', kind: 'roundSquare', ink: '#f06fa0', lang: 'de-CH', entry: 'AUSREISE', top: 'WILLKOMMEN IN DER', name: 'SCHWEIZ', labels: ['ZEIT:', 'DATUM:'], strike: 'EINREISE', date: 'dot', map: 'CH' },
  { code: 'FR', country: 'França', kind: 'ticket', ink: '#d8507a', lang: 'fr-FR', inOut: ['ENTRÉE/SORTIE'], top: 'BIENVENUE EN', name: 'FRANCE', sub: 'AÉROPORT PARIS-CHARLES DE GAULLE', entry: 'ARRIVÉE', date: 'slash' },
  { code: 'NL', country: 'Países Baixos', kind: 'circle', ink: '#ff8a4c', lang: 'nl-NL', entry: 'AANKOMST', name: 'NEDERLAND', handDate: true, sub: 'LUCHTHAVEN SCHIPHOL', codes: ['EHAM - 1202'], map: 'NL' },
  { code: 'PL', country: 'Polónia', kind: 'rect', v: 'depart', ink: '#ff6159', lang: 'pl-PL', entry: 'WYJAZD', name: 'POLSKA', handDate: true, codes: ['IATA: WAW', 'ICAO: EPWA'], map: 'PL' },
  { code: 'UA', country: 'Ucrânia', kind: 'tri', v: 'plain', ink: '#3fbf7a', ink2: '#f06fa0', lang: 'uk-UA', city: 'КИЇВ', sub: 'ПРИКОРДОННИЙ КОНТРОЛЬ', name: 'УКРАЇНА', icon: 'plane', sign: true },
  { code: 'SE', country: 'Suécia', kind: 'oval', v: 'globes', ink: '#a77be6', lang: 'sv-SE', entry: 'UTRESA', top: 'KONUNGARIKET SVERIGE', name: 'SVERIGE', city: 'STOCKHOLM', date: 'slash', map: 'SE' },
  { code: 'AR', country: 'Argentina', kind: 'tri', v: 'plain', ink: '#3fbf7a', lang: 'es-AR', city: 'BUENOS AIRES', sub: 'MIGRACIONES', name: 'ARGENTINA', icon: 'plane' },
  { code: 'PK', country: 'Paquistão', kind: 'tri', v: 'plain', ink: '#3fbf7a', lang: 'en-PK', city: 'ISLAMABAD', sub: 'IMMIGRATION', name: 'PAKISTAN', icon: 'crescent' },
  { code: 'AU', country: 'Austrália', kind: 'oval', v: 'planes', ink: '#8f7be6', lang: 'en-AU', city: 'SYDNEY', sub: 'AUSTRALIAN BORDER FORCE', name: 'AUSTRALIA', codes: ['SYD', 'MEL'], inOut: ['ARRIVAL', 'DEPARTURE'], map: 'AU' },
  { code: 'BD', country: 'Bangladesh', kind: 'rect', v: 'stripes', ink: '#cfd2d6', lang: 'bn-BD', top: 'গণপ্রজাতন্ত্রী বাংলাদেশ', name: 'ঢাকা', entry: 'আগমন', date: 'dot', map: 'BD' },
  { code: 'AE', country: 'Emirados Árabes Unidos', kind: 'square2', ink: '#4f9be0', lang: 'ar-AE', top: 'الإمارات العربية المتحدة', sub: 'الهجرة', num: '(2207)', name: 'دبي', hand: 'وصول', date: 'slash', map: 'AE' },
  { code: 'CL', country: 'Chile', kind: 'oval', v: 'planes', ink: '#6f8fe0', lang: 'es-CL', city: 'SANTIAGO', sub: 'POLICÍA DE INVESTIGACIONES', name: 'CHILE', codes: ['SCL', 'PMC'], inOut: ['ENTRADA', 'SALIDA'], map: 'CL' },
  { code: 'PH', country: 'Filipinas', kind: 'circle', ink: '#c97b4f', lang: 'fil-PH', entry: 'PAGDATING', name: 'PILIPINAS', handDate: true, sub: 'PALIPARANG NINOY AQUINO', codes: ['RPLL - 0915'], map: 'PH' },
  { code: 'IN', country: 'Índia', kind: 'roundSquare', ink: '#ff7a45', lang: 'hi-IN', entry: 'आगमन', top: 'भारत में आपका स्वागत है', name: 'भारत', labels: ['समय:', 'दिनांक:'], strike: 'प्रस्थान', date: 'slash' },
  { code: 'ID', country: 'Indonésia', kind: 'hexTall', v: 'plane', ink: '#4f9be0', lang: 'id-ID', codes: ['IATA: CGK', 'ICAO: WIII'], name: 'INDONESIA', sub: 'BANDARA SOEKARNO-HATTA', sub2: 'IMIGRASI', date: 'space', map: 'ID' },
  { code: 'US', country: 'Estados Unidos', kind: 'square2', ink: '#ff6159', ink2: '#4f8fe0', lang: 'en-US', top: 'UNITED STATES', sub: 'CUSTOMS AND BORDER PROTECTION', num: '(3104)', name: 'USA', hand: 'admitted', map: 'US' },
  { code: 'MX', country: 'México', kind: 'hexWide', ink: '#4f8fe0', lang: 'es-MX', top: 'ESTADOS UNIDOS MEXICANOS', name: 'MÉXICO', sub: 'CONTROL MIGRATORIO', codes: ['MEX', 'CUN'], icon: 'car', sign: true, map: 'MX' },
  { code: 'CO', country: 'Colômbia', kind: 'square', ink: '#a77be6', lang: 'es-CO', name: 'COLOMBIA', sub: 'MIGRACIÓN', city: 'BOGOTÁ', entry: 'ENTRADA', map: 'CO' },
  { code: 'PE', country: 'Peru', kind: 'oval', v: 'planes', ink: '#a66be0', lang: 'es-PE', city: 'LIMA', sub: 'MIGRACIONES', name: 'PERÚ', codes: ['LIM', 'CUZ'], inOut: ['ENTRADA', 'SALIDA'], map: 'PE' },
  { code: 'VE', country: 'Venezuela', kind: 'rect', v: 'depart', ink: '#f0508f', lang: 'es-VE', entry: 'ENTRADA', name: 'VENEZUELA', handDate: true, codes: ['IATA: CCS', 'ICAO: SVMI'] },
  { code: 'BR', country: 'Brasil', kind: 'rect', v: 'stripes', ink: '#ff8a4c', lang: 'pt-BR', top: 'REPÚBLICA FEDERATIVA DO', name: 'BRASIL', entry: 'ENTRADA', date: 'slash', map: 'BR' },
  { code: 'CN', country: 'China', kind: 'square2', ink: '#ff6159', lang: 'zh-CN', top: '中华人民共和国', sub: '出入境边防检查', num: '(0127)', name: '北京', hand: '入境', date: 'dot' },
  { code: 'CA', country: 'Canadá', kind: 'circle', ink: '#4fb3d9', lang: 'en-CA', entry: 'ARRIVÉE · ARRIVAL', name: 'CANADA', handDate: true, sub: 'TORONTO PEARSON', codes: ['CYYZ - 0412'], map: 'CA' },
  { code: 'APPROVED', country: 'Aprovado', kind: 'label', ink: '#4f8fe0', lang: '', name: '', label: 'storyEndStampApproved' },
  { code: 'VISA-STAMPS', country: 'Carimbos de visto', kind: 'label', v: 'double', ink: '#6f8fe0', lang: '', name: '', label: 'storyEndStampVisas' },
];

/** All of them: Africa's first. */
export const STAMPS: StampSpec[] = [...AFRICAN_STAMPS, ...WORLD_STAMPS];

/** One stamp by its code ("AO") or its country's name ("Angola"), any case. */
export function findStamp(key: string): StampSpec | undefined {
  const k = key.trim().toLowerCase();
  return STAMPS.find((s) => s.code.toLowerCase() === k || s.country.toLowerCase() === k);
}
