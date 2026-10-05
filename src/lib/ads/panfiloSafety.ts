/**
 * When Panfilo's chats stay free of sponsored partners — brand safety for a conversation about
 * someone's life (HIMMIH Ads delivery v2, PANFILO_SPONSORED; the moments are panfiloMoments.ts,
 * the rules panfiloPlan.ts). Pure, and read in the browser only: nothing here is ever sent.
 *
 *   SITUATION  the reader brings up asylum or persecution, deportation or detention, a criminal
 *              past, an irregular stay, a refused visa, exploitation or violence, or their health.
 *              One mention closes the whole conversation to ads: six answers later it is still the
 *              same conversation, about the same life. When Panfilo names one of these in an
 *              answer (asylum among the routes, say), only that answer goes without a card.
 *   DISTRESS   the reader is frightened, desperate, crying. A state, not a situation: the next
 *              answers go without a card (DISTRESS_QUIET_ANSWERS), not the rest of the chat.
 *   PERSONAL   the reader has just given personal data — name, age, family, money, where they
 *              live, their legal history. The card waits one answer: straight after "I am 34,
 *              married, two children" an ad reads as if it were aimed at what they said. Plans
 *              (destination, profession, studies, timeline) never hold a card back.
 *
 * The phrase lists follow contexts.ts — whole words, lowercased, accents removed, the four app
 * languages — with one difference: there a false match bills an advertiser for a wrong audience;
 * here a false match costs one card and a missed one costs the reader's trust, so doubt is
 * resolved toward silence. Two limits keep that from becoming silence everywhere: the documents
 * every application asks for are not a past ("certificado de registo criminal", "casier
 * judiciaire", "antecedentes penales" alone close nothing), and neither are everyday words
 * ("violência" in a question about safety, "medo" without the person in it).
 */

import { normalizeContextText } from './contexts';

/** Answers that go without a card after the reader shows distress. */
export const DISTRESS_QUIET_ANSWERS = 10;

export type PanfiloSituation =
  | 'ASYLUM'
  | 'DEPORTATION'
  | 'CRIMINAL_PAST'
  | 'IRREGULAR_STAY'
  | 'VISA_REFUSAL'
  | 'EXPLOITATION'
  | 'HEALTH';

