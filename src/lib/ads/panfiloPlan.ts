/**
 * Sponsored partners in Panfilo's chats (HIMMIH Ads delivery v2, placement PANFILO_SPONSORED) —
 * the rules, tested directly (panfiloPlan.test.ts). A card appears when it makes sense for the
 * reader, never because a number of answers went by:
 *
 *   WHEN    after an answer that is a MOMENT (panfiloMoments.ts): the reader's question or the
 *           answer is about something a partner does; Panfilo set out the routes, added documents
 *           to the checklist or delivered the final plan. Only after the last message, completed.
 *   NEVER   in the first answers (PANFILO_FIRST_ANSWER); under an answer that asks the reader for
 *           something; straight after personal data; in a conversation about a sensitive
 *           situation, or soon after distress; for a person whose journey is itself sensitive
 *           (panfiloSafety.ts); in an interview simulation or with the asylum interlocutor (the
 *           pages switch those off).
 *   WHICH   a partner that serves the reader's DESTINATION — its ad set names that country, so a
 *           reader with no destination yet gets no card — and whose ad is about the moment's
 *           topic: its own words say so, or its ad set names no more than PANFILO_FOCUSED_CONTEXTS
 *           contexts (an ad set that ticks every box is not "about" any of them). On a high-risk
 *           topic, only a verified advertiser. Then the engine's auction, caps and hidden ads
 *           (delivery.ts).
 *   HOW OFTEN  one card at most every PANFILO_MIN_GAP answers, PANFILO_MAX_PER_DAY a day across
 *           both chats, never the same partner twice in one conversation (panfiloMemory.ts).
 *
 * The card is never inside the answer, nor in the AI's prompt or context, and Panfilo never names a
 * partner — its neutrality is what its advice is worth. The conversation never leaves the browser:
 * an event carries the matched context code at most, as on every other surface.
 */

import { chooseAdForSlot, deliverySession } from './delivery';
import { contextMentions, panfiloSlotIndex, type PanfiloConversation, type PanfiloTail } from './panfiloMoments';
import type { PanfiloCardRecord } from './panfiloMemory';
import { isAdHidden, readAdDayCounts, readHiddenAds, utcDay } from './readerState';
import { matchAdUnit } from './targeting';
import type { AdInventory, AdMatchReason, AdSlotChoice, AdUnit, AdViewer } from './types';

/** The first answer a card may follow: never in the first three. */
export const PANFILO_FIRST_ANSWER = 4;
/** Answers from one card to the next, at least. */
export const PANFILO_MIN_GAP = 6;
/** Cards a day, both chats together. */
export const PANFILO_MAX_PER_DAY = 2;
/** Contexts an ad set may name and still be taken at its word without its ad saying so. */
export const PANFILO_FOCUSED_CONTEXTS = 2;

export type PanfiloSurface = 'PANFILO:discovery' | 'PANFILO:prep';

/** The contexts an exchange may be matched on — only the ones the platform marks Panfilo-eligible. */
export function panfiloContexts(inventory: AdInventory): ReadonlySet<string> {
  return new Set(inventory.config.contexts.filter((context) => context.panfilo).map((context) => context.code));
}

/** The partner behind an ad — "never the same partner twice" is about the business, not the creative. */
export function partnerOf(unit: AdUnit): string {
  return unit.advertiser.id ?? `unit:${unit.id}`;
}

/**
 * The reasons `unit` belongs after a moment about `contexts` (most specific first), or null.
 * `reasons` are targeting's (targeting.ts); the one context kept is the topic the ad is about.
 */
export function panfiloRelevance(
  unit: AdUnit,
  reasons: AdMatchReason[],
  input: { contexts: readonly string[]; highRisk: ReadonlySet<string>; partnersShown: ReadonlySet<string> },
): AdMatchReason[] | null {
  // The partner serves where the reader is going: the ad set names it, and the reader's matched.
  if (!reasons.some((reason) => reason.kind === 'destination')) return null;
  if (input.partnersShown.has(partnerOf(unit))) return null;

  const targeted = unit.targeting.contexts;
  const focused = targeted.length > 0 && targeted.length <= PANFILO_FOCUSED_CONTEXTS;
  const says = contextMentions(`${unit.headline} ${unit.body ?? ''}`);
  const topic = input.contexts.find((code) =>
    (targeted.length === 0 || targeted.includes(code)) && (focused || says.has(code)));
  if (!topic) return null;
  if (input.highRisk.has(topic) && !unit.advertiser.verified) return null;

  return [...reasons.filter((reason) => reason.kind !== 'broad' && reason.kind !== 'context'), { kind: 'context', context: topic }];
}

