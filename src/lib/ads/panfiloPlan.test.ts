import { beforeEach, describe, expect, it } from 'vitest';
import { deliverySession, resetDeliverySession } from './delivery';
import { buildPanfiloAdPlan, PANFILO_ANSWERS_PER_AD, panfiloAnswersFrom, type PanfiloAnswer } from './panfiloPlan';
import { testInventory, testUnit, testViewer } from './testFixtures';
import type { AdTargeting, AdUnit } from './types';

const NOW = Date.parse('2026-10-05T12:00:00Z');
const NO_TARGETING: AdTargeting = { destinations: [], viewerCountries: [], languages: [], contexts: [] };
const CONTEXTS = [
  { code: 'FLIGHTS', highRisk: false, panfilo: true },
  { code: 'STUDY_ABROAD', highRisk: true, panfilo: false },
];

const partner = (overrides: Partial<AdUnit> = {}) => testUnit({
  placements: ['PANFILO_SPONSORED'], frequencyCapPerDay: null, headline: 'Parceiro de confiança', targeting: NO_TARGETING, ...overrides,
});
const flightsPartner = () => partner({ targeting: { ...NO_TARGETING, contexts: ['FLIGHTS'] } });

const answers = (count: number, text = 'Para chegar a Maputo, compare os voos com antecedência.'): PanfiloAnswer[] =>
  Array.from({ length: count }, (_, i) => ({ id: `answer-${i + 1}`, text }));

function plan(units: AdUnit[], list: PanfiloAnswer[], viewer = testViewer()) {
  return buildPanfiloAdPlan({
    inventory: testInventory(units, { maxAdsPerSession: 100, contexts: CONTEXTS }),
    viewer,
    answers: list,
    now: NOW,
    surfaceKey: 'PANFILO:discovery',
  });
}

const cardsAfter = (p: ReturnType<typeof plan>, list: PanfiloAnswer[]) =>
  list.filter((answer) => p.adAfter(answer.id)).map((answer) => answer.id);

beforeEach(() => {
  resetDeliverySession();
  deliverySession('viewer-1', NOW, 7);
});

describe('buildPanfiloAdPlan', () => {
  it('opens every conversation with Panfilo alone, then at most one card every four answers', () => {
    expect(PANFILO_ANSWERS_PER_AD).toBe(4);
    const list = answers(10);
    expect(cardsAfter(plan([flightsPartner()], list), list)).toEqual(['answer-4', 'answer-8']);
    expect(cardsAfter(plan([flightsPartner()], answers(3)), answers(3))).toEqual([]);
  });

  it('shows a card only when the exchange is about a context the ad set targets', () => {
    const list = answers(4, 'Os documentos para a candidatura são o passaporte e o certificado.');
    expect(cardsAfter(plan([flightsPartner()], list), list)).toEqual([]);
    const choice = plan([flightsPartner()], answers(4)).adAfter('answer-4');
    expect(choice?.placement).toBe('PANFILO_SPONSORED');
    expect(choice?.reasons).toEqual([{ kind: 'context', context: 'FLIGHTS' }]);
  });

  it('never matches a context the platform keeps out of Panfilo, even when an ad set targets it', () => {
    const study = partner({ targeting: { ...NO_TARGETING, contexts: ['STUDY_ABROAD'] } });
    const list = answers(4, 'Para estudar no estrangeiro precisa de um visto de estudante.');
    expect(cardsAfter(plan([study], list), list)).toEqual([]);
  });

  it('lets a broad ad in only when its own copy is about the exchange', () => {
    const list = answers(4);
    expect(cardsAfter(plan([partner()], list), list)).toEqual([]);
    const aboutFlights = partner({ headline: 'Voos baratos para Maputo' });
    expect(plan([aboutFlights], list).adAfter('answer-4')?.reasons).toEqual([{ kind: 'context', context: 'FLIGHTS' }]);
  });

  it('serves only ads booked on Panfilo, and keeps high-risk partners from minors', () => {
    const list = answers(4);
    expect(cardsAfter(plan([testUnit({ placements: ['FEED'], targeting: { ...NO_TARGETING, contexts: ['FLIGHTS'] } })], list), list)).toEqual([]);
    const highRisk = partner({ highRisk: true, targeting: { ...NO_TARGETING, contexts: ['FLIGHTS'] } });
    expect(cardsAfter(plan([highRisk], list, testViewer({ minor: true })), list)).toEqual([]);
  });
});

describe('panfiloAnswersFrom', () => {
  const MARKERS = /\[(?:FIELD_REQUEST|FIELD_SET|DOCUMENT_REQUEST|YESNO_CHECK|FINAL_PLAN)\]/i;
  const chat = [
    { id: 'a0', role: 'assistant', content: 'Olá! Sou o Panfilo.' },
    { id: 'u1', role: 'user', content: 'Quanto custa um voo para Maputo?' },
    { id: 'a1', role: 'assistant', content: 'Os voos para Maputo custam entre 600 e 900 euros.' },
    { id: 'u2', role: 'user', content: 'Chamo-me Ana.' },
    { id: 'a2', role: 'assistant', content: 'Obrigado, Ana. [FIELD_SET]{"field":"full_name","value":"Ana"}[/FIELD_SET]' },
    { id: 'u3', role: 'user', content: 'E alojamento?' },
    { id: 'a3', role: 'assistant', content: 'Qual é a sua data de nascimento? [FIELD_REQUEST]{"field":"birth_date"}[/FIELD_REQUEST]' },
    { role: 'assistant', content: 'Sem id ainda.' },
  ];

  it('keeps only plain answers after the opening, each with the question before it, as shown', () => {
    const answers = panfiloAnswersFrom(chat, MARKERS, (content) => content.toUpperCase());
    expect(answers).toEqual([{ id: 'a1', text: 'Quanto custa um voo para Maputo?\nOS VOOS PARA MAPUTO CUSTAM ENTRE 600 E 900 EUROS.' }]);
  });
});
