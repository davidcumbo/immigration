// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { displayAssistantText } from '../panfiloText';
import { deliverySession, resetDeliverySession } from './delivery';
import type { PanfiloCardRecord } from './panfiloMemory';
import { readPanfiloConversation, type PanfiloConversation, type PanfiloTail } from './panfiloMoments';
import {
  choosePanfiloCard,
  PANFILO_FIRST_ANSWER,
  PANFILO_FOCUSED_CONTEXTS,
  PANFILO_MAX_PER_DAY,
  PANFILO_MIN_GAP,
  partnerOf,
  type PanfiloCardInput,
} from './panfiloPlan';
import { setAdUnitHidden } from './readerState';
import { testId, testInventory, testUnit, testViewer, type TestUnitOverrides } from './testFixtures';
import type { AdTargeting, AdUnit } from './types';

const NOW = Date.parse('2026-10-05T12:00:00Z');
const TODAY = '2026-10-05';
const SURFACE = 'PANFILO:discovery' as const;
const CONTEXTS = [
  { code: 'FLIGHTS', highRisk: false, panfilo: true },
  { code: 'ACCOMMODATION', highRisk: true, panfilo: true },
  { code: 'TRAVEL_INSURANCE', highRisk: true, panfilo: true },
  { code: 'IMMIGRATION_SERVICES', highRisk: true, panfilo: true },
  { code: 'MONEY_TRANSFER', highRisk: true, panfilo: true },
  { code: 'STUDY_ABROAD', highRisk: true, panfilo: false },
];
const NO_TARGETING: AdTargeting = { destinations: [], viewerCountries: [], languages: [], contexts: [], engagedPageIds: [] };
const PORTUGAL: AdTargeting = { ...NO_TARGETING, destinations: ['PT'] };

let advertiserSeq = 0;
/** A Panfilo partner aimed at readers going to Portugal; its copy says nothing unless given. */
const partner = (overrides: TestUnitOverrides = {}) => {
  const { advertiser: advertiserOverride, targeting: targetingOverride, ...rest } = overrides;
  return testUnit({
    placements: ['PANFILO_SPONSORED'],
    frequencyCapPerDay: null,
    headline: 'Parceiro de confiança',
    advertiser: {
      id: testId(5000 + ++advertiserSeq),
      name: 'Parceiro',
      verified: true,
      avatarUrl: null,
      pageId: null,
      messageUserId: null,
      ...advertiserOverride,
    },
    targeting: { ...PORTUGAL, contexts: ['FLIGHTS'], ...targetingOverride },
    ...rest,
  });
};

/** `count` answers; the last is the tail, a flights topic unless told otherwise. */
function conversation(count: number, tail: Partial<PanfiloTail> = {}, sensitive = false): PanfiloConversation {
  const answers = Array.from({ length: count }, (_, i) => ({ id: `a${i + 1}`, key: `${i + 1}:k${i + 1}`, ordinal: i + 1 }));
  const last = answers[count - 1];
  return { answers, tail: last ? { ...last, moment: 'topic', contexts: ['FLIGHTS'], hold: null, ...tail } : null, sensitive };
}

function card(units: AdUnit[], input: Partial<PanfiloCardInput> = {}) {
  return choosePanfiloCard({
    inventory: testInventory(units, { maxAdsPerSession: 100, contexts: CONTEXTS }),
    viewer: testViewer(),
    conversation: conversation(PANFILO_FIRST_ANSWER),
    surfaceKey: SURFACE,
    now: NOW,
    history: [],
    ...input,
  });
}

const shown = (unit: AdUnit, answer: number, overrides: Partial<PanfiloCardRecord> = {}): PanfiloCardRecord => ({
  surface: SURFACE, answer: `${answer}:k${answer}`, ordinal: answer, unit: unit.id, partner: partnerOf(unit), day: TODAY, ...overrides,
});

beforeEach(() => {
  localStorage.clear();
  resetDeliverySession();
  deliverySession('viewer-1', NOW, 7);
});

