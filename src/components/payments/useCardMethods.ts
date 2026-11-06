import { useCallback, useEffect, useRef, useState } from 'react';
import { nativeBridge } from '../../lib/nativeBridge';
import type { CardItemQuote, MethodsResponse } from '../../lib/paymentContract';
import { getCardMethods } from '../../lib/paymentsClient';

type CardPurpose = MethodsResponse['purpose'];

/**
 * How long a tap on a pack or a plan waits for the methods answer when it arrives before it. The request has
 * its own 10 s limit; a member does not wait that long to be told what he already tapped.
 */
export const CARD_ANSWER_PATIENCE_MS = 3000;

/**
 * What the card option of one pack or plan looks like right now, or undefined when card is closed for
 * it. Closed means undefined for every reason alike (no answer yet, card off, item not enabled), so the
 * caller has one test to make and the screen stays today's manual-only one.
 */
export function cardQuoteFor(methods: MethodsResponse | null, itemId: string): CardItemQuote | undefined {
  if (methods === null || !methods.card.open) return undefined;
  return Object.prototype.hasOwnProperty.call(methods.card.items, itemId) ? methods.card.items[itemId] : undefined;
}

interface Answer {
  /** Who and what the answer is for: an answer for another account or purpose is never shown. */
  key: string;
  methods: MethodsResponse | null;
}

/**
 * Asks the server once which items can be paid by card, beside the page's own loading: the page never
 * waits for it, never shows a skeleton for it and has no banner for its failure (`null` is "card
 * closed"). There is no polling and no refetch on focus; the only other read is `reload`, which the
 * page calls after something changed what card means for the member (a completed payment, a cancelled
 * renewal). An answer is filed under the account and purpose it was asked for, so a sign-in as someone
 * else can never show the previous member's card options. The native app sells nothing (the stores' rule for digital
 * goods; the owner, 2026-10-31), so there it never asks: the answer stays "no answer" and no request leaves the phone.
 *
 * `answered` tells "no answer yet" from "card closed", which both read as `methods === null`: a tap that
 * arrives before the answer takes `whenAnswered()` first, so the choice between card and transfer is not
 * skipped just because the network was slow. A failed or missing answer still ends as null, so a tap is
 * never held longer than the patience and a closed card never blocks the manual way.
 */
export function useCardMethods(purpose: CardPurpose, userId: string | undefined): {
  methods: MethodsResponse | null;
  answered: boolean;
  whenAnswered: () => Promise<MethodsResponse | null>;
  reload: () => void;
} {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [reads, setReads] = useState(0);
  const key = `${purpose}:${userId ?? ''}`;
  const native = nativeBridge() !== null;
  // The newest answer, set in the same step as the state: a tap in the render before the state shows it still finds it.
  const newest = useRef<Answer | null>(null);
  const waiting = useRef(new Set<(methods: MethodsResponse | null) => void>());

  useEffect(() => {
    if (!userId || native) return undefined;
    let stale = false;
    void getCardMethods(purpose, userId).then((methods) => {
      if (stale) return;
      newest.current = { key: `${purpose}:${userId}`, methods };
      setAnswer(newest.current);
      for (const wake of waiting.current) wake(methods);
      waiting.current.clear();
    });
    return () => { stale = true; };
  }, [purpose, userId, native, reads]);

  const reload = useCallback(() => setReads((count) => count + 1), []);

  const whenAnswered = useCallback(() => new Promise<MethodsResponse | null>((resolve) => {
    if (!userId || native) {
      resolve(null);
      return;
    }
    if (newest.current !== null && newest.current.key === key) {
      resolve(newest.current.methods);
      return;
    }
    const wake = (methods: MethodsResponse | null) => {
      clearTimeout(timer);
      resolve(methods);
    };
    const timer = setTimeout(() => {
      waiting.current.delete(wake);
      resolve(null);
    }, CARD_ANSWER_PATIENCE_MS);
    waiting.current.add(wake);
  }), [userId, native, key]);

  const answered = answer !== null && answer.key === key;
  return { methods: answered ? answer.methods : null, answered, whenAnswered, reload };
}
