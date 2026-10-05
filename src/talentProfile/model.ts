/**
 * HIMMIH Talent Profile ("Perfil Profissional") — the structured CV shared by the member's editor
 * (immitrip.com/jobs/profile) and the recruiter's view (business.immitrip.com). Framework-free:
 * no Supabase client, no i18n module — callers pass labels and a locale — so both product bundles
 * can import it without pulling in the other's code.
 *
 * Mirrors public.talent_profile_json (supabase/migrations/20261004230000). Every field is
 * optional; templates hide empty fields and empty sections.
 */

import { CV_STYLES, type StyleId } from './styles';

/** Every CV style (styles.ts); the database accepts exactly these. */
export const TEMPLATE_IDS = CV_STYLES.map((style) => style.id) as readonly StyleId[];
export const ACCENTS = ['blue', 'graphite', 'navy', 'teal', 'indigo', 'forest', 'earth'] as const;
export const PHOTO_SHAPES = ['circle', 'rounded', 'square'] as const;
export const LANGUAGE_LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2', 'NATIVE'] as const;
export const REMOTE_OPTIONS = ['onsite', 'hybrid', 'remote', 'any'] as const;
export const CONTACT_VISIBILITY = ['hidden', 'recruiters', 'public'] as const;
export const PROFILE_VISIBILITY = ['private', 'recruiters', 'public'] as const;

/** Sections a member may hide. Order is the default reading order. */
export const SECTION_KEYS = [
  'summary', 'experience', 'education', 'certificates', 'skills', 'languages', 'mobility',
  'characteristics', 'interests', 'references', 'additional',
] as const;

export type TemplateId = StyleId;
export type Accent = typeof ACCENTS[number];
export type PhotoShape = typeof PHOTO_SHAPES[number];
export type LanguageLevel = typeof LANGUAGE_LEVELS[number];
export type SectionKey = typeof SECTION_KEYS[number];
export type ContactVisibility = typeof CONTACT_VISIBILITY[number];

/** The limits the database enforces (talent_profile_save), mirrored for early feedback only. */
export const LIMITS = {
  full_name: 120, headline: 100, summary: 2000, address: 200, city: 120, driving_license: 40, phone: 30, email: 254, url: 300,
  experiences: 30, experienceText: 2000, education: 20, educationText: 1500, certificates: 30, certificateText: 1000,
  skills: 40, skillName: 60, languages: 15, tags: 15, tagLabel: 40, references: 5, referenceNote: 300,
  entryField: 150, countries: 20,
} as const;

export interface Experience {
  job_title?: string | null; company?: string | null; city?: string | null; country_code?: string | null;
  start_month?: number | null; start_year?: number | null; end_month?: number | null; end_year?: number | null;
  is_current?: boolean; description?: string | null; achievements?: string | null;
}
export interface Education {
  qualification?: string | null; field_of_study?: string | null; institution?: string | null; city?: string | null; country_code?: string | null;
  start_month?: number | null; start_year?: number | null; end_month?: number | null; end_year?: number | null;
  is_current?: boolean; description?: string | null;
}
export interface Certificate {
  name?: string | null; issuer?: string | null; issue_month?: number | null; issue_year?: number | null;
  expires_month?: number | null; expires_year?: number | null; credential_id?: string | null; credential_url?: string | null;
  description?: string | null;
}
export interface Skill { name?: string | null; level?: number | null }
export interface Language { language?: string | null; level?: LanguageLevel | null }
export interface Tag { label?: string | null }
export interface Reference { name?: string | null; position?: string | null; company?: string | null; phone?: string | null; email?: string | null; note?: string | null }

export interface TalentProfile {
  id?: string;
  status?: 'draft' | 'active' | 'hidden';
  visibility?: 'private' | 'recruiters' | 'public';
  /** Appears in HIMMIH Business Talents (verified companies). Never while private. */
  discoverable?: boolean;
  version?: number;
  updated_at?: string;
  full_name?: string | null;
  headline?: string | null;
  summary?: string | null;
  photo_source?: 'none' | 'himmih' | 'upload';
  photo_url?: string | null;
  /** Resolved photo (the uploaded one, or the HIMMIH avatar) — read-only, from the database. */
  photo?: string | null;
  phone?: string | null;
  phone_visibility?: ContactVisibility | null;
  professional_email?: string | null;
  email_visibility?: ContactVisibility | null;
  address?: string | null;
  address_visibility?: ContactVisibility | null;
  city?: string | null;
  country_code?: string | null;
  linkedin_url?: string | null;
  portfolio_url?: string | null;
  driving_license?: string | null;
  target_country_codes?: string[];
  open_to_relocation?: boolean | null;
  remote_availability?: typeof REMOTE_OPTIONS[number] | null;
  needs_visa_sponsorship?: boolean | null;
  work_authorization_country_codes?: string[];
  availability_date?: string | null;
  references_on_request?: boolean;
  references_visibility?: 'hidden' | 'recruiters' | null;
  template_id?: TemplateId;
  accent?: Accent;
  photo_shape?: PhotoShape;
  hidden_sections?: SectionKey[];
  experiences?: Experience[];
  education?: Education[];
  certificates?: Certificate[];
  skills?: Skill[];
  languages?: Language[];
  characteristics?: Tag[];
  interests?: Tag[];
  references?: Reference[];
}

/** The list sections, each saved as a whole when it changes. */
export const LIST_SECTIONS = ['experiences', 'education', 'certificates', 'skills', 'languages', 'characteristics', 'interests', 'references'] as const;
export type ListSection = typeof LIST_SECTIONS[number];

