/**
 * Reading a Panfilo chat for the sponsored partner (HIMMIH Ads delivery v2, PANFILO_SPONSORED):
 * whether the answer on screen is a MOMENT a partner may follow, what it is about, and what holds
 * a card back. Pure — the rules that use this are in panfiloPlan.ts, the safety lexicon in
 * panfiloSafety.ts.
 *
 * A card follows a moment, never a count. The moments, in the order a conversation reaches them:
 *   topic      the reader's question, or Panfilo's answer, is ABOUT something a partner does —
 *              accommodation, flights, insurance, money transfer, a language course… "About": the
 *              question names it, or the answer comes back to it (ANSWER_MENTIONS_FOR_TOPIC). A word
 *              in passing is not a topic.
 *   routes     Panfilo set out the routes, with their pros and cons, for the reader to choose.
 *   documents  Panfilo added documents to the reader's checklist ([DOCUMENT_REQUEST]).
 *   plan       Panfilo delivered the final plan ([FINAL_PLAN]).
 * At routes, documents and plan the reader is deciding or about to act: that is where immigration
 * services belong (DECISION_CONTEXT — translation, apostille, legalisation, lawyers). Elsewhere they
 * appear only when the reader asks for a professional, never because an immigration word was said,
 * which in this chat is every answer.
 *
 * Only the answer on screen (the tail) is classified: a card only ever follows the last message,
 * and every earlier answer needs no more than its place in the conversation.
 */

import { CONTEXT_PHRASES, normalizeContextText } from './contexts';
import {
  DISTRESS_QUIET_ANSWERS,
  PERSONAL_FIELDS,
  disclosesPersonalData,
  isSensitiveFieldValue,
  sensitiveSituation,
  showsDistress,
} from './panfiloSafety';

export type PanfiloChat = 'discovery' | 'prep';
export type PanfiloMoment = 'topic' | 'routes' | 'documents' | 'plan';
/** Why no card may follow an answer, moment or not. */
export type PanfiloHold = 'asks' | 'sensitive' | 'distress' | 'personal';

/** Partners for the moments of decision, and for a reader asking for a professional. */
export const DECISION_CONTEXT = 'IMMIGRATION_SERVICES';
/** Mentions of a context in Panfilo's answer that make the answer about it. */
export const ANSWER_MENTIONS_FOR_TOPIC = 2;

/** One of Panfilo's answers — the opening is not one — by its place in the conversation. */
export interface PanfiloAnswerRef {
  /** The message id. */
  id: string;
  /**
   * Its place and its words — stable across reloads and engines, where the id may not be (an old
   * chat is given fresh ids each time it loads). Two conversations never share one.
   */
  key: string;
  /** 1-based, counting every answer after the opening. */
  ordinal: number;
}

/** The answer on screen, read for a card. */
export interface PanfiloTail extends PanfiloAnswerRef {
  moment: PanfiloMoment | null;
  /** What the moment is about — ad context codes, most specific first. Empty when not a moment. */
  contexts: string[];
  hold: PanfiloHold | null;
}

export interface PanfiloConversation {
  answers: readonly PanfiloAnswerRef[];
  /** The last message, when it is a completed answer — the only place a card can go. */
  tail: PanfiloTail | null;
  /** The reader brought up a sensitive situation: no card for the rest of this conversation. */
  sensitive: boolean;
}

export const EMPTY_PANFILO_CONVERSATION: PanfiloConversation = Object.freeze({ answers: [], tail: null, sensitive: false });

/** Answers that ask the reader for something: a field to fill, yes or no, a document to show — or grade them. */
const ASKS: Record<PanfiloChat, RegExp> = {
  discovery: /\[(?:FIELD_REQUEST|YESNO_CHECK)\]/i,
  prep: /\[(?:REQUEST_DOCUMENT|CORRECT_ANSWER)\]/i,
};

/** Internal blocks no reader sees, and the bare tags around what they do see. */
const MARKER_BLOCK = /\[(FIELD_REQUEST|FIELD_SET|DOCUMENT_REQUEST|YESNO_CHECK|CORRECT_ANSWER)\][\s\S]*?\[\/\1\]/gi;
const MARKER_TAG = /\[\/?(?:FINAL_PLAN|REQUEST_DOCUMENT|YESNO_CHECK)\]/gi;
const FINAL_PLAN = /\[FINAL_PLAN\][\s\S]*?\[\/FINAL_PLAN\]/i;

