import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BusinessApiError, confirmCardCheckout, getCardMethods, startCardCheckout } from '../api';
import { ErrorNote, Notice } from '../ui';
import { useBusinessT } from '../i18n';
import { navigateToCheckout } from '../../lib/navigateToCheckout';
import type {
  BusinessMethodsResponse,
  BusinessPaymentPurpose,
  CheckoutState,
  StartEmbeddedCheckoutResponse,
} from '../../lib/paymentContract';
import { forgetPendingCheckout, readPaymentReturn, readPendingCheckout, rememberPendingCheckout } from '../../lib/paymentReturn';
import { PAYMENT_RESUME_OFFSETS_MS, settleCheckout } from '../../lib/paymentSettle';

/**
 * Card payments on the Plan and Panfilo.ai pages. Credit packs open an in-app Payment Element;
 * Business plans still leave for the hosted page. Nothing here decides a price or believes the
 * address bar: settlement is always confirm/webhook with ownership checks.
 */

export function useCardMethods(orgId: string | null, purpose: BusinessPaymentPurpose, enabled: boolean): BusinessMethodsResponse['card']['items'] | null {
  const [items, setItems] = useState<BusinessMethodsResponse['card']['items'] | null>(null);
  useEffect(() => {
    setItems(null);
    if (!orgId || !enabled) return undefined;
    let active = true;
    getCardMethods(orgId, purpose).then((methods) => {
      if (active) setItems(methods?.card.open ? methods.card.items : null);
    });
    return () => { active = false; };
  }, [orgId, purpose, enabled]);
  return items;
}

export type PayByCardResult =
  | { status: 'leaving' }
  | { status: 'embedded'; session: StartEmbeddedCheckoutResponse }
  | { status: 'refused'; message: string };

/**
 * Starts card checkout. Embedded packs return credentials for Payment Element; hosted plans
 * navigate away. Resolves `refused` when the start fails or the hosted URL is not trusted.
 */
export async function payByCard(orgId: string, purpose: BusinessPaymentPurpose, code: string, blocked: string): Promise<PayByCardResult> {
  const started = await startCardCheckout(orgId, purpose, code);
  rememberPendingCheckout({ checkoutId: started.checkout_id, purpose });
  if (started.mode === 'embedded') {
    return { status: 'embedded', session: started };
  }
  const url = 'url' in started && typeof started.url === 'string' ? started.url : undefined;
  if (url && navigateToCheckout(url)) return { status: 'leaving' };
  forgetPendingCheckout();
  return { status: 'refused', message: blocked };
}

/** Coming back to the page from the hosted page with the Back button (bfcache) must not leave a button stuck on "Opening…". */
export function useBackForwardReset(onReset: () => void): void {
  const reset = useRef(onReset);
  reset.current = onReset;
  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      forgetPendingCheckout();
      reset.current();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, []);
}

/** What the page says about the card payment the member just came back from. */
export type CardReturn =
  | { phase: 'confirming' }
  | { phase: 'still' }
  | { phase: 'cancelled' }
  | { phase: 'settled'; state: CheckoutState };

const sleep = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/**
 * Coming back from the hosted payment page. The Business cookie is SameSite=Strict, so the document request of this
 * cross-site arrival carries no cookie: harmless, the page is a static shell and every call it makes afterwards is
 * same-site and carries the session. `onCompleted` runs once the payment is completed (the page reloads its state). A
 * stored entry of the other Business page (a plan started, then the Panfilo.ai page opened) is left for that page.
 */
export function useCardReturn(purpose: BusinessPaymentPurpose, onCompleted: () => void): CardReturn | null {
  const [params, setParams] = useSearchParams();
  const search = params.toString();
  const [outcome, setOutcome] = useState<CardReturn | null>(null);
  const completed = useRef(onCompleted);
  completed.current = onCompleted;

  useEffect(() => {
    const stored = readPendingCheckout();
    const returned = readPaymentReturn(search, stored?.purpose === purpose ? stored : null);
    if (!returned) return undefined;
    const cameFromHostedPage = returned.kind === 'return' && !returned.fromStorage;
    let cancelled = false;
    let unknown = false;
    if (cameFromHostedPage) setOutcome({ phase: 'confirming' });
    settleCheckout({
      confirm: async () => {
        try {
          return await confirmCardCheckout(returned.checkoutId);
        } catch (err) {
          if (err instanceof BusinessApiError && err.code === 'not_found') { unknown = true; forgetPendingCheckout(); }
          throw err;
        }
      },
      sleep,
      isCancelled: () => cancelled,
      offsetsMs: cameFromHostedPage ? undefined : PAYMENT_RESUME_OFFSETS_MS,
    }).then((answer) => {
      if (cancelled) return;
      setParams({}, { replace: true });
      if (returned.kind === 'cancelled' && (!answer || answer.checkout.state === 'expired' || answer.checkout.state === 'failed')) {
        forgetPendingCheckout();
        setOutcome({ phase: 'cancelled' });
        return;
      }
      forgetPendingCheckout();
      if (!answer) {
        setOutcome(unknown || !cameFromHostedPage ? null : { phase: 'still' });
        return;
      }
      setOutcome({ phase: 'settled', state: answer.checkout.state });
      if (answer.checkout.state === 'completed') completed.current();
    });
    return () => { cancelled = true; };
  }, [search, setParams, purpose]);

  return outcome;
}

export function CardReturnNotice({ outcome, purpose }: { outcome: CardReturn; purpose: BusinessPaymentPurpose }) {
  const { t } = useBusinessT();
  if (outcome.phase === 'confirming') return <Notice tone="info">{t('card.return.confirming')}</Notice>;
  if (outcome.phase === 'still') return <Notice tone="info">{t('card.return.still')}</Notice>;
  if (outcome.phase === 'cancelled') return <Notice>{t('card.return.cancelled')}</Notice>;
  switch (outcome.state) {
    case 'completed': return <Notice tone="info">{t(purpose === 'business_plan' ? 'card.return.planDone' : 'card.return.creditsDone')}</Notice>;
    case 'failed': return <ErrorNote message={t('card.return.failed')} />;
    case 'review': return <Notice tone="info">{t('card.return.review')}</Notice>;
    case 'closed': return <Notice tone="info">{t('card.return.closed')}</Notice>;
    default: return <Notice>{t('card.return.failed')}</Notice>;
  }
}
