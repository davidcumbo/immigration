import { useCallback, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { parseGuideState, type GuideChapterName, type GuideOutcome } from '../../guide/core';
import { GuideHost } from '../../guide/GuideHost';
import { useReducedMotion } from '../../guide/useReducedMotion';
import { AdsApiError, rpc } from '../api';
import { useAds } from '../AdsContext';
import { useAdsT } from '../i18n';
import { ADS_CHAPTERS } from './chapters';

/**
 * HIMMIH Ads' side of the guide: its chapters, its dictionary (`guide.*`), and the member's progress
 * through the Ads gateway — ads_guide_get / ads_guide_set (migration 20261107190000), which run as the
 * member and touch only HIMMIH Ads' chapters.
 */
export default function AdsGuideHost({ storageId }: { storageId: string }) {
  const { t } = useAdsT();
  const { account } = useAds();
  const { pathname } = useLocation();
  const reduceMotion = useReducedMotion();

  const chapters = useMemo(() => (account ? ADS_CHAPTERS.filter((c) => c.name !== 'ads_start') : ADS_CHAPTERS), [account]);
  // The Ads dictionary answers the key itself when it has no words for it: then the step's own words show.
  const translate = useCallback((key: string) => { const words = t(key); return words === key ? '' : words; }, [t]);
  const load = useCallback(async (): Promise<GuideOutcome> => {
    try {
      const state = parseGuideState(await rpc('ads_guide_get'));
      return state ? { status: 'ok', ...state } : { status: 'failed' };
    } catch (error) {
      return error instanceof AdsApiError && error.status === 404 ? { status: 'off' } : { status: 'failed' };
    }
  }, []);
  const save = useCallback(
    (chapter: GuideChapterName, step: number, done: boolean) => rpc('ads_guide_set', { p_chapter: chapter, p_step: step, p_done: done }),
    [],
  );
  const stepCount = useCallback((n: number, total: number) => t('guide.stepCount', { n: String(n), total: String(total) }), [t]);

  return (
    <GuideHost
      storageId={storageId}
      chapters={chapters}
      pathname={pathname}
      reduceMotion={reduceMotion}
      translate={translate}
      laterLabel={t('guide.later')}
      ignoreLabel={t('guide.ignore')}
      stepCount={stepCount}
      load={load}
      save={save}
      className="guide-root--ads"
    />
  );
}
