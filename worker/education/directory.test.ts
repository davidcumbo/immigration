import { describe, expect, it } from 'vitest';
import type { EducationEntry } from '../../src/lib/educationDirectory';
import { indexInstitutions, loadEducationIndex, rankInstitutions } from './directory';

const entry = (over: Partial<EducationEntry> & { id: string; name: string; country: string; city: string; category: string }): EducationEntry => ({
  description: '', priceLevel: '€€', costTier: 2, link: null, email: null, phone: null, amenities: [], requirements: [], applicationDates: '', founded: null, ranking: null, curriculum: null, languages: [],
  ...over,
});

const COIMBRA = entry({ id: '1', name: 'Universidade de Coimbra', country: 'Portugal', city: 'Coimbra', category: 'superior', ranking: 'Top 500 Global', languages: ['Português', 'Inglês'] });
const LISBOA_LINGUAS = entry({ id: '2', name: 'Escola de Línguas de Lisboa', country: 'Portugal', city: 'Lisboa', category: 'linguas', priceLevel: 'Grátis', costTier: 0, description: 'Cursos de português para estrangeiros.' });
const LUANDA = entry({ id: '3', name: 'Universidade Agostinho Neto', country: 'Angola', city: 'Luanda', category: 'superior' });
const TORONTO = entry({ id: '4', name: 'University of Toronto', country: 'Canadá', city: 'Toronto', category: 'superior', ranking: 'Top 20 Global' });
const INDEX = indexInstitutions([TORONTO, LUANDA, LISBOA_LINGUAS, COIMBRA]);
const NOTHING = { destinationCode: null, cityWords: [], queryWords: [], category: null };

describe('rankInstitutions — the destination\'s schools, by category and words', () => {
  it('resolves each institution\'s country to a code and folds its words once', () => {
    expect(INDEX.map((item) => item.countryCode)).toEqual(['CA', 'AO', 'PT', 'PT']);
    expect(INDEX[3].words).toEqual(expect.arrayContaining(['universidade', 'coimbra', 'portugal', 'superior', 'portugues', 'ingles']));
  });

  it('a destination alone lists its institutions, universities with a ranking first among equals, free ones ahead', () => {
    const ranked = rankInstitutions(INDEX, { ...NOTHING, destinationCode: 'PT' });
    expect(ranked.map((m) => m.institution.name)).toEqual(['Escola de Línguas de Lisboa', 'Universidade de Coimbra']);
    expect(ranked[0].reasons).toEqual(['in_destination', 'free']);
    expect(ranked[1].reasons).toEqual(['in_destination']);
  });

  it('a category narrows; words find by name or description; a school elsewhere appears only when named', () => {
    expect(rankInstitutions(INDEX, { ...NOTHING, destinationCode: 'PT', category: 'superior' }).map((m) => m.institution.name)).toEqual(['Universidade de Coimbra']);
    expect(rankInstitutions(INDEX, { ...NOTHING, destinationCode: 'PT', queryWords: ['portugues', 'estrangeiros'] }).map((m) => m.institution.name)).toEqual(['Escola de Línguas de Lisboa']);
    const named = rankInstitutions(INDEX, { ...NOTHING, destinationCode: 'PT', queryWords: ['toronto'] });
    expect(named.map((m) => m.institution.name)).toEqual(['University of Toronto']);
    expect(named[0].reasons).toEqual(['name_match']);
    expect(rankInstitutions(INDEX, { ...NOTHING, cityWords: ['luanda'] }).map((m) => m.institution.name)).toEqual(['Universidade Agostinho Neto']);
  });

  it('with nothing asked and no destination there is nothing to rank; the limit holds', () => {
    expect(rankInstitutions(INDEX, NOTHING)).toEqual([]);
    expect(rankInstitutions(INDEX, { ...NOTHING, category: 'superior' }, 2)).toHaveLength(2);
  });
});

describe('the shipped directory', () => {
  it('loads once, indexed, and finds the University of Coimbra for a member going to Portugal', async () => {
    const index = await loadEducationIndex();
    expect(index.length).toBeGreaterThan(500);
    expect(await loadEducationIndex()).toBe(index);
    const ranked = rankInstitutions(index, { ...NOTHING, destinationCode: 'PT', category: 'superior', queryWords: ['coimbra'] }, 5);
    expect(ranked[0]?.institution.name).toBe('Universidade de Coimbra');
    expect(ranked[0]?.institution.link?.host).toBe('uc.pt');
  });
});
