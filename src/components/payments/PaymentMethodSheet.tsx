import { useEffect, useId, useRef, useState, type ComponentType } from 'react';
import { Coins, CreditCard, Landmark, Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import { localeTag } from '../../lib/i18n/language';
import { cn } from '../../lib/utils';
import { navigateToCheckout } from '../../lib/navigateToCheckout';
import type { PaymentErrorCode, StartEmbeddedCheckoutResponse } from '../../lib/paymentContract';
import { forgetPendingCheckout, rememberPendingCheckout } from '../../lib/paymentReturn';
import { PaymentRequestError, startCardCheckout } from '../../lib/paymentsClient';
import { Modal } from '../ui/Modal';
import { PaymentElementModal } from './PaymentElementModal';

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

/** "US dollars", "dólares dos Estados Unidos": the currency in the member's language, in the plural a sentence about a charge needs. */
function pluralCurrencyName(currency: string, locale: string): string {
  const code = currency.toUpperCase();
  const name = new Intl.NumberFormat(locale, { style: 'currency', currency: code, currencyDisplay: 'name' }).formatToParts(2).find((part) => part.type === 'currency');
  return name?.value ?? code;
}

/**
 * Notes and failures sit on the recessed field colour (#0A0A0B, `bg-input`), not on the sheet's lighter glass:
 * the red failure text measured 4.1 to 3.3:1 on the glass and needs this dark ground to reach AA. It is NOT
 * `bg-surface`: inside a liquid dialog that class is read as the glass's own veil (surface.css), which is lighter
 * still. The failure is red text and a red border only, never a red fill.
 */
const INSET_CLASS = 'm-0 rounded-sm border bg-input px-3 py-2 text-xs font-semibold';

/** Both ways to pay are a full-width, thumb-sized button that names itself and its promise. */
const OPTION_CLASS = 'flex min-h-11 w-full items-start gap-3 rounded-sm border px-4 py-3 text-left transition-all motion-safe:active:scale-95 disabled:opacity-50';

export interface PaymentMethodSheetProps {
  /** credit_pack / ai_plan today; service_booking reuses the same sheet for mentoring. */
  purpose: 'credit_pack' | 'ai_plan' | 'service_booking';
  /** The pack, plan, or booking the member is about to pay for: the server prices it, this only names it. */
  itemId: string;
  itemLabel: string;
  priceLabel: string;
  /** The ISO 4217 code (lower case) the card is charged in: a member's bank may convert it, and he is told. */
  currency: string;
  /** A plan only: its price per period as the member reads it ("$14.99/month"). Card renews by itself, bank transfer does not, and the sheet says so before he commits. */
  recurringPriceLabel?: string;
  userId: string | undefined;
  /** The member already has a pending bank-transfer request for this item; paying by card cancels it. */
  pendingRequestNote?: boolean;
  /** The member's current plan is replaced as soon as this one is paid. */
  replaceNote?: boolean;
  /** Today's manual flow, unchanged: the page's own handler (it reports its own failures). */
  onChooseManual: () => Promise<void>;
  /**
   * Optional: when the member opens crypto, record the pending request first (service bookings).
   * Credits leave crypto informational-only; omitting this keeps that behaviour.
   */
  onChooseCrypto?: () => Promise<void>;
  onClose: () => void;
  /** Called after an embedded card payment settles (credits/plans refresh). */
  onCardPaid?: () => void;
  /** Stacking layer, for a sheet opened over a surface that sits above the usual dialogs (the chat). */
  layer?: string;
}

/**
 * The member's choice between card and bank transfer for one pack or plan. It is mounted only when the
 * server said card is open for the item: with card closed the page never renders it and runs its manual
 * handler directly, so the screen is exactly today's.
 *
 * Card opens an in-app Payment Element for credit packs (PCI via Stripe iframes), or a hosted
 * checkout for subscriptions. The sheet stays busy while work is in flight. A refusal is a red
 * sentence for its code inside the sheet; the bank transfer stays available beside it.
 */
export function PaymentMethodSheet({
  purpose, itemId, itemLabel, priceLabel, currency, recurringPriceLabel, userId, pendingRequestNote, replaceNote, onChooseManual, onChooseCrypto, onClose, onCardPaid, layer,
}: PaymentMethodSheetProps) {
  const { t, language } = useLanguage();
  const ids = useId();
  const [busy, setBusy] = useState<Choice | null>(null);
  const [failureKey, setFailureKey] = useState<string | null>(null);
  // The member pressed Close (or Escape, or the backdrop) while the card checkout was still opening: he is told why nothing happened.
  const [closeRefused, setCloseRefused] = useState(false);
  const [embedded, setEmbedded] = useState<StartEmbeddedCheckoutResponse | null>(null);
  // State lags a click: the ref is what makes a second click in the same frame a no-op.
  const inFlight = useRef(false);
  const cardButton = useRef<HTMLButtonElement>(null);
  const [CryptoPanel, setCryptoPanel] = useState<ComponentType<{ onBack: () => void }> | null>(null);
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

  // The pressed button was disabled while it worked, which dropped the focus to the page: after a failure it goes
  // back to the button, enabled again, so the member can press it once more.
  useEffect(() => {
    if (busy === null && failureKey !== null) cardButton.current?.focus();
  }, [busy, failureKey]);

  const startCard = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy('card');
    setCloseRefused(false);
    setFailureKey(null);
    try {
      const started = await startCardCheckout(purpose, itemId, userId);
      rememberPendingCheckout({ checkoutId: started.checkout_id, purpose });
      if (started.mode === 'embedded') {
        setEmbedded(started);
        inFlight.current = false;
        setBusy(null);
        return;
      }
      // Hosted redirect: busy stays set until the page is gone (or comes back from the cache).
      if (started.mode === 'hosted' && navigateToCheckout(started.url)) return;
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

  // Closing while a start is on its way would leave the member's click half done: the sheet stays and says so.
  const requestClose = () => {
    if (inFlight.current) setCloseRefused(true);
    else onClose();
  };

  const openCrypto = () => {
    if (inFlight.current) return;
    void (async () => {
      // Service bookings record pending_approval first, then show addresses (or close if the
      // handler already finished the flow). Credits keep crypto informational-only.
      if (onChooseCrypto) {
        inFlight.current = true;
        setBusy('manual');
        setFailureKey(null);
        forgetPendingCheckout();
        try {
          await onChooseCrypto();
        } catch {
          setFailureKey('payCryptoFailed');
          inFlight.current = false;
          setBusy(null);
          return;
        }
        inFlight.current = false;
        setBusy(null);
        onCloseRef.current();
        return;
      }
      const mod = await import('./CryptoPayPanel');
      setCryptoPanel(() => mod.CryptoPayPanel);
    })();
  };

  const currencyName = pluralCurrencyName(currency, localeTag(language));
  const statusKey = busy === 'card' ? (closeRefused ? 'payCardStillOpening' : 'payCardOpening') : null;
  const cardDescription = [`${ids}-card-promise`, ...(recurringPriceLabel === undefined ? [] : [`${ids}-card-terms`]), `${ids}-card-charge`].join(' ');
  const manualDescription = [`${ids}-manual-promise`, ...(recurringPriceLabel === undefined ? [] : [`${ids}-manual-terms`])].join(' ');

  if (embedded !== null) {
    return (
      <PaymentElementModal
        session={embedded}
        itemLabel={itemLabel}
        priceLabel={priceLabel}
        userId={userId}
        layer={layer}
        onPaid={() => onCardPaid?.()}
        onClose={() => {
          setEmbedded(null);
          forgetPendingCheckout();
          onClose();
        }}
      />
    );
  }

  return (
    <Modal title={`${itemLabel} · ${priceLabel}`} onClose={requestClose} layer={layer}>
      <div className="space-y-4">
        <p id={`${ids}-method`} className="m-0 text-sm font-bold text-foreground">{t('payMethodTitle')}</p>
        {(pendingRequestNote || replaceNote) && (
          <div className="space-y-2">
            {pendingRequestNote && <p className={cn(INSET_CLASS, 'border-border text-muted-foreground')}>{t('payPendingRequestNote')}</p>}
            {replaceNote && <p className={cn(INSET_CLASS, 'border-border text-muted-foreground')}>{t('payPlanReplaceNote')}</p>}
          </div>
        )}

        {CryptoPanel ? (
          <CryptoPanel onBack={() => setCryptoPanel(null)} />
        ) : (
        <div role="group" aria-labelledby={`${ids}-method`} className="space-y-3">
          <button
            ref={cardButton}
            type="button"
            onClick={() => void startCard()}
            disabled={busy !== null}
            aria-busy={busy === 'card'}
            aria-labelledby={`${ids}-card-title`}
            aria-describedby={cardDescription}
            className={cn(OPTION_CLASS, 'border-accent bg-accent font-bold text-black hover:bg-accent-hover')}
          >
            {busy === 'card'
              ? <Loader2 role="img" aria-label={t('payCardOpening')} size={18} className="mt-0.5 shrink-0 motion-safe:animate-spin" />
              : <CreditCard aria-hidden="true" size={18} className="mt-0.5 shrink-0" />}
            <span className="flex min-w-0 flex-col gap-1">
              <span id={`${ids}-card-title`} className="text-sm font-bold">{t('payMethodCardTitle')}</span>
              <span id={`${ids}-card-promise`} className="text-xs font-bold">{t('payMethodCardPromise')}</span>
              {recurringPriceLabel !== undefined && (
                <span id={`${ids}-card-terms`} className="text-xs font-bold">{t('payPlanCardTerms').replace('{price}', recurringPriceLabel)}</span>
              )}
              <span id={`${ids}-card-charge`} className="text-xs font-bold">{t('payCardChargeNote').replace('{currency}', currencyName)}</span>
            </span>
          </button>

          <button
            type="button"
            onClick={() => void chooseManual()}
            disabled={busy !== null}
            aria-busy={busy === 'manual'}
            aria-labelledby={`${ids}-manual-title`}
            aria-describedby={manualDescription}
            className={cn(OPTION_CLASS, 'border-cta bg-cta text-cta-foreground hover:opacity-90')}
          >
            {busy === 'manual'
              ? <Loader2 role="img" aria-label={t('payMethodManualTitle')} size={18} className="mt-0.5 shrink-0 motion-safe:animate-spin" />
              : <Landmark aria-hidden="true" size={18} className="mt-0.5 shrink-0" />}
            <span className="flex min-w-0 flex-col gap-1">
              <span id={`${ids}-manual-title`} className="text-sm font-semibold">{t('payMethodManualTitle')}</span>
              <span id={`${ids}-manual-promise`} className="text-xs font-semibold">{t('payMethodManualPromise')}</span>
              {recurringPriceLabel !== undefined && <span id={`${ids}-manual-terms`} className="text-xs font-semibold">{t('payPlanManualTerms')}</span>}
            </span>
          </button>

          <button
            type="button"
            onClick={openCrypto}
            disabled={busy !== null}
            aria-labelledby={`${ids}-crypto-title`}
            aria-describedby={`${ids}-crypto-promise`}
            className={cn(OPTION_CLASS, 'border-border bg-input text-foreground hover:border-accent')}
          >
            <Coins aria-hidden="true" size={18} className="mt-0.5 shrink-0" />
            <span className="flex min-w-0 flex-col gap-1">
              <span id={`${ids}-crypto-title`} className="text-sm font-bold">{t('payMethodCryptoTitle')}</span>
              <span id={`${ids}-crypto-promise`} className="text-xs font-semibold">{t('payMethodCryptoPromise')}</span>
            </span>
          </button>
        </div>
        )}

        {/* The live region exists before it is filled, so a screen reader announces what arrives in it. */}
        <div role="status">
          {statusKey !== null && <p className={cn(INSET_CLASS, 'border-border text-muted-foreground')}>{t(statusKey)}</p>}
        </div>
        {failureKey !== null && <p role="alert" className={cn(INSET_CLASS, 'border-error text-sm text-error')}>{t(failureKey)}</p>}
      </div>
    </Modal>
  );
}
