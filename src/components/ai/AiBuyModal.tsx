import React from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronRight, CreditCard, Zap } from 'lucide-react';
import { useAuth } from '../../lib/AuthContext';
import { useLanguage } from '../../lib/LanguageContext';
import { queryKeys } from '../../lib/queryKeys';
import { formatPrice } from '../../lib/creditsClient';
import { currentPlanIdOf, describePlanPrice, type AiPlan } from '../../lib/aiUsageClient';
import { useAiBuyOptions } from '../../hooks/useAiBuyOptions';
import { useAiPurchase } from '../../hooks/useAiPurchase';
import { Modal } from '../ui/Modal';
import { Skeleton } from '../ui/Skeleton';
import '../ui/listRows.css';

/** Which offer the notice that opened the modal is about: the wallet ran out (credits) or a plan's allowance did (plan). */
export type AiBuyFocus = 'credits' | 'plan';

/**
 * "Créditos e planos", opened right from the chat's warning (the owner, 2026-11-01): the plans and the credit packs with their
 * prices — and NOTHING else — each a row that chooses it with one tap, then "Detalhes" for the Credits page. Choosing records a
 * request and takes the member to the support conversation (`useAiPurchase`, the Credits page's own flow). The offer the warning
 * is about comes first. It is portalled above the chat's full-screen layer.
 */
export function AiBuyModal({ focus, onClose }: { focus: AiBuyFocus; onClose: () => void }) {
  const { t } = useLanguage();
  const { session } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const viewerId = session?.user.id ?? '';
  const options = useAiBuyOptions();

  const { busyId, requestPurchase, subscribe, cardCheckout } = useAiPurchase(async () => {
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

  const planRows = (plan: AiPlan) => {
    const isCurrent = currentPlanId === plan.id;
    const card = !isCurrent && Boolean(plan.stripe_price_id);
    return (
      <React.Fragment key={plan.id}>
        <button
          type="button"
          className="ui-list-row"
          onClick={() => void subscribe(plan)}
          disabled={isCurrent || busyId !== null}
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
        {card && (
          <button
            type="button"
            className="ui-list-row"
            onClick={() => void cardCheckout(plan)}
            disabled={busyId !== null}
            aria-label={`${t('aiPlanPayByCardButton')}: ${plan.name}`}
          >
            <CreditCard className="ui-list-icon" aria-hidden />
            <span className="ui-list-main ui-list-title">{t('aiPlanPayByCardButton')}</span>
            <ChevronRight className="ui-list-chevron" aria-hidden="true" />
          </button>
        )}
      </React.Fragment>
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
          onClick={() => void requestPurchase(pkg)}
          disabled={busyId !== null}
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
  );
}

export default AiBuyModal;