/** Phrases per situation, already normalized. pt · en · es · fr. */
export const SITUATION_PHRASES: Readonly<Record<PanfiloSituation, readonly string[]>> = Object.freeze({
  ASYLUM: [
    'asilo', 'asilado', 'asilada', 'requerente de asilo', 'pedido de asilo', 'pedir asilo', 'refugiado', 'refugiada',
    'refugiados', 'refugiadas', 'estatuto de refugiado', 'protecao internacional', 'protecao subsidiaria',
    'perseguicao', 'perseguido', 'perseguida', 'perseguidos', 'fugir da guerra', 'fugi da guerra',
    'fugimos da guerra', 'zona de guerra', 'conflito armado', 'ameaca de morte', 'ameacas de morte',
    'asylum', 'asylum seeker', 'asylum seekers', 'refugee', 'refugees', 'refugee status', 'international protection',
    'subsidiary protection', 'persecution', 'persecuted', 'fleeing war', 'fled the war', 'war zone',
    'armed conflict', 'death threat', 'death threats',
    'solicitante de asilo', 'proteccion internacional', 'persecucion', 'huir de la guerra', 'hui de la guerra',
    'amenaza de muerte', 'amenazas de muerte',
    'asile', 'demandeur d asile', 'demandeuse d asile', 'demande d asile', 'refugie', 'refugiee', 'refugies',
    'refugiees', 'protection internationale', 'protection subsidiaire', 'persecute', 'persecutee',
    'fuir la guerre', 'menace de mort', 'menaces de mort',
  ],
  DEPORTATION: [
    'deportacao', 'deportado', 'deportada', 'deportados', 'deportar', 'deportaram', 'expulsao', 'fui expulso',
    'fui expulsa', 'expulso do pais', 'expulsa do pais', 'afastamento coercivo', 'notificacao para abandono',
    'notificacao de abandono', 'abandono voluntario', 'centro de detencao', 'centro de instalacao temporaria',
    'fui detido', 'fui detida', 'estive detido', 'estive detida', 'barrado na fronteira', 'barrada na fronteira',
    'recusa de entrada', 'entrada recusada',
    'deportation', 'deported', 'deport', 'removal order', 'removal proceedings', 'detention center',
    'detention centre', 'immigration detention', 'i was detained', 'refused entry', 'denied entry',
    'deportacion', 'expulsion', 'orden de expulsion', 'expulsado', 'expulsada', 'centro de internamiento',
    'fui detenido', 'fui detenida', 'me detuvieron', 'entrada denegada', 'me negaron la entrada',
    'expulse', 'expulsee', 'oqtf', 'obligation de quitter le territoire', 'reconduite a la frontiere',
    'centre de retention', 'retention administrative', 'j ai ete detenu', 'j ai ete detenue', 'refus d entree',
    'entree refusee',
  ],
  CRIMINAL_PAST: [
    // Never the certificate itself — "certificado de registo criminal" is on every visa checklist.
    'fui preso', 'fui presa', 'estive preso', 'estive presa', 'estive na prisao', 'prisao', 'fui condenado',
    'fui condenada', 'condenacao', 'condenacoes', 'cumpri pena', 'pena de prisao', 'cadastro criminal',
    'ficha criminal', 'tenho antecedentes', 'processo criminal', 'fui acusado', 'fui acusada', 'cometi um crime',
    'registo criminal sujo',
    'i was arrested', 'was arrested', 'i was convicted', 'was convicted', 'convicted of', 'conviction',
    'convictions', 'felony', 'felonies', 'served time', 'prison', 'jail', 'have a criminal record',
    'criminal charges', 'criminal case',
    'fui arrestado', 'fui arrestada', 'estuve preso', 'estuve presa', 'carcel', 'tengo antecedentes', 'causa penal',
    'proceso penal', 'cometi un delito',
    'j ai ete arrete', 'j ai ete arretee', 'j ai ete condamne', 'j ai ete condamnee', 'condamnation',
    'condamnations', 'j ai fait de la prison', 'j ai un casier', 'casier judiciaire charge', 'poursuites penales',
  ],
  IRREGULAR_STAY: [
    // Never bare "irregular" ("horário irregular") nor "sem documentos" ("sem documentos de vacinação").
    'ilegal', 'ilegais', 'ilegalmente', 'clandestino', 'clandestina', 'indocumentado', 'indocumentada',
    'indocumentados', 'estou sem documentos', 'fiquei sem documentos', 'sem papeis', 'situacao irregular',
    'estadia irregular', 'estou irregular', 'fiquei irregular', 'imigrante irregular', 'imigrantes irregulares',
    'permanencia ilegal', 'excedi o prazo', 'ultrapassei o prazo', 'fiquei alem do prazo', 'visto caducado',
    'visto expirado', 'visto vencido', 'visto expirou', 'visto caducou', 'visto venceu',
    'illegal', 'illegally', 'undocumented', 'without papers', 'overstay', 'overstayed', 'overstaying',
    'out of status', 'irregular status', 'irregular migrant', 'irregular migrants', 'expired visa',
    'my visa expired', 'my visa has expired',
    'sin papeles', 'situacion irregular', 'estoy irregular', 'visa vencida', 'visa caducada', 'mi visa vencio',
    'mi visa caduco',
    'illegale', 'illegalement', 'sans papiers', 'clandestin', 'clandestine', 'situation irreguliere',
    'sejour irregulier', 'mon visa a expire', 'titre de sejour expire',
  ],
  VISA_REFUSAL: [
    'visto recusado', 'visto negado', 'visto indeferido', 'vistos recusados', 'visto foi recusado',
    'visto foi negado', 'visto foi indeferido', 'tive o visto recusado', 'tive o visto negado',
    'tive um visto recusado', 'recusaram o visto', 'recusaram o meu visto', 'recusaram me', 'negaram o visto',
    'negaram o meu visto', 'negaram me', 'indeferiram', 'indeferimento', 'indeferido', 'indeferida',
    'recusa de visto', 'recusa do visto', 'pedido recusado', 'pedido negado', 'pedido indeferido',
    'pedido foi recusado', 'pedido foi negado', 'pedido foi indeferido',
    'visa refused', 'visa denied', 'visa rejected', 'visa refusal', 'visa denial', 'visa was refused',
    'visa was denied', 'visa was rejected', 'visa got refused', 'visa got denied', 'visa got rejected',
    'refused my visa', 'denied my visa', 'rejected my visa', 'been refused a visa', 'been denied a visa',
    'application was refused', 'application was denied', 'application was rejected',
    'visa denegada', 'visa negada', 'visa rechazada', 'visa fue denegada', 'visa fue negada', 'visa fue rechazada',
    'me negaron la visa', 'me denegaron la visa', 'me rechazaron la visa', 'denegacion de visa',
    'denegacion de la visa', 'solicitud denegada', 'solicitud rechazada', 'solicitud fue denegada',
    'solicitud fue rechazada',
    'refus de visa', 'refus du visa', 'visa a ete refuse', 'visa a ete rejete', 'on m a refuse',
    'demande refusee', 'demande rejetee', 'demande a ete refusee', 'demande a ete rejetee',
  ],
  EXPLOITATION: [
    // Never bare "violência": a question about a city's safety is not a disclosure.
    'trafico de pessoas', 'trafico humano', 'trafico de seres humanos', 'trabalho forcado', 'escravatura',
    'escravidao', 'exploracao laboral', 'explorado no trabalho', 'explorada no trabalho', 'violencia domestica',
    'violencia de genero', 'violencia sexual', 'abuso sexual', 'fui abusado', 'fui abusada', 'fui agredido',
    'fui agredida', 'fui assediado', 'fui assediada', 'assedio', 'ficou com o meu passaporte',
    'ficaram com o meu passaporte', 'tirou me o passaporte', 'tiraram me o passaporte', 'reteve o meu passaporte',
    'retiveram o meu passaporte',
    'human trafficking', 'trafficked', 'trafficking', 'forced labour', 'forced labor', 'slavery', 'exploited',
    'domestic violence', 'gender based violence', 'sexual abuse', 'sexually abused', 'i was abused',
    'i was assaulted', 'harassment', 'took my passport', 'kept my passport',
    'trata de personas', 'trafico de personas', 'trabajo forzoso', 'esclavitud', 'explotacion laboral',
    'acoso', 'me quitaron el pasaporte',
    'traite des etres humains', 'travail force', 'esclavage', 'violence conjugale', 'violences conjugales',
    'violence domestique', 'violences sexuelles', 'abus sexuel', 'harcelement', 'on m a pris mon passeport',
  ],
  HEALTH: [
    // Health is special-category data (GDPR art. 9): an ad after it would read as aimed at it.
    'estou gravida', 'tenho cancro', 'tenho cancer', 'tenho diabetes', 'tenho vih', 'tenho hiv', 'sou seropositivo',
    'sou seropositiva', 'tenho uma deficiencia', 'doenca cronica', 'quimioterapia',
    'i m pregnant', 'i am pregnant', 'i have cancer', 'i have diabetes', 'i have hiv', 'hiv positive',
    'i have a disability', 'chronic illness', 'chemotherapy',
    'estoy embarazada', 'tengo cancer', 'tengo diabetes', 'tengo vih', 'tengo una discapacidad',
    'enfermedad cronica',
    'je suis enceinte', 'j ai un cancer', 'j ai le diabete', 'j ai le vih', 'seropositif', 'seropositive',
    'j ai un handicap', 'maladie chronique', 'chimiotherapie',
  ],
});

