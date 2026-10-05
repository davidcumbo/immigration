import type { LanguageLevel } from './model';

/**
 * Every word a CV template prints, supplied by the host app from its own dictionary — the templates
 * themselves hold no text, so the same component serves immitrip.com and business.immitrip.com in
 * the reader's language.
 */
export interface CvLabels {
  profile: string;
  contact: string;
  experience: string;
  education: string;
  certificates: string;
  skills: string;
  languages: string;
  characteristics: string;
  interests: string;
  references: string;
  referencesOnRequest: string;
  mobility: string;
  additional: string;
  present: string;
  expires: string;
  credential: string;
  targetCountries: string;
  workAuthorization: string;
  openToRelocation: string;
  notOpenToRelocation: string;
  needsVisa: string;
  noVisaNeeded: string;
  remote: Record<'onsite' | 'hybrid' | 'remote' | 'any', string>;
  availableFrom: string;
  drivingLicense: string;
  skillLevels: Record<1 | 2 | 3 | 4 | 5, string>;
  languageLevels: Record<LanguageLevel, string>;
  photoAlt: string;
}
