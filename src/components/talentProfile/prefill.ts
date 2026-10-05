import { countryCodeFromText, languageCodeFromText } from '../../lib/ads/geoNames';
import { emptyProfile, LIMITS, type TalentProfile } from '../../talentProfile/model';

/**
 * A new Professional Profile starts from what the member already told HIMMIH — their social
 * profile and, when they filled it, their journey profile — so they review rather than retype.
 *
 * Runs only in the member's own browser, on rows their own session can read; nothing is copied on
 * the server, and nothing is saved until the member presses "Create profile". Contact details
 * (e-mail, phone) are never copied: the member types the ones they want recruiters to use.
 *
 * Country and language names are free text on the social side ("Moçambique", "Inglês"); they are
 * resolved to ISO codes conservatively (src/lib/ads/geoNames.ts) and dropped when uncertain.
 */

export interface SocialProfileFields {
  full_name?: string | null;
  avatar_url?: string | null;
  profession?: string | null;
  bio?: string | null;
  current_city?: string | null;
  country?: string | null;
  spoken_languages?: string[] | null;
  interests?: string[] | null;
}

export interface JourneyProfileFields {
  current_job_title?: string | null;
  current_city?: string | null;
  current_country?: string | null;
  destination_country?: string | null;
  education_level?: string | null;
  field_of_study?: string | null;
  institution_name?: string | null;
  graduation_year?: string | number | null;
}

/** The columns read for the prefill — only these, never the whole row. */
export const SOCIAL_PREFILL_COLUMNS = 'full_name, avatar_url, profession, bio, current_city, country, spoken_languages, interests';
export const JOURNEY_PREFILL_COLUMNS = 'current_job_title, current_city, current_country, destination_country, education_level, field_of_study, institution_name, graduation_year';

const clip = (value: string | null | undefined, max: number): string | null => {
  const text = (value ?? '').trim();
  return text ? text.slice(0, max).trim() : null;
};

function languageLabel(name: string, uiLanguage: string): string {
  const code = languageCodeFromText(name);
  if (!code) return name;
  try {
    const label = new Intl.DisplayNames([uiLanguage], { type: 'language' }).of(code);
    return label && label !== code ? label.charAt(0).toLocaleUpperCase(uiLanguage) + label.slice(1) : name;
  } catch {
    return name;
  }
}

export function prefillFromSocial(options: {
  social: SocialProfileFields | null;
  journey?: JourneyProfileFields | null;
  uiLanguage: string;
  /** Social interest keys ("interestEmployment") in the member's language. */
  interestLabel(key: string): string;
}): TalentProfile {
  const { social, journey, uiLanguage } = options;
  const profile = emptyProfile();
  if (!social && !journey) return profile;

  profile.full_name = clip(social?.full_name, LIMITS.full_name);
  profile.photo_source = social?.avatar_url ? 'himmih' : 'none';
  profile.headline = clip(social?.profession, LIMITS.headline) ?? clip(journey?.current_job_title, LIMITS.headline);
  profile.summary = clip(social?.bio, LIMITS.summary);
  profile.city = clip(social?.current_city, LIMITS.city) ?? clip(journey?.current_city, LIMITS.city);
  profile.country_code = countryCodeFromText(social?.country) ?? countryCodeFromText(journey?.current_country);

  const destination = countryCodeFromText(journey?.destination_country);
  if (destination && destination !== profile.country_code) profile.target_country_codes = [destination];

  const seenLanguages = new Set<string>();
  profile.languages = (social?.spoken_languages ?? [])
    .map((name) => clip(name, 60))
    .filter((name): name is string => Boolean(name))
    .map((name) => languageLabel(name, uiLanguage))
    .filter((label) => !seenLanguages.has(label.toLowerCase()) && seenLanguages.add(label.toLowerCase()))
    .slice(0, LIMITS.languages)
    .map((language) => ({ language, level: null }));

  profile.interests = (social?.interests ?? [])
    .filter((key) => key !== 'interestOther')
    .map((key) => clip(options.interestLabel(key) || '', LIMITS.tagLabel))
    .filter((label): label is string => Boolean(label))
    .slice(0, LIMITS.tags)
    .map((label) => ({ label }));

  const jobTitle = clip(journey?.current_job_title, 120);
  if (jobTitle) profile.experiences = [{ job_title: jobTitle, is_current: true }];

  const institution = clip(journey?.institution_name, 150);
  const qualification = clip(journey?.education_level, 150);
  if (institution || qualification) {
    const year = Number.parseInt(String(journey?.graduation_year ?? ''), 10);
    profile.education = [{
      qualification,
      field_of_study: clip(journey?.field_of_study, 150),
      institution,
      end_year: year >= 1950 && year <= 2100 ? year : null,
    }];
  }
  return profile;
}

/** Which parts the prefill filled, so the editor can say so (and the member can check them). */
export function prefilledParts(profile: TalentProfile): string[] {
  const parts: string[] = [];
  if (profile.full_name) parts.push('name');
  if (profile.photo_source === 'himmih') parts.push('photo');
  if (profile.headline) parts.push('headline');
  if (profile.summary) parts.push('summary');
  if (profile.city || profile.country_code) parts.push('location');
  if (profile.languages?.length) parts.push('languages');
  if (profile.experiences?.length) parts.push('experience');
  if (profile.education?.length) parts.push('education');
  if (profile.target_country_codes?.length) parts.push('mobility');
  if (profile.interests?.length) parts.push('interests');
  return parts;
}