/** The reader showing distress. pt · en · es · fr. */
export const DISTRESS_PHRASES: readonly string[] = Object.freeze([
  'desesperado', 'desesperada', 'desespero', 'desesperante', 'estou com medo', 'tenho medo', 'muito medo',
  'estou assustado', 'estou assustada', 'aterrorizado', 'aterrorizada', 'ansiedade', 'ansioso', 'ansiosa',
  'panico', 'ataque de panico', 'angustia', 'angustiado', 'angustiada', 'deprimido', 'deprimida', 'depressao',
  'suicidio', 'suicidar', 'me matar', 'matar me', 'nao aguento', 'ja nao aguento', 'nao consigo mais',
  'estou a chorar', 'estou chorando', 'chorando', 'socorro', 'pesadelo', 'aflito', 'aflita', 'estou perdido',
  'estou perdida',
  'desperate', 'i m scared', 'i am scared', 'i m afraid', 'i am afraid', 'so scared', 'terrified', 'anxiety',
  'anxious', 'panic', 'panic attack', 'hopeless', 'depressed', 'depression', 'suicide', 'suicidal',
  'kill myself', 'can t take it', 'cannot take it', 'can t cope', 'i m crying', 'i am crying', 'crying',
  'nightmare', 'overwhelmed', 'please help me', 'help me please',
  'desesperacion', 'tengo miedo', 'mucho miedo', 'estoy asustado', 'estoy asustada', 'aterrado', 'aterrada',
  'ansiedad', 'depresion', 'no aguanto', 'ya no aguanto', 'no puedo mas', 'estoy llorando', 'llorando',
  'pesadilla', 'ayudame por favor', 'ayudenme',
  'desespere', 'desesperee', 'desespoir', 'j ai peur', 'tres peur', 'terrifie', 'terrifiee', 'angoisse',
  'angoissee', 'anxiete', 'anxieux', 'anxieuse', 'panique', 'crise de panique', 'deprime', 'deprimee',
  'suicidaire', 'je n en peux plus', 'je pleure', 'au secours', 'aidez moi', 'cauchemar',
]);

