import { lazy, useMemo } from 'react';
import { ADS_GUIDE_CHAPTERS } from '../../guide/core';
import { GuideGate } from '../../guide/GuideGate';
import { useAds } from '../AdsContext';

const AdsGuideHost = lazy(() => import('./AdsGuideHost'));

/**
 * HIMMIH Ads' first-visit guide, mounted beside the device hosts (AdsApp.tsx). "Get started" applies
 * only to a member without an advertiser account; for everyone else it is not a chapter at all.
 */
export function AdsGuide() {
  const { bootstrap, account } = useAds();
  const names = useMemo(
    () => (account ? ADS_GUIDE_CHAPTERS.filter((name) => name !== 'ads_start') : ADS_GUIDE_CHAPTERS),
    [account],
  );
  const userId = bootstrap?.access.signed_in ? bootstrap.access.user_id : null;
  if (!userId) return null;
  return <GuideGate storageId={userId} chapterNames={names} Guide={AdsGuideHost} />;
}
