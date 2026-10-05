import { describe, expect, it } from 'vitest';
import { inNewUserGrace, matchAdUnit, matchSignals } from './targeting';
import { testUnit, testViewer } from './testFixtures';

const NO_CONTEXT = { contexts: [] as string[] };

describe('matchAdUnit', () => {
  it('matches an untargeted ad for anyone, and says so', () => {
    expect(matchAdUnit(testUnit(), testViewer(), NO_CONTEXT, 'FEED')).toEqual({ eligible: true, reasons: [{ kind: 'broad' }] });
  });

  it('never shows an ad on a placement it is not served on', () => {
    expect(matchAdUnit(testUnit({ placements: ['FEED'] }), testViewer(), NO_CONTEXT, 'STORIES')).toEqual({ eligible: false, why: 'placement' });
  });

  it('is OR within a dimension and AND across dimensions', () => {
    const unit = testUnit({ targeting: { destinations: ['PT', 'ES'], viewerCountries: [], languages: ['pt'], contexts: [] } });
    const match = matchAdUnit(unit, testViewer({ destination: 'ES', languages: ['pt'] }), NO_CONTEXT, 'FEED');
    expect(match).toEqual({ eligible: true, reasons: [{ kind: 'destination', country: 'ES' }, { kind: 'language', language: 'pt' }] });
    expect(matchAdUnit(unit, testViewer({ destination: 'FR', languages: ['pt'] }), NO_CONTEXT, 'FEED').eligible).toBe(false);
    expect(matchAdUnit(unit, testViewer({ destination: 'ES', languages: ['en'] }), NO_CONTEXT, 'FEED').eligible).toBe(false);
  });

  it('does not show a targeted ad when the reader signal is unknown', () => {
    const byCountry = testUnit({ targeting: { destinations: [], viewerCountries: ['PT'], languages: [], contexts: [] } });
    expect(matchAdUnit(byCountry, testViewer({ country: null }), NO_CONTEXT, 'FEED')).toEqual({ eligible: false, why: 'viewerCountry' });

    const byDestination = testUnit({ targeting: { destinations: ['PT'], viewerCountries: [], languages: [], contexts: [] } });
    expect(matchAdUnit(byDestination, testViewer({ destination: null }), NO_CONTEXT, 'FEED')).toEqual({ eligible: false, why: 'destination' });

    const byContext = testUnit({ targeting: { destinations: [], viewerCountries: [], languages: [], contexts: ['FLIGHTS'] } });
    expect(matchAdUnit(byContext, testViewer(), NO_CONTEXT, 'FEED')).toEqual({ eligible: false, why: 'context' });
    expect(matchAdUnit(byContext, testViewer(), { contexts: ['TOURISM', 'FLIGHTS'] }, 'FEED')).toEqual({
      eligible: true,
      reasons: [{ kind: 'context', context: 'FLIGHTS' }],
    });
  });

  it('matches viewer countries on Cloudflare country only', () => {
    const unit = testUnit({ targeting: { destinations: [], viewerCountries: ['FR'], languages: [], contexts: [] } });
    // Going to France is not being in France.
    expect(matchAdUnit(unit, testViewer({ country: 'PT', destination: 'FR' }), NO_CONTEXT, 'FEED').eligible).toBe(false);
    expect(matchAdUnit(unit, testViewer({ country: 'FR' }), NO_CONTEXT, 'FEED').eligible).toBe(true);
  });

  it('gives a known minor no high-risk ad and no destination targeting', () => {
    const minor = testViewer({ minor: true, destination: 'PT' });
    expect(matchAdUnit(testUnit({ highRisk: true }), minor, NO_CONTEXT, 'FEED')).toEqual({ eligible: false, why: 'minor' });
    const byDestination = testUnit({ targeting: { destinations: ['PT'], viewerCountries: [], languages: [], contexts: [] } });
    expect(matchAdUnit(byDestination, minor, NO_CONTEXT, 'FEED')).toEqual({ eligible: false, why: 'destination' });
    // Contextual ads stay available to them.
    const contextual = testUnit({ targeting: { destinations: [], viewerCountries: [], languages: [], contexts: ['TOURISM'] } });
    expect(matchAdUnit(contextual, minor, { contexts: ['TOURISM'] }, 'FEED').eligible).toBe(true);
  });
});

describe('inNewUserGrace', () => {
  const now = Date.parse('2026-10-04T10:00:00Z');
  it('holds ads back during an account first days', () => {
    expect(inNewUserGrace(testViewer({ accountCreatedAt: '2026-10-03T10:00:00Z' }), 3, now)).toBe(true);
    expect(inNewUserGrace(testViewer({ accountCreatedAt: '2026-09-30T10:00:00Z' }), 3, now)).toBe(false);
  });
  it('is off when the setting is 0 or the date is unknown', () => {
    expect(inNewUserGrace(testViewer({ accountCreatedAt: '2026-10-04T09:00:00Z' }), 0, now)).toBe(false);
    expect(inNewUserGrace(testViewer({ accountCreatedAt: null }), 3, now)).toBe(false);
  });
});

describe('matchSignals', () => {
  it('records which dimensions matched and the on-screen context — never the reader own values', () => {
    const signals = matchSignals([
      { kind: 'destination', country: 'PT' },
      { kind: 'language', language: 'pt' },
      { kind: 'context', context: 'FLIGHTS' },
    ]);
    expect(signals).toEqual({ matched: ['destination', 'language', 'context'], contexts: ['FLIGHTS'] });
    expect(JSON.stringify(signals)).not.toContain('PT');
  });

  it('records a search answer by its context only — never the country or the words searched', () => {
    const signals = matchSignals([{ kind: 'language', language: 'pt' }, { kind: 'search', context: 'STUDY_ABROAD', country: 'PT' }]);
    expect(signals).toEqual({ matched: ['language', 'search'], contexts: ['STUDY_ABROAD'] });
    expect(JSON.stringify(signals)).not.toContain('PT');
  });
});
