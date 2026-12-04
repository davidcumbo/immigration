/**
 * Builders shared by the ad engine's tests. Not imported by any production module.
 */

import { DEFAULT_DELIVERY_CONFIG } from './inventory';
import type { AdInventory, AdUnit, AdViewer } from './types';

let next = 0;

/** A deterministic uuid-shaped id for test unit n. */
export function testId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

/** Partial nested targeting/advertiser so tests can omit new fields without rewriting every fixture. */
export type TestUnitOverrides = Omit<Partial<AdUnit>, 'targeting' | 'advertiser'> & {
  targeting?: Partial<AdUnit['targeting']>;
  advertiser?: Partial<AdUnit['advertiser']>;
};

export function testUnit(overrides: TestUnitOverrides = {}): AdUnit {
  next += 1;
  const id = overrides.id ?? testId(1000 + next);
  const { targeting: targetingOverride, advertiser: advertiserOverride, ...rest } = overrides;
  return {
    id,
    adSetId: overrides.adSetId ?? testId(2000 + next),
    advertiser: {
      id: testId(3000 + next),
      name: `Advertiser ${next}`,
      verified: true,
      avatarUrl: null,
      pageId: null,
      messageUserId: null,
      ...advertiserOverride,
    },
    format: 'IMAGE',
    objective: null,
    headline: 'Estude em Lisboa',
    body: null,
    cta: 'LEARN_MORE',
    destinationUrl: 'https://escola.example/cursos',
    destinationHost: 'escola.example',
    image: { url: '/media/ads/acc/img.webp', width: 1080, height: 1080 },
    video: null,
    placements: ['FEED'],
    billingEvent: 'CPM',
    bidCents: 500,
    frequencyCapPerDay: 3,
    targeting: {
      destinations: [],
      viewerCountries: [],
      languages: [],
      contexts: [],
      engagedPageIds: [],
      ...targetingOverride,
    },
    highRisk: false,
    preview: false,
    stats: { impressions: 0, clicks: 0 },
    pacing: null,
    openReports: 0,
    ...rest,
  };
}

export function testViewer(overrides: Partial<AdViewer> = {}): AdViewer {
  return {
    userId: 'viewer-1',
    country: 'PT',
    languages: ['pt', 'en'],
    destination: 'PT',
    minor: false,
    accountCreatedAt: '2025-01-01T00:00:00Z',
    engagedPageIds: [],
    ...overrides,
  };
}

export function testInventory(units: AdUnit[], config: Partial<AdInventory['config']> = {}, preview = false): AdInventory {
  return {
    generatedAt: '2026-10-04T10:00:00Z',
    preview,
    config: { ...DEFAULT_DELIVERY_CONFIG, ...config },
    units,
  };
}
