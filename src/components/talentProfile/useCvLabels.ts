import { useMemo } from 'react';
import { useLanguage } from '../../lib/LanguageContext';
import type { CvLabels } from '../../talentProfile/labels';

/** The CV templates' words from the HIMMIH dictionary, and the locale for dates and countries. */
export function useCvLabels(): { labels: CvLabels; locale: string } {
  const { t, language } = useLanguage();
  return useMemo(() => ({
    locale: language === 'pt' ? 'pt-PT' : language,
    labels: {
      profile: t('tpCvProfile'), contact: t('tpCvContact'), experience: t('tpCvExperience'), education: t('tpCvEducation'),
      certificates: t('tpCvCertificates'), skills: t('tpCvSkills'), languages: t('tpCvLanguages'),
      characteristics: t('tpCvCharacteristics'), interests: t('tpCvInterests'), references: t('tpCvReferences'),
      referencesOnRequest: t('tpCvReferencesOnRequest'), mobility: t('tpCvMobility'), additional: t('tpCvAdditional'),
      present: t('tpCvPresent'), expires: t('tpCvExpires'), credential: t('tpCvCredential'),
      targetCountries: t('tpCvTargetCountries'), workAuthorization: t('tpCvWorkAuthorization'),
      openToRelocation: t('tpCvOpenToRelocation'), notOpenToRelocation: t('tpCvNotOpenToRelocation'),
      needsVisa: t('tpCvNeedsVisa'), noVisaNeeded: t('tpCvNoVisaNeeded'),
      remote: { onsite: t('tpRemoteOnsite'), hybrid: t('tpRemoteHybrid'), remote: t('tpRemoteRemote'), any: t('tpRemoteAny') },
      availableFrom: t('tpCvAvailableFrom'), drivingLicense: t('tpCvDrivingLicense'),
      skillLevels: { 1: t('tpSkill1'), 2: t('tpSkill2'), 3: t('tpSkill3'), 4: t('tpSkill4'), 5: t('tpSkill5') },
      languageLevels: { A1: 'A1', A2: 'A2', B1: 'B1', B2: 'B2', C1: 'C1', C2: 'C2', NATIVE: t('tpLangNative') },
      photoAlt: t('tpCvPhotoAlt'),
    },
  }), [t, language]);
}
