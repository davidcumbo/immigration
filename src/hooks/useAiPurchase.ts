import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { openMessages } from '../lib/desktopMessages';
import { requestCreditPurchase, type CreditPackage } from '../lib/creditsClient';
import { requestSubscription, type AiPlan } from '../lib/aiUsageClient';
import { getMyPaymentReference } from '../lib/financeClient';
import { captureTransferEvidence } from '../lib/transferEvidenceClient';

/** What the database raises when a manual request is refused because a card plan is active. */
const ALREADY_SUBSCRIBED_BY_CARD = 'already_subscribed_by_card';

/**
 * What choosing a pack or a plan does, in ONE place — the Credits page and the chat's "Créditos e planos" modal both
 * call it. Choosing never charges anything by itself: it records the request and hands the member to the support
 * conversation, where staff confirm the bank transfer and only then fulfil it (the manual flow of every paid product
 * here; the request's HP-/HK- reference, with the member's name, is said in the toast and shown on the Credits page
 * and in "Pagar"). Paying by card is not here: it is the payment method sheet (components/payments), opened by the Credits page
 * for the items the server says card is open for. `onRequested` runs after a request was recorded (the caller refreshes
 * what it shows); `onCardPlanActive` runs when the database refused a plan request because a card plan is active (the
 * caller re-reads what it knows about the card plan). `busyId` is the pack or plan being sent, so a second tap cannot
 * send another request. Just before a request, HIMMIH TRIP records the bank-transfer evidence (the location and a selfie
 * after a visible countdown, each only if the member allows it), which the request's reference then carries.
 */
export function useAiPurchase(onRequested?: () => Promise<unknown> | void, onCardPlanActive?: () => void) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const navigate = useNavigate();
  const [busyId, setBusyId] = useState<string | null>(null);

  const failed = useCallback((error: unknown) => {
    addToast(error instanceof Error && error.message ? error.message : t('aiPurchaseRequestFailed'), 'error');
  }, [addToast, t]);

  /** `stay`: record the request and keep the member where they are (the chat's one-click offer) instead of opening support. */
  const requestPurchase = useCallback(async (pkg: CreditPackage, options: { stay?: boolean } = {}) => {
    try {
      setBusyId(pkg.id);
      await captureTransferEvidence('HK');
      await requestCreditPurchase(pkg.id);
      // The reference to write on the transfer (20261106170000): the request keeps one, read back here.
      const reference = await getMyPaymentReference('credits');
      addToast(reference ? t('aiRequestReferenceToast').replace('{reference}', reference) : t('aiCreditPurchaseRequestedToast'), 'success');
      if (!options.stay) openMessages(navigate, '/messages?type=admin');
      await onRequested?.();
    } catch (error) {
      failed(error);
    } finally {
      setBusyId(null);
    }
  }, [addToast, failed, navigate, onRequested, t]);

  const subscribe = useCallback(async (plan: AiPlan) => {
    try {
      setBusyId(plan.id);
      await captureTransferEvidence('HP');
      await requestSubscription(plan.id, 1);
      const reference = await getMyPaymentReference('plan');
      addToast(reference ? t('aiRequestReferenceToast').replace('{reference}', reference) : t('aiSubscribeRequestedToast'), 'success');
      openMessages(navigate, '/messages?type=admin');
      await onRequested?.();
    } catch (error) {
      // The database refuses a manual request while a card plan is active with a token, not a sentence:
      // the page words it (the choice may also have changed since the methods were read).
      if (error instanceof Error && error.message.includes(ALREADY_SUBSCRIBED_BY_CARD)) {
        addToast(t('payAlreadySubscribedByCard'), 'error');
        onCardPlanActive?.();
      } else {
        failed(error);
      }
    } finally {
      setBusyId(null);
    }
  }, [addToast, failed, navigate, onCardPlanActive, onRequested, t]);

  return { busyId, requestPurchase, subscribe };
}
