import React, { useCallback, useState } from 'react';
import { formatPrice } from '../../lib/creditsClient';
import { nativeBridge } from '../../lib/nativeBridge';
import { PaymentMethodSheet, type PaymentMethodSheetProps } from './PaymentMethodSheet';
import { cardQuoteFor, useCardMethods } from './useCardMethods';

/** The pack or plan the member tapped, and what the screen that sells it does by hand. */
export interface CardChoiceItem {
  itemId: string;
  itemLabel: string;
  /** A plan only: its period as the lists write it after a price ("/month"). It makes the sheet say the card renews by itself. */
  periodLabel?: string;
  pendingRequestNote?: boolean;
  replaceNote?: boolean;
  /** Today's manual flow for this item, exactly as it ran before card existed. */
  onChooseManual: () => Promise<void>;
}

type SheetTarget = Pick<PaymentMethodSheetProps, 'purpose' | 'itemId' | 'itemLabel' | 'priceLabel' | 'currency' | 'recurringPriceLabel' | 'pendingRequestNote' | 'replaceNote' | 'onChooseManual'>;

/**
 * The ONE way a surface that sells a pack or a plan offers the member both ways to pay: the Credits page, the
 * chat's buy modal and the chat's one-click offer all call `choose`. When the server says card is open for the
 * item, `sheet` shows the choice; in every other case (closed, not asked yet after the patience, not enabled
 * for this item) `choose` runs the manual handler at once, so a closed card leaves today's screen untouched.
 * A tap that comes before the methods answer waits for it, briefly (`choosing` is true meanwhile), so the choice
 * is not skipped by a slow network. `layer` raises the sheet above a surface that sits above the usual dialogs.
 * The native app sells nothing, by card or by bank transfer (the stores' rule for digital goods; the owner, 2026-10-31):
 * the surfaces that call `choose` are hidden there, and as a second lock `choose` does nothing — no sheet, no manual handler.
 */
export function useCardChoice(purpose: SheetTarget['purpose'], userId: string | undefined, layer?: string) {
  const { methods, answered, whenAnswered, reload } = useCardMethods(purpose, userId);
  const [target, setTarget] = useState<SheetTarget | null>(null);
  const [choosing, setChoosing] = useState(false);

  const choose = useCallback(async (item: CardChoiceItem) => {
    if (nativeBridge() !== null) return;
    let answer = methods;
    if (!answered) {
      setChoosing(true);
      answer = await whenAnswered();
      setChoosing(false);
    }
    const quote = cardQuoteFor(answer, item.itemId);
    if (quote === undefined) {
      await item.onChooseManual();
      return;
    }
    const price = formatPrice(quote.amount_minor, quote.currency);
    setTarget({
      purpose,
      itemId: item.itemId,
      itemLabel: item.itemLabel,
      priceLabel: price,
      currency: quote.currency,
      recurringPriceLabel: item.periodLabel === undefined ? undefined : `${price}${item.periodLabel}`,
      pendingRequestNote: item.pendingRequestNote,
      replaceNote: item.replaceNote,
      onChooseManual: item.onChooseManual,
    });
  }, [answered, methods, purpose, whenAnswered]);

  const sheet: React.ReactNode = target === null
    ? null
    : (
      <PaymentMethodSheet
        {...target}
        userId={userId}
        layer={layer}
        onClose={() => setTarget(null)}
        onCardPaid={() => {
          void reload();
          setTarget(null);
        }}
      />
    );

  return { methods, reload, choose, choosing, sheet };
}
