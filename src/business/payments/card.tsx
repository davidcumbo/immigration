import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { BusinessApiError, confirmCardCheckout, getCardMethods, startCardCheckout } from '../api';
import { ErrorNote, Notice } from '../ui';
import { useBusinessT } from '../i18n';
import { navigateToCheckout } from '../../lib/navigateToCheckout';
import type { BusinessMethodsResponse, BusinessPaymentPurpose, CheckoutState } from '../../lib/paymentContract';
import { forgetPendingCheckout, readPaymentReturn, readPendingCheckout, rememberPendingCheckout } from '../../lib/paymentReturn';
import { PAYMENT_RESUME_OFFSETS_MS, settleCheckout } from '../../lib/paymentSettle';

/**
 * Card payments on the Plan and Panfilo.ai pages, the HIMMIH Ads Billing pattern (src/ads/pages/Billing.tsx) with the
 * Business client: whether the card is open for each plan or pack (the server's answer for THIS organization, the bank
 * transfer always stays), leaving for the hosted page, and the notice when the member comes back. Nothing here decides
 * a price or believes the address bar: the return link carries OUR checkout id only, and the server says what happened.
 */

/**
 * The plans or packs the card is open for, keyed by code, or null while asking and when it is closed (a failed
 * answer is closed too). `enabled` false (no permission, not verified) asks nothing.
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

/**
 * Leaves for the hosted page. Resolves to null once the browser is leaving, or to the message to show (the start
 * failed, or the address it answered is not one the platform trusts).
 */
export async function payByCard(orgId: string, purpose: BusinessPaymentPurpose, code: string, blocked: string): Promise<string | null> {
  const started = await startCardCheckout(orgId, purpose, code);
  // Remembered before leaving: a sign-in in between can drop the return link's query.
  rememberPendingCheckout({ checkoutId: started.checkout_id, purpose });
  if (navigateToCheckout(started.url)) return null;
  forgetPendingCheckout();
  return blocked;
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
    // Only the hosted page's own return link says the member was there and may have paid. A stored entry found without
    // it and a cancel link prove nothing: the server is asked once and, unless it already knows an outcome, nothing is promised.
    const cameFromHostedPage = returned.kind === 'return' && !returned.fromStorage;
    let cancelled = false;
    let unknown = false;
    if (cameFromHostedPage) setOutcome({ phase: 'confirming' });
    settleCheckout({
      confirm: async () => {
        try {
          return await confirmCardCheckout(returned.checkoutId);
        } catch (err) {
          // A checkout the server does not know (or not as a Business payment) will never become known: stop, and forget it.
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
        // Out of attempts: the sweeper finishes a paid checkout unattended, and a reload must not ask again.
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
    // expired (and, defensively, a state that is not terminal): nothing was received.
    default: return <Notice>{t('card.return.failed')}</Notice>;
  }
}
