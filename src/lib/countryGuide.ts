import { COUNTRY_FACTS } from './geo/countryFacts.generated';
import type { CountryFacts } from './geo/countryFactsTypes';
import type { GeoContinent, GeoLanguage } from './geo/types';

/**
 * The Destinos page's knowledge of a country (the owner, 2026-10-29: "devem ser países reais do
 * ISO ... de forma profissional e bem detalhada com algumas sugestões ou recomendações para
 * emigrantes"):
 *
 *  - the FACTS of every country of the platform's ISO list (countryFacts.generated.ts);
 *  - the agreements that change how someone may move there (EU, EEA, Schengen, CPLP, Mercosur,
 *    CCG/GCC, CEDEAO/ECOWAS, SADC) — curated lists, checked in October 2026;
 *  - the OFFICIAL immigration portals we know for certain — no aggregator, no agency;
 *  - the recommendations, built from those facts, in the reader's language.
 *
 * Only facts and advice that hold for the country as a whole: no salary, "success rate", ranking or
 * safety mark, which change or are opinions. The page sends the reader to the official portal and
 * the consulate for anything that decides a visa.
 */

export type { CountryFacts };

/** The translation keys of the platform's five continents. */
export const CONTINENT_LABEL: Readonly<Record<GeoContinent, string>> = {
  africa: 'geoContinentAfrica', america: 'geoContinentAmerica', asia: 'geoContinentAsia',
  europe: 'geoContinentEurope', oceania: 'geoContinentOceania',
};

/** A country's flag emoji, built from its code — the stand-in when the flag image cannot load. */
export function flagEmoji(code: string): string {
  const iso = code.toUpperCase();
  return /^[A-Z]{2}$/.test(iso) ? String.fromCodePoint(...[...iso].map((letter) => 0x1f1e6 + letter.charCodeAt(0) - 65)) : '🌍';
}

export function countryFacts(code: string | null | undefined): CountryFacts | null {
  return code ? COUNTRY_FACTS[code.toUpperCase()] ?? null : null;
}

// ── Agreements ─────────────────────────────────────────────────────────────────────────────────

export type BlocId = 'eu' | 'eea' | 'efta' | 'schengen' | 'cplp' | 'mercosur' | 'mercosurAssociate' | 'gcc' | 'ecowas' | 'sadc';

const EU = ['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE', 'IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'];
/** Bulgaria and Romania in full since 1 January 2025; Cyprus and Ireland are EU but not Schengen. */
const SCHENGEN = ['AT', 'BE', 'BG', 'HR', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IS', 'IT', 'LV', 'LI', 'LT', 'LU', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE', 'CH'];

export const BLOCS: Readonly<Record<BlocId, readonly string[]>> = {
  eu: EU,
  eea: [...EU, 'IS', 'LI', 'NO'],
  /** Switzerland: free movement with the EU/EEA by bilateral agreement, outside the EEA. */
  efta: ['CH'],
  schengen: SCHENGEN,
  cplp: ['AO', 'BR', 'CV', 'GW', 'GQ', 'MZ', 'PT', 'ST', 'TL'],
  /** States Parties in force (Venezuela is suspended). */
  mercosur: ['AR', 'BO', 'BR', 'PY', 'UY'],
  /** Associated States that apply the Mercosur Residence Agreement. */
  mercosurAssociate: ['CL', 'CO', 'EC', 'PE'],
  gcc: ['AE', 'BH', 'KW', 'OM', 'QA', 'SA'],
  /** After Burkina Faso, Mali and Niger left in January 2025. */
  ecowas: ['BJ', 'CV', 'CI', 'GM', 'GH', 'GN', 'GW', 'LR', 'NG', 'SN', 'SL', 'TG'],
  sadc: ['AO', 'BW', 'KM', 'CD', 'SZ', 'LS', 'MG', 'MW', 'MU', 'MZ', 'NA', 'SC', 'ZA', 'TZ', 'ZM', 'ZW'],
};

export function countryBlocs(code: string): BlocId[] {
  const upper = code.toUpperCase();
  return (Object.keys(BLOCS) as BlocId[]).filter((bloc) => BLOCS[bloc].includes(upper));
}

// ── Official portals ───────────────────────────────────────────────────────────────────────────

export interface OfficialPortal { label: string; url: string }

/** Government sites only. A country absent here is sent to its embassy or consulate. */
const PORTALS: Readonly<Record<string, readonly OfficialPortal[]>> = {
  PT: [{ label: 'Vistos — MNE', url: 'https://vistos.mne.gov.pt' }, { label: 'AIMA', url: 'https://aima.gov.pt' }],
  ES: [{ label: 'Ministerio de Asuntos Exteriores', url: 'https://www.exteriores.gob.es' }],
  FR: [{ label: 'France-Visas', url: 'https://france-visas.gouv.fr' }],
  DE: [{ label: 'Make it in Germany', url: 'https://www.make-it-in-germany.com' }, { label: 'Auswärtiges Amt', url: 'https://www.auswaertiges-amt.de' }],
  IT: [{ label: 'Visto per l\'Italia', url: 'https://vistoperitalia.esteri.it' }],
  NL: [{ label: 'IND', url: 'https://ind.nl' }],
  BE: [{ label: 'Office des Étrangers', url: 'https://dofi.ibz.be' }],
  AT: [{ label: 'Migration.gv.at', url: 'https://www.migration.gv.at' }],
  CH: [{ label: 'SEM', url: 'https://www.sem.admin.ch' }],
  IE: [{ label: 'Irish Immigration', url: 'https://www.irishimmigration.ie' }],
  SE: [{ label: 'Migrationsverket', url: 'https://www.migrationsverket.se' }],
  NO: [{ label: 'UDI', url: 'https://www.udi.no' }],
  DK: [{ label: 'New to Denmark', url: 'https://www.nyidanmark.dk' }],
  FI: [{ label: 'Migri', url: 'https://migri.fi' }],
  PL: [{ label: 'Urząd do Spraw Cudzoziemców', url: 'https://www.gov.pl/web/udsc' }],
  GB: [{ label: 'GOV.UK — Visas and immigration', url: 'https://www.gov.uk/browse/visas-immigration' }],
  US: [{ label: 'travel.state.gov', url: 'https://travel.state.gov' }, { label: 'USCIS', url: 'https://www.uscis.gov' }],
  CA: [{ label: 'IRCC — Canada.ca', url: 'https://www.canada.ca/en/immigration-refugees-citizenship.html' }],
  AU: [{ label: 'Home Affairs', url: 'https://immi.homeaffairs.gov.au' }],
  NZ: [{ label: 'Immigration New Zealand', url: 'https://www.immigration.govt.nz' }],
  JP: [{ label: 'Immigration Services Agency', url: 'https://www.moj.go.jp/isa/' }],
  KR: [{ label: 'Korea Visa Portal', url: 'https://www.visa.go.kr' }, { label: 'HiKorea', url: 'https://www.hikorea.go.kr' }],
  SG: [{ label: 'ICA', url: 'https://www.ica.gov.sg' }, { label: 'Ministry of Manpower', url: 'https://www.mom.gov.sg' }],
  MY: [{ label: 'Jabatan Imigresen', url: 'https://www.imi.gov.my' }],
  TH: [{ label: 'Thai e-Visa', url: 'https://www.thaievisa.go.th' }],
  IN: [{ label: 'Indian Visa Online', url: 'https://indianvisaonline.gov.in' }],
  CN: [{ label: 'National Immigration Administration', url: 'https://www.nia.gov.cn' }],
  AE: [{ label: 'ICP', url: 'https://icp.gov.ae' }, { label: 'u.ae', url: 'https://u.ae' }],
  SA: [{ label: 'KSA Visa', url: 'https://visa.mofa.gov.sa' }],
  TR: [{ label: 'Göç İdaresi', url: 'https://www.goc.gov.tr' }, { label: 'e-Visa', url: 'https://www.evisa.gov.tr' }],
  IL: [{ label: 'Population and Immigration Authority', url: 'https://www.gov.il/en/departments/population_and_immigration_authority' }],
  BR: [{ label: 'Itamaraty — Vistos', url: 'https://www.gov.br/mre/pt-br' }],
  AR: [{ label: 'Migraciones', url: 'https://www.argentina.gob.ar/interior/migraciones' }],
  CL: [{ label: 'Servicio Nacional de Migraciones', url: 'https://serviciomigraciones.cl' }],
  CO: [{ label: 'Migración Colombia', url: 'https://www.migracioncolombia.gov.co' }],
  MX: [{ label: 'Instituto Nacional de Migración', url: 'https://www.gob.mx/inm' }],
  PA: [{ label: 'Servicio Nacional de Migración', url: 'https://www.migracion.gob.pa' }],
  CR: [{ label: 'Dirección General de Migración', url: 'https://www.migracion.go.cr' }],
};

/** The EU's own portal for anyone moving to an EU country from outside it. */
export const EU_IMMIGRATION_PORTAL: OfficialPortal = { label: 'EU Immigration Portal', url: 'https://immigration-portal.ec.europa.eu' };