/** Longest text read per message — a long final plan included. */
const MAX_TEXT = 12000;

/**
 * Asking for a professional or a document service — a lawyer, an agency, a translator, an
 * apostille. Never a bare "consultor" or "especialista": that is someone's job title.
 */
export const PROVIDER_PHRASES: readonly string[] = Object.freeze([
  'advogado', 'advogada', 'advogados', 'advogadas', 'solicitador', 'solicitadora', 'jurista', 'apoio juridico',
  'assessoria juridica', 'consultoria juridica', 'consultor de imigracao', 'consultoria de imigracao',
  'agencia de imigracao', 'agencias de imigracao', 'agente de imigracao', 'especialista em imigracao',
  'especialistas em imigracao', 'despachante', 'tradutor', 'tradutora', 'tradutores', 'traducao', 'traducoes',
  'traducao certificada', 'apostila', 'apostilha', 'apostilar', 'apostilhar', 'legalizacao', 'legalizar documentos',
  'reconhecimento de assinatura', 'notario',
  'lawyer', 'lawyers', 'attorney', 'attorneys', 'solicitor', 'immigration consultant', 'immigration consultants',
  'immigration agency', 'immigration agent', 'immigration specialist', 'legal advice', 'legal help', 'translator',
  'translators', 'translation', 'translations', 'certified translation', 'sworn translation', 'apostille',
  'legalisation', 'legalization', 'notary',
  'abogado', 'abogada', 'abogados', 'asesor de inmigracion', 'asesoria legal', 'asesoria juridica', 'gestoria',
  'agencia de inmigracion', 'traductor', 'traductora', 'traduccion', 'traduccion jurada', 'apostilla',
  'apostillar', 'legalizacion',
  'avocat', 'avocate', 'avocats', 'conseiller juridique', 'aide juridique', 'conseil juridique', 'traducteur',
  'traductrice', 'traduction', 'traduction certifiee', 'traduction assermentee', 'notaire',
]);

/**
 * Words this chat uses for a context that the shared classifier (contexts.ts) leaves out because
 * elsewhere they mean something else: in a conversation about emigrating a "voo com escala" is a
 * layover, and opening a bank account is what money-transfer partners do. Phrases only — "escala"
 * alone is also a pay scale.
 */
export const PANFILO_TOPIC_PHRASES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  FLIGHTS: [
    'escala em', 'escalas em', 'voo com escala', 'voos com escala', 'voo com escalas', 'voos com escalas',
    'fazer escala', 'faco escala', 'tenho escala', 'sem escalas', 'voo de ligacao', 'voos de ligacao',
    'layover', 'layovers', 'stopover', 'stopovers', 'connecting flight', 'connecting flights',
    'vuelo con escala', 'vuelos con escala', 'hacer escala', 'tengo escala',
    'vol avec escale', 'vols avec escale', 'faire escale', 'escale a',
  ],
  MONEY_TRANSFER: [
    'conta bancaria', 'contas bancarias', 'conta no banco', 'conta num banco', 'abrir conta no banco',
    'bank account', 'bank accounts', 'open a bank account',
    'cuenta bancaria', 'cuentas bancarias', 'cuenta en el banco',
    'compte bancaire', 'comptes bancaires', 'compte en banque',
  ],
});

/** Every context's phrases: the shared classifier's, then this chat's own. */
const TOPIC_PHRASES: ReadonlyArray<readonly [string, readonly string[]]> = Object.entries(CONTEXT_PHRASES)
  .map(([code, phrases]) => [code, [...phrases, ...(PANFILO_TOPIC_PHRASES[code] ?? [])]] as const);

