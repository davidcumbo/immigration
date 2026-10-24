import { describe, expect, it } from 'vitest';
import type { MatchableSpecialist } from './matching';
import { rankMentors, toMentoringService, type MentoringService } from './mentoring';

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;

const ANA: MatchableSpecialist = { id: id(1), name: 'Ana Advogada', categories: ['lawyer', 'visaSpecialist'], address: 'Lisboa, Portugal', verified: true };
const JOAO: MatchableSpecialist = { id: id(2), name: 'João Mentor de Carreira', categories: ['consultant'], address: 'Porto, Portugal', verified: false };
const KIALA: MatchableSpecialist = { id: id(3), name: 'Consultoria Kiala', categories: ['mentorshipCategory'], address: 'Luanda, Angola', verified: true };
const RITA: MatchableSpecialist = { id: id(4), name: 'Rita Traduções', categories: ['translation'], address: 'Porto, Portugal', verified: false };
const service = (n: number, business: MatchableSpecialist, title: string, video_mode: MentoringService['video_mode'], description: string | null = null): MentoringService => (
  { id: id(n), business_id: business.id, title, description, video_mode, minutes: 45, price: 40, currency: 'EUR' }
);
const SERVICES: MentoringService[] = [
  { ...service(11, ANA, 'Consulta de visto por vídeo', 'only'), minutes: 45, price: 60 },
  service(12, ANA, 'Revisão de documentos', 'off'),
  { ...service(13, JOAO, 'Sessão de mentoria', 'optional'), minutes: 60, price: 25 },
  service(14, RITA, 'Tradução juramentada', 'off'),
];
const ALL = [RITA, KIALA, JOAO, ANA];

describe('rankMentors — video sessions and mentoring listed, in the destination, verified', () => {
  it('lists those with a HIMMIH video session or mentoring listed, the destination\'s verified ones first; a translator is not a mentor', () => {
    const ranked = rankMentors(ALL, SERVICES, { destinationCode: 'PT', cityWords: [], queryWords: [] });
    expect(ranked.map((m) => m.specialist.name)).toEqual(['João Mentor de Carreira', 'Ana Advogada', 'Consultoria Kiala']);
    // With no case known, a session about emigration (the visa; a consultant's mentoring) is still told apart.
    expect(ranked[0]).toMatchObject({ reasons: ['video_sessions', 'mentoring_listed', 'immigration_topic', 'in_destination'], videoServices: [expect.objectContaining({ title: 'Sessão de mentoria', minutes: 60, price: 25, fit: 'immigration' })] });
    expect(ranked[1]).toMatchObject({ reasons: ['video_sessions', 'immigration_topic', 'in_destination', 'verified'], videoServices: [expect.objectContaining({ title: 'Consulta de visto por vídeo', fit: 'immigration' })] });
    expect(ranked[2]).toMatchObject({ reasons: ['mentoring_listed', 'verified'], videoServices: [] });
  });

  it('words narrow to the mentors named so; a city too', () => {
    expect(rankMentors(ALL, SERVICES, { destinationCode: 'PT', cityWords: [], queryWords: ['carreira'] }).map((m) => m.specialist.name)).toEqual(['João Mentor de Carreira']);
    const porto = rankMentors(ALL, SERVICES, { destinationCode: 'PT', cityWords: ['porto'], queryWords: [] });
    expect(porto[0]).toMatchObject({ specialist: { name: 'João Mentor de Carreira' }, reasons: ['video_sessions', 'mentoring_listed', 'immigration_topic', 'in_destination', 'in_city'] });
    expect(rankMentors(ALL, SERVICES, { destinationCode: null, cityWords: [], queryWords: [] }, 1)).toHaveLength(1);
  });
});