/** Longest text read per message: a question, or an answer as shown. */
const MAX_TEXT = 6000;

function haystack(text: string): string {
  return text ? normalizeContextText(text.slice(0, MAX_TEXT)) : ' ';
}

const includesPhrase = (normalized: string, phrase: string) => normalized.includes(` ${phrase} `);

/** The sensitive situation `text` brings up, or null. */
export function sensitiveSituation(text: string): PanfiloSituation | null {
  const normalized = haystack(text);
  if (normalized.trim() === '') return null;
  for (const [situation, phrases] of Object.entries(SITUATION_PHRASES) as [PanfiloSituation, readonly string[]][]) {
    if (phrases.some((phrase) => includesPhrase(normalized, phrase))) return situation;
  }
  return null;
}

export function showsDistress(text: string): boolean {
  const normalized = haystack(text);
  return normalized.trim() !== '' && DISTRESS_PHRASES.some((phrase) => includesPhrase(normalized, phrase));
}

/**
 * The person telling Panfilo about themselves in their own words — the free-text twin of a form
 * field. On normalized text, so "Chamo-me", "chamo me" and "CHAMO-ME" are the same.
 */
const PERSONAL_DISCLOSURES: readonly RegExp[] = [
  // Name
  / (?:chamo me|o meu nome e|meu nome e|my name is|me llamo|mi nombre es|je m appelle|mon nom est) /,
  // Age, birth
  / (?:tenho|i am|i m|tengo|j ai) \d{1,2} (?:anos|years|ans) /,
  / (?:nasci|i was born|naci|je suis ne|je suis nee|data de nascimento|date of birth|fecha de nacimiento|date de naissance) /,
  // Where they live now
  / (?:vivo em|moro em|vivo no|vivo na|moro no|moro na|i live in|vivo en|j habite a|j habite en|je vis a|je vis en) /,
  // Marital status
  / (?:sou|estou) (?:casad[oa]|solteir[oa]|divorciad[oa]|viuv[oa]|separad[oa]) /,
  / (?:i m|i am) (?:married|single|divorced|widowed|separated) /,
  / (?:soy|estoy) (?:casad[oa]|solter[oa]|divorciad[oa]|viud[oa]|separad[oa]) /,
  / je suis (?:marie|mariee|celibataire|divorce|divorcee|veuf|veuve|separe|separee) /,
  // Family
  / (?:os meus|meus|as minhas|minhas) (?:filhos|filhas|criancas|pais) /,
  / (?:a minha|minha) (?:esposa|mulher|filha|familia|mae) /,
  / (?:o meu|meu) (?:marido|esposo|filho|pai) /,
  / my (?:wife|husband|kids|children|son|daughter|family|parents) /,
  / mis (?:hijos|hijas|padres) /,
  / mi (?:esposa|esposo|marido|mujer|hijo|hija|familia) /,
  / (?:mes enfants|ma femme|mon mari|mon fils|ma fille|ma famille|mes parents) /,
  // Money
  / (?:o meu|meu|a minha|minha|as minhas|minhas) (?:salario|ordenado|rendimento|renda|poupanca|poupancas) /,
  / (?:ganho|recebo|i earn|i make|gano|je gagne) \d/,
  / my (?:salary|income|savings) /,
  / mi (?:salario|sueldo|ingreso|ahorros) /,
  / (?:mon|mes) (?:salaire|revenu|revenus|economies) /,
];

