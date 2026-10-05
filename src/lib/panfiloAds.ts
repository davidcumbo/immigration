/**
 * Panfilo ads — the sponsored partner after an answer in Panfilo's chats (HIMMIH Ads delivery v2,
 * placement PANFILO_SPONSORED). The rules are in ads/panfiloPlan.ts, the reading of a chat in
 * ads/panfiloMoments.ts, the safety rules in ads/panfiloSafety.ts.
 *
 * The chat passes its conversation as the reader sees it; this hook never sees the AI's prompt and
 * adds nothing to it. It answers with at most one card — the one after the last message — and the
 * "not relevant" the card's menu offers.
 */

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from './AuthContext';
import { adEvents } from './adEvents';
import { releaseUnseenSlots } from './ads/delivery';
import { useAdInventory } from './ads/inventory';
import { mutedPanfiloContexts, mutePanfiloContexts, readPanfiloCards, readPanfiloMutes, recordPanfiloCard } from './ads/panfiloMemory';
import type { PanfiloConversation } from './ads/panfiloMoments';
import { choosePanfiloCard, partnerOf, type PanfiloSurface } from './ads/panfiloPlan';
import { readHiddenAds, setAdUnitHidden, utcDay } from './ads/readerState';
import { matchSignals } from './ads/targeting';
import type { AdSlotChoice } from './ads/types';
import { adViewerDestinationKey, useAdViewer } from './ads/viewer';

export { EMPTY_PANFILO_CONVERSATION, readPanfiloConversation } from './ads/panfiloMoments';
export { isPanfiloClosedFor } from './ads/panfiloSafety';

export interface PanfiloAds {
  /** The card after the last message, if one belongs there. */
  card: AdSlotChoice | undefined;
  /** The reader says the card did not belong: hidden, its topic out of Panfilo for a while, and told to the platform. */
  notRelevant: (choice: AdSlotChoice) => void;
}

export function usePanfiloAds(options: {
  enabled: boolean;
  surfaceKey: PanfiloSurface;
  conversation: PanfiloConversation;
  /** No card at all (panfiloSafety.ts isPanfiloClosedFor, or a chat's own reason). */
  closed?: boolean;
  /**
   * The journey's destination as the page holds it. The discovery chat is where it gets decided,
   * and the ads must not keep the one they read before (viewer.ts holds it for minutes).
   */
  destination?: string | null;
}): PanfiloAds {
  const { enabled, surfaceKey, conversation, closed = false, destination } = options;
  const { session } = useAuth();
  const userId = session?.user?.id ?? null;
  const active = enabled && !!userId;
  const { inventory } = useAdInventory(active);
  const viewer = useAdViewer(active);
  const queryClient = useQueryClient();

  // Leaving the chat lets go of the cards the reader never reached (delivery.ts).
  useEffect(() => (active ? () => releaseUnseenSlots(surfaceKey) : undefined), [active, surfaceKey]);

  const knownDestination = useRef(destination);
  useEffect(() => {
    if (knownDestination.current === destination) return;
    knownDestination.current = destination;
    if (userId) void queryClient.invalidateQueries({ queryKey: adViewerDestinationKey(userId) });
  }, [destination, userId, queryClient]);

  const card = useMemo(() => {
    if (!active || !viewer) return undefined;
    const now = Date.now();
    const muted = mutedPanfiloContexts(readPanfiloMutes(viewer.userId, now), readHiddenAds(viewer.userId).units);
    return choosePanfiloCard({
      inventory, viewer, conversation, surfaceKey, now, history: readPanfiloCards(viewer.userId), muted, closed,
    }) ?? undefined;
  }, [active, inventory, viewer, conversation, surfaceKey, closed]);

  // A card placed after the answer is remembered — for the gap to the next one, the daily limit and
  // the partner rule. Placed, not seen: the chat scrolls to its last message, so the two are the
  // same, and a card placed off-screen still counting errs toward fewer cards. Once per answer
  // (panfiloMemory.ts), however often this runs.
  const tail = conversation.tail;
  useEffect(() => {
    if (!card || !tail || !viewer) return;
    recordPanfiloCard(viewer.userId, {
      surface: surfaceKey,
      answer: tail.key,
      ordinal: tail.ordinal,
      unit: card.unit.id,
      partner: partnerOf(card.unit),
      day: utcDay(Date.now()),
    });
  }, [card, tail, viewer, surfaceKey]);

  const notRelevant = useCallback((choice: AdSlotChoice) => {
    if (!userId) return;
    const contexts = choice.reasons.flatMap((reason) => (reason.kind === 'context' ? [reason.context] : []));
    setAdUnitHidden(userId, choice.unit.id, true);
    mutePanfiloContexts(userId, choice.unit.id, contexts, Date.now());
    // Reporting only, never billed: with the clicks, it says whether the topics are well chosen.
    adEvents.track({
      viewerId: userId,
      unitId: choice.unit.id,
      type: 'NOT_RELEVANT',
      placement: choice.placement,
      preview: choice.preview,
      signals: matchSignals(choice.reasons),
    });
  }, [userId]);

  return { card, notRelevant };
}
