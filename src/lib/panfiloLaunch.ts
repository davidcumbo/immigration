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
 * Short hand-over for Perfil Profissional "Criar com IA": what the member sees in the chat.
 * Tool protocol / Europass / replace-vs-accumulate live in `panfiloCvProtocol` (system prompt).
 * (Job detail uses talentCvForJobPanfiloMessage instead.)
 */
const TALENT_CV_INTENT: Readonly<Record<string, string>> = {
  pt: 'Quero criar o meu CV',
  en: 'I want to create my CV',
  es: 'Quiero crear mi CV',
  fr: 'Je veux créer mon CV',
  sw: 'Ninataka kuunda CV yangu',
};

export function talentCvPanfiloMessage(language: string | null | undefined): string {
  const base = deliveryLanguage(language);
  return (TALENT_CV_INTENT[base] ?? TALENT_CV_INTENT.pt).slice(0, PANFILO_START_MAX_LENGTH);
}

/**
 * Short hand-over from job detail "Criar CV para esta vaga": vacancy title + path only.
 * The server prompt loads requirements and suggests the international model.
 */
const TALENT_CV_FOR_JOB: Readonly<Record<string, (title: string, path: string) => string>> = {
  pt: (title, path) => `Quero um CV para a vaga «${title}» (${path})`,
  en: (title, path) => `I want a CV for the job “${title}” (${path})`,
  es: (title, path) => `Quiero un CV para la vacante «${title}» (${path})`,
  fr: (title, path) => `Je veux un CV pour le poste « ${title} » (${path})`,
  sw: (title, path) => `Ninataka CV kwa nafasi «${title}» (${path})`,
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
