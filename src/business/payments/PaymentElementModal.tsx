import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe, type Stripe, type StripeElementsOptions } from '@stripe/stripe-js';
import { Loader2 } from 'lucide-react';
import { confirmCardCheckout } from '../api';
import { useBusinessT } from '../i18n';
import { Dialog } from '../ui';
import type { StartEmbeddedCheckoutResponse } from '../../lib/paymentContract';
import { forgetPendingCheckout } from '../../lib/paymentReturn';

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

/** Ultra-dark Business chrome for Payment Element (same tokens as HIMMIH social). */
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

export interface BusinessPaymentElementModalProps {
  session: StartEmbeddedCheckoutResponse;
  itemLabel: string;
  priceLabel: string;
  onPaid: () => void;
  onClose: () => void;
}

function PaymentForm({
  checkoutId,
  onPaid,
  onClose,
}: {
  checkoutId: string;
  onPaid: () => void;
  onClose: () => void;
}) {
  const { t } = useBusinessT();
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
          return_url: `${window.location.origin}${window.location.pathname}?payment=return&checkout=${encodeURIComponent(checkoutId)}`,
        },
      });
      if (result.error) {
        setError(result.error.message || t('card.element.failed'));
        setBusy(false);
        return;
      }
      const confirmed = await confirmCardCheckout(checkoutId);
      if (confirmed.checkout.state === 'completed' || confirmed.settled) {
        forgetPendingCheckout();
        onPaid();
        onClose();
        return;
      }
      setError(t('card.element.pending'));
    } catch {
      setError(t('card.element.failed'));
    }
    setBusy(false);
  };

  return (
    <form onSubmit={(event) => void submit(event)} className="flex flex-col gap-4">
      <PaymentElement options={{ layout: 'tabs' }} />
      {error !== null && (
        <p role="alert" className="m-0 rounded-sm border border-biz-danger bg-biz-surface-2 px-3 py-2 text-sm font-semibold text-biz-danger">
          {error}
        </p>
      )}
      <button type="submit" className="biz-btn-primary" disabled={!stripe || !elements || busy} aria-busy={busy}>
        {busy ? <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden /> : null}
        {t(busy ? 'card.element.paying' : 'card.element.payNow')}
      </button>
      <p className="m-0 text-xs font-semibold text-biz-muted">{t('card.element.note')}</p>
    </form>
  );
}

/** In-app Payment Element for Business Panfilo credit packs (hosted plans stay on redirect). */
export function BusinessPaymentElementModal({ session, itemLabel, priceLabel, onPaid, onClose }: BusinessPaymentElementModalProps) {
  const { t } = useBusinessT();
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
    <Dialog open title={`${itemLabel} · ${priceLabel}`} onClose={onClose}>
      <div className="flex flex-col gap-3">
        <p className="m-0 text-sm font-bold text-biz-text">{t('card.element.title')}</p>
        {loadError && (
          <p role="alert" className="m-0 rounded-sm border border-biz-danger bg-biz-surface-2 px-3 py-2 text-sm font-semibold text-biz-danger">
            {t('card.element.failed')}
          </p>
        )}
        {!loadError && stripe === null && (
          <p className="m-0 flex items-center gap-2 text-sm font-semibold text-biz-muted">
            <Loader2 className="h-4 w-4 motion-safe:animate-spin" aria-hidden />
            {t('card.element.opening')}
          </p>
        )}
        {stripe !== null && (
          <Elements stripe={stripe} options={options}>
            <PaymentForm checkoutId={session.checkout_id} onPaid={onPaid} onClose={onClose} />
          </Elements>
        )}
      </div>
    </Dialog>
  );
}