describe('choosePanfiloCard — when', () => {
  it('never follows the first three answers', () => {
    expect(PANFILO_FIRST_ANSWER).toBe(4);
    const unit = partner();
    expect(card([unit], { conversation: conversation(3) })).toBeNull();
    expect(card([unit], { conversation: conversation(4) })?.unit.id).toBe(unit.id);
  });

  it('follows only a moment, and nothing that holds it back', () => {
    const unit = partner();
    expect(card([unit], { conversation: conversation(5, { moment: null, contexts: [] }) })).toBeNull();
    for (const hold of ['asks', 'sensitive', 'distress', 'personal'] as const) {
      expect(card([unit], { conversation: conversation(5, { hold }) })).toBeNull();
    }
    expect(card([unit], { conversation: conversation(5, {}, true) })).toBeNull();
    expect(card([unit], { conversation: conversation(5), closed: true })).toBeNull();
    expect(card([unit], { conversation: { answers: [], tail: null, sensitive: false } })).toBeNull();
  });
});

describe('choosePanfiloCard — which partner', () => {
  it('serves the reader\'s destination, or there is no card', () => {
    expect(card([partner({ targeting: { ...NO_TARGETING, contexts: ['FLIGHTS'] } })])).toBeNull();
    expect(card([partner({ targeting: { ...NO_TARGETING, destinations: ['ES'], contexts: ['FLIGHTS'] } })])).toBeNull();
    expect(card([partner()], { viewer: testViewer({ destination: null }) })).toBeNull();
    // A minor's journey is never read for advertising (targeting.ts), so a minor gets no card here.
    expect(card([partner()], { viewer: testViewer({ minor: true }) })).toBeNull();
    expect(card([partner()])?.reasons).toEqual([
      { kind: 'destination', country: 'PT' },
      { kind: 'context', context: 'FLIGHTS' },
    ]);
  });

  it('is about the topic: an ad set that ticks every box needs its words to say so', () => {
    const everything = { ...PORTUGAL, contexts: ['FLIGHTS', 'ACCOMMODATION', 'IMMIGRATION_SERVICES', 'TRAVEL_INSURANCE', 'STUDY_ABROAD'] };
    expect(PANFILO_FOCUSED_CONTEXTS).toBe(2);
    expect(card([partner({ targeting: everything, headline: 'Estude na nossa universidade' })])).toBeNull();
    expect(card([partner({ targeting: everything, headline: 'Voos baratos para Lisboa' })])?.reasons.slice(-1))
      .toEqual([{ kind: 'context', context: 'FLIGHTS' }]);
    // Two contexts or fewer: taken at its word.
    expect(card([partner({ targeting: { ...PORTUGAL, contexts: ['FLIGHTS', 'TRAVEL_INSURANCE'] } })])).not.toBeNull();
    // No contexts named: only its words can make it about the topic.
    expect(card([partner({ targeting: PORTUGAL })])).toBeNull();
    expect(card([partner({ targeting: PORTUGAL, headline: 'Voos diretos para o Porto' })])).not.toBeNull();
  });

  it('reads the ad with the conversation\'s own words — a bank account is money transfer here', () => {
    const bank = partner({ targeting: PORTUGAL, headline: 'Conta bancária online em minutos' });
    expect(card([bank], { conversation: conversation(4, { contexts: ['MONEY_TRANSFER'] }) })?.reasons.slice(-1))
      .toEqual([{ kind: 'context', context: 'MONEY_TRANSFER' }]);
  });

  it('takes high-risk topics only from verified advertisers', () => {
    const accommodation = conversation(4, { contexts: ['ACCOMMODATION'] });
    const unverified = { id: testId(6001), name: 'Casa Fácil', verified: false };
    expect(card([partner({ advertiser: unverified, targeting: { ...PORTUGAL, contexts: ['ACCOMMODATION'] } })], { conversation: accommodation })).toBeNull();
    expect(card([partner({ targeting: { ...PORTUGAL, contexts: ['ACCOMMODATION'] } })], { conversation: accommodation })).not.toBeNull();
    expect(card([partner({ advertiser: unverified })])).not.toBeNull();
  });

  it('matches only the contexts the platform opens to Panfilo, minus the ones the reader muted', () => {
    const study = partner({ targeting: { ...PORTUGAL, contexts: ['STUDY_ABROAD'] } });
    expect(card([study], { conversation: conversation(4, { contexts: ['STUDY_ABROAD'] }) })).toBeNull();
    expect(card([partner()], { muted: new Set(['FLIGHTS']) })).toBeNull();
  });

  it('serves only ads booked on Panfilo', () => {
    expect(card([testUnit({ placements: ['FEED'], targeting: { ...PORTUGAL, contexts: ['FLIGHTS'] } })])).toBeNull();
  });
});

