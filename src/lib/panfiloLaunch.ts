/**
 * "Organizar o meu processo de viagem" on the Home (the owner, 2026-10-30): the member types their
 * first words into Panfilo.ai's box right there, and sending takes them straight to the chat, which
 * starts with those words.
 *
 * The words travel as the navigation's own state — in memory, never in the address — and the
 * Painel de Viagem reads them once and clears them (MyJourneyPage). Whatever arrives there is
 * untrusted: it is a string, trimmed, and bounded.
 */

import { deliveryLanguage } from './i18n/officialLanguageFallback';

export const PANFILO_START_STATE_KEY = 'panfiloStart';
/** The longest first message sent this way. */
export const PANFILO_START_MAX_LENGTH = 2000;

export function panfiloStartState(message: string): { [PANFILO_START_STATE_KEY]: string } {
  return { [PANFILO_START_STATE_KEY]: message.trim().slice(0, PANFILO_START_MAX_LENGTH) };
}

export const PANFILO_OPEN_STATE_KEY = 'panfiloOpen';

/** "Just open the chat": Panfilo.ai's avatar and name on the Home go to the chat full screen, with nothing typed first. */
export function panfiloOpenState(): { [PANFILO_OPEN_STATE_KEY]: true } {
  return { [PANFILO_OPEN_STATE_KEY]: true };
}

/** True only for the exact marker `panfiloOpenState()` sets; any other state is not a request to open the chat. */
export function readPanfiloOpen(state: unknown): boolean {
  if (typeof state !== 'object' || state === null) return false;
  return (state as Record<string, unknown>)[PANFILO_OPEN_STATE_KEY] === true;
}

/** The first message a navigation carries, or null when it carries none (or something else). */
export function readPanfiloStart(state: unknown): string | null {
  if (typeof state !== 'object' || state === null) return null;
  const value = (state as Record<string, unknown>)[PANFILO_START_STATE_KEY];
  if (typeof value !== 'string') return null;
  const message = value.trim().slice(0, PANFILO_START_MAX_LENGTH);
  return message || null;
}

/**
 * First words for Destinos "Criar uma nova viagem": open Panfilo.ai already saying
 * the member wants to travel to that country, in the reader's language.
 */
const TRAVEL_INTENT: Readonly<Record<string, (country: string) => string>> = {
  pt: (country) => `Quero viajar para ${country}`,
  en: (country) => `I want to travel to ${country}`,
  es: (country) => `Quiero viajar a ${country}`,
  fr: (country) => `Je veux voyager vers ${country}`,
  sw: (country) => `Ninataka kusafiri kwenda ${country}`,
};

export function countryTravelPanfiloMessage(
  countryName: string,
  language: string | null | undefined,
): string {
  const name = countryName.trim();
  // African UI locales → delivery catalogue (ln→fr, umb→pt, zu→en, …).
  const base = deliveryLanguage(language);
  const build = TRAVEL_INTENT[base] ?? TRAVEL_INTENT.pt;
  return build(name || '…').slice(0, PANFILO_START_MAX_LENGTH);
}

/**
 * First words for Perfil Profissional "Criar com IA" (/jobs/profile): open Panfilo.ai
 * asking to build or complete the structured Professional Profile — not a job vacancy.
 * (Job detail uses talentCvForJobPanfiloMessage instead.)
 */