export function officialPortals(code: string): OfficialPortal[] {
  const upper = code.toUpperCase();
  const own = [...(PORTALS[upper] ?? [])];
  if (BLOCS.eu.includes(upper)) own.push(EU_IMMIGRATION_PORTAL);
  return own;
}

// ── Names in the reader's language ─────────────────────────────────────────────────────────────

const INTL_LOCALE: Record<GeoLanguage, string> = { pt: 'pt-PT', en: 'en', es: 'es', fr: 'fr', sw: 'sw' };

function displayName(type: 'language' | 'currency', code: string, language: GeoLanguage): string | null {
  try {
    const name = new Intl.DisplayNames([INTL_LOCALE[language]], { type, fallback: 'code' }).of(code);
    return name && name.toLowerCase() !== code.toLowerCase() ? name : null;
  } catch {
    return null;
  }
}

function capitalize(text: string): string {
  return text ? text.charAt(0).toLocaleUpperCase() + text.slice(1) : text;
}

export function capitalName(facts: CountryFacts, language: GeoLanguage): string | null {
  if (!facts.capital) return null;
  return language === 'en' ? facts.capital : facts.capitalNames?.[language] ?? facts.capital;
}

/** Capitalized for a list of facts ("Português"); as written in a sentence otherwise ("português"). */
export function languageNames(facts: CountryFacts, language: GeoLanguage, inSentence = false): string[] {
  return facts.languages.map(([code, english]) => {
    const name = displayName('language', code, language) ?? english;
    return inSentence ? name : capitalize(name);
  });
}

export function currencyNames(facts: CountryFacts, language: GeoLanguage, inSentence = false): string[] {
  return facts.currencies.map(([code, symbol]) => {
    const name = displayName('currency', code, language);
    const label = name ? (inSentence ? name : capitalize(name)) : code;
    return symbol && symbol !== code ? `${label} (${code}, ${symbol})` : `${label} (${code})`;
  });
}

/** A list in the reader's language: "português, inglês e francês". */
export function joinList(items: string[], language: GeoLanguage): string {
  try {
    return new Intl.ListFormat(INTL_LOCALE[language], { style: 'long', type: 'conjunction' }).format(items);
  } catch {
    return items.join(', ');
  }
}

const SUBREGIONS: Readonly<Record<string, Record<GeoLanguage, string>>> = {
  'Caribbean': { pt: 'Caraíbas', en: 'Caribbean', es: 'Caribe', fr: 'Caraïbes', sw: 'Karibiani' },
  'Southern Asia': { pt: 'Ásia do Sul', en: 'Southern Asia', es: 'Asia meridional', fr: 'Asie du Sud', sw: 'Asia Kusini' },
  'Middle Africa': { pt: 'África Central', en: 'Middle Africa', es: 'África central', fr: 'Afrique centrale', sw: 'Afrika ya Kati' },
  'Northern Europe': { pt: 'Europa do Norte', en: 'Northern Europe', es: 'Europa septentrional', fr: 'Europe du Nord', sw: 'Ulaya Kaskazini' },
  'Southeast Europe': { pt: 'Europa do Sudeste', en: 'Southeast Europe', es: 'Europa sudoriental', fr: 'Europe du Sud-Est', sw: 'Ulaya Kusini-Mashariki' },
  'Southern Europe': { pt: 'Europa do Sul', en: 'Southern Europe', es: 'Europa meridional', fr: 'Europe du Sud', sw: 'Ulaya Kusini' },
  'Western Asia': { pt: 'Ásia Ocidental', en: 'Western Asia', es: 'Asia occidental', fr: 'Asie de l\'Ouest', sw: 'Asia Magharibi' },
  'South America': { pt: 'América do Sul', en: 'South America', es: 'América del Sur', fr: 'Amérique du Sud', sw: 'Amerika Kusini' },
  'Polynesia': { pt: 'Polinésia', en: 'Polynesia', es: 'Polinesia', fr: 'Polynésie', sw: 'Polinesia' },
  'Australia and New Zealand': { pt: 'Austrália e Nova Zelândia', en: 'Australia and New Zealand', es: 'Australia y Nueva Zelanda', fr: 'Australie et Nouvelle-Zélande', sw: 'Australia na Nyuzilandi' },
  'Central Europe': { pt: 'Europa Central', en: 'Central Europe', es: 'Europa central', fr: 'Europe centrale', sw: 'Ulaya ya Kati' },
  'Eastern Africa': { pt: 'África Oriental', en: 'Eastern Africa', es: 'África oriental', fr: 'Afrique de l\'Est', sw: 'Afrika Mashariki' },
  'Western Europe': { pt: 'Europa Ocidental', en: 'Western Europe', es: 'Europa occidental', fr: 'Europe de l\'Ouest', sw: 'Ulaya Magharibi' },
  'Western Africa': { pt: 'África Ocidental', en: 'Western Africa', es: 'África occidental', fr: 'Afrique de l\'Ouest', sw: 'Afrika Magharibi' },
  'Eastern Europe': { pt: 'Europa de Leste', en: 'Eastern Europe', es: 'Europa oriental', fr: 'Europe de l\'Est', sw: 'Ulaya Mashariki' },
  'Central America': { pt: 'América Central', en: 'Central America', es: 'América Central', fr: 'Amérique centrale', sw: 'Amerika ya Kati' },
  'North America': { pt: 'América do Norte', en: 'North America', es: 'América del Norte', fr: 'Amérique du Nord', sw: 'Amerika Kaskazini' },
  'South-Eastern Asia': { pt: 'Sudeste Asiático', en: 'South-Eastern Asia', es: 'Sudeste asiático', fr: 'Asie du Sud-Est', sw: 'Asia Kusini-Mashariki' },
  'Southern Africa': { pt: 'África Austral', en: 'Southern Africa', es: 'África austral', fr: 'Afrique australe', sw: 'Kusini mwa Afrika' },
  'Eastern Asia': { pt: 'Ásia Oriental', en: 'Eastern Asia', es: 'Asia oriental', fr: 'Asie de l\'Est', sw: 'Asia Mashariki' },
  'Northern Africa': { pt: 'Norte de África', en: 'Northern Africa', es: 'África septentrional', fr: 'Afrique du Nord', sw: 'Afrika Kaskazini' },
  'Melanesia': { pt: 'Melanésia', en: 'Melanesia', es: 'Melanesia', fr: 'Mélanésie', sw: 'Melanesia' },
  'Micronesia': { pt: 'Micronésia', en: 'Micronesia', es: 'Micronesia', fr: 'Micronésie', sw: 'Mikronesia' },
  'Central Asia': { pt: 'Ásia Central', en: 'Central Asia', es: 'Asia central', fr: 'Asie centrale', sw: 'Asia ya Kati' },
};

export function subregionName(facts: CountryFacts, language: GeoLanguage): string | null {
  return facts.subregion ? SUBREGIONS[facts.subregion]?.[language] ?? facts.subregion : null;
}

// ── The page's words ───────────────────────────────────────────────────────────────────────────

export interface CountryGuideText {
  tabsLabel: string; tabOverview: string; tabCommunity: string; tabTurismo: string;
  communityEmpty: string; communityEmptyHint: string; communityError: string; communitySeeAll: string; communityGroupsOf: string;
  turismoEmpty: string; turismoEmptyHint: string; turismoError: string;
  turismoVisitorsOne: string; turismoVisitorsMany: string; turismoVisitorsOf: string;
  mapLabel: string;
  sectionsNav: string; navEssentials: string; navAgreements: string; navGuide: string; navRecommendations: string; navSources: string; navHimmih: string;
  countriesCount: string; continentsCount: string; guideBadge: string; notFound: string; backToList: string;
  essentials: string; capital: string; noCapital: string; officialLanguages: string; currency: string; callingCode: string;
  /** Quick-fact label on the country hero (replaces calling code there). */
  visitors: string;
  internetDomain: string; area: string; region: string; landBorders: string; noLandBorders: string; landlocked: string;
  unMember: string; yes: string; no: string;
  agreements: string; noAgreements: string;
  blocs: Record<BlocId, { name: string; body: string }>;
  practicalGuide: string; practicalGuideNote: string;
  costOfLiving: string; monthlySingle: string; monthlyFamily: string; rentCenter: string; rentOutside: string;
  visas: string; visaTypes: string; visaDifficulty: string; processingTime: string; firstSteps: string;
  work: string; jobMarket: string; inDemand: string; salaryRange: string; workLanguage: string;
  housing: string; housingAccess: string; typicalRent: string; housingHurdles: string;
  health: string; healthQuality: string; foreignerAccess: string; insurance: string; insuranceNeeded: string; insuranceAdvised: string;
  life: string; lifestyle: string; climate: string; integration: string; challenges: string;
  recommendations: string; recommendationsNote: string;
  officialSources: string; officialSourcesNote: string;
  onHimmih: string; communities: string; specialists: string; jobs: string; accommodation: string; myJourney: string;
  communitiesDesc: string; specialistsDesc: string; jobsDesc: string; accommodationDesc: string; myJourneyDesc: string;
  sources: string;
}

