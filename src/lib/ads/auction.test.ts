import { describe, expect, it } from 'vitest';
import {
  AUCTION,
  auctionScore,
  estimatedClickRate,
  expectedValue,
  pacingFactor,
  pickByAuction,
  qualityFactor,
  relevanceFactor,
} from './auction';
import { testUnit } from './testFixtures';
import type { AdMatchReason } from './types';

const BROAD: AdMatchReason[] = [{ kind: 'broad' }];
const NOON = Date.parse('2026-10-05T12:00:00Z');

describe('estimatedClickRate', () => {
  it('starts at the platform prior and moves toward the campaign record as evidence grows', () => {
    expect(estimatedClickRate({ impressions: 0, clicks: 0 })).toBeCloseTo(AUCTION.priorClickRate);
    // 5% over 10 000 impressions: almost all evidence, the prior barely matters.
    expect(estimatedClickRate({ impressions: 10_000, clicks: 500 })).toBeCloseTo(0.049, 2);
    // Three lucky clicks on five impressions do not make a 60% ad.
    expect(estimatedClickRate({ impressions: 5, clicks: 3 })).toBeLessThan(0.03);
  });

  it('never exceeds 1', () => {
    expect(estimatedClickRate({ impressions: 0, clicks: 10_000 })).toBe(1);
  });
});

describe('expectedValue', () => {
  it('prices CPM per impression and CPC by the expected click', () => {
    expect(expectedValue(testUnit({ billingEvent: 'CPM', bidCents: 5000 }))).toBeCloseTo(5);
    // 40 cents a click at the 1% prior = 0.4 cents per impression.
    expect(expectedValue(testUnit({ billingEvent: 'CPC', bidCents: 40 }))).toBeCloseTo(0.4);
    // A CPC ad with a proven 5% click rate is worth five times more per impression.
    expect(expectedValue(testUnit({ billingEvent: 'CPC', bidCents: 40, stats: { impressions: 10_000, clicks: 500 } }))).toBeCloseTo(1.96, 1);
  });
});

describe('the other factors', () => {
  it('rewards each targeting dimension the reader matched', () => {
    expect(relevanceFactor(BROAD)).toBe(1);
    expect(relevanceFactor([{ kind: 'destination', country: 'PT' }, { kind: 'language', language: 'pt' }])).toBe(1.5);
  });

  it('ranks a search answered by its topic and its country above one answered only by its words', () => {
    expect(relevanceFactor([{ kind: 'search' }])).toBe(1.25);
    expect(relevanceFactor([{ kind: 'search', context: 'STUDY_ABROAD', country: 'PT' }])).toBe(1.75);
  });

  it('slows a daily budget that is ahead of the clock, and never stops it', () => {
    expect(pacingFactor(null, NOON)).toBe(1);
    expect(pacingFactor(0.4, NOON)).toBe(1); // behind schedule at midday
    expect(pacingFactor(0.75, NOON)).toBeCloseTo(0.5); // a quarter left for half a day
    expect(pacingFactor(1, NOON)).toBe(AUCTION.minPacing);
  });

  it('halves the weight of an ad with an open report', () => {
    expect(qualityFactor(0)).toBe(1);
    expect(qualityFactor(1)).toBe(0.5);
  });
});

describe('pickByAuction', () => {
  it('gives the best total value most of the slots, while the others keep rotating', () => {
    const targeted = { unit: testUnit({ bidCents: 500 }), reasons: [{ kind: 'destination', country: 'PT' } as AdMatchReason, { kind: 'language', language: 'pt' } as AdMatchReason] };
    const broad = { unit: testUnit({ bidCents: 500 }), reasons: BROAD };
    const wins = { targeted: 0, broad: 0 };
    for (let i = 0; i < 1000; i++) {
      const pick = pickByAuction([targeted, broad], NOON, (i + 0.5) / 1000);
      if (pick === targeted) wins.targeted++;
      else wins.broad++;
    }
    // Same price, but the ad aimed at this reader scores 1.5×, weighted 2.25× → ~69%.
    expect(wins.targeted).toBeGreaterThan(650);
    expect(wins.broad).toBeGreaterThan(250);
  });

  it('scores a reported ad and an over-paced one down', () => {
    const clean = testUnit({ bidCents: 500 });
    expect(auctionScore(testUnit({ bidCents: 500, openReports: 1 }), BROAD, NOON)).toBeCloseTo(auctionScore(clean, BROAD, NOON) / 2);
    expect(auctionScore(testUnit({ bidCents: 500, pacing: 0.75 }), BROAD, NOON)).toBeCloseTo(auctionScore(clean, BROAD, NOON) / 2);
  });

  it('still picks something when every score is zero, and nothing from an empty list', () => {
    const zero = { unit: testUnit({ billingEvent: 'CPC', bidCents: 1, stats: { impressions: 1e12, clicks: 0 } }), reasons: BROAD };
    expect(pickByAuction([zero], NOON, 0.3)).toBe(zero);
    expect(pickByAuction([], NOON, 0.3)).toBeNull();
  });
});