const TALENT_CV_INTENT: Readonly<Record<string, string>> = {
  pt: 'Estou no meu Perfil Profissional (/jobs/profile). Preciso que me cries ou completes o CV estruturado aqui: lê get_talent_profile e get_user_profile, pergunta-me o objetivo (trabalho, estudo, emigrar) e o destino se ainda não souberes, sugere o modelo internacional e o estilo adequados (Europass, americano, canadiano, brasileiro, japonês, …) — sem vaga concreta — e substitui no perfil o que for diferente; não acumules conteúdo antigo. Pergunta só o que falta.',
  en: 'I am on my Professional Profile (/jobs/profile). Please create or complete my structured CV here: read get_talent_profile and get_user_profile, ask my goal (work, study, migrate) and destination if you do not know them yet, suggest the right international model and style (Europass, American, Canadian, Brazilian, Japanese, …) — no specific job vacancy — and replace anything that differs in the profile; do not keep old conflicting content. Ask only what is still missing.',
  es: 'Estoy en mi Perfil Profesional (/jobs/profile). Necesito que crees o completes aquí mi CV estructurado: lee get_talent_profile y get_user_profile, pregúntame el objetivo (trabajo, estudio, emigrar) y el destino si aún no los sabes, sugiere el modelo internacional y el estilo adecuados (Europass, americano, canadiense, brasileño, japonés, …) — sin una vacante concreta — y sustituye en el perfil lo que sea distinto; no acumules contenido antiguo. Pregunta solo lo que falta.',
  fr: "Je suis sur mon Profil professionnel (/jobs/profile). J'ai besoin que tu crées ou complètes ici mon CV structuré : lis get_talent_profile et get_user_profile, demande-moi l'objectif (travail, études, emigrer) et la destination si tu ne les connais pas encore, propose le modèle international et le style adaptés (Europass, américain, canadien, brésilien, japonais, …) — sans poste précis — et remplace dans le profil ce qui diffère ; n'accumule pas l'ancien contenu. Ne demande que ce qui manque.",
  sw: 'Niko kwenye Wasifu wangu wa Kitaaluma (/jobs/profile). Nahitaji uunde au ukamilishe CV yangu iliyopangwa hapa: soma get_talent_profile na get_user_profile, uniulize lengo (kazi, masomo, kuhama) na mahali ninakoelekea ikiwa bado hujajua, nipendekeze modeli ya kimataifa na mtindo unaofaa (Europass, Marekani, Kanada, Brazili, Japani, …) — bila nafasi mahususi ya kazi — na ubadilishe katika wasifu yaliyo tofauti; usihifadhi yaliyopita yanayokinzana. Uliza tu kile kinachokosekana.',
};

export function talentCvPanfiloMessage(language: string | null | undefined): string {
  const base = deliveryLanguage(language);
  return (TALENT_CV_INTENT[base] ?? TALENT_CV_INTENT.pt).slice(0, PANFILO_START_MAX_LENGTH);
}

/**
 * First words from a job detail "Criar CV para esta vaga": open Panfilo.ai already
 * naming that HIMMIH Talent job (title + path) so it can load requirements and tailor the CV.
 */
const TALENT_CV_FOR_JOB: Readonly<Record<string, (title: string, path: string) => string>> = {
  pt: (title, path) =>
    `Preciso que me crie um CV agora para a vaga «${title}» (${path}). Sugere-me o modelo internacional (Europass, americano, canadiano, …) e o estilo mais adequados a esta vaga, cruza os requisitos com o meu perfil, pergunta-me só o que ainda precisares, e substitui no Perfil Profissional o que for diferente — não acumules o CV antigo.`,
  en: (title, path) =>
    `I need you to create a CV for me now for the job “${title}” (${path}). Suggest the international model (Europass, American, Canadian, …) and style that best fit this job, cross the requirements with my profile, ask me only what you still need, and replace anything that differs in my Professional Profile — do not keep the old conflicting CV content.`,
  es: (title, path) =>
    `Necesito que me crees un CV ahora para la vacante «${title}» (${path}). Sugiere el modelo internacional (Europass, americano, canadiense, …) y el estilo más adecuados a esta vacante, cruza los requisitos con mi perfil, pregúntame solo lo que aún necesites, y sustituye en el Perfil Profesional lo que sea distinto — no acumules el CV antiguo.`,
  fr: (title, path) =>
    `J'ai besoin que tu me crées un CV maintenant pour le poste « ${title} » (${path}). Propose-moi le modèle international (Europass, américain, canadien, …) et le style les plus adaptés à ce poste, croise les exigences avec mon profil, ne me demande que ce qu'il te manque encore, et remplace dans le Profil professionnel ce qui diffère — n'accumule pas l'ancien CV.`,
  sw: (title, path) =>
    `Nahitaji uninunie CV sasa kwa nafasi «${title}» (${path}). Nipendekeze modeli ya kimataifa (Europass, Marekani, Kanada, …) na mtindo unaofaa zaidi kazi hii, linganisha mahitaji na wasifu wangu, uniulize tu kile unachohitaji bado, na ubadilishe katika Wasifu wa Kitaaluma yaliyo tofauti — usihifadhi CV ya zamani inayokinzana.`,
};

const JOB_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function talentCvForJobPanfiloMessage(options: {
  jobId: string;
  jobTitle: string;
  language: string | null | undefined;
}): string {
  const id = options.jobId.trim().toLowerCase();
  if (!JOB_ID_RE.test(id)) return talentCvPanfiloMessage(options.language);
  const title = options.jobTitle.trim().slice(0, 120) || '…';
  const path = `/jobs/${id}`;
  const base = deliveryLanguage(options.language);
  const build = TALENT_CV_FOR_JOB[base] ?? TALENT_CV_FOR_JOB.pt;
  return build(title, path).slice(0, PANFILO_START_MAX_LENGTH);
}