const BLOC_TEXT: Record<GeoLanguage, CountryGuideText['blocs']> = {
  pt: {
    eu: { name: 'União Europeia', body: 'Cidadãos da UE, do EEE e da Suíça vivem e trabalham aqui sem visto; registam a residência após 3 meses. Os restantes precisam de um visto nacional de longa duração (tipo D) ou de uma autorização de residência.' },
    eea: { name: 'Espaço Económico Europeu', body: 'A livre circulação de pessoas da UE aplica-se aqui também.' },
    efta: { name: 'Livre circulação com a UE/EEE', body: 'Por acordo bilateral, cidadãos da UE/EEE podem viver e trabalhar aqui; os restantes precisam de autorização de trabalho e residência.' },
    schengen: { name: 'Espaço Schengen', body: 'Com uma autorização de residência deste país pode viajar no espaço Schengen até 90 dias em cada 180. Trabalhar noutro país Schengen exige uma autorização desse país.' },
    cplp: { name: 'CPLP', body: 'Membro da Comunidade dos Países de Língua Portuguesa. O Acordo de Mobilidade da CPLP prevê vias facilitadas para cidadãos lusófonos; a aplicação varia de país para país — confirme as condições em vigor.' },
    mercosur: { name: 'Mercosul (Estado Parte)', body: 'Pelo Acordo de Residência do Mercosul, nacionais dos Estados Partes e Associados podem pedir residência temporária de 2 anos, convertível em permanente, com o passaporte e o registo criminal.' },
    mercosurAssociate: { name: 'Mercosul (Estado Associado)', body: 'Aplica o Acordo de Residência do Mercosul: nacionais dos países do bloco podem pedir residência temporária de 2 anos, convertível em permanente.' },
    gcc: { name: 'Conselho de Cooperação do Golfo', body: 'A residência para trabalho está normalmente ligada a um empregador patrocinador. Leia e guarde o contrato antes de viajar, e mantenha o passaporte consigo.' },
    ecowas: { name: 'CEDEAO', body: 'Cidadãos da CEDEAO entram sem visto e podem ficar até 90 dias; para residir e trabalhar pedem a autorização de residência local.' },
    sadc: { name: 'SADC', body: 'Membro da Comunidade de Desenvolvimento da África Austral. Alguns países do bloco isentam de visto as visitas curtas entre si; para trabalhar é sempre precisa autorização.' },
  },
  en: {
    eu: { name: 'European Union', body: 'EU, EEA and Swiss citizens live and work here without a visa and register their residence after 3 months. Everyone else needs a national long-stay visa (type D) or a residence permit.' },
    eea: { name: 'European Economic Area', body: 'EU free movement of people applies here as well.' },
    efta: { name: 'Free movement with the EU/EEA', body: 'Under a bilateral agreement, EU/EEA citizens may live and work here; everyone else needs a work and residence permit.' },
    schengen: { name: 'Schengen Area', body: 'A residence permit from this country lets you travel in the Schengen Area for up to 90 days in any 180. Working in another Schengen country needs that country\'s permit.' },
    cplp: { name: 'CPLP', body: 'Member of the Community of Portuguese Language Countries. The CPLP Mobility Agreement provides easier routes for Portuguese-speaking citizens; implementation differs by country — check the current conditions.' },
    mercosur: { name: 'Mercosur (State Party)', body: 'Under the Mercosur Residence Agreement, nationals of States Parties and Associated States may apply for 2-year temporary residence, convertible to permanent, with their passport and criminal record.' },
    mercosurAssociate: { name: 'Mercosur (Associated State)', body: 'Applies the Mercosur Residence Agreement: nationals of the bloc may apply for 2-year temporary residence, convertible to permanent.' },
    gcc: { name: 'Gulf Cooperation Council', body: 'Work residence is usually tied to a sponsoring employer. Read and keep your contract before you travel, and keep your passport with you.' },
    ecowas: { name: 'ECOWAS', body: 'ECOWAS citizens enter without a visa and may stay up to 90 days; to live and work they apply for the local residence permit.' },
    sadc: { name: 'SADC', body: 'Member of the Southern African Development Community. Some members waive visas for short visits between them; working always requires a permit.' },
  },
  es: {
    eu: { name: 'Unión Europea', body: 'Los ciudadanos de la UE, del EEE y de Suiza viven y trabajan aquí sin visado y registran su residencia a los 3 meses. Los demás necesitan un visado nacional de larga duración (tipo D) o una autorización de residencia.' },
    eea: { name: 'Espacio Económico Europeo', body: 'La libre circulación de personas de la UE también se aplica aquí.' },
    efta: { name: 'Libre circulación con la UE/EEE', body: 'Por acuerdo bilateral, los ciudadanos de la UE/EEE pueden vivir y trabajar aquí; los demás necesitan permiso de trabajo y residencia.' },
    schengen: { name: 'Espacio Schengen', body: 'Con una autorización de residencia de este país puede viajar por el espacio Schengen hasta 90 días de cada 180. Trabajar en otro país Schengen exige un permiso de ese país.' },
    cplp: { name: 'CPLP', body: 'Miembro de la Comunidad de Países de Lengua Portuguesa. El Acuerdo de Movilidad de la CPLP prevé vías facilitadas para ciudadanos lusófonos; su aplicación varía según el país — confirme las condiciones vigentes.' },
    mercosur: { name: 'Mercosur (Estado Parte)', body: 'Por el Acuerdo de Residencia del Mercosur, los nacionales de Estados Partes y Asociados pueden solicitar residencia temporal de 2 años, convertible en permanente, con pasaporte y certificado de antecedentes.' },
    mercosurAssociate: { name: 'Mercosur (Estado Asociado)', body: 'Aplica el Acuerdo de Residencia del Mercosur: los nacionales del bloque pueden solicitar residencia temporal de 2 años, convertible en permanente.' },
    gcc: { name: 'Consejo de Cooperación del Golfo', body: 'La residencia por trabajo suele estar ligada a un empleador patrocinador. Lea y guarde el contrato antes de viajar, y conserve su pasaporte.' },
    ecowas: { name: 'CEDEAO', body: 'Los ciudadanos de la CEDEAO entran sin visado y pueden quedarse hasta 90 días; para residir y trabajar solicitan el permiso de residencia local.' },
    sadc: { name: 'SADC', body: 'Miembro de la Comunidad de Desarrollo de África Austral. Algunos miembros eximen de visado las visitas cortas entre sí; para trabajar siempre se necesita permiso.' },
  },
  fr: {
    eu: { name: 'Union européenne', body: 'Les citoyens de l\'UE, de l\'EEE et de la Suisse y vivent et travaillent sans visa et déclarent leur résidence après 3 mois. Les autres ont besoin d\'un visa national de long séjour (type D) ou d\'un titre de séjour.' },
    eea: { name: 'Espace économique européen', body: 'La libre circulation des personnes de l\'UE s\'applique aussi ici.' },
    efta: { name: 'Libre circulation avec l\'UE/EEE', body: 'Par accord bilatéral, les citoyens de l\'UE/EEE peuvent y vivre et travailler ; les autres ont besoin d\'un permis de travail et de séjour.' },
    schengen: { name: 'Espace Schengen', body: 'Un titre de séjour de ce pays permet de voyager dans l\'espace Schengen jusqu\'à 90 jours sur 180. Travailler dans un autre pays Schengen exige un permis de ce pays.' },
    cplp: { name: 'CPLP', body: 'Membre de la Communauté des pays de langue portugaise. L\'Accord de mobilité de la CPLP prévoit des voies facilitées pour les citoyens lusophones ; son application varie selon le pays — vérifiez les conditions en vigueur.' },
    mercosur: { name: 'Mercosur (État partie)', body: 'Selon l\'Accord de résidence du Mercosur, les ressortissants des États parties et associés peuvent demander une résidence temporaire de 2 ans, convertible en permanente, avec passeport et casier judiciaire.' },
    mercosurAssociate: { name: 'Mercosur (État associé)', body: 'Applique l\'Accord de résidence du Mercosur : les ressortissants du bloc peuvent demander une résidence temporaire de 2 ans, convertible en permanente.' },
    gcc: { name: 'Conseil de coopération du Golfe', body: 'La résidence pour travail est en général liée à un employeur parrain. Lisez et gardez votre contrat avant de partir, et conservez votre passeport sur vous.' },
    ecowas: { name: 'CEDEAO', body: 'Les citoyens de la CEDEAO entrent sans visa et peuvent rester jusqu\'à 90 jours ; pour résider et travailler, ils demandent le titre de séjour local.' },
    sadc: { name: 'SADC', body: 'Membre de la Communauté de développement d\'Afrique australe. Certains membres dispensent de visa les courts séjours entre eux ; travailler exige toujours un permis.' },
  },
  sw: {
    eu: { name: 'Umoja wa Ulaya', body: 'Raia wa EU, EEA na Uswisi wanaishi na kufanya kazi hapa bila viza na husajili ukaazi wao baada ya miezi 3. Wengine wote wanahitaji viza ya kitaifa ya kukaa muda mrefu (aina D) au kibali cha ukaazi.' },
    eea: { name: 'Eneo la Kiuchumi la Ulaya', body: 'Uhuru wa watu kutembea wa EU unatumika hapa pia.' },
    efta: { name: 'Uhuru wa kutembea na EU/EEA', body: 'Kwa mkataba wa pande mbili, raia wa EU/EEA wanaweza kuishi na kufanya kazi hapa; wengine wote wanahitaji kibali cha kazi na ukaazi.' },
    schengen: { name: 'Eneo la Schengen', body: 'Kibali cha ukaazi cha nchi hii kinakuruhusu kusafiri katika Eneo la Schengen hadi siku 90 katika kila siku 180. Kufanya kazi katika nchi nyingine ya Schengen kunahitaji kibali cha nchi hiyo.' },
    cplp: { name: 'CPLP', body: 'Mwanachama wa Jumuiya ya Nchi Zinazozungumza Kireno. Mkataba wa Uhamaji wa CPLP unatoa njia rahisi zaidi kwa raia wanaozungumza Kireno; utekelezaji unatofautiana kati ya nchi — thibitisha masharti yanayotumika sasa.' },
    mercosur: { name: 'Mercosur (Nchi Mwanachama)', body: 'Kwa Mkataba wa Ukaazi wa Mercosur, raia wa Nchi Wanachama na Nchi Shirikishi wanaweza kuomba ukaazi wa muda wa miaka 2, unaoweza kubadilishwa kuwa wa kudumu, kwa pasipoti na rekodi ya uhalifu.' },
    mercosurAssociate: { name: 'Mercosur (Nchi Shirikishi)', body: 'Inatumia Mkataba wa Ukaazi wa Mercosur: raia wa nchi za kundi hili wanaweza kuomba ukaazi wa muda wa miaka 2, unaoweza kubadilishwa kuwa wa kudumu.' },
    gcc: { name: 'Baraza la Ushirikiano la Ghuba', body: 'Ukaazi wa kazi kwa kawaida unafungamana na mwajiri anayekudhamini. Soma na uhifadhi mkataba wako kabla ya kusafiri, na uweke pasipoti yako mwenyewe.' },
    ecowas: { name: 'ECOWAS', body: 'Raia wa ECOWAS wanaingia bila viza na wanaweza kukaa hadi siku 90; ili kuishi na kufanya kazi wanaomba kibali cha ukaazi cha nchi hiyo.' },
    sadc: { name: 'SADC', body: 'Mwanachama wa Jumuiya ya Maendeleo ya Kusini mwa Afrika. Baadhi ya wanachama wameondoa viza kwa ziara fupi kati yao; kufanya kazi daima kunahitaji kibali.' },
  },
};

