import React, { useEffect, useId, useRef, useState } from 'react';
import { CreditCard, Landmark, Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { cn } from '../../lib/utils';
import { navigateToCheckout } from '../../lib/navigateToCheckout';
import type { PaymentErrorCode } from '../../lib/paymentContract';
import { forgetPendingCheckout, rememberPendingCheckout } from '../../lib/paymentReturn';
import { PaymentRequestError, startCardCheckout } from '../../lib/paymentsClient';
import { Modal } from '../ui/Modal';

/** The copy of each way a card start can fail; anything else is the general sentence. */
const START_FAILURE_KEYS: Partial<Record<PaymentErrorCode, string>> = {
  card_unavailable: 'payCardUnavailable',
  already_subscribed: 'payAlreadySubscribed',
  checkout_in_progress: 'payInProgress',
  rate_limited: 'payTooManyAttempts',
};

function startFailureKey(error: unknown): string {
  return (error instanceof PaymentRequestError ? START_FAILURE_KEYS[error.code] : undefined) ?? 'payCardFailed';
}

type Choice = 'card' | 'manual';

/** Both ways to pay are a full-width, thumb-sized button that names itself and its promise. */
const OPTION_CLASS = 'flex min-h-11 w-full items-start gap-3 rounded-sm border px-4 py-3 text-left transition-all motion-safe:active:scale-95 disabled:opacity-50';

export interface PaymentMethodSheetProps {
  purpose: 'credit_pack' | 'ai_plan';
  /** The pack or plan the member is about to pay for: the server prices it, this only names it. */
  itemId: string;
  itemLabel: string;
  priceLabel: string;
  userId: string | undefined;
  /** The member already has a pending bank-transfer request for this item; paying by card cancels it. */
  pendingRequestNote?: boolean;
  /** The member's current plan is replaced as soon as this one is paid. */
  replaceNote?: boolean;
  /** Today's manual flow, unchanged: the page's own handler (it reports its own failures). */
  onChooseManual: () => Promise<void>;
  onClose: () => void;
}

/**
 * The member's choice between card and bank transfer for one pack or plan. It is mounted only when the
 * server said card is open for the item: with card closed the page never renders it and runs its manual
 * handler directly, so the screen is exactly today's.
 *
 * Card starts a hosted checkout and leaves for it. The sheet stays busy while the browser leaves (a
 * second click would start a second checkout) and is released by a bfcache return, where the page comes
 * back as it was left. A refusal is a red sentence for its code inside the sheet; the bank transfer
 * stays available beside it.
 */
export function PaymentMethodSheet({
  purpose, itemId, itemLabel, priceLabel, userId, pendingRequestNote, replaceNote, onChooseManual, onClose,
}: PaymentMethodSheetProps) {
  const { t } = useLanguage();
  const ids = useId();
  const [busy, setBusy] = useState<Choice | null>(null);
  const [failureKey, setFailureKey] = useState<string | null>(null);
  // State lags a click: the ref is what makes a second click in the same frame a no-op.
  const inFlight = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Back from the hosted page through the browser cache: this page comes back frozen as it was left,
  // so nothing is leaving any more and the buttons must work again. The member left without paying (a
  // paid checkout returns through its own link), so the remembered checkout is forgotten with it.
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      forgetPendingCheckout();
      inFlight.current = false;
      setBusy(null);
      onCloseRef.current();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);

  const startCard = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy('card');
    setFailureKey(null);
    try {
      const started = await startCardCheckout(purpose, itemId, userId);
      rememberPendingCheckout({ checkoutId: started.checkout_id, purpose });
      // Redirecting: busy stays set until the page is gone (or comes back from the cache).
      if (navigateToCheckout(started.url)) return;
      forgetPendingCheckout();
      setFailureKey('payCardFailed');
    } catch (error) {
      setFailureKey(startFailureKey(error));
    }
    inFlight.current = false;
    setBusy(null);
  };

  const chooseManual = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy('manual');
    setFailureKey(null);
    forgetPendingCheckout();
    try {
      await onChooseManual();
    } finally {
      inFlight.current = false;
      setBusy(null);
      onCloseRef.current();
    }
  };

  // Closing while a start is on its way would leave the member's click half done.
  const requestClose = () => {
    if (!inFlight.current) onClose();
  };

  return (
    <Modal title={`${itemLabel} · ${priceLabel}`} onClose={requestClose}>
      <div className="space-y-4">
        <p id={`${ids}-method`} className="m-0 text-sm font-bold text-foreground">{t('payMethodTitle')}</p>
        {pendingRequestNote && <p className="m-0 text-xs font-semibold text-muted-foreground">{t('payPendingRequestNote')}</p>}
        {replaceNote && <p className="m-0 text-xs font-semibold text-muted-foreground">{t('payPlanReplaceNote')}</p>}

        <div role="group" aria-labelledby={`${ids}-method`} className="space-y-3">
          <button
            type="button"
            onClick={() => void startCard()}
            disabled={busy !== null}
            aria-busy={busy === 'card'}
            aria-labelledby={`${ids}-card-title`}
            aria-describedby={`${ids}-card-promise`}
            className={cn(OPTION_CLASS, 'border-accent bg-accent font-bold text-black hover:bg-accent-hover')}
          >
            {busy === 'card'
              ? <Loader2 role="img" aria-label={t('payCardOpening')} size={18} className="mt-0.5 shrink-0 motion-safe:animate-spin" />
              : <CreditCard aria-hidden="true" size={18} className="mt-0.5 shrink-0" />}
            <span className="flex min-w-0 flex-col gap-1">
              <span id={`${ids}-card-title`} className="text-sm font-bold">{t('aiPlanPayByCardButton')}</span>
              <span id={`${ids}-card-promise`} className="text-xs font-bold">{t('payMethodCardPromise')}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => void chooseManual()}
            disabled={busy !== null}
            aria-busy={busy === 'manual'}
            aria-labelledby={`${ids}-manual-title`}
            aria-describedby={`${ids}-manual-promise`}
            className={cn(OPTION_CLASS, 'border-cta bg-cta text-cta-foreground hover:opacity-90')}
          >
            {busy === 'manual'
              ? <Loader2 role="img" aria-label={t('payMethodManualTitle')} size={18} className="mt-0.5 shrink-0 motion-safe:animate-spin" />
              : <Landmark aria-hidden="true" size={18} className="mt-0.5 shrink-0" />}
            <span className="flex min-w-0 flex-col gap-1">
              <span id={`${ids}-manual-title`} className="text-sm font-semibold">{t('payMethodManualTitle')}</span>
              <span id={`${ids}-manual-promise`} className="text-xs font-semibold">{t('payMethodManualPromise')}</span>
            </span>
          </button>
        </div>

        <p role="status" className="m-0 min-h-4 text-xs font-semibold text-muted-foreground">{busy === 'card' ? t('payCardOpening') : ''}</p>
        {failureKey !== null && <p role="alert" className="m-0 text-sm font-semibold text-error">{t(failureKey)}</p>}
      </div>
    </Modal>
  );
}
