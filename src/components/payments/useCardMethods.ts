import { useCallback, useEffect, useState } from 'react';
import type { CardItemQuote, MethodsResponse } from '../../lib/paymentContract';
import { getCardMethods } from '../../lib/paymentsClient';

type CardPurpose = MethodsResponse['purpose'];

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
 * else can never show the previous member's card options.
 */
export function useCardMethods(purpose: CardPurpose, userId: string | undefined): {
  methods: MethodsResponse | null;
  reload: () => void;
} {
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [reads, setReads] = useState(0);
  const key = `${purpose}:${userId ?? ''}`;

  useEffect(() => {
    if (!userId) return undefined;
    let stale = false;
    void getCardMethods(purpose, userId).then((methods) => {
      if (!stale) setAnswer({ key: `${purpose}:${userId}`, methods });
    });
    return () => { stale = true; };
  }, [purpose, userId, reads]);

  const reload = useCallback(() => setReads((count) => count + 1), []);
  return { methods: answer !== null && answer.key === key ? answer.methods : null, reload };
}