const TEXT: Record<GeoLanguage, Omit<CountryGuideText, 'blocs'>> = {
  pt: {
    mapLabel: 'Mapa de {country}',
    tabsLabel: 'Separadores do país', tabOverview: 'Visão geral', tabCommunity: 'Comunidade', tabTurismo: 'Turismo', communityEmpty: 'Ainda não há grupos na Comunidade para este país.', communityEmptyHint: 'Os grupos aparecem aqui assim que forem criados na Comunidade.', communityError: 'Não foi possível carregar os grupos. Tente de novo dentro de momentos.', communitySeeAll: 'Ver toda a Comunidade', communityGroupsOf: 'Grupos — {country}', turismoEmpty: 'Ainda ninguém registou visitas neste país.', turismoEmptyHint: 'Quando membros tocarem em Estou aqui, aparecem aqui.', turismoError: 'Não foi possível carregar os visitantes. Tente de novo dentro de momentos.', turismoVisitorsOne: '1 visitante', turismoVisitorsMany: '{count} visitantes', turismoVisitorsOf: 'Visitantes — {country}',
    sectionsNav: 'Secções da página', navEssentials: 'Essenciais', navAgreements: 'Acordos', navGuide: 'Guia prático', navRecommendations: 'Recomendações', navSources: 'Fontes oficiais', navHimmih: 'Na HIMMIH TRIP',
    countriesCount: '{n} países', continentsCount: '{n} continentes', guideBadge: 'Guia', notFound: 'Este país não existe na lista ISO da plataforma.', backToList: 'Ver todos os países',
    essentials: 'Dados essenciais', capital: 'Capital', noCapital: 'Sem capital (cidade-estado ou região)', officialLanguages: 'Línguas oficiais', currency: 'Moeda', callingCode: 'Indicativo telefónico', visitors: 'Visitantes',
    internetDomain: 'Domínio de internet', area: 'Área', region: 'Região', landBorders: 'Fronteiras terrestres', noLandBorders: 'Sem fronteiras terrestres', landlocked: 'Sem acesso ao mar',
    unMember: 'Membro da ONU', yes: 'Sim', no: 'Não',
    agreements: 'Acordos de mobilidade', noAgreements: 'Este país não integra nenhum dos acordos regionais de livre circulação que acompanhamos. A entrada e a residência seguem apenas as regras nacionais.',
    practicalGuide: 'Guia prático', practicalGuideNote: 'Valores e observações indicativos, recolhidos pela equipa HIMMIH TRIP. Mudam com o tempo e com a cidade — confirme sempre antes de decidir.',
    costOfLiving: 'Custo de vida', monthlySingle: 'Por mês, uma pessoa', monthlyFamily: 'Por mês, uma família', rentCenter: 'Renda no centro', rentOutside: 'Renda fora do centro',
    visas: 'Vistos e residência', visaTypes: 'Vias mais usadas', visaDifficulty: 'Exigência do processo', processingTime: 'Tempo habitual', firstSteps: 'Primeiros passos',
    work: 'Trabalho', jobMarket: 'Mercado de trabalho', inDemand: 'Áreas com procura', salaryRange: 'Salário habitual', workLanguage: 'Língua de trabalho',
    housing: 'Habitação', housingAccess: 'Acesso', typicalRent: 'Renda típica', housingHurdles: 'Obstáculos frequentes',
    health: 'Saúde', healthQuality: 'Qualidade', foreignerAccess: 'Acesso para estrangeiros', insurance: 'Seguro privado', insuranceNeeded: 'Recomendado ou exigido', insuranceAdvised: 'Útil até ter acesso ao sistema público',
    life: 'Qualidade de vida', lifestyle: 'Estilo de vida', climate: 'Clima', integration: 'Integração', challenges: 'Desafios reais',
    recommendations: 'Recomendações para quem emigra', recommendationsNote: 'Passos que evitam os erros mais comuns, ajustados a este país.',
    officialSources: 'Fontes oficiais', officialSourcesNote: 'Os requisitos e as taxas mudam. Antes de pagar ou enviar documentos, confirme no portal oficial ou na embaixada ou no consulado deste país onde vive.',
    onHimmih: 'Na HIMMIH TRIP', communities: 'Comunidades', specialists: 'Especialistas', jobs: 'Empregos', accommodation: 'Alojamento', myJourney: 'A minha jornada',
    communitiesDesc: 'Fale com quem já vive neste país', specialistsDesc: 'Advogados e consultores verificados', jobsDesc: 'Vagas publicadas por organizações na HIMMIH TRIP', accommodationDesc: 'Onde ficar ao chegar', myJourneyDesc: 'Planeie a mudança passo a passo',
    sources: 'Dados do país: mledoze/countries (ODbL), Unicode CLDR e GeoNames; mapa: Natural Earth. Acordos revistos em outubro de 2026.',
  },
  en: {
    mapLabel: 'Map of {country}',
    tabsLabel: 'Country tabs', tabOverview: 'Overview', tabCommunity: 'Community', tabTurismo: 'Travel', communityEmpty: 'There are no Community groups for this country yet.', communityEmptyHint: 'Groups appear here as soon as they are created in the Community.', communityError: 'The groups could not be loaded. Please try again shortly.', communitySeeAll: 'See the whole Community', communityGroupsOf: 'Groups — {country}', turismoEmpty: 'No one has recorded visits in this country yet.', turismoEmptyHint: 'When members tap I’m here, they appear here.', turismoError: 'Visitors could not be loaded. Please try again shortly.', turismoVisitorsOne: '1 visitor', turismoVisitorsMany: '{count} visitors', turismoVisitorsOf: 'Visitors — {country}',
    sectionsNav: 'Page sections', navEssentials: 'Key facts', navAgreements: 'Agreements', navGuide: 'Practical guide', navRecommendations: 'Recommendations', navSources: 'Official sources', navHimmih: 'On HIMMIH TRIP',
    countriesCount: '{n} countries', continentsCount: '{n} continents', guideBadge: 'Guide', notFound: 'This country is not in the platform\'s ISO list.', backToList: 'See all countries',
    essentials: 'Key facts', capital: 'Capital', noCapital: 'No capital (city-state or territory)', officialLanguages: 'Official languages', currency: 'Currency', callingCode: 'Calling code', visitors: 'Visitors',
    internetDomain: 'Internet domain', area: 'Area', region: 'Region', landBorders: 'Land borders', noLandBorders: 'No land borders', landlocked: 'Landlocked',
    unMember: 'UN member', yes: 'Yes', no: 'No',
    agreements: 'Mobility agreements', noAgreements: 'This country is not part of any of the regional free-movement agreements we follow. Entry and residence follow national rules only.',
    practicalGuide: 'Practical guide', practicalGuideNote: 'Indicative figures and observations gathered by the HIMMIH TRIP team. They change over time and by city — always check before deciding.',
    costOfLiving: 'Cost of living', monthlySingle: 'Per month, one person', monthlyFamily: 'Per month, a family', rentCenter: 'Rent in the centre', rentOutside: 'Rent outside the centre',
    visas: 'Visas and residence', visaTypes: 'Most used routes', visaDifficulty: 'How demanding', processingTime: 'Usual time', firstSteps: 'First steps',
    work: 'Work', jobMarket: 'Job market', inDemand: 'Fields in demand', salaryRange: 'Usual salary', workLanguage: 'Working language',
    housing: 'Housing', housingAccess: 'Access', typicalRent: 'Typical rent', housingHurdles: 'Common hurdles',
    health: 'Health', healthQuality: 'Quality', foreignerAccess: 'Access for foreigners', insurance: 'Private insurance', insuranceNeeded: 'Recommended or required', insuranceAdvised: 'Useful until you can use the public system',
    life: 'Quality of life', lifestyle: 'Lifestyle', climate: 'Climate', integration: 'Integration', challenges: 'Real challenges',
    recommendations: 'Recommendations for emigrants', recommendationsNote: 'Steps that avoid the most common mistakes, adjusted to this country.',
    officialSources: 'Official sources', officialSourcesNote: 'Requirements and fees change. Before paying or sending documents, check the official portal or the embassy or consulate of {country} in your country.',
    onHimmih: 'On HIMMIH TRIP', communities: 'Communities', specialists: 'Specialists', jobs: 'Jobs', accommodation: 'Accommodation', myJourney: 'My journey',
    communitiesDesc: 'Talk to people already living in {country}', specialistsDesc: 'Verified lawyers and advisers', jobsDesc: 'Openings posted by organizations on HIMMIH TRIP', accommodationDesc: 'Where to stay when you arrive', myJourneyDesc: 'Plan the move step by step',
    sources: 'Country data: mledoze/countries (ODbL), Unicode CLDR and GeoNames; map: Natural Earth. Agreements reviewed in October 2026.',
  },
  es: {
    mapLabel: 'Mapa de {country}',
    tabsLabel: 'Pestañas del país', tabOverview: 'Resumen', tabCommunity: 'Comunidad', tabTurismo: 'Turismo', communityEmpty: 'Todavía no hay grupos de la Comunidad para este país.', communityEmptyHint: 'Los grupos aparecen aquí en cuanto se crean en la Comunidad.', communityError: 'No se pudieron cargar los grupos. Inténtelo de nuevo en unos momentos.', communitySeeAll: 'Ver toda la Comunidad', communityGroupsOf: 'Grupos — {country}', turismoEmpty: 'Todavía nadie ha registrado visitas en este país.', turismoEmptyHint: 'Cuando los miembros toquen Estoy aquí, aparecerán aquí.', turismoError: 'No se pudieron cargar los visitantes. Inténtelo de nuevo en unos momentos.', turismoVisitorsOne: '1 visitante', turismoVisitorsMany: '{count} visitantes', turismoVisitorsOf: 'Visitantes — {country}',
    sectionsNav: 'Secciones de la página', navEssentials: 'Esenciales', navAgreements: 'Acuerdos', navGuide: 'Guía práctica', navRecommendations: 'Recomendaciones', navSources: 'Fuentes oficiales', navHimmih: 'En HIMMIH TRIP',
    countriesCount: '{n} países', continentsCount: '{n} continentes', guideBadge: 'Guía', notFound: 'Este país no está en la lista ISO de la plataforma.', backToList: 'Ver todos los países',
    essentials: 'Datos esenciales', capital: 'Capital', noCapital: 'Sin capital (ciudad-estado o territorio)', officialLanguages: 'Lenguas oficiales', currency: 'Moneda', callingCode: 'Prefijo telefónico', visitors: 'Visitantes',
    internetDomain: 'Dominio de internet', area: 'Superficie', region: 'Región', landBorders: 'Fronteras terrestres', noLandBorders: 'Sin fronteras terrestres', landlocked: 'Sin salida al mar',
    unMember: 'Miembro de la ONU', yes: 'Sí', no: 'No',
    agreements: 'Acuerdos de movilidad', noAgreements: 'Este país no forma parte de ninguno de los acuerdos regionales de libre circulación que seguimos. La entrada y la residencia siguen solo las normas nacionales.',
    practicalGuide: 'Guía práctica', practicalGuideNote: 'Cifras y observaciones indicativas reunidas por el equipo de HIMMIH TRIP. Cambian con el tiempo y según la ciudad — confirme siempre antes de decidir.',
    costOfLiving: 'Coste de vida', monthlySingle: 'Al mes, una persona', monthlyFamily: 'Al mes, una familia', rentCenter: 'Alquiler en el centro', rentOutside: 'Alquiler fuera del centro',
    visas: 'Visados y residencia', visaTypes: 'Vías más usadas', visaDifficulty: 'Exigencia del proceso', processingTime: 'Plazo habitual', firstSteps: 'Primeros pasos',
    work: 'Trabajo', jobMarket: 'Mercado laboral', inDemand: 'Áreas con demanda', salaryRange: 'Salario habitual', workLanguage: 'Idioma de trabajo',
    housing: 'Vivienda', housingAccess: 'Acceso', typicalRent: 'Alquiler típico', housingHurdles: 'Obstáculos frecuentes',
    health: 'Salud', healthQuality: 'Calidad', foreignerAccess: 'Acceso para extranjeros', insurance: 'Seguro privado', insuranceNeeded: 'Recomendado o exigido', insuranceAdvised: 'Útil hasta tener acceso al sistema público',
    life: 'Calidad de vida', lifestyle: 'Estilo de vida', climate: 'Clima', integration: 'Integración', challenges: 'Desafíos reales',
    recommendations: 'Recomendaciones para quien emigra', recommendationsNote: 'Pasos que evitan los errores más comunes, ajustados a este país.',
    officialSources: 'Fuentes oficiales', officialSourcesNote: 'Los requisitos y las tasas cambian. Antes de pagar o enviar documentos, confirme en el portal oficial o en la embajada o consulado de {country} en su país.',
    onHimmih: 'En HIMMIH TRIP', communities: 'Comunidades', specialists: 'Especialistas', jobs: 'Empleos', accommodation: 'Alojamiento', myJourney: 'Mi trayecto',
    communitiesDesc: 'Hable con quien ya vive en {country}', specialistsDesc: 'Abogados y asesores verificados', jobsDesc: 'Ofertas publicadas por organizaciones en HIMMIH TRIP', accommodationDesc: 'Dónde quedarse al llegar', myJourneyDesc: 'Planifique la mudanza paso a paso',
    sources: 'Datos del país: mledoze/countries (ODbL), Unicode CLDR y GeoNames; mapa: Natural Earth. Acuerdos revisados en octubre de 2026.',
  },
  fr: {
    mapLabel: 'Carte : {country}',
    tabsLabel: 'Onglets du pays', tabOverview: 'Vue d\'ensemble', tabCommunity: 'Communauté', tabTurismo: 'Tourisme', communityEmpty: 'Il n\'y a pas encore de groupes de la Communauté pour ce pays.', communityEmptyHint: 'Les groupes apparaissent ici dès leur création dans la Communauté.', communityError: 'Impossible de charger les groupes. Réessayez dans quelques instants.', communitySeeAll: 'Voir toute la Communauté', communityGroupsOf: 'Groupes — {country}', turismoEmpty: 'Personne n\'a encore enregistré de visites dans ce pays.', turismoEmptyHint: 'Quand des membres touchent Je suis ici, ils apparaissent ici.', turismoError: 'Impossible de charger les visiteurs. Réessayez dans quelques instants.', turismoVisitorsOne: '1 visiteur', turismoVisitorsMany: '{count} visiteurs', turismoVisitorsOf: 'Visiteurs — {country}',
    sectionsNav: 'Sections de la page', navEssentials: 'L\'essentiel', navAgreements: 'Accords', navGuide: 'Guide pratique', navRecommendations: 'Recommandations', navSources: 'Sources officielles', navHimmih: 'Sur HIMMIH TRIP',
    countriesCount: '{n} pays', continentsCount: '{n} continents', guideBadge: 'Guide', notFound: 'Ce pays ne figure pas dans la liste ISO de la plateforme.', backToList: 'Voir tous les pays',
    essentials: 'L\'essentiel', capital: 'Capitale', noCapital: 'Pas de capitale (cité-État ou territoire)', officialLanguages: 'Langues officielles', currency: 'Monnaie', callingCode: 'Indicatif téléphonique', visitors: 'Visiteurs',
    internetDomain: 'Domaine internet', area: 'Superficie', region: 'Région', landBorders: 'Frontières terrestres', noLandBorders: 'Aucune frontière terrestre', landlocked: 'Sans accès à la mer',
    unMember: 'Membre de l\'ONU', yes: 'Oui', no: 'Non',
    agreements: 'Accords de mobilité', noAgreements: 'Ce pays ne fait partie d\'aucun des accords régionaux de libre circulation que nous suivons. L\'entrée et le séjour suivent uniquement les règles nationales.',
    practicalGuide: 'Guide pratique', practicalGuideNote: 'Chiffres et observations indicatifs réunis par l\'équipe HIMMIH TRIP. Ils changent avec le temps et selon la ville — vérifiez toujours avant de décider.',
    costOfLiving: 'Coût de la vie', monthlySingle: 'Par mois, une personne', monthlyFamily: 'Par mois, une famille', rentCenter: 'Loyer au centre', rentOutside: 'Loyer hors du centre',
    visas: 'Visas et séjour', visaTypes: 'Voies les plus utilisées', visaDifficulty: 'Exigence de la procédure', processingTime: 'Délai habituel', firstSteps: 'Premières démarches',
    work: 'Travail', jobMarket: 'Marché du travail', inDemand: 'Secteurs qui recrutent', salaryRange: 'Salaire habituel', workLanguage: 'Langue de travail',
    housing: 'Logement', housingAccess: 'Accès', typicalRent: 'Loyer typique', housingHurdles: 'Obstacles fréquents',
    health: 'Santé', healthQuality: 'Qualité', foreignerAccess: 'Accès pour les étrangers', insurance: 'Assurance privée', insuranceNeeded: 'Recommandée ou exigée', insuranceAdvised: 'Utile jusqu\'à l\'accès au système public',
    life: 'Qualité de vie', lifestyle: 'Mode de vie', climate: 'Climat', integration: 'Intégration', challenges: 'Défis réels',
    recommendations: 'Recommandations pour qui émigre', recommendationsNote: 'Des étapes qui évitent les erreurs les plus courantes, adaptées à ce pays.',
    officialSources: 'Sources officielles', officialSourcesNote: 'Les conditions et les frais changent. Avant de payer ou d\'envoyer des documents, vérifiez sur le portail officiel ou auprès de l\'ambassade ou du consulat de ce pays là où vous vivez.',
    onHimmih: 'Sur HIMMIH TRIP', communities: 'Communautés', specialists: 'Spécialistes', jobs: 'Emplois', accommodation: 'Hébergement', myJourney: 'Mon parcours',
    communitiesDesc: 'Parlez avec ceux qui vivent déjà dans ce pays', specialistsDesc: 'Avocats et conseillers vérifiés', jobsDesc: 'Offres publiées par des organisations sur HIMMIH TRIP', accommodationDesc: 'Où loger à l\'arrivée', myJourneyDesc: 'Planifiez le départ étape par étape',
    sources: 'Données du pays : mledoze/countries (ODbL), Unicode CLDR et GeoNames ; carte : Natural Earth. Accords revus en octobre 2026.',
  },
  sw: {
    mapLabel: 'Ramani ya {country}',
    tabsLabel: 'Vichupo vya nchi', tabOverview: 'Muhtasari', tabCommunity: 'Jumuiya', tabTurismo: 'Utalii', communityEmpty: 'Bado hakuna vikundi vya Jumuiya kwa nchi hii.', communityEmptyHint: 'Vikundi vinaonekana hapa mara tu vinapoundwa katika Jumuiya.', communityError: 'Vikundi havikuweza kupakiwa. Tafadhali jaribu tena baada ya muda mfupi.', communitySeeAll: 'Tazama Jumuiya nzima', communityGroupsOf: 'Vikundi — {country}', turismoEmpty: 'Bado hakuna aliyerekodi ziara katika nchi hii.', turismoEmptyHint: 'Wanachama wakibofya Niko hapa, wataonekana hapa.', turismoError: 'Wageni hawakuweza kupakiwa. Tafadhali jaribu tena baada ya muda mfupi.', turismoVisitorsOne: 'mgeni 1', turismoVisitorsMany: 'wageni {count}', turismoVisitorsOf: 'Wageni — {country}',
    sectionsNav: 'Sehemu za ukurasa', navEssentials: 'Mambo muhimu', navAgreements: 'Mikataba', navGuide: 'Mwongozo wa vitendo', navRecommendations: 'Mapendekezo', navSources: 'Vyanzo rasmi', navHimmih: 'Kwenye HIMMIH TRIP',
    countriesCount: 'Nchi {n}', continentsCount: 'Mabara {n}', guideBadge: 'Mwongozo', notFound: 'Nchi hii haimo kwenye orodha ya ISO ya jukwaa.', backToList: 'Tazama nchi zote',
    essentials: 'Mambo muhimu', capital: 'Mji mkuu', noCapital: 'Hakuna mji mkuu (dola-jiji au eneo)', officialLanguages: 'Lugha rasmi', currency: 'Sarafu', callingCode: 'Msimbo wa simu', visitors: 'Wageni',
    internetDomain: 'Kikoa cha intaneti', area: 'Eneo', region: 'Kanda', landBorders: 'Mipaka ya nchi kavu', noLandBorders: 'Hakuna mipaka ya nchi kavu', landlocked: 'Haina bahari',
    unMember: 'Mwanachama wa UN', yes: 'Ndiyo', no: 'Hapana',
    agreements: 'Mikataba ya uhamaji', noAgreements: 'Nchi hii si sehemu ya mikataba yoyote ya kikanda ya uhuru wa kutembea tunayoifuatilia. Kuingia na ukaazi vinafuata kanuni za kitaifa pekee.',
    practicalGuide: 'Mwongozo wa vitendo', practicalGuideNote: 'Takwimu elekezi na uchunguzi uliokusanywa na timu ya HIMMIH TRIP. Zinabadilika kwa wakati na kwa kila jiji — daima thibitisha kabla ya kuamua.',
    costOfLiving: 'Gharama ya maisha', monthlySingle: 'Kwa mwezi, mtu mmoja', monthlyFamily: 'Kwa mwezi, familia', rentCenter: 'Kodi katikati ya mji', rentOutside: 'Kodi nje ya katikati ya mji',
    visas: 'Viza na ukaazi', visaTypes: 'Njia zinazotumika zaidi', visaDifficulty: 'Ugumu', processingTime: 'Muda wa kawaida', firstSteps: 'Hatua za kwanza',
    work: 'Kazi', jobMarket: 'Soko la ajira', inDemand: 'Fani zinazohitajika', salaryRange: 'Mshahara wa kawaida', workLanguage: 'Lugha ya kazi',
    housing: 'Makazi', housingAccess: 'Upatikanaji', typicalRent: 'Kodi ya kawaida', housingHurdles: 'Vikwazo vya kawaida',
    health: 'Afya', healthQuality: 'Ubora', foreignerAccess: 'Upatikanaji kwa wageni', insurance: 'Bima binafsi', insuranceNeeded: 'Inapendekezwa au inahitajika', insuranceAdvised: 'Inafaa hadi uweze kutumia mfumo wa umma',
    life: 'Ubora wa maisha', lifestyle: 'Mtindo wa maisha', climate: 'Hali ya hewa', integration: 'Kujumuika', challenges: 'Changamoto halisi',
    recommendations: 'Mapendekezo kwa wahamiaji', recommendationsNote: 'Hatua zinazoepusha makosa ya kawaida zaidi, zilizorekebishwa kwa nchi hii.',
    officialSources: 'Vyanzo rasmi', officialSourcesNote: 'Mahitaji na ada hubadilika. Kabla ya kulipa au kutuma nyaraka, thibitisha kwenye tovuti rasmi au kwa ubalozi au ubalozi mdogo wa {country} katika nchi yako.',
    onHimmih: 'Kwenye HIMMIH TRIP', communities: 'Jumuiya', specialists: 'Wataalamu', jobs: 'Nafasi za kazi', accommodation: 'Malazi', myJourney: 'Safari yangu',
    communitiesDesc: 'Zungumza na watu ambao tayari wanaishi nchini {country}', specialistsDesc: 'Mawakili na washauri waliothibitishwa', jobsDesc: 'Nafasi zilizochapishwa na mashirika kwenye HIMMIH TRIP', accommodationDesc: 'Mahali pa kukaa unapowasili', myJourneyDesc: 'Panga uhamisho hatua kwa hatua',
    sources: 'Data za nchi: mledoze/countries (ODbL), Unicode CLDR na GeoNames; ramani: Natural Earth. Mikataba ilikaguliwa Oktoba 2026.',
  },
};

