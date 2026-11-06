import { describe, expect, it } from 'vitest';
import { foldWords, languageKey, rankJobs, scoreJob, type MatchProfile, type MatchableJob } from './matching';

const ana: MatchProfile = {
  destinationCode: 'PT',
  originCode: 'AO',
  yearsOfExperience: 4,
  professionWords: foldWords('Engenheira civil'),
  spokenLanguages: ['Português', 'Inglês'],
};

const job = (overrides: Partial<MatchableJob> = {}): MatchableJob => ({
  id: '5e4f6a7b-8c9d-4e0f-1a2b-3c4d5e6f7a8b',
  title: 'Engenheiro Civil (M/F)',
  country_code: 'PT',
  city: 'Lisboa',
  workplace: 'ONSITE',
  visa_sponsorship: true,
  relocation_support: false,
  accepts_foreign_candidates: true,
  origin_country_codes: [],
  min_experience_years: 3,
  required_languages: [{ language: 'Português', level: 'B2' }],
  skills: ['AutoCAD'],
  published_at: '2026-10-01T00:00:00Z',
  organization: { name: 'Obras Lda', verified: true },
  ...overrides,
});

describe('scoreJob — immigration-aware reasons and blockers, as codes', () => {
  it('rewards the destination, sponsorship, openness, field, experience and languages', () => {
    const match = scoreJob(job(), ana);
    expect(match.reasons).toEqual(['destination_match', 'visa_sponsorship', 'accepts_foreign_candidates', 'experience_ok', 'field_match', 'language_match', 'verified_organization']);
    expect(match.blockers).toEqual([]);
    expect(match.score).toBe(3 + 2 + 2 + 1 + 2 + 1 + 1);
  });

  it('names what the job states and the member does not meet, without hiding the job', () => {
    const match = scoreJob(job({ accepts_foreign_candidates: false, origin_country_codes: ['BR'], min_experience_years: 8, required_languages: [{ language: 'Alemão', level: 'C1' }] }), ana);
    expect(match.blockers).toEqual(['foreign_candidates_not_accepted', 'nationality_not_listed', 'experience_below_minimum', 'language_missing']);
    expect(match.score).toBeLessThanOrEqual(0);
    expect(match.score).toBeLessThan(scoreJob(job(), ana).score);
  });

  it('never calls a job closed to foreigners a blocker for someone already from that country', () => {
    const local: MatchProfile = { ...ana, originCode: 'PT' };
    expect(scoreJob(job({ accepts_foreign_candidates: false }), local).blockers).toEqual([]);
  });

  it('says nothing it cannot know: missing fields are neither reasons nor blockers', () => {
    const match = scoreJob({ id: 'x', title: 'Cozinheiro' }, { destinationCode: null, originCode: null, yearsOfExperience: null, professionWords: [], spokenLanguages: [] });
    expect(match.reasons).toEqual([]);
    expect(match.blockers).toEqual([]);
    expect(match.score).toBe(0);
  });

  it('matches the field by stems and the search words, and counts remote work', () => {
    expect(scoreJob(job({ title: 'Engineer', skills: ['engenharia estrutural'] }), ana).reasons).toContain('field_match');
    expect(scoreJob(job({ title: 'Pedreiro', skills: [] }), { ...ana, professionWords: [], queryWords: foldWords('pedreiros') }).reasons).toContain('field_match');
    expect(scoreJob(job({ workplace: 'REMOTE' }), ana).reasons).toContain('remote_work');
  });
});

describe('rankJobs', () => {
  it('puts the best match first and keeps the newest among equals', () => {
    const ranked = rankJobs([
      job({ id: 'a', visa_sponsorship: false, published_at: '2026-09-01T00:00:00Z' }),
      job({ id: 'b', published_at: '2026-10-05T00:00:00Z' }),
      job({ id: 'c', published_at: '2026-10-06T00:00:00Z' }),
    ], ana);
    expect(ranked.map((match) => match.job.id)).toEqual(['c', 'b', 'a']);
    expect(rankJobs([job(), job({ id: 'd' })], ana, 1)).toHaveLength(1);
  });
});

describe('languageKey', () => {
  it('reads the app languages and ISO codes as one key', () => {
    expect(languageKey('Português')).toBe('pt');
    expect(languageKey('english')).toBe('en');
    expect(languageKey('FR')).toBe('fr');
    expect(languageKey('Swahili')).toBe('sw');
    expect(languageKey('Kiswahili')).toBe('sw');
    expect(languageKey('Lingala')).toBe('lingala');
    expect(languageKey('')).toBeNull();
  });
});
