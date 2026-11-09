import { useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { useLanguage } from '../../lib/LanguageContext';
import { usePlatformReducedMotion } from '../../components/ui/PlatformMotion';
import type { GuideChapterName } from '../core';
import { GuideHost } from '../GuideHost';
import { SOCIAL_CHAPTERS } from './chapters';
import { fetchGuide, saveGuideStep } from './client';

/**
 * The social app's side of the guide: its chapters, its dictionary (`guide*` keys; `t()` answers ''
 * for a missing key, so the step's own words show), the router's page, the platform's motion setting,
 * and the Worker route as the member.
 */
export default function SocialGuide({ storageId }: { storageId: string }) {
  const { t } = useLanguage();
  const { pathname } = useLocation();
  const reduceMotion = usePlatformReducedMotion();
  const load = useCallback(() => fetchGuide(storageId), [storageId]);
  const save = useCallback(
    (chapter: GuideChapterName, step: number, done: boolean) => saveGuideStep(storageId, chapter, step, done),
    [storageId],
  );
  const stepCount = useCallback(
    (n: number, total: number) => (t('guideStepCount') || '{n} of {total}').replace('{n}', String(n)).replace('{total}', String(total)),
    [t],
  );
  return (
    <GuideHost
      storageId={storageId}
      chapters={SOCIAL_CHAPTERS}
      pathname={pathname}
      reduceMotion={reduceMotion}
      translate={t}
      laterLabel={t('guideLater') || 'Later'}
      ignoreLabel={t('guideIgnore') || 'Ignore'}
      stepCount={stepCount}
      load={load}
      save={save}
    />
  );
}
