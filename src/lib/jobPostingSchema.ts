/**
 * schema.org/JobPosting for one open HIMMIH Talent job — what Google for Jobs reads from the
 * public page (/jobs/:id). This is the authorized way for the platform's jobs to appear on
 * Google: Google indexes the structured data of the page itself; nothing is pushed anywhere and
 * nothing of Google's is read.
 *
 * Google's required properties: title, description, datePosted, hiringOrganization, and either
 * jobLocation (on-site/hybrid) or jobLocationType TELECOMMUTE with applicantLocationRequirements
 * (remote). validThrough, employmentType, baseSalary and identifier are recommended and added
 * when the job states them. A job that lacks a required property yields null: a half posting is
 * worse than none, so the page then carries no JobPosting block.
 */

export interface JobPostingSource {
  id: string;
  title: string;
  description?: string | null;
  employment_type?: string | null;
  workplace?: string | null;
  country_code?: string | null;
  city?: string | null;
  salary_min?: number | null;
  salary_max?: number | null;
  salary_currency?: string | null;
  salary_period?: string | null;
  published_at?: string | null;
  closes_at?: string | null;
  organization?: { id?: string; name?: string | null } | null;
}

const EMPLOYMENT_TYPES: Record<string, string> = {
  FULL_TIME: 'FULL_TIME', PART_TIME: 'PART_TIME', CONTRACT: 'CONTRACTOR', TEMPORARY: 'TEMPORARY', INTERNSHIP: 'INTERN', VOLUNTEER: 'VOLUNTEER',
};
const SALARY_UNITS: Record<string, string> = { HOUR: 'HOUR', MONTH: 'MONTH', YEAR: 'YEAR' };
const COUNTRY = /^[A-Z]{2}$/;

function isoDate(value: string | null | undefined): string | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? new Date(time).toISOString() : null;
}

function regionName(code: string): string {
  try {
    return new Intl.DisplayNames(['en'], { type: 'region' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** The JobPosting for the page at `pageUrl`, or null when a required property is missing. */
export function buildJobPosting(job: JobPostingSource, pageUrl: string): Record<string, unknown> | null {
  const title = job.title?.trim();
  const description = job.description?.trim();
  const datePosted = isoDate(job.published_at);
  const organizationName = job.organization?.name?.trim();
  const country = job.country_code && COUNTRY.test(job.country_code) ? job.country_code : null;
  if (!title || !description || !datePosted || !organizationName || !country || !/^https:\/\//.test(pageUrl)) return null;

  const remote = job.workplace === 'REMOTE';
  const posting: Record<string, unknown> = {
    '@context': 'https://schema.org/',
    '@type': 'JobPosting',
    title,
    description,
    datePosted,
    hiringOrganization: { '@type': 'Organization', name: organizationName },
    identifier: { '@type': 'PropertyValue', name: 'HIMMIH Talent', value: job.id },
    url: pageUrl,
    directApply: true,
  };
  if (remote) {
    posting.jobLocationType = 'TELECOMMUTE';
    posting.applicantLocationRequirements = { '@type': 'Country', name: regionName(country) };
  } else {
    const address: Record<string, string> = { '@type': 'PostalAddress', addressCountry: country };
    if (job.city?.trim()) address.addressLocality = job.city.trim();
    posting.jobLocation = { '@type': 'Place', address };
  }
  const validThrough = isoDate(job.closes_at);
  if (validThrough) posting.validThrough = validThrough;
  const employmentType = job.employment_type ? EMPLOYMENT_TYPES[job.employment_type] : undefined;
  if (employmentType) posting.employmentType = employmentType;
  const unit = job.salary_period ? SALARY_UNITS[job.salary_period] : undefined;
  const hasSalary = (typeof job.salary_min === 'number' || typeof job.salary_max === 'number') && job.salary_currency && unit;
  if (hasSalary) {
    const value: Record<string, unknown> = { '@type': 'QuantitativeValue', unitText: unit };
    if (typeof job.salary_min === 'number') value.minValue = job.salary_min;
    if (typeof job.salary_max === 'number') value.maxValue = job.salary_max;
    if (typeof job.salary_min === 'number' && typeof job.salary_max !== 'number') value.value = job.salary_min;
    posting.baseSalary = { '@type': 'MonetaryAmount', currency: job.salary_currency, value };
  }
  return posting;
}

/**
 * The block's text. `<` is escaped so a description can never close the script element, and
 * U+2028/2029 so the text stays one JSON literal in every parser.
 */
// U+2028 and U+2029, built from their code points so the source itself never carries them.
const LINE_SEPARATORS = new RegExp(`[${String.fromCharCode(0x2028)}${String.fromCharCode(0x2029)}]`, 'g');

export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(LINE_SEPARATORS, (char) => `\\u${char.charCodeAt(0).toString(16)}`);
}
