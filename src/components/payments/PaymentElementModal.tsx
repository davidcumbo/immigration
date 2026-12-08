import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe, type Stripe, type StripeElementsOptions } from '@stripe/stripe-js';
import { Loader2 } from 'lucide-react';
import { useLanguage } from '../../lib/LanguageContext';
import type { StartEmbeddedCheckoutResponse } from '../../lib/paymentContract';
import { confirmCardCheckout, PaymentRequestError } from '../../lib/paymentsClient';
import { forgetPendingCheckout } from '../../lib/paymentReturn';
import { siteUrl } from '../../lib/platform';
import { cn } from '../../lib/utils';
import { Modal } from '../ui/Modal';

const stripeCache = new Map<string, Promise<Stripe | null>>();

function stripePromiseFor(publishableKey: string, stripeAccount: string): Promise<Stripe | null> {
  const cacheKey = `${publishableKey}:${stripeAccount}`;
  let promise = stripeCache.get(cacheKey);
  if (promise === undefined) {
    promise = loadStripe(publishableKey, { stripeAccount });
    stripeCache.set(cacheKey, promise);
  }
  return promise;
}

/** Ultra-dark HIMMIH chrome for Stripe Payment Element (no yellow/gold, no neon). */
const ELEMENTS_APPEARANCE: StripeElementsOptions['appearance'] = {
  theme: 'night',
  variables: {
    colorPrimary: '#1d9bf0',
    colorBackground: '#0A0A0B',
    colorText: '#ffffff',
    colorTextSecondary: '#d7dadc',
    colorDanger: '#ff5a5f',
    fontFamily: 'Inter, system-ui, sans-serif',
    borderRadius: '4px',
  },
  rules: {
    '.Input': {
      backgroundColor: '#0A0A0B',
      border: '1px solid #34353A',
      color: '#ffffff',
      boxShadow: 'none',
    },
    '.Input:focus': {
      border: '1px solid #1d9bf0',
      boxShadow: 'none',
    },
    '.Label': {
      color: '#d7dadc',
      fontWeight: '600',
    },
  },
};

export interface PaymentElementModalProps {
  session: StartEmbeddedCheckoutResponse;
  itemLabel: string;
  priceLabel: string;
  userId: string | undefined;
  onPaid: () => void;
  onClose: () => void;
  layer?: string;
}

function PaymentForm({
  checkoutId,
  userId,
  onPaid,
  onClose,
}: {
  checkoutId: string;
  userId: string | undefined;
  onPaid: () => void;
  onClose: () => void;
}) {
  const { t } = useLanguage();
  const stripe = useStripe();
  const elements = useElements();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!stripe || !elements || busy) return;
    setBusy(true);
    setError(null);
    try {
      const result = await stripe.confirmPayment({
        elements,
        redirect: 'if_required',
        confirmParams: {
          // Site return if a redirect method is chosen; confirm still settles ownership server-side.
          return_url: siteUrl(`/credits?checkout_id=${encodeURIComponent(checkoutId)}`),
        },
      });
      if (result.error) {
        setError(result.error.message || t('payCardFailed'));
        setBusy(false);
        return;
      }
      // Never trust the browser alone: confirm asks our Worker (ownership + HandyPay GET).
      const confirmed = await confirmCardCheckout(checkoutId, userId);
      if (confirmed.checkout.state === 'completed' || confirmed.settled) {
        forgetPendingCheckout();
        onPaid();
        onClose();
        return;
      }
      setError(t('payCardPendingConfirm'));
    } catch (err) {
      setError(err instanceof PaymentRequestError ? t('payCardFailed') : t('payCardFailed'));
    }
    setBusy(false);
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="space-y-4">
      <PaymentElement options={{ layout: 'tabs' }} />
      {error !== null && (
        <p role="alert" className="m-0 rounded-sm border border-error bg-input px-3 py-2 text-sm font-semibold text-error">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={!stripe || !elements || busy}
        aria-busy={busy}
        className={cn(
          'flex min-h-11 w-full items-center justify-center gap-2 rounded-sm border border-accent bg-accent px-4 py-3 text-sm font-bold text-black transition-all hover:bg-accent-hover motion-safe:active:scale-95 disabled:opacity-50',
        )}
      >
        {busy ? <Loader2 role="img" aria-label={t('payCardPaying')} size={18} className="motion-safe:animate-spin" /> : null}
        {t(busy ? 'payCardPaying' : 'payCardPayNow')}
      </button>
      <p className="m-0 text-xs font-semibold text-muted-foreground">{t('payCardElementNote')}</p>
    </form>
  );
}

/**
 * In-app Stripe Payment Element for a HandyPay PaymentIntent. Card data stays in Stripe iframes;
 * HIMMIH only receives a short-lived client secret from our Worker and settles via confirm/webhook.
 */
export function PaymentElementModal({ session, itemLabel, priceLabel, userId, onPaid, onClose, layer }: PaymentElementModalProps) {
  const { t } = useLanguage();
  const [stripe, setStripe] = useState<Stripe | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void stripePromiseFor(session.publishable_key, session.stripe_account).then((loaded) => {
      if (cancelled) return;
      if (loaded === null) setLoadError(true);
      else setStripe(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, [session.publishable_key, session.stripe_account]);

  const options = useMemo<StripeElementsOptions>(
    () => ({
      clientSecret: session.client_secret,
      appearance: ELEMENTS_APPEARANCE,
    }),
    [session.client_secret],
  );

  return (
    <Modal title={`${itemLabel} · ${priceLabel}`} onClose={onClose} layer={layer}>
      <div className="space-y-3">
        <p className="m-0 text-sm font-bold text-foreground">{t('payCardSecureTitle')}</p>
        {loadError && (
          <p role="alert" className="m-0 rounded-sm border border-error bg-input px-3 py-2 text-sm font-semibold text-error">
            {t('payCardFailed')}
          </p>
        )}
        {!loadError && stripe === null && (
          <p className="m-0 flex items-center gap-2 text-sm font-semibold text-muted-foreground">
            <Loader2 size={16} className="motion-safe:animate-spin" aria-hidden />
            {t('payCardOpening')}
          </p>
        )}
        {stripe !== null && (
          <Elements stripe={stripe} options={options}>
            <PaymentForm checkoutId={session.checkout_id} userId={userId} onPaid={onPaid} onClose={onClose} />
          </Elements>
        )}
      </div>
    </Modal>
  );
}
