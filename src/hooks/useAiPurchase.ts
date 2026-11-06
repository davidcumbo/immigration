import { useCallback, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../lib/AuthContext';
import { useLanguage } from '../lib/LanguageContext';
import { useToast } from '../lib/ToastContext';
import { openMessages } from '../lib/desktopMessages';
import { requestCreditPurchase, type CreditPackage } from '../lib/creditsClient';
import { requestSubscription, type AiPlan } from '../lib/aiUsageClient';
import { CardCheckoutUnavailableError, startSubscriptionCheckout } from '../lib/billingClient';

/**
 * What choosing a pack or a plan does, in ONE place — the Credits page and the chat's "Créditos e planos" modal both
 * call it. Choosing never charges anything by itself: it records the request and hands the member to the support
 * conversation, where staff confirm the bank transfer and only then fulfil it (the manual flow of every paid product
 * here; the request's HP-/HK- reference is said in the toast and shown on the credits page and in "Pagar");
 * a plan that carries a Stripe price can also go to card checkout, which the Worker opens and whose signed
 * webhook (never this code) activates the plan. `onRequested` runs after a request was recorded (the caller refreshes
 * what it shows). `busyId` is the pack or plan being sent, so a second tap cannot send another request.
 */
export function useAiPurchase(onRequested?: () => Promise<unknown> | void) {
  const { t } = useLanguage();
  const { addToast } = useToast();
  const { session } = useAuth();
  const navigate = useNavigate();
  const [busyId, setBusyId] = useState<string | null>(null);

  const failed = useCallback((error: unknown) => {
    addToast(error instanceof Error && error.message ? error.message : t('aiPurchaseRequestFailed'), 'error');
  }, [addToast, t]);

  /** `stay`: record the request and keep the member where they are (the chat's one-click offer) instead of opening support. */
  const requestPurchase = useCallback(async (pkg: CreditPackage, options: { stay?: boolean } = {}) => {
    try {
      setBusyId(pkg.id);
      const request = await requestCreditPurchase(pkg.id);
      // The reference to write on the transfer, when the database hands one out (20261106150300).
      addToast(request.reference ? t('aiRequestReferenceToast').replace('{reference}', request.reference) : t('aiCreditPurchaseRequestedToast'), 'success');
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
      const request = await requestSubscription(plan.id, 1);
      addToast(request.reference ? t('aiRequestReferenceToast').replace('{reference}', request.reference) : t('aiSubscribeRequestedToast'), 'success');
      openMessages(navigate, '/messages?type=admin');
      await onRequested?.();
    } catch (error) {
      failed(error);
    } finally {
      setBusyId(null);
    }
  }, [addToast, failed, navigate, onRequested, t]);

  const cardCheckout = useCallback(async (plan: AiPlan) => {
    try {
      setBusyId(plan.id);
      window.location.assign(await startSubscriptionCheckout(plan.id, session?.user.id));
    } catch (error) {
      addToast(error instanceof CardCheckoutUnavailableError || !(error instanceof Error) || !error.message
        ? t('aiSubscriptionCardUnavailable')
        : error.message, 'error');
      setBusyId(null);
    }
  }, [addToast, session?.user.id, t]);

  return { busyId, requestPurchase, subscribe, cardCheckout };
}
