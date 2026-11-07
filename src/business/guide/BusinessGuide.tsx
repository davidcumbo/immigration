import { lazy, useMemo } from 'react';
import { BUSINESS_GUIDE_CHAPTERS } from '../../guide/core';
import { GuideGate } from '../../guide/GuideGate';
import { useBusiness } from '../BusinessContext';

const BusinessGuideHost = lazy(() => import('./BusinessGuideHost'));

/**
 * HIMMIH Business' first-visit guide, mounted beside the device hosts (BusinessApp.tsx). "Get started"
 * applies only to a member without an organization; for everyone else it is not a chapter at all.
 */
export function BusinessGuide() {
  const { bootstrap, organization } = useBusiness();
  const names = useMemo(
    () => (organization ? BUSINESS_GUIDE_CHAPTERS.filter((name) => name !== 'biz_start') : BUSINESS_GUIDE_CHAPTERS),
    [organization],
  );
  const userId = bootstrap?.access.user_id ?? null;
  if (!userId) return null;
  return <GuideGate storageId={userId} chapterNames={names} Guide={BusinessGuideHost} />;
}
