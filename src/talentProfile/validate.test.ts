import { describe, expect, it } from 'vitest';
import { audienceView, emptyProfile, type TalentProfile } from './model';
import { isUnsavedDraft, profileIssues, savableSections } from './validate';

const paths = (profile: TalentProfile) => profileIssues(profile).map((issue) => `${issue.path}:${issue.code}`);

describe('Professional Profile validation (mirrors talent_profile_save)', () => {
  it('accepts an empty profile: every field is optional', () => {
    expect(profileIssues(emptyProfile())).toEqual([]);
  });

  it('points at the contact fields the database would refuse', () => {
    expect(paths({
      ...emptyProfile(), phone: 'call me', professional_email: 'not-an-email',
      linkedin_url: 'https://evil.example/linkedin.com', portfolio_url: 'http://insecure.example.org',
    })).toEqual(['phone:phone', 'professional_email:email', 'linkedin_url:professionalProfile', 'portfolio_url:https']);
    expect(paths({
      ...emptyProfile(), phone: '+351 912 345 678', professional_email: 'ana@example.org',
      linkedin_url: 'https://www.linkedin.com/in/ana', portfolio_url: 'https://ana.example.org',
    })).toEqual([]);
  });

  it('checks entries: years, credential links, reference contacts and lengths', () => {
    const issues = paths({
      ...emptyProfile(),
      experiences: [{ job_title: 'Nurse', start_year: 1890 }],
      certificates: [{ name: 'CELTA', credential_url: 'javascript:alert(1)' }],
      references: [{ name: 'Dr. N', email: 'x', phone: 'abc' }],
      skills: [{ name: 's'.repeat(61) }],
    });
    expect(issues).toEqual(expect.arrayContaining([
      'experiences.0.start_year:year', 'certificates.0.credential_url:https', 'references.0.phone:phone',
      'references.0.email:email', 'skills.0.name:tooLong',
    ]));
    expect(issues).toHaveLength(5);
  });

  it('flags a section over its limit', () => {
    expect(paths({ ...emptyProfile(), skills: Array.from({ length: 41 }, (_, i) => ({ name: `s${i}` })) })).toEqual(['skills:tooMany']);
  });

  it('never saves an entry that does not mean anything yet, and says so', () => {
    const sections = savableSections({
      experiences: [{ description: 'only a description' }, { company: 'ACME' }],
      skills: [{ name: '  ' }, { name: 'Excel' }],
    });
    expect(sections).toEqual({ experiences: [{ company: 'ACME' }], skills: [{ name: 'Excel' }] });
    expect(isUnsavedDraft('experiences', { description: 'only a description' })).toBe(true);
    expect(isUnsavedDraft('experiences', {})).toBe(false);
    expect(isUnsavedDraft('experiences', { is_current: false })).toBe(false);
    expect(isUnsavedDraft('experiences', { company: 'ACME' })).toBe(false);
  });
});

describe('audience preview (mirrors talent_profile_json)', () => {
  const profile: TalentProfile = {
    ...emptyProfile(), phone: '+351 900 000 000', professional_email: 'a@example.org', address: 'Rua 1',
    phone_visibility: 'recruiters', email_visibility: 'public', address_visibility: 'hidden',
    references: [{ name: 'Dr. N' }], references_visibility: 'recruiters',
  };

  it('shows recruiters what the candidate allowed them', () => {
    const view = audienceView(profile, 'recruiter');
    expect(view.phone).toBe('+351 900 000 000');
    expect(view.professional_email).toBe('a@example.org');
    expect(view.address).toBeNull();
    expect(view.references).toHaveLength(1);
    expect(audienceView({ ...profile, references_visibility: 'hidden' }, 'recruiter').references).toEqual([]);
  });

  it('shows members only public details and never references', () => {
    const view = audienceView(profile, 'member');
    expect(view.phone).toBeNull();
    expect(view.professional_email).toBe('a@example.org');
    expect(view.references).toEqual([]);
  });
});
