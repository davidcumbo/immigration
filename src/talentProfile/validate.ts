import { LIST_SECTIONS, meaningful, type ListSection, type TalentProfile } from './model';

/**
 * The checks talent_profile_save and the table constraints apply, mirrored so the editor can point
 * at the field before a save is refused. The database stays the authority: this only decides when
 * the editor tries to save and what it highlights.
 *
 * Entries the member has started but that do not mean anything yet (an experience with neither a
 * title nor a company) are not errors: they are simply not saved until they do (savePayload).
 */

export type IssueCode = 'phone' | 'email' | 'professionalProfile' | 'https' | 'year' | 'tooLong' | 'tooMany';

export interface Issue {
  /** `phone`, `linkedin_url`, `experiences.2.start_year`, … */
  path: string;
  code: IssueCode;
}

const PHONE = /^\+?[0-9 ()./-]{5,30}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PROFESSIONAL_PROFILE_URL = /^https:\/\/([a-z]{2,3}\.)?linkedin\.com\/[^\s@]*$/i;
const HTTPS = /^https:\/\/[^/?#@\s]+\.[^/?#@\s]+/;

const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');

/** Section → [entry limit, { field: max length }] — the database's limits. */
const ENTRY_LIMITS: Record<ListSection, [number, Record<string, number>]> = {
  experiences: [30, { job_title: 120, company: 120, city: 120, description: 2000, achievements: 2000 }],
  education: [20, { qualification: 150, field_of_study: 150, institution: 150, city: 120, description: 1500 }],
  certificates: [30, { name: 150, issuer: 150, credential_id: 100, credential_url: 500, description: 1000 }],
  skills: [40, { name: 60 }],
  languages: [15, { language: 60 }],
  characteristics: [15, { label: 40 }],
  interests: [15, { label: 40 }],
  references: [5, { name: 120, position: 120, company: 120, phone: 30, email: 254, note: 300 }],
};

const HEADER_LIMITS: Record<string, number> = {
  full_name: 120, headline: 100, summary: 2000, phone: 30, professional_email: 254, address: 200, city: 120,
  linkedin_url: 300, portfolio_url: 300, driving_license: 40,
};

const KEEP: Record<ListSection, (entry: never) => boolean> = {
  experiences: meaningful.experience,
  education: meaningful.education,
  certificates: meaningful.certificate,
  skills: meaningful.skill,
  languages: meaningful.language,
  characteristics: meaningful.tag,
  interests: meaningful.tag,
  references: meaningful.reference,
};

export function profileIssues(profile: TalentProfile): Issue[] {
  const issues: Issue[] = [];
  for (const [field, max] of Object.entries(HEADER_LIMITS)) {
    if (text((profile as Record<string, unknown>)[field]).length > max) issues.push({ path: field, code: 'tooLong' });
  }
  const phone = text(profile.phone);
  if (phone && !PHONE.test(phone)) issues.push({ path: 'phone', code: 'phone' });
  const email = text(profile.professional_email);
  if (email && !EMAIL.test(email)) issues.push({ path: 'professional_email', code: 'email' });
  const professionalProfile = text(profile.linkedin_url);
  if (professionalProfile && !PROFESSIONAL_PROFILE_URL.test(professionalProfile)) issues.push({ path: 'linkedin_url', code: 'professionalProfile' });
  const portfolio = text(profile.portfolio_url);
  if (portfolio && !HTTPS.test(portfolio)) issues.push({ path: 'portfolio_url', code: 'https' });

  for (const section of LIST_SECTIONS) {
    const [max, fields] = ENTRY_LIMITS[section];
    const entries = (profile[section] ?? []) as Array<Record<string, unknown>>;
    if (entries.filter((entry) => KEEP[section](entry as never)).length > max) issues.push({ path: section, code: 'tooMany' });
    entries.forEach((entry, index) => {
      const at = (field: string) => `${section}.${index}.${field}`;
      for (const [field, limit] of Object.entries(fields)) {
        if (text(entry[field]).length > limit) issues.push({ path: at(field), code: 'tooLong' });
      }
      for (const field of ['start_year', 'end_year', 'issue_year', 'expires_year']) {
        const year = entry[field];
        if (year != null && (!Number.isInteger(year) || (year as number) < 1950 || (year as number) > 2100)) {
          issues.push({ path: at(field), code: 'year' });
        }
      }
      if (section === 'certificates') {
        const url = text(entry.credential_url);
        if (url && !HTTPS.test(url)) issues.push({ path: at('credential_url'), code: 'https' });
      }
      if (section === 'references') {
        const refPhone = text(entry.phone);
        if (refPhone && !PHONE.test(refPhone)) issues.push({ path: at('phone'), code: 'phone' });
        const refEmail = text(entry.email);
        if (refEmail && !EMAIL.test(refEmail)) issues.push({ path: at('email'), code: 'email' });
      }
    });
  }
  return issues;
}

/** Lists without the entries that do not mean anything yet — what the database would refuse. */
export function savableSections(sections: Partial<Record<ListSection, unknown[]>>): Partial<Record<ListSection, unknown[]>> {
  const out: Partial<Record<ListSection, unknown[]>> = {};
  for (const [key, entries] of Object.entries(sections) as Array<[ListSection, unknown[]]>) {
    out[key] = (entries ?? []).filter((entry) => KEEP[key](entry as never));
  }
  return out;
}

/** An entry with some content but not yet the field that makes it count (title/company, name, …). */
export function isUnsavedDraft(section: ListSection, entry: Record<string, unknown>): boolean {
  if (KEEP[section](entry as never)) return false;
  return Object.entries(entry).some(([key, value]) => key !== 'is_current' && key !== 'id' && key !== 'sort_order' && value != null && value !== '' && value !== false);
}