export function countryGuideText(language: GeoLanguage): CountryGuideText {
  return { ...TEXT[language], blocs: BLOC_TEXT[language] };
}

export function fill(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (key in values ? String(values[key]) : match));
}

// ── Recommendations ────────────────────────────────────────────────────────────────────────────

export interface Recommendation { id: string; title: string; body: string }

interface RecommendationContext {
  code: string;
  country: string;
  facts: CountryFacts;
  language: GeoLanguage;
  /** From the practical guide, where there is one. */
  needsInsurance?: boolean;
}

type Line = { title: string; body: string };
type Lines = Record<string, Line>;

const RECOMMENDATIONS: Record<GeoLanguage, Lines> = {
  pt: {
    visa: { title: 'Escolha o visto pelo motivo da mudança', body: 'Trabalho, estudo, família, investimento ou rendimentos próprios levam a vistos diferentes, com requisitos diferentes. Defina o motivo primeiro e siga só o que o portal oficial ou o consulado do país indicar.' },
    visaFree: { title: 'Saiba se precisa de visto', body: 'Se é cidadão da UE, do EEE ou da Suíça, não precisa de visto para viver e trabalhar neste país. Caso contrário, peça o visto de longa duração antes de viajar: em regra não se converte um visto de turismo em residência.' },
    language: { title: 'Comece a aprender {languages}', body: 'A língua decide o acesso ao emprego, à habitação e aos serviços. Aponte ao nível B1 antes ou logo após a chegada; muitos países exigem prova de língua para a residência permanente ou a nacionalidade.' },
    languageShared: { title: 'Aproveite a língua comum', body: 'Neste país fala-se {languages}. Mesmo assim, aprenda as expressões e o vocabulário administrativo locais: contratos, avisos e formulários usam termos próprios.' },
    documents: { title: 'Prepare os documentos com antecedência', body: 'Certidão de nascimento, registo criminal, diplomas e, se for o caso, certidão de casamento: peça a apostila (Convenção da Haia) ou a legalização consular, e a tradução certificada para {languages}. Estes passos levam semanas.' },
    passport: { title: 'Verifique o passaporte', body: 'Muitos consulados exigem passaporte válido por pelo menos 6 meses além da estada prevista e com páginas livres. Renove-o antes de pedir o visto.' },
    qualifications: { title: 'Peça o reconhecimento das qualificações', body: 'Profissões reguladas — saúde, ensino, engenharia, direito, contabilidade — exigem o reconhecimento do diploma ou a inscrição numa ordem profissional no país. Comece o processo antes de aceitar uma oferta.' },
    health: { title: 'Tenha seguro de saúde desde o primeiro dia', body: 'Até ter acesso ao sistema de saúde local, um seguro com cobertura no país protege-o — e vários vistos exigem-no.' },
    money: { title: 'Planeie as finanças', body: 'A moeda é {currency}. Leve meios para 3 a 6 meses e guarde provas (extratos): muitos vistos exigem meios de subsistência. Compare as taxas de transferência internacional antes de enviar dinheiro.' },
    arrival: { title: 'Ao chegar, trate do essencial', body: 'Registe a morada, obtenha o número fiscal e de segurança social, abra uma conta bancária e registe-se no consulado do seu país de origem. Guarde cópias digitais de todos os documentos.' },
    phone: { title: 'Contacto local', body: 'O indicativo do país é {callingCode}. Um cartão SIM local, normalmente comprado com o passaporte, facilita bancos, arrendamento e entrevistas.' },
    housing: { title: 'Arrende com segurança', body: 'Não pague caução nem renda antes de ver a casa (ou alguém de confiança a ver) e de assinar contrato. Fique numa estada temporária nas primeiras semanas para procurar com calma.' },
    scams: { title: 'Desconfie de promessas fáceis', body: 'Ninguém pode garantir um visto. Desconfie de quem pede pagamento por redes sociais, promete emprego sem entrevista ou pede o seu passaporte. Na dúvida, confirme no consulado ou com um especialista verificado.' },
  },
  en: {
    visa: { title: 'Choose the visa by the reason for the move', body: 'Work, study, family, investment or your own income lead to different visas with different requirements. Settle the reason first and follow only what the official portal of {country} or the consulate states.' },
    visaFree: { title: 'Know whether you need a visa', body: 'EU, EEA and Swiss citizens need no visa to live and work in {country}. Everyone else should get the long-stay visa before travelling: a tourist visa usually cannot be turned into residence.' },
    language: { title: 'Start learning {languages}', body: 'The language decides access to jobs, housing and services. Aim for B1 before or soon after arrival; many countries require proof of language for permanent residence or citizenship.' },
    languageShared: { title: 'Use the shared language', body: 'People in {country} speak {languages}. Still, learn the local expressions and administrative vocabulary: contracts, notices and forms use their own terms.' },
    documents: { title: 'Prepare your documents early', body: 'Birth certificate, criminal record, diplomas and, if relevant, marriage certificate: get the apostille (Hague Convention) or consular legalisation, and a certified translation into {languages}. These steps take weeks.' },
    passport: { title: 'Check your passport', body: 'Many consulates require a passport valid for at least 6 months beyond the planned stay, with blank pages. Renew it before applying for the visa.' },
    qualifications: { title: 'Have your qualifications recognised', body: 'Regulated professions — health, teaching, engineering, law, accounting — require diploma recognition or registration with a professional body in {country}. Start before accepting an offer.' },
    health: { title: 'Be insured from day one', body: 'Until you can use the health system of {country}, insurance that covers you there protects you — and several visas require it.' },
    money: { title: 'Plan your finances', body: 'The currency is {currency}. Bring funds for 3 to 6 months and keep proof (statements): many visas require proof of means. Compare international transfer fees before sending money.' },
    arrival: { title: 'On arrival, handle the essentials', body: 'Register your address, get your tax and social security numbers, open a bank account and register with your own country\'s consulate in {country}. Keep digital copies of every document.' },
    phone: { title: 'Local contact', body: 'The calling code of {country} is {callingCode}. A local SIM card, usually bought with your passport, makes banks, renting and interviews easier.' },
    housing: { title: 'Rent safely', body: 'Never pay a deposit or rent before seeing the place (or having someone you trust see it) and signing a contract. Stay somewhere temporary for the first weeks to search calmly.' },
    scams: { title: 'Beware of easy promises', body: 'No one can guarantee a visa. Be wary of anyone asking for payment through social media, promising a job without an interview or asking for your passport. When in doubt, check with the consulate or a verified specialist.' },
  },
  es: {
    visa: { title: 'Elija el visado según el motivo del traslado', body: 'Trabajo, estudios, familia, inversión o ingresos propios llevan a visados distintos, con requisitos distintos. Defina primero el motivo y siga solo lo que indiquen el portal oficial de {country} o el consulado.' },
    visaFree: { title: 'Sepa si necesita visado', body: 'Los ciudadanos de la UE, del EEE y de Suiza no necesitan visado para vivir y trabajar en {country}. Los demás deben obtener el visado de larga duración antes de viajar: en general un visado de turista no se convierte en residencia.' },
    language: { title: 'Empiece a aprender {languages}', body: 'El idioma decide el acceso al empleo, a la vivienda y a los servicios. Apunte al nivel B1 antes o poco después de llegar; muchos países exigen acreditar el idioma para la residencia permanente o la nacionalidad.' },
    languageShared: { title: 'Aproveche el idioma común', body: 'En {country} se habla {languages}. Aun así, aprenda las expresiones y el vocabulario administrativo locales: contratos, avisos y formularios usan términos propios.' },
    documents: { title: 'Prepare los documentos con antelación', body: 'Partida de nacimiento, antecedentes penales, títulos y, si procede, certificado de matrimonio: solicite la apostilla (Convenio de La Haya) o la legalización consular, y la traducción jurada ({languages}). Estos pasos llevan semanas.' },
    passport: { title: 'Revise el pasaporte', body: 'Muchos consulados exigen un pasaporte válido al menos 6 meses más allá de la estancia prevista y con páginas libres. Renuévelo antes de pedir el visado.' },
    qualifications: { title: 'Solicite el reconocimiento de sus títulos', body: 'Las profesiones reguladas — salud, enseñanza, ingeniería, derecho, contabilidad — exigen la homologación del título o la colegiación en {country}. Empiece antes de aceptar una oferta.' },
    health: { title: 'Tenga seguro médico desde el primer día', body: 'Hasta tener acceso al sistema de salud de {country}, un seguro con cobertura en el país le protege — y varios visados lo exigen.' },
    money: { title: 'Planifique sus finanzas', body: 'La moneda es {currency}. Lleve fondos para 3 a 6 meses y guarde pruebas (extractos): muchos visados exigen medios económicos. Compare las comisiones de transferencia internacional antes de enviar dinero.' },
    arrival: { title: 'Al llegar, resuelva lo esencial', body: 'Registre su domicilio, obtenga el número fiscal y de seguridad social, abra una cuenta bancaria y regístrese en el consulado de su país en {country}. Guarde copias digitales de todos los documentos.' },
    phone: { title: 'Contacto local', body: 'El prefijo de {country} es {callingCode}. Una tarjeta SIM local, normalmente comprada con el pasaporte, facilita bancos, alquiler y entrevistas.' },
    housing: { title: 'Alquile con seguridad', body: 'No pague fianza ni alquiler antes de ver la vivienda (o que alguien de confianza la vea) y de firmar contrato. Quédese en un alojamiento temporal las primeras semanas para buscar con calma.' },
    scams: { title: 'Desconfíe de las promesas fáciles', body: 'Nadie puede garantizar un visado. Desconfíe de quien pida pagos por redes sociales, prometa empleo sin entrevista o le pida el pasaporte. Ante la duda, confirme en el consulado o con un especialista verificado.' },
  },
  fr: {
    visa: { title: 'Choisissez le visa selon le motif du départ', body: 'Travail, études, famille, investissement ou revenus propres mènent à des visas différents, aux conditions différentes. Fixez d\'abord le motif et suivez uniquement ce qu\'indiquent le portail officiel ou le consulat du pays.' },
    visaFree: { title: 'Sachez si vous avez besoin d\'un visa', body: 'Les citoyens de l\'UE, de l\'EEE et de la Suisse n\'ont pas besoin de visa pour vivre et travailler dans ce pays. Les autres doivent obtenir le visa de long séjour avant de partir : un visa touristique ne se transforme en général pas en titre de séjour.' },
    language: { title: 'Commencez à apprendre : {languages}', body: 'La langue décide de l\'accès à l\'emploi, au logement et aux services. Visez le niveau B1 avant ou peu après l\'arrivée ; beaucoup de pays exigent une preuve de langue pour la résidence permanente ou la nationalité.' },
    languageShared: { title: 'Profitez de la langue commune', body: 'Dans ce pays, on parle {languages}. Apprenez quand même les expressions et le vocabulaire administratif locaux : contrats, avis et formulaires ont leurs propres termes.' },
    documents: { title: 'Préparez vos documents à l\'avance', body: 'Acte de naissance, casier judiciaire, diplômes et, le cas échéant, acte de mariage : demandez l\'apostille (Convention de La Haye) ou la légalisation consulaire, et une traduction certifiée ({languages}). Ces démarches prennent des semaines.' },
    passport: { title: 'Vérifiez votre passeport', body: 'Beaucoup de consulats exigent un passeport valable au moins 6 mois au-delà du séjour prévu, avec des pages libres. Renouvelez-le avant la demande de visa.' },
    qualifications: { title: 'Faites reconnaître vos qualifications', body: 'Les professions réglementées — santé, enseignement, ingénierie, droit, comptabilité — exigent la reconnaissance du diplôme ou l\'inscription à un ordre professionnel dans le pays. Commencez avant d\'accepter une offre.' },
    health: { title: 'Soyez assuré dès le premier jour', body: 'Jusqu\'à l\'accès au système de santé local, une assurance couvrant le pays vous protège — et plusieurs visas l\'exigent.' },
    money: { title: 'Planifiez vos finances', body: 'La monnaie est {currency}. Prévoyez des fonds pour 3 à 6 mois et gardez-en la preuve (relevés) : beaucoup de visas exigent des ressources suffisantes. Comparez les frais de transfert international avant d\'envoyer de l\'argent.' },
    arrival: { title: 'À l\'arrivée, réglez l\'essentiel', body: 'Déclarez votre adresse, obtenez vos numéros fiscal et de sécurité sociale, ouvrez un compte bancaire et inscrivez-vous au consulat de votre pays d\'origine. Gardez des copies numériques de tous vos documents.' },
    phone: { title: 'Contact local', body: 'L\'indicatif du pays est {callingCode}. Une carte SIM locale, en général achetée avec le passeport, facilite banque, location et entretiens.' },
    housing: { title: 'Louez en sécurité', body: 'Ne payez ni caution ni loyer avant d\'avoir vu le logement (ou qu\'une personne de confiance l\'ait vu) et signé un bail. Logez temporairement les premières semaines pour chercher sereinement.' },
    scams: { title: 'Méfiez-vous des promesses faciles', body: 'Personne ne peut garantir un visa. Méfiez-vous de qui demande un paiement par les réseaux sociaux, promet un emploi sans entretien ou réclame votre passeport. En cas de doute, vérifiez auprès du consulat ou d\'un spécialiste vérifié.' },
  },
  sw: {
    visa: { title: 'Chagua viza kulingana na sababu ya kuhama', body: 'Kazi, masomo, familia, uwekezaji au mapato yako mwenyewe yanaongoza kwenye viza tofauti zenye mahitaji tofauti. Amua sababu kwanza na ufuate tu kile ambacho tovuti rasmi ya {country} au ubalozi mdogo unaeleza.' },
    visaFree: { title: 'Jua kama unahitaji viza', body: 'Raia wa EU, EEA na Uswisi hawahitaji viza ili kuishi na kufanya kazi nchini {country}. Wengine wote wanapaswa kupata viza ya kukaa muda mrefu kabla ya kusafiri: viza ya utalii kwa kawaida haiwezi kubadilishwa kuwa ukaazi.' },
    language: { title: 'Anza kujifunza {languages}', body: 'Lugha inaamua upatikanaji wa kazi, makazi na huduma. Lenga kiwango B1 kabla au muda mfupi baada ya kuwasili; nchi nyingi zinahitaji uthibitisho wa lugha kwa ukaazi wa kudumu au uraia.' },
    languageShared: { title: 'Tumia lugha mnayoshiriki', body: 'Nchini {country} watu wanazungumza {languages}. Hata hivyo, jifunze misemo ya mahali hapo na msamiati wa kiutawala: mikataba, ilani na fomu hutumia istilahi zake.' },
    documents: { title: 'Andaa nyaraka zako mapema', body: 'Cheti cha kuzaliwa, rekodi ya uhalifu, vyeti vya elimu na, ikihitajika, cheti cha ndoa: pata apostille (Mkataba wa The Hague) au uhalalishaji wa kibalozi, na tafsiri iliyothibitishwa kwa {languages}. Hatua hizi huchukua wiki kadhaa.' },
    passport: { title: 'Kagua pasipoti yako', body: 'Balozi nyingi zinahitaji pasipoti iliyo halali kwa angalau miezi 6 zaidi ya muda unaopanga kukaa, ikiwa na kurasa tupu. Ifanye upya kabla ya kuomba viza.' },
    qualifications: { title: 'Tambulisha sifa zako za kitaaluma', body: 'Taaluma zinazodhibitiwa — afya, ualimu, uhandisi, sheria, uhasibu — zinahitaji kutambuliwa kwa cheti au usajili na chombo cha kitaaluma nchini {country}. Anza kabla ya kukubali ofa.' },
    health: { title: 'Kuwa na bima tangu siku ya kwanza', body: 'Hadi uweze kutumia mfumo wa afya wa {country}, bima inayokulinda huko inakulinda — na viza kadhaa zinaihitaji.' },
    money: { title: 'Panga fedha zako', body: 'Sarafu ni {currency}. Leta fedha za miezi 3 hadi 6 na uhifadhi uthibitisho (taarifa za benki): viza nyingi zinahitaji uthibitisho wa uwezo wa kifedha. Linganisha ada za kutuma pesa kimataifa kabla ya kutuma.' },
    arrival: { title: 'Ukiwasili, shughulikia mambo muhimu', body: 'Sajili anwani yako, pata namba zako za mlipakodi na za hifadhi ya jamii, fungua akaunti ya benki na ujisajili katika ubalozi mdogo wa nchi yako nchini {country}. Hifadhi nakala za kidijitali za kila hati.' },
    phone: { title: 'Mawasiliano ya ndani', body: 'Msimbo wa simu wa {country} ni {callingCode}. Laini ya simu ya ndani, ambayo kwa kawaida hununuliwa kwa pasipoti, hurahisisha benki, kupanga nyumba na usaili.' },
    housing: { title: 'Panga nyumba kwa usalama', body: 'Usilipe kamwe amana wala kodi kabla ya kuiona nyumba (au mtu unayemwamini aione) na kusaini mkataba. Kaa mahali pa muda kwa wiki za kwanza ili utafute kwa utulivu.' },
    scams: { title: 'Jihadhari na ahadi rahisi', body: 'Hakuna anayeweza kuhakikisha viza. Kuwa mwangalifu na yeyote anayeomba malipo kupitia mitandao ya kijamii, anayeahidi kazi bila usaili au anayeomba pasipoti yako. Ukiwa na shaka, thibitisha kwa ubalozi mdogo au kwa mtaalamu aliyethibitishwa.' },
  },
};