/** Panfilo weighing routes: a list of at least two, with the good and the bad of them. */
const LIST_ITEM = /^[ \t]*(?:#{1,6}[ \t]*)?(?:\*\*)?(?:\d{1,2}[.)]|[-*•])[ \t]+\S/gm;
const PROS: readonly string[] = [
  'pros', 'vantagem', 'vantagens', 'ponto forte', 'pontos fortes', 'beneficios', 'advantage', 'advantages',
  'upside', 'upsides', 'strengths', 'ventaja', 'ventajas', 'puntos fuertes', 'avantage', 'avantages', 'points forts',
];
const CONS: readonly string[] = [
  'contras', 'desvantagem', 'desvantagens', 'ponto fraco', 'pontos fracos', 'inconveniente', 'inconvenientes',
  'disadvantage', 'disadvantages', 'cons', 'downside', 'downsides', 'drawback', 'drawbacks', 'weaknesses',
  'desventaja', 'desventajas', 'puntos debiles', 'inconvenient', 'inconvenients', 'points faibles',
];

function normalized(text: string): string {
  return normalizeContextText(text.slice(0, MAX_TEXT));
}

/** Distinct places `haystack` (normalized) says one of `phrases` — "transporte público" is one place, not two. */
function countMentions(haystack: string, phrases: readonly string[]): number {
  const starts = new Set<number>();
  for (const phrase of phrases) {
    const needle = ` ${phrase} `;
    for (let at = haystack.indexOf(needle); at !== -1; at = haystack.indexOf(needle, at + 1)) starts.add(at);
  }
  return starts.size;
}

function mentionsIn(haystack: string): Map<string, number> {
  const counts = new Map<string, number>();
  if (haystack.trim() === '') return counts;
  for (const [code, phrases] of TOPIC_PHRASES) {
    const count = countMentions(haystack, phrases);
    if (count > 0) counts.set(code, count);
  }
  return counts;
}

/**
 * How many times `text` mentions each ad context, in CONTEXT_PHRASES order — the conversation and
 * the ads read with the same words.
 */
export function contextMentions(text: string): Map<string, number> {
  return mentionsIn(normalized(text));
}

function routesIn(answer: string, haystack: string): boolean {
  if ((answer.match(LIST_ITEM)?.length ?? 0) < 2) return false;
  return countMentions(haystack, PROS) > 0 && countMentions(haystack, CONS) > 0;
}

export function presentsRoutes(answer: string): boolean {
  return routesIn(answer, normalized(answer));
}

function markerBodies(content: string, marker: string): string[] {
  const regex = new RegExp(`\\[${marker}\\]([\\s\\S]*?)\\[\\/${marker}\\]`, 'gi');
  return Array.from(content.matchAll(regex), (match) => match[1]);
}

function parsedMarkers(content: string, marker: string): Record<string, unknown>[] {
  return markerBodies(content, marker).flatMap((body) => {
    try {
      const parsed: unknown = JSON.parse(body.trim());
      const list = Array.isArray(parsed) ? parsed : [parsed];
      return list.filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null);
    } catch {
      return [];
    }
  });
}

/** The profile fields a discovery answer asks the reader for ([FIELD_REQUEST]). */
function requestedFields(content: string): string[] {
  return parsedMarkers(content, 'FIELD_REQUEST').flatMap((item) => (typeof item.field === 'string' ? [item.field] : []));
}

/** The profile values a discovery answer records ([FIELD_SET]). */
function recordedFields(content: string): { field: string; value: unknown }[] {
  return parsedMarkers(content, 'FIELD_SET').flatMap((item) => (typeof item.field === 'string' ? [{ field: item.field, value: item.value }] : []));
}

/** The documents a discovery answer adds to the checklist ([DOCUMENT_REQUEST]), as text to read — or null. */
function addedDocuments(content: string): string | null {
  const documents = parsedMarkers(content, 'DOCUMENT_REQUEST').flatMap((item) => {
    const title = typeof item.title === 'string' ? item.title.trim() : '';
    if (!title) return [];
    return [`${title}. ${typeof item.description === 'string' ? item.description : ''}`];
  });
  return documents.length > 0 ? documents.join('\n') : null;
}