describe('rankMentors — the video sessions that fit the member\'s case first', () => {
  const LUCAS: MatchableSpecialist = { id: id(5), name: 'Lucas Recrutamento', categories: ['recruitment'], address: 'Madrid, Espanha', verified: false };
  const MARTA: MatchableSpecialist = { id: id(6), name: 'Marta Estudos', categories: ['education'], address: 'Lisboa, Portugal', verified: true };
  const CASE_SERVICES: MentoringService[] = [
    ...SERVICES,
    service(21, LUCAS, 'Sessão de mentoria', 'only'),
    service(22, LUCAS, 'Preparar a entrevista de emprego', 'only', 'Simulamos a entrevista e revemos o currículo.'),
    service(23, MARTA, 'Candidatura à universidade', 'optional', 'Escolher o curso, a carta de motivação e as bolsas.'),
    service(24, MARTA, 'Visto de estudante', 'only'),
  ];
  const ALL_CASES = [...ALL, LUCAS, MARTA];

  it('a work case: the session about the job interview first — from abroad too, since a video session is held from anywhere', () => {
    const ranked = rankMentors(ALL_CASES, CASE_SERVICES, { destinationCode: 'PT', cityWords: [], queryWords: [], caseKind: 'work' });
    // A "Sessão de mentoria" is mentoring listed too; nothing for the destination, and still first.
    expect(ranked[0]).toMatchObject({ specialist: { name: 'Lucas Recrutamento' }, reasons: ['video_sessions', 'mentoring_listed', 'fits_case'] });
    // Both of a recruiter's sessions are about work (the generic one by the recruiter's area): they keep their listed order.
    expect(ranked[0].videoServices.map((s) => [s.title, s.fit])).toEqual([['Sessão de mentoria', 'case'], ['Preparar a entrevista de emprego', 'case']]);
    expect(ranked.find((m) => m.specialist.name === 'Marta Estudos')).toMatchObject({ reasons: ['video_sessions', 'immigration_topic', 'in_destination', 'verified'] });
  });

  it('a study case: the application and the student visa first, the session about the case before the general one', () => {
    const ranked = rankMentors(ALL_CASES, CASE_SERVICES, { destinationCode: 'PT', cityWords: [], queryWords: [], caseKind: 'study' });
    expect(ranked[0]).toMatchObject({ specialist: { name: 'Marta Estudos' }, reasons: ['video_sessions', 'fits_case', 'in_destination', 'verified'] });
    expect(ranked[0].videoServices.map((s) => [s.title, s.fit])).toEqual([['Candidatura à universidade', 'case'], ['Visto de estudante', 'case']]);
    expect(ranked.find((m) => m.specialist.name === 'Lucas Recrutamento')?.reasons).not.toContain('fits_case');
  });

  it('a family case with no session about it: the sessions about emigration lead, and nothing claims to fit', () => {
    const ranked = rankMentors(ALL_CASES, CASE_SERVICES, { destinationCode: 'PT', cityWords: [], queryWords: [], caseKind: 'family' });
    expect(ranked.every((m) => !m.reasons.includes('fits_case'))).toBe(true);
    expect(ranked.flatMap((m) => m.videoServices).some((s) => s.fit === 'case')).toBe(false);
  });
});

describe('the cached services row → a mentoring service', () => {
  it('reads the video mode, the length, the price and the start of the description; an unknown mode is "off"', () => {
    expect(toMentoringService({ id: id(11), business_id: id(1), title: 'Consulta', name: null, description: 'Visto D1 ', video_mode: 'only', session_minutes: 45, price: '60', currency: 'eur' }))
      .toEqual({ id: id(11), business_id: id(1), title: 'Consulta', description: 'Visto D1', video_mode: 'only', minutes: 45, price: 60, currency: 'EUR' });
    expect(toMentoringService({ id: id(12), business_id: id(1), title: null, name: 'Apostila' })).toMatchObject({ title: 'Apostila', description: null, video_mode: 'off', minutes: null, price: null, currency: null });
    expect(toMentoringService({ id: id(14), business_id: id(1), title: 'Longa', description: 'x'.repeat(500) })?.description).toHaveLength(240);
    expect(toMentoringService({ id: id(13), business_id: id(1) })).toBeNull();
  });
});