export interface PanfiloCardInput {
  inventory: AdInventory | null;
  viewer: AdViewer | null;
  conversation: PanfiloConversation;
  /** One per chat: each keeps its own conversation, cards and slots. */
  surfaceKey: PanfiloSurface;
  now: number;
  /** Cards this device has shown in Panfilo (panfiloMemory.ts). */
  history: readonly PanfiloCardRecord[];
  /** Topics the reader called not relevant. */
  muted?: ReadonlySet<string>;
  /** Nothing at all: the person's journey is sensitive, or the chat is (the asylum interlocutor). */
  closed?: boolean;
}

/** May a card follow the answer on screen at all — whatever ad it would be? */
function isMoment(conversation: PanfiloConversation, tail: PanfiloTail): boolean {
  return !conversation.sensitive && tail.hold === null && tail.moment !== null && tail.ordinal >= PANFILO_FIRST_ANSWER;
}

/** The card after the answer on screen, or null when none belongs there. */
export function choosePanfiloCard(input: PanfiloCardInput): AdSlotChoice | null {
  const { inventory, viewer, conversation, surfaceKey, now, history } = input;
  const tail = conversation.tail;
  if (input.closed || !inventory || !viewer || !tail || !isMoment(conversation, tail)) return null;
  if (!inventory.units.some((unit) => unit.placements.includes('PANFILO_SPONSORED'))) return null;

  const eligible = panfiloContexts(inventory);
  const muted = input.muted ?? new Set<string>();
  const contexts = tail.contexts.filter((code) => eligible.has(code) && !muted.has(code));
  if (contexts.length === 0) return null;

  const highRisk = new Set(inventory.config.contexts.filter((context) => context.highRisk).map((context) => context.code));
  const hidden = readHiddenAds(viewer.userId);
  const slotIndex = panfiloSlotIndex(tail.key);
  // This conversation's cards: the answers in it that a card followed.
  const answerKeys = new Set(conversation.answers.map((answer) => answer.key));
  const here = history.filter((record) => record.surface === surfaceKey && answerKeys.has(record.answer));

  // The card this answer already had (a reload, a re-render) stays while it is still allowed.
  // Showing it again is not a new card: no gap, limit or partner rule applies to it.
  const earlier = here.find((record) => record.answer === tail.key);
  if (earlier) {
    const unit = inventory.units.find((candidate) => candidate.id === earlier.unit);
    if (!unit || isAdHidden(hidden, unit)) return null;
    const match = matchAdUnit(unit, viewer, { contexts }, 'PANFILO_SPONSORED');
    const reasons = match.eligible ? panfiloRelevance(unit, match.reasons, { contexts, highRisk, partnersShown: new Set() }) : null;
    if (!reasons) return null;
    return { unit, reasons, placement: 'PANFILO_SPONSORED', slotKey: `${surfaceKey}#${slotIndex}`, preview: inventory.preview };
  }

  const lastCard = here.reduce((last, record) => Math.max(last, record.ordinal), Number.NEGATIVE_INFINITY);
  if (tail.ordinal - lastCard < PANFILO_MIN_GAP) return null;
  const today = utcDay(now);
  if (history.filter((record) => record.day === today).length >= PANFILO_MAX_PER_DAY) return null;

  const partnersShown = new Set(here.map((record) => record.partner));
  return chooseAdForSlot(deliverySession(viewer.userId, now), {
    inventory,
    viewer,
    placement: 'PANFILO_SPONSORED',
    surfaceKey,
    slotIndex,
    surface: { contexts },
    hidden,
    counts: readAdDayCounts(viewer.userId, now),
    now,
    relevance: (unit, reasons) => panfiloRelevance(unit, reasons, { contexts, highRisk, partnersShown }),
  });
}