/** The ISO 639-3 codes of the platform's own languages: no "learn the language" for them. */
const READER_LANGUAGE_CODES: Record<GeoLanguage, string> = { pt: 'por', en: 'eng', es: 'spa', fr: 'fra', sw: 'swa' };

/**
 * The recommendations for one country, in order of when they matter: before applying, while
 * preparing, on arrival, and always. Each line fills in what is true of THIS country (its
 * languages, currency, calling code, agreements); none claims a requirement we cannot know.
 */
export function countryRecommendations({ code, country, facts, language, needsInsurance }: RecommendationContext): Recommendation[] {
  const lines = RECOMMENDATIONS[language];
  const upper = code.toUpperCase();
  const languages = languageNames(facts, language, true);
  const values = {
    country,
    languages: joinList(languages, language),
    currency: joinList(currencyNames(facts, language, true), language),
    callingCode: facts.callingCode ?? '',
  };
  const freeMovement = BLOCS.eea.includes(upper) || BLOCS.efta.includes(upper);
  const sharesLanguage = facts.languages.some(([iso]) => iso === READER_LANGUAGE_CODES[language]);

  const ids: string[] = [freeMovement ? 'visaFree' : 'visa'];
  if (languages.length) ids.push(sharesLanguage ? 'languageShared' : 'language');
  if (languages.length) ids.push('documents');
  ids.push('passport');
  ids.push('qualifications');
  if (needsInsurance !== false) ids.push('health');
  if (facts.currencies.length) ids.push('money');
  ids.push('arrival');
  if (facts.callingCode) ids.push('phone');
  ids.push('housing', 'scams');

  return ids.map((id) => ({ id, title: fill(lines[id].title, values), body: fill(lines[id].body, values) }));
}
