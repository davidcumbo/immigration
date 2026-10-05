import { useMemo } from 'react';
import { useBusinessT } from '../i18n';
import type { CvLabels } from '../../talentProfile/labels';

/** The words of the shared CV templates, from the Business dictionary. */
export function useBusinessCvLabels(): CvLabels {
  const { t } = useBusinessT();
  return useMemo<CvLabels>(() => ({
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
}