describe('choosePanfiloCard — how often', () => {
  it('leaves at least six answers between two cards in a conversation', () => {
    expect(PANFILO_MIN_GAP).toBe(6);
    const unit = partner();
    const other = partner();
    const history = [shown(other, 4)];
    expect(card([unit], { conversation: conversation(4 + PANFILO_MIN_GAP - 1), history })).toBeNull();
    expect(card([unit], { conversation: conversation(4 + PANFILO_MIN_GAP), history })?.unit.id).toBe(unit.id);
  });

  it('shows at most two a day, both chats together', () => {
    expect(PANFILO_MAX_PER_DAY).toBe(2);
    const unit = partner();
    const elsewhere = (n: number, day = TODAY) => shown(partner(), n, { surface: 'PANFILO:prep', answer: `${n}:other`, day });
    expect(card([unit], { history: [elsewhere(4), elsewhere(10)] })).toBeNull();
    expect(card([unit], { history: [elsewhere(4), elsewhere(10, '2026-10-04')] })?.unit.id).toBe(unit.id);
  });

  it('never shows the same partner twice in one conversation — another conversation is another matter', () => {
    const repeat = partner();
    const fresh = partner();
    const sameConversation = [shown(repeat, 4, { unit: 'some-other-creative' })];
    expect(card([repeat, fresh], { conversation: conversation(10), history: sameConversation })?.unit.id).toBe(fresh.id);
    expect(card([repeat], { conversation: conversation(10), history: sameConversation })).toBeNull();
    const otherConversation = [shown(repeat, 4, { answer: '4:a-conversation-since-cleared' })];
    expect(card([repeat], { conversation: conversation(10), history: otherConversation })?.unit.id).toBe(repeat.id);
  });

  it('keeps the card an answer already had — the limits counted it once, when it first appeared', () => {
    const unit = partner();
    const thisAnswer = shown(unit, 10);
    const full = [thisAnswer, shown(partner(), 4, { surface: 'PANFILO:prep', answer: '4:other' })];
    const kept = card([unit, partner()], { conversation: conversation(10), history: full });
    expect(kept?.unit.id).toBe(unit.id);
    expect(kept?.slotKey.startsWith(`${SURFACE}#`)).toBe(true);

    expect(card([partner()], { conversation: conversation(10), history: full })).toBeNull();
    setAdUnitHidden('viewer-1', unit.id, true);
    expect(card([unit], { conversation: conversation(10), history: full })).toBeNull();
  });
});

describe('choosePanfiloCard — from a real conversation', () => {
  it('puts a verified travel-insurance partner after Panfilo adds the insurance to the checklist', () => {
    const insurance = partner({ targeting: { ...PORTUGAL, contexts: ['TRAVEL_INSURANCE'] }, headline: 'Seguro de viagem Schengen' });
    const messages = [
      { id: 'opening', role: 'assistant', content: 'Olá! Sou o Panfilo.' },
      { id: 'q1', role: 'user', content: 'Quero ir para Portugal.' },
      { id: 'a1', role: 'assistant', content: 'Ótimo destino.' },
      { id: 'q2', role: 'user', content: 'Para trabalhar.' },
      { id: 'a2', role: 'assistant', content: 'Há várias vias.' },
      { id: 'q3', role: 'user', content: 'Procura de trabalho.' },
      { id: 'a3', role: 'assistant', content: 'Boa escolha.' },
      { id: 'q4', role: 'user', content: 'Que documentos preciso?' },
      {
        id: 'a4',
        role: 'assistant',
        content: 'Adicionei-os à aba Documentos. [DOCUMENT_REQUEST][{"title":"Seguro de viagem","description":"Cobertura de 30 000 euros","level":1}][/DOCUMENT_REQUEST]',
      },
    ];
    const read = readPanfiloConversation(messages, { chat: 'discovery', shown: (content) => displayAssistantText(content) });
    expect(read.tail?.moment).toBe('documents');
    const choice = card([insurance], { conversation: read });
    expect(choice?.unit.id).toBe(insurance.id);
    expect(choice?.reasons).toEqual([{ kind: 'destination', country: 'PT' }, { kind: 'context', context: 'TRAVEL_INSURANCE' }]);
    expect(choice?.placement).toBe('PANFILO_SPONSORED');
  });
});
