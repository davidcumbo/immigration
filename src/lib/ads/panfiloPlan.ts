/**
 * Sponsored partners in Panfilo's chats (HIMMIH Ads delivery v2, placement PANFILO_SPONSORED) —
 * pure: no React, no network, so the rules are tested directly (panfiloPlan.test.ts).
 *
 * A card follows a COMPLETED answer — never inside one, never while Panfilo is writing or asking
 * the reader for data, never in the AI's prompt or context — and at most one every `every`
 * answers, the first only after the `every`-th: a conversation opens with Panfilo alone.
 *
 * Relevance is contextual and nothing else: the exchange on screen (the reader's question and the
 * answer) is classified in the browser, limited to the contexts the platform marks as Panfilo-
 * eligible (`ad_context_categories.panfilo_eligible`), and an ad appears only when its ad set
 * targets one of them or its own copy is about one. A conversation about anything else — or about
 * a context that is not eligible — gets no card. The conversation never leaves the browser: an
 * event carries the matched context code at most, as on every other surface.
 */

import { detectAdContexts } from './contexts';
import { chooseAdForSlot, deliverySession } from './delivery';
import { readAdDayCounts, readHiddenAds } from './readerState';
import type { AdInventory, AdMatchReason, AdSlotChoice, AdUnit, AdViewer } from './types';

/** One completed answer — with nothing asked of the reader in it — in conversation order. */
export interface PanfiloAnswer {
  /** The message the card would follow. */
  id: string;
  /** What the exchange was about: the reader's question and Panfilo's answer, as shown. */
  text: string;
}

export interface PanfiloAdPlan {
  /** The card that follows answer `id`, if a slot falls there. */
  adAfter(id: string): AdSlotChoice | undefined;
}

export const EMPTY_PANFILO_AD_PLAN: PanfiloAdPlan = Object.freeze({ adAfter: () => undefined });

/** Answers between two cards, and before the first. */
export const PANFILO_ANSWERS_PER_AD = 4;

/**
 * A chat's completed answers, in order: assistant messages after the opening that carry none of
 * the markers `nonAnswer` recognises (each chat knows its own — a field to fill, a document to
 * show…), each with the reader's question before it, as the reader sees them (`shown`).
 */
export function panfiloAnswersFrom(
  messages: ReadonlyArray<{ id?: string; role: string; content: string }>,
  nonAnswer: RegExp,
  shown: (content: string) => string,
): PanfiloAnswer[] {
  const answers: PanfiloAnswer[] = [];
  messages.forEach((message, index) => {
    if (index === 0 || message.role !== 'assistant' || !message.id) return;
    if (nonAnswer.test(message.content)) return;
    const previous = messages[index - 1];
    const question = previous?.role === 'user' ? previous.content : '';
    answers.push({ id: message.id, text: `${question}\n${shown(message.content)}` });
  });
  return answers;
}

/** The contexts an exchange may be matched on — only the ones the platform marks Panfilo-eligible. */
export function panfiloContexts(inventory: AdInventory): ReadonlySet<string> {
  return new Set(inventory.config.contexts.filter((context) => context.panfilo).map((context) => context.code));
}

/**
 * The reasons `unit` belongs after this exchange — its targeted context, or one its copy is about —
 * or null. A broad ad with nothing to say about the conversation never interrupts it.
 */
export function panfiloRelevance(unit: AdUnit, reasons: AdMatchReason[], contexts: readonly string[]): AdMatchReason[] | null {
  if (reasons.some((reason) => reason.kind === 'context')) return reasons;
  const copy = `${unit.headline} ${unit.body ?? ''}`;
  const context = detectAdContexts(copy).find((code) => contexts.includes(code));
  if (!context) return null;
  return [...reasons.filter((reason) => reason.kind !== 'broad'), { kind: 'context', context }];
}

export function buildPanfiloAdPlan(input: {
  inventory: AdInventory | null;
  viewer: AdViewer | null;
  answers: readonly PanfiloAnswer[];
  now: number;
  /** One per chat ("PANFILO:discovery", "PANFILO:prep"): each keeps its own slots. */
  surfaceKey: string;
  every?: number;
}): PanfiloAdPlan {
  const { inventory, viewer, answers, now, surfaceKey } = input;
  const every = Math.max(2, Math.floor(input.every ?? PANFILO_ANSWERS_PER_AD));
  if (!inventory || !viewer || answers.length < every) return EMPTY_PANFILO_AD_PLAN;
  if (!inventory.units.some((unit) => unit.placements.includes('PANFILO_SPONSORED'))) return EMPTY_PANFILO_AD_PLAN;
  const eligible = panfiloContexts(inventory);
  if (eligible.size === 0) return EMPTY_PANFILO_AD_PLAN;

  const slotById = new Map<string, number>();
  for (let index = every - 1; index < answers.length; index += every) slotById.set(answers[index].id, (index + 1) / every - 1);
  const textById = new Map(answers.map((answer) => [answer.id, answer.text]));
  const session = deliverySession(viewer.userId, now);
  const decided = new Map<string, AdSlotChoice | undefined>();

  return {
    adAfter(id: string) {
      if (decided.has(id)) return decided.get(id);
      const slotIndex = slotById.get(id);
      let choice: AdSlotChoice | undefined;
      if (slotIndex !== undefined) {
        const contexts = detectAdContexts(textById.get(id) ?? '', eligible);
        if (contexts.length > 0) {
          choice = chooseAdForSlot(session, {
            inventory,
            viewer,
            placement: 'PANFILO_SPONSORED',
            surfaceKey,
            slotIndex,
            surface: { contexts },
            hidden: readHiddenAds(viewer.userId),
            counts: readAdDayCounts(viewer.userId, now),
            now,
            relevance: (unit, reasons) => panfiloRelevance(unit, reasons, contexts),
          }) ?? undefined;
        }
      }
      decided.set(id, choice);
      return choice;
    },
  };
}
