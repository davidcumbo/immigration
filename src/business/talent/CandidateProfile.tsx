import { useMemo, useState } from 'react';
import { Printer } from 'lucide-react';
import { useRpc } from '../BusinessContext';
import { Card, ErrorNote, Notice, Spinner } from '../ui';
import { useBusinessT } from '../i18n';
import { CvDocument } from '../../talentProfile/CvDocument';
import { CvFrame } from '../../talentProfile/CvFrame';
import { PrintCopy } from '../../talentProfile/PrintCopy';
import type { CvLabels } from '../../talentProfile/labels';
import type { TalentProfile } from '../../talentProfile/model';
import '../../talentProfile/cv.css';

/**
 * The applicant's Professional Profile, read through business_talent_application_profile:
 *   "As sent"         the snapshot taken when they applied (never changes, always available);
 *   "Latest version"  their profile now, only if they keep it visible to organizations.
 * The database filters contact details and references by the candidate's choices; this view only
 * renders what it receives, as text (shared CV templates, src/talentProfile).
 * Loaded on demand from the application page, so the rest of Business never carries the templates.
 */
export default function CandidateProfile({ organizationId, applicationId }: { organizationId: string; applicationId: string }) {
  const { t, locale } = useBusinessT();
  const [current, setCurrent] = useState(false);
  const result = useRpc<TalentProfile | null>('business_talent_application_profile', {
    p_org_id: organizationId, p_application_id: applicationId, p_current: current,
  });
  const labels = useMemo<CvLabels>(() => ({
    profile: t('cv.profile'), contact: t('cv.contact'), experience: t('cv.experience'), education: t('cv.education'),
    certificates: t('cv.certificates'), skills: t('cv.skills'), languages: t('cv.languages'), characteristics: t('cv.characteristics'),
    interests: t('cv.interests'), references: t('cv.references'), referencesOnRequest: t('cv.referencesOnRequest'),
    mobility: t('cv.mobility'), additional: t('cv.additional'), present: t('cv.present'), expires: t('cv.expires'),
    credential: t('cv.credential'), targetCountries: t('cv.targetCountries'), workAuthorization: t('cv.workAuthorization'),
    openToRelocation: t('cv.openToRelocation'), notOpenToRelocation: t('cv.notOpenToRelocation'), needsVisa: t('cv.needsVisa'),
    noVisaNeeded: t('cv.noVisaNeeded'),
    remote: { onsite: t('cv.remote.onsite'), hybrid: t('cv.remote.hybrid'), remote: t('cv.remote.remote'), any: t('cv.remote.any') },
    availableFrom: t('cv.availableFrom'), drivingLicense: t('cv.drivingLicense'),
    skillLevels: { 1: t('cv.skill.1'), 2: t('cv.skill.2'), 3: t('cv.skill.3'), 4: t('cv.skill.4'), 5: t('cv.skill.5') },
    languageLevels: { A1: 'A1', A2: 'A2', B1: 'B1', B2: 'B2', C1: 'C1', C2: 'C2', NATIVE: t('cv.native') },
    photoAlt: t('cv.photoAlt'),
  }), [t]);

  const tab = (value: boolean, text: string) => (
    <button type="button" role="tab" aria-selected={current === value} onClick={() => setCurrent(value)}
      className={`h-8 whitespace-nowrap rounded-full px-3 text-xs ${current === value ? 'bg-[#1d9bf0] font-black text-black' : 'font-semibold text-biz-muted hover:text-biz-text'}`}>
      {text}
    </button>
  );
  const profile = result.data;
  return (
    <Card title={t('talent.profile.title')} description={current ? t('talent.profile.latestHint') : t('talent.profile.asSentHint')}
      actions={(
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label={t('talent.profile.title')} className="flex gap-1 rounded-full border border-biz-border p-0.5">
            {tab(false, t('talent.profile.asSent'))}
            {tab(true, t('talent.profile.latest'))}
          </div>
          {profile && (
            <button type="button" className="biz-btn h-8" onClick={() => window.print()}>
              <Printer className="h-4 w-4" aria-hidden="true" />{t('talent.profile.print')}
            </button>
          )}
        </div>
      )}>
      {result.error ? <ErrorNote message={result.error} onRetry={result.reload} />
        : result.loading && !profile ? <Spinner />
          : !profile ? <Notice>{current ? t('talent.profile.latestUnavailable') : t('talent.profile.none')}</Notice>
            : (
              <>
                <div className="overflow-hidden rounded-lg bg-[#e9ecef] p-2">
                  <CvFrame><CvDocument profile={profile} labels={labels} locale={locale} /></CvFrame>
                </div>
                <PrintCopy><CvDocument profile={profile} labels={labels} locale={locale} /></PrintCopy>
              </>
            )}
    </Card>
  );
}
