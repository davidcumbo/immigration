import { describe, expect, it } from 'vitest';
import { buildJobPosting, serializeJsonLd } from './jobPostingSchema';

const JOB = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'Enfermeiro/a',
  description: 'Cuidados gerais num hospital de Lisboa.',
  employment_type: 'FULL_TIME',
  workplace: 'ONSITE',
  country_code: 'PT',
  city: 'Lisboa',
  salary_min: 1800,
  salary_max: 2200,
  salary_currency: 'EUR',
  salary_period: 'MONTH',
  published_at: '2026-10-20T10:00:00Z',
  closes_at: '2026-12-31T23:59:59Z',
  organization: { id: 'org', name: 'Hospital Central' },
};
const URL = 'https://immitrip.com/jobs/11111111-1111-4111-8111-111111111111';

describe('JobPosting structured data for a public job', () => {
  it('carries every property Google requires and the recommended ones the job states', () => {
    expect(buildJobPosting(JOB, URL)).toEqual({
      '@context': 'https://schema.org/',
      '@type': 'JobPosting',
      title: 'Enfermeiro/a',
      description: 'Cuidados gerais num hospital de Lisboa.',
      datePosted: '2026-10-20T10:00:00.000Z',
      hiringOrganization: { '@type': 'Organization', name: 'Hospital Central' },
      identifier: { '@type': 'PropertyValue', name: 'HIMMIH Talent', value: JOB.id },
      url: URL,
      directApply: true,
      jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', addressCountry: 'PT', addressLocality: 'Lisboa' } },
      validThrough: '2026-12-31T23:59:59.000Z',
      employmentType: 'FULL_TIME',
      baseSalary: { '@type': 'MonetaryAmount', currency: 'EUR', value: { '@type': 'QuantitativeValue', unitText: 'MONTH', minValue: 1800, maxValue: 2200 } },
    });
  });

  it('describes a remote job as telecommute with the country it hires from', () => {
    const posting = buildJobPosting({ ...JOB, workplace: 'REMOTE', city: null }, URL)!;
    expect(posting.jobLocationType).toBe('TELECOMMUTE');
    expect(posting.applicantLocationRequirements).toEqual({ '@type': 'Country', name: 'Portugal' });
    expect(posting.jobLocation).toBeUndefined();
  });

  it('leaves out what the job does not state, and yields nothing when a required property is missing', () => {
    const bare = buildJobPosting({ ...JOB, salary_min: null, salary_max: null, salary_currency: null, salary_period: null, closes_at: null, employment_type: 'WEIRD' }, URL)!;
    expect(bare.baseSalary).toBeUndefined();
    expect(bare.validThrough).toBeUndefined();
    expect(bare.employmentType).toBeUndefined();
    expect(buildJobPosting({ ...JOB, description: '' }, URL)).toBeNull();
    expect(buildJobPosting({ ...JOB, published_at: null }, URL)).toBeNull();
    expect(buildJobPosting({ ...JOB, organization: null }, URL)).toBeNull();
    expect(buildJobPosting({ ...JOB, country_code: 'Portugal' }, URL)).toBeNull();
    expect(buildJobPosting(JOB, 'http://immitrip.com/jobs/x')).toBeNull();
  });

  it('serializes so that no description can close the script block', () => {
    const text = serializeJsonLd({ description: '</script><script>alert(1)</script>\u2028' });
    expect(text).not.toContain('</script>');
    expect(text).toContain('\\u003c/script>');
    expect(text).toContain('\\u2028');
    expect(JSON.parse(text)).toEqual({ description: '</script><script>alert(1)</script>\u2028' });
  });
});
