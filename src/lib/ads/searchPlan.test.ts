import { beforeEach, describe, expect, it } from 'vitest';
import { deliverySession, releaseUnseenSlots, resetDeliverySession } from './delivery';
import { countriesInText } from './geoNames';
import { chooseSearchAd, searchSurfaceKey, searchWords } from './searchPlan';
import { testInventory, testUnit, testViewer } from './testFixtures';
import type { AdTargeting, AdUnit } from './types';

const NOW = Date.parse('2026-10-05T12:00:00Z');
const NO_TARGETING: AdTargeting = { destinations: [], viewerCountries: [], languages: [], contexts: [], engagedPageIds: [] };

const searchUnit = (overrides: Partial<AdUnit> = {}) =>
  testUnit({ placements: ['SEARCH'], frequencyCapPerDay: null, headline: 'Cursos de verão', targeting: NO_TARGETING, ...overrides });

function search(query: string, units: AdUnit[], viewer = testViewer()) {
  return chooseSearchAd({ inventory: testInventory(units, { maxAdsPerSession: 100 }), viewer, query, now: NOW, countriesInText });
}

beforeEach(() => {
  resetDeliverySession();
  deliverySession('viewer-1', NOW, 99);
});

describe('chooseSearchAd', () => {
  it('gives no ad to a search no ad is about — a person, say', () => {
    expect(search('Maria Santos', [searchUnit({ headline: 'Estude em Lisboa' })])).toBeNull();
  });

  it('answers a search by its context, whether the ad set targets it or the ad is about it', () => {
    const targeted = searchUnit({ targeting: { ...NO_TARGETING, contexts: ['STUDY_ABROAD'] } });
    expect(search('como estudar no estrangeiro', [targeted])?.reasons).toEqual([{ kind: 'search', context: 'STUDY_ABROAD' }]);

    resetDeliverySession();
    const aboutIt = searchUnit({ headline: 'Vai estudar no estrangeiro?' });
    expect(search('erasmus', [aboutIt])?.reasons).toEqual([{ kind: 'search', context: 'STUDY_ABROAD' }]);
  });

  it('answers a search by its country — named by the ad in another language, or the destination it targets', () => {
    expect(search('study in Spain', [searchUnit({ headline: 'Estude em Espanha' })])?.reasons)
      .toEqual([{ kind: 'search', country: 'ES' }]);

    resetDeliverySession();
    const goingToPortugal = searchUnit({ targeting: { ...NO_TARGETING, destinations: ['PT'] } });
    expect(search('visto Portugal', [goingToPortugal])?.reasons)
      .toEqual([{ kind: 'destination', country: 'PT' }, { kind: 'search', country: 'PT' }]);
  });

  it('answers a search by its words when at least half of them are in the ad', () => {
    const school = searchUnit({
      headline: 'Matrículas abertas',
      advertiser: {
        id: 'adv-1',
        name: 'Escola Internacional de Lisboa',
        verified: true,
        avatarUrl: null,
        pageId: null,
        messageUserId: null,
      },
    });
    expect(search('escola internacional', [school])?.reasons).toEqual([{ kind: 'search' }]);
    resetDeliverySession();
    expect(search('maria lisboa santos', [school])).toBeNull();
  });

  it('never lets a search widen who an ad reaches', () => {
    const goingToPortugal = searchUnit({ headline: 'Estudar em Portugal', targeting: { ...NO_TARGETING, destinations: ['PT'] } });
    expect(search('estudar em Portugal', [goingToPortugal], testViewer({ destination: 'ES' }))).toBeNull();
    expect(search('Portugal', [searchUnit({ placements: ['FEED'], headline: 'Portugal' })])).toBeNull();
  });

  it('puts the best answer first: topic and country over words alone', () => {
    const wordsOnly = searchUnit({ headline: 'Estudar Portugal', bidCents: 500 });
    const topicAndCountry = searchUnit({
      headline: 'Vai estudar no estrangeiro? Portugal espera por ti',
      targeting: { ...NO_TARGETING, contexts: ['STUDY_ABROAD'] },
      bidCents: 500,
    });
    const picks = new Map<string, number>();
    for (let seed = 0; seed < 200; seed++) {
      resetDeliverySession();
      deliverySession('viewer-1', NOW, seed);
      const id = search('estudar no estrangeiro em Portugal', [wordsOnly, topicAndCountry])!.unit.id;
      picks.set(id, (picks.get(id) ?? 0) + 1);
    }
    expect(picks.get(topicAndCountry.id) ?? 0).toBeGreaterThan(picks.get(wordsOnly.id) ?? 0);
  });

  it('keeps one search on the same ad, and frees it once the reader moves on unseen', () => {
    const units = [searchUnit({ headline: 'Erasmus em Lisboa' }), searchUnit({ headline: 'Erasmus no Porto' })];
    const first = search('erasmus', units)!;
    expect(search('erasmus', units)!.unit.id).toBe(first.unit.id);
    expect(first.slotKey).toBe(`${searchSurfaceKey('Erasmus')}#0`);
    const session = deliverySession('viewer-1', NOW);
    releaseUnseenSlots(searchSurfaceKey('erasmus'));
    expect(session.slots.size).toBe(0);
  });
});

describe('searchWords', () => {
  it('keeps the words that carry a topic, plurals folded, each once', () => {
    expect(searchWords('Vistos para estudantes em Portugal: vistos!')).toEqual(['visto', 'estudante', 'portugal']);
    expect(searchWords('how to get a visa for the UK')).toEqual(['visa']);
  });
});
