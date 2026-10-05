import { describe, expect, it } from 'vitest';
import { headerOf } from '../../talentProfile/autosave';
import { profileIssues, savableSections } from '../../talentProfile/validate';
import { LIST_SECTIONS } from '../../talentProfile/model';
import { prefilledParts, prefillFromSocial } from './prefill';

const interestLabel = (key: string) => ({ interestEmployment: 'Emprego', interestStudy: 'Estudo', interestOther: 'Outro' } as Record<string, string>)[key] ?? '';

describe('Professional Profile prefill from the social profile', () => {
  const social = {
    full_name: '  Fatima Diallo ', avatar_url: '/media/avatars/u/a.jpg', profession: 'Enfermeira', bio: 'Cinco anos em cuidados intensivos.',
    current_city: 'Lisboa', country: 'Moçambique', spoken_languages: ['Português', 'Inglês', 'Mandarim', 'Português'],
    interests: ['interestEmployment', 'interestStudy', 'interestOther'],
  };
  const journey = {
    current_job_title: 'Enfermeira de UCI', destination_country: 'Canadá', education_level: 'Bacharelado',
    field_of_study: 'Enfermagem', institution_name: 'Universidade Eduardo Mondlane', graduation_year: '2018',
  };

  it('fills the form with the fields the member already has', () => {
    const profile = prefillFromSocial({ social, journey, uiLanguage: 'pt', interestLabel });
    expect(profile.full_name).toBe('Fatima Diallo');
    expect(profile.photo_source).toBe('himmih');
    expect(profile.headline).toBe('Enfermeira');
    expect(profile.summary).toBe('Cinco anos em cuidados intensivos.');
    expect(profile.city).toBe('Lisboa');
    expect(profile.country_code).toBe('MZ');
    expect(profile.target_country_codes).toEqual(['CA']);
    expect(profile.languages?.map((l) => l.language)).toEqual(['Português', 'Inglês', 'Chinês']);
    expect(profile.languages?.every((l) => l.level === null)).toBe(true);
    expect(profile.interests).toEqual([{ label: 'Emprego' }, { label: 'Estudo' }]);
    expect(profile.experiences).toEqual([{ job_title: 'Enfermeira de UCI', is_current: true }]);
    expect(profile.education).toEqual([{ qualification: 'Bacharelado', field_of_study: 'Enfermagem', institution: 'Universidade Eduardo Mondlane', end_year: 2018 }]);
  });

  it('shows languages in the reader\'s language', () => {
    const profile = prefillFromSocial({ social, uiLanguage: 'en', interestLabel });
    expect(profile.languages?.map((l) => l.language)).toEqual(['Portuguese', 'English', 'Chinese']);
  });

  it('never copies contact details, and keeps them hidden', () => {
    const profile = prefillFromSocial({ social: { ...social, email: 'a@b.co', phone: '+351 900' } as never, uiLanguage: 'pt', interestLabel });
    expect(profile.phone ?? null).toBeNull();
    expect(profile.professional_email ?? null).toBeNull();
    expect(profile.phone_visibility).toBe('hidden');
    expect(profile.email_visibility).toBe('hidden');
    expect(profile.visibility).toBe('recruiters');
  });

  it('drops countries it cannot identify instead of guessing', () => {
    const profile = prefillFromSocial({ social: { country: 'Cabinda' }, journey: { destination_country: 'Atlântida' }, uiLanguage: 'pt', interestLabel });
    expect(profile.country_code ?? null).toBeNull();
    expect(profile.target_country_codes).toEqual([]);
  });

  it('falls back to the journey profile and clips to the database limits', () => {
    const profile = prefillFromSocial({
      social: { full_name: 'x'.repeat(300), bio: 'y'.repeat(5000) }, journey: { current_job_title: 'Chef', current_city: 'Porto', current_country: 'Portugal' },
      uiLanguage: 'pt', interestLabel,
    });
    expect(profile.full_name).toHaveLength(120);
    expect(profile.summary).toHaveLength(2000);
    expect(profile.headline).toBe('Chef');
    expect(profile.city).toBe('Porto');
    expect(profile.country_code).toBe('PT');
    expect(profileIssues(profile)).toEqual([]);
  });

  it('produces a payload the database accepts, and an empty start without a social profile', () => {
    const profile = prefillFromSocial({ social, journey, uiLanguage: 'pt', interestLabel });
    const sections = savableSections(Object.fromEntries(LIST_SECTIONS.map((key) => [key, profile[key] ?? []])));
    expect(sections.experiences).toHaveLength(1);
    expect(headerOf(profile)).not.toHaveProperty('experiences');
    expect(prefilledParts(profile)).toEqual(expect.arrayContaining(['name', 'photo', 'headline', 'summary', 'location', 'languages', 'experience', 'education', 'mobility']));
    expect(prefilledParts(prefillFromSocial({ social: null, uiLanguage: 'pt', interestLabel }))).toEqual([]);
  });
});