/** 32-bit FNV-1a — a fingerprint, never anything secret. */
function fnv1a(value: string): number {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function answerKey(chat: PanfiloChat, ordinal: number, content: string): string {
  const words = content.replace(/\s+/g, ' ').trim().slice(0, 240);
  return `${ordinal}:${fnv1a(`${chat}|${words}`).toString(36)}`;
}

/**
 * The delivery slot (delivery.ts) of the card after one answer: one per answer, so two
 * conversations never share a slot, as two ordinals of the same number would.
 */
export function panfiloSlotIndex(answerKey: string): number {
  return fnv1a(answerKey) & 0x7fffffff;
}

/**
 * What one exchange is about and when it happens: `question` is the reader's message before the
 * answer ('' when there is none), `shownAnswer` the answer as the reader sees it, `raw` the answer
 * with its markers.
 */
function readMoment(chat: PanfiloChat, question: string, shownAnswer: string, raw: string): { moment: PanfiloMoment | null; contexts: string[] } {
  const questionText = normalized(question);
  const answerText = normalized(shownAnswer);
  const asked = mentionsIn(questionText);
  const answered = mentionsIn(answerText);
  const about = Object.keys(CONTEXT_PHRASES).filter((code) => code !== DECISION_CONTEXT
    && ((asked.get(code) ?? 0) > 0 || (answered.get(code) ?? 0) >= ANSWER_MENTIONS_FOR_TOPIC));
  const forProvider = countMentions(questionText, PROVIDER_PHRASES) > 0
    || countMentions(answerText, PROVIDER_PHRASES) >= ANSWER_MENTIONS_FOR_TOPIC;

  const documents = chat === 'discovery' ? addedDocuments(raw) : null;
  const moment: PanfiloMoment | null = documents ? 'documents'
    : chat === 'discovery' && FINAL_PLAN.test(raw) ? 'plan'
    : routesIn(shownAnswer, answerText) ? 'routes'
    : about.length > 0 || forProvider ? 'topic'
    : null;
  if (!moment) return { moment: null, contexts: [] };

  // What the documents are (insurance, a flight booking, proof of accommodation…) is what the
  // reader now has to go and get.
  const needed = documents
    ? [...contextMentions(documents).keys()].filter((code) => code !== DECISION_CONTEXT)
    : [];
  const decision = moment !== 'topic' || forProvider;
  const contexts = [...new Set([...needed, ...about, ...(decision ? [DECISION_CONTEXT] : [])])];
  return { moment, contexts };
}

/**
 * A Panfilo chat, read for the sponsored partner. `shown` turns a message into what the reader
 * sees (each chat strips its own internal text); markers are read from the message itself.
 */
export function readPanfiloConversation(
  messages: ReadonlyArray<{ id?: string; role: string; content: string }>,
  options: { chat: PanfiloChat; shown: (content: string) => string },
): PanfiloConversation {
  const { chat, shown } = options;
  const answers: PanfiloAnswerRef[] = [];
  let ordinal = 0;
  let sensitive = false;
  let distressed = false;
  let lastDistressAnswer = Number.NEGATIVE_INFINITY;

  messages.forEach((message, index) => {
    if (message.role === 'user') {
      if (!sensitive && sensitiveSituation(message.content)) sensitive = true;
      if (showsDistress(message.content)) distressed = true;
      return;
    }
    // The opening is Panfilo's, before anyone asked anything: not an answer.
    if (message.role !== 'assistant' || index === 0) return;
    ordinal += 1;
    if (distressed) {
      lastDistressAnswer = ordinal;
      distressed = false;
    }
    if (!sensitive && chat === 'discovery'
      && recordedFields(message.content).some(({ field, value }) => isSensitiveFieldValue(field, value))) {
      sensitive = true;
    }
    if (message.id) answers.push({ id: message.id, key: answerKey(chat, ordinal, message.content), ordinal });
  });

  const lastIndex = messages.length - 1;
  const last = messages[lastIndex];
  const ref = answers[answers.length - 1];
  if (!last || last.role !== 'assistant' || lastIndex === 0 || !ref || ref.id !== last.id) {
    return { answers, tail: null, sensitive };
  }

  const raw = last.content;
  const previous = messages[lastIndex - 1];
  const question = previous?.role === 'user' ? previous.content : '';
  const askedBefore = previous?.role === 'user' ? messages[lastIndex - 2] : undefined;
  const shownAnswer = shown(raw).replace(MARKER_BLOCK, ' ').replace(MARKER_TAG, ' ');

  const personal = disclosesPersonalData(question)
    || (chat === 'discovery' && recordedFields(raw).some(({ field }) => PERSONAL_FIELDS.has(field)))
    || (chat === 'discovery' && askedBefore?.role === 'assistant'
      && requestedFields(askedBefore.content).some((field) => PERSONAL_FIELDS.has(field)));
  const hold: PanfiloHold | null = ASKS[chat].test(raw) ? 'asks'
    : sensitiveSituation(shownAnswer) ? 'sensitive'
    : ref.ordinal - lastDistressAnswer < DISTRESS_QUIET_ANSWERS ? 'distress'
    : personal ? 'personal'
    : null;

  return { answers, tail: { ...ref, ...readMoment(chat, question, shownAnswer, raw), hold }, sensitive };
}
