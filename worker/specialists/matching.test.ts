import { describe, expect, it } from 'vitest';
import { foldWords } from '../jobs/matching';
import { KIND_CATEGORIES, addressCountry, kindsAsked, rankSpecialists, specialistKinds, toMatchableSpecialist, toSpecialistService, type MatchableSpecialist, type SpecialistService } from './matching';

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;

const ANA: MatchableSpecialist = { id: id(1), name: 'Ana Advogada', categories: ['lawyer', 'visaSpecialist'], address: 'Lisboa, Portugal', verified: true };
const RITA: MatchableSpecialist = { id: id(2), name: 'Rita Traduções', categories: ['translation'], address: 'Porto, Portugal', verified: false };
const KIALA: MatchableSpecialist = { id: id(3), name: 'Consultoria Kiala', categories: ['consultant'], address: 'Luanda, Angola', verified: true };
const SILVA: MatchableSpecialist = { id: id(4), name: 'Silva & Associados', categories: ['legalAdvisory'], address: 'Faro, Portugal', verified: false };
const ALL = [RITA, KIALA, SILVA, ANA];
const SERVICES: SpecialistService[] = [
  { id: id(11), business_id: ANA.id, title: 'Visto de trabalho D1' },
  { id: id(12), business_id: ANA.id, title: 'Autorização de residência' },
  { id: id(13), business_id: KIALA.id, title: 'Consultoria de imigração para o Canadá' },
];

describe('what a member asks for', () => {
  it('reads the kinds of help from the words, in the four languages', () => {
    expect(kindsAsked(foldWords('Advogado da Emigração'))).toEqual(['lawyer', 'visa']);
    expect(kindsAsked(foldWords('tradutora juramentada'))).toEqual(['translator']);
    expect(kindsAsked(foldWords('immigration lawyer'))).toEqual(['lawyer', 'visa']);
    expect(kindsAsked(foldWords('um especialista'))).toEqual([]);
  });

  it('reads the country an address names', () => {
    expect(addressCountry('Lisboa, Portugal')).toBe('PT');
    expect(addressCountry('Luanda - Angola')).toBe('AO');
    expect(addressCountry('Rua Augusta 10')).toBeNull();
    expect(addressCountry(null)).toBeNull();
  });

  it('reads a specialist\'s kinds from their categories, name and services', () => {
    expect(specialistKinds(ANA, [])).toEqual(['lawyer', 'visa']);
    expect(specialistKinds(SILVA, [])).toEqual(['lawyer']);
    // The service titles say "imigração": the consultant also offers visa help.
    expect(specialistKinds(KIALA, SERVICES.filter((s) => s.business_id === KIALA.id))).toEqual(['consultant', 'visa']);
  });

  it('counts a citizenship or golden-visa page as visa help, and a compliance page as a consultant', () => {
    expect(KIND_CATEGORIES.visa).toContain('citizenship');
    expect(KIND_CATEGORIES.visa).toContain('goldenVisa');
    expect(KIND_CATEGORIES.consultant).toContain('compliance');
    const nationality: MatchableSpecialist = { id: id(5), name: 'Nacionalidade & Co', categories: ['citizenship'], address: null, verified: false };
    const golden: MatchableSpecialist = { id: id(6), name: 'Invest Portugal', categories: ['goldenVisa'], address: null, verified: false };
    const compliance: MatchableSpecialist = { id: id(7), name: 'Regras Lda', categories: ['compliance'], address: null, verified: false };
    expect(specialistKinds(nationality, [])).toEqual(['visa']);
    expect(specialistKinds(golden, [])).toEqual(['visa']);
    expect(specialistKinds(compliance, [])).toEqual(['consultant']);
  });
});

describe('rankSpecialists — the exact specialist first', () => {
  it('"advogado de emigração" finds the lawyer listed for visas first, the other lawyer as "of the right area", nobody else', () => {
    const ranked = rankSpecialists(ALL, SERVICES, { destinationCode: 'PT', cityWords: [], kinds: ['lawyer', 'visa'] });
    // The exact one; then the lawyer in the destination before the consultant abroad who also does visas.
    expect(ranked.map((m) => m.specialist.name)).toEqual(['Ana Advogada', 'Silva & Associados', 'Consultoria Kiala']);
    expect(ranked[0]).toMatchObject({ exact: true, country: 'PT', reasons: ['exact_match', 'in_destination', 'verified'], services: ['Visto de trabalho D1', 'Autorização de residência'] });
    expect(ranked[1]).toMatchObject({ exact: false, reasons: ['kind_match', 'in_destination'] });
    expect(ranked[2]).toMatchObject({ exact: false, reasons: ['kind_match', 'verified'] });
  });

  it('a translator is asked for: only translators answer', () => {
    const ranked = rankSpecialists(ALL, SERVICES, { destinationCode: 'PT', cityWords: [], kinds: ['translator'] });
    expect(ranked.map((m) => m.specialist.name)).toEqual(['Rita Traduções']);
  });

  it('nothing asked: everyone, the destination\'s verified ones first, the city when given', () => {
    const ranked = rankSpecialists(ALL, SERVICES, { destinationCode: 'PT', cityWords: ['porto'], kinds: [] });
    expect(ranked.map((m) => m.specialist.name)).toEqual(['Rita Traduções', 'Ana Advogada', 'Silva & Associados', 'Consultoria Kiala']);
    expect(ranked[0].reasons).toEqual(['in_destination', 'in_city']);
    expect(ranked[3].reasons).toEqual(['verified']);
    expect(rankSpecialists(ALL, SERVICES, { destinationCode: null, cityWords: [], kinds: [] }, 2)).toHaveLength(2);
  });
});

describe('the cached rows → matchable specialists and services', () => {
  it('reads the categories (listed and legacy), the address and the verification', () => {
    expect(toMatchableSpecialist({ id: id(1), business_name: ' Ana Advogada ', categories: ['lawyer', 7], category: 'visaSpecialist', address: 'Lisboa, Portugal', is_verified: true }))
      .toEqual({ id: id(1), name: 'Ana Advogada', categories: ['lawyer', 'visaSpecialist'], address: 'Lisboa, Portugal', verified: true });
    expect(toMatchableSpecialist({ id: id(2), business_name: 'Rita', categories: null, category: null, address: null, is_verified: null }))
      .toEqual({ id: id(2), name: 'Rita', categories: [], address: null, verified: false });
    expect(toMatchableSpecialist({ id: 'nope', business_name: 'x' })).toBeNull();
    expect(toMatchableSpecialist({ id: id(3), business_name: '' })).toBeNull();
  });

  it('reads a service by its title, else its name', () => {
    expect(toSpecialistService({ id: id(11), business_id: id(1), title: 'Visto D1', name: null })).toEqual({ id: id(11), business_id: id(1), title: 'Visto D1' });
    expect(toSpecialistService({ id: id(12), business_id: id(1), title: null, name: 'Apostila' })).toMatchObject({ title: 'Apostila' });
    // A long title is cut between words: half an address at the cut never reads as one.
    expect(toSpecialistService({ id: id(13), business_id: id(1), title: `${'Visto '.repeat(19)}geral@vistos.pt` })?.title).toBe('Visto '.repeat(19).trim());
    expect(toSpecialistService({ id: id(13), business_id: id(1) })).toBeNull();
  });
});
