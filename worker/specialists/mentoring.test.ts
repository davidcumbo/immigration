import { describe, expect, it } from 'vitest';
import type { MatchableSpecialist } from './matching';
import { rankMentors, toMentoringService, type MentoringService } from './mentoring';

const id = (n: number) => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;

const ANA: MatchableSpecialist = { id: id(1), name: 'Ana Advogada', categories: ['lawyer', 'visaSpecialist'], address: 'Lisboa, Portugal', verified: true };
const JOAO: MatchableSpecialist = { id: id(2), name: 'João Mentor de Carreira', categories: ['consultant'], address: 'Porto, Portugal', verified: false };
const KIALA: MatchableSpecialist = { id: id(3), name: 'Consultoria Kiala', categories: ['mentorshipCategory'], address: 'Luanda, Angola', verified: true };
const RITA: MatchableSpecialist = { id: id(4), name: 'Rita Traduções', categories: ['translation'], address: 'Porto, Portugal', verified: false };
const SERVICES: MentoringService[] = [
  { id: id(11), business_id: ANA.id, title: 'Consulta de visto por vídeo', video_mode: 'only', minutes: 45, price: 60, currency: 'EUR' },
  { id: id(12), business_id: ANA.id, title: 'Revisão de documentos', video_mode: 'off', minutes: 30, price: 40, currency: 'EUR' },
  { id: id(13), business_id: JOAO.id, title: 'Sessão de mentoria', video_mode: 'optional', minutes: 60, price: 25, currency: 'EUR' },
  { id: id(14), business_id: RITA.id, title: 'Tradução juramentada', video_mode: 'off', minutes: 60, price: 30, currency: 'EUR' },
];
const ALL = [RITA, KIALA, JOAO, ANA];

describe('rankMentors — video sessions and mentoring listed, in the destination, verified', () => {
  it('lists those with a HIMMIH video session or mentoring listed, the destination\'s verified ones first; a translator is not a mentor', () => {
    const ranked = rankMentors(ALL, SERVICES, { destinationCode: 'PT', cityWords: [], queryWords: [] });
    expect(ranked.map((m) => m.specialist.name)).toEqual(['João Mentor de Carreira', 'Ana Advogada', 'Consultoria Kiala']);
    expect(ranked[0]).toMatchObject({ reasons: ['video_sessions', 'mentoring_listed', 'in_destination'], videoServices: [expect.objectContaining({ title: 'Sessão de mentoria', minutes: 60, price: 25 })] });
    expect(ranked[1]).toMatchObject({ reasons: ['video_sessions', 'in_destination', 'verified'], videoServices: [expect.objectContaining({ title: 'Consulta de visto por vídeo' })] });
    expect(ranked[2]).toMatchObject({ reasons: ['mentoring_listed', 'verified'], videoServices: [] });
  });

  it('words narrow to the mentors named so; a city too', () => {
    expect(rankMentors(ALL, SERVICES, { destinationCode: 'PT', cityWords: [], queryWords: ['carreira'] }).map((m) => m.specialist.name)).toEqual(['João Mentor de Carreira']);
    const porto = rankMentors(ALL, SERVICES, { destinationCode: 'PT', cityWords: ['porto'], queryWords: [] });
    expect(porto[0]).toMatchObject({ specialist: { name: 'João Mentor de Carreira' }, reasons: ['video_sessions', 'mentoring_listed', 'in_destination', 'in_city'] });
    expect(rankMentors(ALL, SERVICES, { destinationCode: null, cityWords: [], queryWords: [] }, 1)).toHaveLength(1);
  });
});

describe('the cached services row → a mentoring service', () => {
  it('reads the video mode, the length and the price; an unknown mode is "off"', () => {
    expect(toMentoringService({ id: id(11), business_id: id(1), title: 'Consulta', name: null, video_mode: 'only', session_minutes: 45, price: '60', currency: 'eur' }))
      .toEqual({ id: id(11), business_id: id(1), title: 'Consulta', video_mode: 'only', minutes: 45, price: 60, currency: 'EUR' });
    expect(toMentoringService({ id: id(12), business_id: id(1), title: null, name: 'Apostila' })).toMatchObject({ title: 'Apostila', video_mode: 'off', minutes: null, price: null, currency: null });
    expect(toMentoringService({ id: id(13), business_id: id(1) })).toBeNull();
  });
});
