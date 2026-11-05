import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, Zap } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { useToast } from '../../lib/ToastContext';
import { queryKeys } from '../../lib/queryKeys';
import { formatPrice, type CreditPackage } from '../../lib/creditsClient';
import { currentPlanIdOf, describePlanPrice, planIntervalLabel, type AiPlan } from '../../lib/aiUsageClient';
import { useAiBuyOptions } from '../../hooks/useAiBuyOptions';
import { useAiPurchase } from '../../hooks/useAiPurchase';
import { useCardChoice } from '../payments/useCardChoice';
import { nativeBridge } from '../../lib/nativeBridge';
import { Modal } from '../ui/Modal';
import { Skeleton } from '../ui/Skeleton';
import '../ui/listRows.css';

/** Which offer the notice that opened the modal is about: the wallet ran out (credits) or a plan's allowance did (plan). */
export type AiBuyFocus = 'credits' | 'plan';

/**
 * "Créditos e planos", opened right from the chat's warning (the owner, 2026-11-01): the plans and the credit packs with their
 * prices — and NOTHING else — each a row that chooses it with one tap, then "Detalhes" for the Credits page. Choosing a row is
 * the Credits page's own choice (`useCardChoice`): where the server says card is open the member picks card or bank transfer in
 * the method sheet; everywhere else it records the bank-transfer request and takes him to the support conversation
 * (`useAiPurchase`), as before. The offer the warning is about comes first. It is portalled above the chat's full-screen layer,
 * and so is the method sheet. Credits and plans are bought on the website only: the warning's buttons are hidden in the native
 * app, and as a second lock this renders nothing there, so none of the reads below ever starts.
 */
export function AiBuyModal(props: { focus: AiBuyFocus; onClose: () => void }) {
  return nativeBridge() === null ? <AiBuyOffers {...props} /> : null;
}

function AiBuyOffers({ focus, onClose }: { focus: AiBuyFocus; onClose: () => void }) {
  const { t } = useLanguage();
  const { session } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { addToast } = useToast();
  const viewerId = session?.user.id ?? '';
  const options = useAiBuyOptions();
  const packChoice = useCardChoice('credit_pack', viewerId || undefined, 'z-[10001]');
  const planChoice = useCardChoice('ai_plan', viewerId || undefined, 'z-[10001]');

  const { busyId, requestPurchase, subscribe } = useAiPurchase(async () => {
    await queryClient.invalidateQueries({ queryKey: queryKeys.credits.all });
    onClose();
  });

  const goToDetails = () => {
    navigate('/credits');
    onClose();
  };

  const data = options.isError ? undefined : options.data;
  const currentPlanId = currentPlanIdOf(data?.usage ?? null);
  const offeredPlans = (data?.plans ?? []).filter((plan) => !(plan.is_default || plan.price_amount <= 0) || plan.id === currentPlanId);
  const packages = data?.packages ?? [];
  const cardPlanActive = planChoice.methods?.subscription?.card_active === true;

  const choosePlan = (plan: AiPlan) => {
    // The database refuses a second subscription while a card plan runs: said here without a round trip.
    if (cardPlanActive) {
      addToast(t('payAlreadySubscribedByCard'), 'error');
      return;
    }
    void planChoice.choose({
      itemId: plan.id,
      itemLabel: plan.name,
      periodLabel: planIntervalLabel(plan, t),
      pendingRequestNote: data?.usage?.pending_request?.plan_id === plan.id,
      replaceNote: data?.usage?.subscription?.status === 'active',
      onChooseManual: () => subscribe(plan),
    });
  };

  const choosePack = (pkg: CreditPackage) => void packChoice.choose({
    itemId: pkg.id,
    itemLabel: pkg.name,
    pendingRequestNote: data?.pendingPurchase?.package_id === pkg.id,
    onChooseManual: () => requestPurchase(pkg),
  });

  const planRows = (plan: AiPlan) => {
    const isCurrent = currentPlanId === plan.id;
    return (
      <button
        key={plan.id}
        type="button"
        className="ui-list-row"
        onClick={() => choosePlan(plan)}
        disabled={isCurrent || busyId !== null || planChoice.choosing}
        aria-label={`${t('aiPlanSubscribeButton')}: ${plan.name}`}
      >
        <Zap className="ui-list-icon" aria-hidden />
        <span className="ui-list-main">
          <span className="ui-list-title">{plan.name}</span>
          <span className="ui-list-desc">{describePlanPrice(plan, t)}</span>
        </span>
        {isCurrent
          ? <span className="ui-list-badge">{t('aiPlanCurrentBadge')}</span>
          : <span className="ui-list-value ui-list-value--quiet">{t('aiPlanSubscribeButton')}</span>}
        {!isCurrent && <ChevronRight className="ui-list-chevron" aria-hidden="true" />}
      </button>
    );
  };

  const plansGroup = (
    <section key="plans">
      <h2 className="ui-list-heading">{t('aiPlansSectionTitle')}</h2>
      <div className="ui-card">{offeredPlans.length > 0 ? offeredPlans.map(planRows) : (
        <div className="ui-list-row"><span className="ui-list-main ui-list-desc">{t('aiBuyNoPlans')}</span></div>
      )}</div>
    </section>
  );
  const creditsGroup = (
    <section key="credits">
      <h2 className="ui-list-heading">{t('buyCredits')}</h2>
      <div className="ui-card">{packages.length > 0 ? packages.map((pkg) => (
        <button
          key={pkg.id}
          type="button"
          className="ui-list-row"
          onClick={() => choosePack(pkg)}
          disabled={busyId !== null || packChoice.choosing}
          aria-label={`${t('buyNow')}: ${pkg.name}`}
        >
          <Zap className="ui-list-icon" aria-hidden />
          <span className="ui-list-main">
            <span className="ui-list-title">{pkg.name}</span>
            <span className="ui-list-desc">{pkg.credits_amount} {t('creditsUnit')}</span>
          </span>
          <span className="ui-list-value">{formatPrice(pkg.price_cents, pkg.currency)}</span>
          <ChevronRight className="ui-list-chevron" aria-hidden="true" />
        </button>
      )) : (
        <div className="ui-list-row"><span className="ui-list-main ui-list-desc">{t('noPackagesAvailable')}</span></div>
      )}</div>
    </section>
  );

  return (
    <>
      <Modal
        title={t('aiBuyModalTitle')}
        onClose={onClose}
        layer="z-[10000]"
        footer={<button type="button" className="ui-pill" onClick={goToDetails}>{t('aiBuyDetails')}</button>}
      >
        <div className="ui-list-page" data-testid="ai-buy-modal">
          {options.isPending && viewerId !== '' ? (
            <div className="ui-card" aria-busy="true">
              {[0, 1, 2].map((row) => <div key={row} className="ui-list-row"><Skeleton className="h-5 w-full" /></div>)}
            </div>
          ) : options.isError ? (
            <div className="ui-card" role="alert">
              <div className="ui-list-row">
                <span className="ui-list-main ui-list-title text-error">{t('hubLoadError')}</span>
                <button type="button" className="ui-pill" onClick={() => void options.refetch()}>{t('retry')}</button>
              </div>
            </div>
          ) : (
            focus === 'credits' ? [creditsGroup, plansGroup] : [plansGroup, creditsGroup]
          )}
        </div>
      </Modal>
      {packChoice.sheet}
      {planChoice.sheet}
    </>
  );
}

export default AiBuyModal;
