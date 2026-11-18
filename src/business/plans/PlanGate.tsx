import { Link } from 'react-router-dom';
import { Gem } from 'lucide-react';
import { useBusiness } from '../BusinessContext';
import { Notice } from '../ui';
import { formatDate } from '../format';
import { useBusinessT } from '../i18n';
import { daysLeft } from './money';
import type { PlanState } from './types';

export type PlanFeature = 'members' | 'jobs' | 'talents' | 'panfilo';

/**
 * Whether the organization's plan stops this feature now. Only an answer the database gave counts:
 * with plans off, or before the status arrives, nothing is stopped here (the database decides anyway).
 */
export function planBlocks(plan: PlanState | null, feature: PlanFeature): 'none' | 'not_included' | null {
  if (!plan?.enabled) return null;
  if (plan.status === 'none' || !plan.limits) return 'none';
  if (feature === 'talents' && !plan.limits.talents) return 'not_included';
  if (feature === 'panfilo' && !plan.limits.panfilo) return 'not_included';
  return null;
}

export function usePlanGate(feature: PlanFeature) {
  const { plan } = useBusiness();
  return planBlocks(plan, feature);
}

/** Why a paid feature is stopped, and the way forward: the free month, verification or a plan. */
export function PlanGate({ feature }: { feature: PlanFeature }) {
  const { plan, organization, can } = useBusiness();
  const { t } = useBusinessT();
  const reason = planBlocks(plan, feature);
  if (!reason || !organization) return null;
  const waitingForVerification = reason === 'none' && !plan?.trial_used && organization.verification_status !== 'VERIFIED' && (plan?.trial_days ?? 0) > 0;
  return (
    <Notice tone={waitingForVerification ? 'info' : 'warning'} icon={<Gem className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}>
      <span className="block">
        {reason === 'not_included'
          ? t('plan.gate.notIncluded', { feature: t(`plan.feature.${feature}`) })
          : waitingForVerification
            ? t('plan.gate.trialAtVerification', { feature: t(`plan.feature.${feature}`), days: plan?.trial_days ?? 30 })
            : t('plan.gate.needsPlan', { feature: t(`plan.feature.${feature}`) })}
      </span>
      <span className="mt-1 flex flex-wrap gap-3">
        {waitingForVerification && can('verification.manage') && (
          <Link to="/verification" className="font-bold underline">{t('nav.verification')}</Link>
        )}
        <Link to="/plan" className="font-bold underline">{can('billing.manage') ? t('plan.gate.choose') : t('plan.gate.see')}</Link>
      </span>
    </Notice>
  );
}

/** The overview's line about the plan: the free month counting down, a plan about to end, or none. */
export function PlanBanner() {
  const { plan, organization, can } = useBusiness();
  const { t } = useBusinessT();
  if (!plan?.enabled || !organization) return null;
  const days = daysLeft(plan.active_until);
  if (plan.status === 'trial') {
    return (
      <Notice tone="info" icon={<Gem className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}>
        {t('plan.banner.trial', { days, date: formatDate(plan.active_until) })}{' '}
        <Link to="/plan" className="font-bold underline">{t('plan.gate.see')}</Link>
      </Notice>
    );
  }
  if (plan.status === 'active') {
    if (days > 14) {
      // Still point at /plan — without this (and before Plano was in the top nav) an active
      // organization with more than two weeks left never saw a way into the plans page.
      return (
        <Notice tone="info" icon={<Gem className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}>
          {t('plan.banner.active', { name: plan.plan_name ?? '', date: formatDate(plan.active_until) })}{' '}
          <Link to="/plan" className="font-bold underline">{t('plan.gate.see')}</Link>
        </Notice>
      );
    }
    return (
      <Notice tone="info" icon={<Gem className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}>
        {t('plan.banner.ending', { name: plan.plan_name ?? '', date: formatDate(plan.active_until) })}{' '}
        {can('billing.manage') && <Link to="/plan" className="font-bold underline">{t('plan.renew')}</Link>}
      </Notice>
    );
  }
  if (!plan.trial_used && organization.verification_status !== 'VERIFIED' && (plan.trial_days ?? 0) > 0) {
    return (
      <Notice tone="info" icon={<Gem className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}>
        {t('plan.banner.trialAtVerification', { days: plan.trial_days ?? 30 })}{' '}
        {can('verification.manage') && <Link to="/verification" className="font-bold underline">{t('nav.verification')}</Link>}
      </Notice>
    );
  }
  return (
    <Notice tone="warning" icon={<Gem className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}>
      {t('plan.banner.none')}{' '}
      <Link to="/plan" className="font-bold underline">{can('billing.manage') ? t('plan.gate.choose') : t('plan.gate.see')}</Link>
    </Notice>
  );
}