export function disclosesPersonalData(text: string): boolean {
  const normalized = haystack(text);
  return normalized.trim() !== '' && PERSONAL_DISCLOSURES.some((pattern) => pattern.test(normalized));
}

/**
 * Journey-profile fields whose value is personal data rather than a plan (panfiloDiscovery.ts
 * DISCOVERY_UPDATABLE_FIELDS): a card never follows the answer that records one, nor the answer
 * to a form that asked for one. Destination, purpose, timeline, studies and work are the plan.
 */
export const PERSONAL_FIELDS: ReadonlySet<string> = new Set([
  'full_name', 'date_of_birth', 'nationality', 'marital_status', 'number_of_dependents',
  'origin_country', 'current_country', 'current_city', 'current_status', 'legal_status',
  'monthly_income_range', 'savings_range', 'has_sponsor', 'has_valid_visa',
  'previous_visa_refusal', 'previous_deportation', 'previous_illegal_entry',
]);

const isYes = (value: unknown) => value === true || (typeof value === 'string' && /^(?:true|sim|yes|oui|si|sí)$/i.test(value.trim()));
const isIrregular = (value: unknown) => typeof value === 'string' && /irregular|ilegal|illegal|undocumented|indocumentad/i.test(value);

/** A profile value that IS a sensitive situation: a past refusal, deportation or irregular entry, an irregular stay. */
export function isSensitiveFieldValue(field: string, value: unknown): boolean {
  if (field === 'previous_visa_refusal' || field === 'previous_deportation' || field === 'previous_illegal_entry') return isYes(value);
  if (field === 'legal_status') return isIrregular(value);
  return false;
}

/**
 * The journey profile says this person's situation is sensitive — whatever the conversation is
 * about, Panfilo shows them no partner. Read to switch ads OFF, never to choose one.
 */
export function isPanfiloClosedFor(profile: object | null | undefined): boolean {
  if (!profile) return false;
  const fields = profile as Record<string, unknown>;
  return ['previous_visa_refusal', 'previous_deportation', 'previous_illegal_entry', 'legal_status']
    .some((field) => isSensitiveFieldValue(field, fields[field]));
}
