/**
 * "Why am I seeing this?" rendering.
 *
 * The property under test is a privacy one, not a cosmetic one: explanations come from a
 * CLOSED set of codes mapped to translated strings, so an explanation can never contain an
 * internal score, a private relationship, or another user's name. Generated prose could;
 * this cannot, and these tests are what keeps it that way.
 */

import { describe, it, expect } from 'vitest';
import {
  RECOMMENDATION_REASON_KEYS,
  hasVisibleReason,
  recommendationReasonText,
} from './reasons';
import type { RecReasonCode } from './types';

/** Stands in for LanguageContext's t(), including its return-'' -for-unknown behaviour. */
const dictionary: Record<string, string> = {
  recReasonSocial: 'Porque interage com pessoas semelhantes',
  recReasonFollowed: 'Porque segue esta página',
  recReasonSharedCommunity: 'Porque participa em comunidades semelhantes',
  recReasonMutualCompanions: 'Porque tem companheiros em comum',
  recReasonDiasporaHere: 'Da sua terra, onde vive',
  recReasonDiasporaThere: 'Da sua terra, no seu destino',
  recReasonSameDestination: 'Vai para o mesmo destino',
  recReasonSameCity: 'Vive na sua cidade',
  recReasonInDestination: 'No seu país de destino',
  recReasonSameOrigin: 'Da sua terra',
  recReasonCountryAndTopic: 'Pelos seus interesses e destino',
  recReasonCountry: 'Pelo seu país de interesse',
  recReasonTopic: 'Pelos seus interesses',
  recReasonDiscovery: 'Sugestão para descobrir',
  recReasonPopular: 'Popular agora',
};
const t = (key: string) => dictionary[key] ?? '';

describe('reason rendering', () => {
  it('renders a translated explanation for a real reason', () => {
    expect(recommendationReasonText('country', t)).toBe('Pelo seu país de interesse');
  });

  it('says nothing for the viewer\'s own content', () => {
    expect(recommendationReasonText('own', t)).toBeNull();
  });

  it('says nothing for the non-personalized fallback ordering', () => {
    // 'recent' means the engine did not rank this. Labelling it would claim a
    // personalization that did not happen.
    expect(recommendationReasonText('recent', t)).toBeNull();
  });

  it('returns null rather than an empty badge when a translation is missing', () => {
    // t() returns '' for an unknown key on this codebase, so a missing translation would
    // otherwise render an invisible, empty explanation chip.
    const emptyT = () => '';
    expect(recommendationReasonText('country', emptyT)).toBeNull();
  });

  it('returns null for an absent reason', () => {
    expect(recommendationReasonText(undefined, t)).toBeNull();
  });

  it('ignores a reason code the client does not know', () => {
    expect(recommendationReasonText('made_up' as RecReasonCode, t)).toBeNull();
  });
});

describe('badge visibility', () => {
  it('hides the badge for own and fallback items', () => {
    expect(hasVisibleReason('own')).toBe(false);
    expect(hasVisibleReason('recent')).toBe(false);
    expect(hasVisibleReason(undefined)).toBe(false);
  });

  it('shows the badge for every explanatory reason', () => {
    for (const reason of [
      'social', 'followed', 'shared_community', 'mutual_companions',
      'diaspora_here', 'diaspora_there', 'same_destination', 'same_city', 'in_destination', 'same_origin',
      'country_and_topic', 'country', 'topic', 'discovery', 'popular',
    ] as RecReasonCode[]) {
      expect(hasVisibleReason(reason)).toBe(true);
    }
  });
});

describe('the closed vocabulary', () => {
  it('exposes every key so the locale test can assert all four languages have them', () => {
    expect(RECOMMENDATION_REASON_KEYS.length).toBe(17);
    for (const key of RECOMMENDATION_REASON_KEYS) {
      expect(key.startsWith('recReason')).toBe(true);
    }
  });

  it('never produces text containing a score or an identifier', () => {
    for (const reason of [
      'social', 'followed', 'shared_community', 'mutual_companions',
      'diaspora_here', 'diaspora_there', 'same_destination', 'same_city', 'in_destination', 'same_origin',
      'country_and_topic', 'country', 'topic', 'discovery', 'popular',
    ] as RecReasonCode[]) {
      const text = recommendationReasonText(reason, t);
      expect(text).not.toBeNull();
      // No uuids, no decimals, no percentages — the whole point of reason codes.
      expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}/i);
      expect(text).not.toMatch(/\d+(\.\d+)?%?/);
    }
  });
});
