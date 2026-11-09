import { useCallback, useMemo } from 'react';
import { useLocation } from 'react-router-dom';
import { parseGuideState, type GuideChapterName, type GuideOutcome } from '../../guide/core';
import { GuideHost } from '../../guide/GuideHost';
import { useReducedMotion } from '../../guide/useReducedMotion';
import { BusinessApiError, rpc } from '../api';
import { useBusiness } from '../BusinessContext';
import { useBusinessT } from '../i18n';
import { BUSINESS_CHAPTERS } from './chapters';

/**
 * HIMMIH Business' side of the guide: its chapters, its dictionary (`guide.*`), and the member's progress
 * through the Business gateway — business_guide_get / business_guide_set (migration 20261107190000), which run as the
 * member and touch only HIMMIH Business' chapters.
 */
export default function BusinessGuideHost({ storageId }: { storageId: string }) {
  const { t } = useBusinessT();
  const { organization } = useBusiness();
  const { pathname } = useLocation();
  const reduceMotion = useReducedMotion();

  const chapters = useMemo(() => (organization ? BUSINESS_CHAPTERS.filter((c) => c.name !== 'biz_start') : BUSINESS_CHAPTERS), [organization]);
  // The Business dictionary answers the key itself when it has no words for it: then the step's own words show.
  const translate = useCallback((key: string) => { const words = t(key); return words === key ? '' : words; }, [t]);
  const load = useCallback(async (): Promise<GuideOutcome> => {
    try {
      const state = parseGuideState(await rpc('business_guide_get'));
      return state ? { status: 'ok', ...state } : { status: 'failed' };
    } catch (error) {
      return error instanceof BusinessApiError && error.status === 404 ? { status: 'off' } : { status: 'failed' };
    }
  }, []);
  const save = useCallback(
    (chapter: GuideChapterName, step: number, done: boolean) => rpc('business_guide_set', { p_chapter: chapter, p_step: step, p_done: done }),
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
      className="guide-root--business"
    />
  );
}