export function emptyProfile(): TalentProfile {
  return {
    status: 'active', visibility: 'recruiters', discoverable: true, photo_source: 'none',
    phone_visibility: 'hidden', email_visibility: 'hidden', address_visibility: 'hidden', references_visibility: 'hidden',
    target_country_codes: [], work_authorization_country_codes: [], references_on_request: false,
    template_id: 'classic_sidebar', accent: 'blue', photo_shape: 'circle', hidden_sections: ['interests'],
    experiences: [], education: [], certificates: [], skills: [], languages: [], characteristics: [], interests: [], references: [],
  };
}

export const has = (value: unknown): boolean => {
  if (value == null) return false;
  if (typeof value === 'string') return value.trim() !== '';
  if (Array.isArray(value)) return value.length > 0;
  return true;
};

/** An entry is shown only if it carries something worth reading. */
export const meaningful = {
  experience: (e: Experience) => has(e.job_title) || has(e.company),
  education: (e: Education) => has(e.qualification) || has(e.institution),
  certificate: (c: Certificate) => has(c.name),
  skill: (s: Skill) => has(s.name),
  language: (l: Language) => has(l.language),
  tag: (t: Tag) => has(t.label),
  reference: (r: Reference) => has(r.name),
};

/** The visible content of a profile: entries that mean something, minus sections the member hid. */
export function visibleContent(profile: TalentProfile) {
  const hidden = new Set(profile.hidden_sections ?? []);
  const show = (key: SectionKey) => !hidden.has(key);
  const experiences = show('experience') ? (profile.experiences ?? []).filter(meaningful.experience) : [];
  const education = show('education') ? (profile.education ?? []).filter(meaningful.education) : [];
  const certificates = show('certificates') ? (profile.certificates ?? []).filter(meaningful.certificate) : [];
  const skills = show('skills') ? (profile.skills ?? []).filter(meaningful.skill) : [];
  const languages = show('languages') ? (profile.languages ?? []).filter(meaningful.language) : [];
  const characteristics = show('characteristics') ? (profile.characteristics ?? []).filter(meaningful.tag) : [];
  const interests = show('interests') ? (profile.interests ?? []).filter(meaningful.tag) : [];
  const references = show('references') ? (profile.references ?? []).filter(meaningful.reference) : [];
  const referencesOnRequest = show('references') && !references.length && Boolean(profile.references_on_request);
  const summary = show('summary') && has(profile.summary) ? profile.summary!.trim() : '';
  const mobility = show('mobility') && (has(profile.target_country_codes) || profile.open_to_relocation != null
    || has(profile.remote_availability) || profile.needs_visa_sponsorship != null || has(profile.work_authorization_country_codes));
  const additional = show('additional') && (has(profile.availability_date) || has(profile.driving_license));
  return { summary, experiences, education, certificates, skills, languages, characteristics, interests, references, referencesOnRequest, mobility, additional };
}

/**
 * "Profile strength": only the parts that help a recruiter, never a nag for optional details.
 * Weights sum to 100.
 */
export const STRENGTH_PARTS = [
  { key: 'headline', weight: 15, done: (p: TalentProfile) => has(p.headline) },
  { key: 'summary', weight: 15, done: (p: TalentProfile) => has(p.summary) },
  { key: 'experience', weight: 20, done: (p: TalentProfile) => (p.experiences ?? []).some(meaningful.experience) },
  { key: 'education', weight: 15, done: (p: TalentProfile) => (p.education ?? []).some(meaningful.education) },
  { key: 'skills', weight: 10, done: (p: TalentProfile) => (p.skills ?? []).some(meaningful.skill) },
  { key: 'languages', weight: 10, done: (p: TalentProfile) => (p.languages ?? []).some(meaningful.language) },
  { key: 'mobility', weight: 10, done: (p: TalentProfile) => has(p.target_country_codes) || p.open_to_relocation != null || has(p.remote_availability) },
  { key: 'photo', weight: 5, done: (p: TalentProfile) => p.photo_source === 'himmih' || (p.photo_source === 'upload' && has(p.photo_url)) },
] as const;

export function profileStrength(profile: TalentProfile): number {
  return STRENGTH_PARTS.reduce((sum, part) => sum + (part.done(profile) ? part.weight : 0), 0);
}

/** Only https URLs, and /media paths HIMMIH itself serves, are ever used as an image source. */
export function safeImageSrc(value: string | null | undefined): string | undefined {
  if (!value || /[\s"'<>\\]/.test(value)) return undefined;
  if (value.startsWith('/media/') && !value.includes('..')) return value;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * What another audience sees of the member's own profile — the same rule talent_profile_json
 * applies in the database, used only to PREVIEW it (e.g. before applying). The database remains
 * the one place that filters what a recruiter or member actually receives.
 */
export function audienceView(profile: TalentProfile, audience: 'recruiter' | 'member'): TalentProfile {
  const visible = (visibility: ContactVisibility | null | undefined) =>
    visibility === 'public' || (audience === 'recruiter' && visibility === 'recruiters');
  return {
    ...profile,
    phone: visible(profile.phone_visibility) ? profile.phone : null,
    professional_email: visible(profile.email_visibility) ? profile.professional_email : null,
    address: visible(profile.address_visibility) ? profile.address : null,
    references: audience === 'recruiter' && profile.references_visibility === 'recruiters' ? profile.references ?? [] : [],
  };
}
