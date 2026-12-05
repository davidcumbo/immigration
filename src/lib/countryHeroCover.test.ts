import { describe, expect, it } from 'vitest';
import { capitalCoords } from './geo/capitalCoords.generated';
import {
  COUNTRY_CAPITAL_LOCAL_COVERS,
  countryCapitalCoverSrc,
  countryCapitalLocalCoverSrc,
} from './countryHeroCover';

describe('capitalCoords', () => {
  it('points at the capital city, not the country centroid', () => {
    const ao = capitalCoords('AO');
    expect(ao).not.toBeNull();
    // Luanda is on the coast (~13°E), not the inland centroid (~18°E).
    expect(ao![1]).toBeGreaterThan(12);
    expect(ao![1]).toBeLessThan(14);
    expect(ao![0]).toBeGreaterThan(-10);
    expect(ao![0]).toBeLessThan(-8);

    const pt = capitalCoords('PT');
    expect(pt).not.toBeNull();
    expect(pt![0]).toBeGreaterThan(38);
    expect(pt![0]).toBeLessThan(39.5);
  });
});

describe('countryCapitalCoverSrc', () => {
  it('uses MapTiler at the capital when a key is provided', () => {
    const src = countryCapitalCoverSrc('AO', 'Luanda', { maptilerKey: 'test-maptiler-key' });
    expect(src).toContain('api.maptiler.com/maps/hybrid/static/');
    expect(src).toContain('13.23432');
    expect(src).toContain('-8.83682');
    expect(src).toContain('key=test-maptiler-key');
  });

  it('falls back only to a curated local still for that country', () => {
    expect(countryCapitalLocalCoverSrc('AO')).toBe('/covers/cities-orla-luanda.webp');
    expect(countryCapitalLocalCoverSrc('PT')).toBe('/covers/places-praca-comercio-lisboa.webp');
    expect(countryCapitalCoverSrc('AO', 'Luanda', { maptilerKey: '' })).toBe(
      COUNTRY_CAPITAL_LOCAL_COVERS.AO,
    );
  });

  it('returns null when there is no MapTiler key and no curated still — never another country', () => {
    expect(countryCapitalLocalCoverSrc('KE')).toBeNull();
    expect(countryCapitalCoverSrc('KE', 'Nairobi', { maptilerKey: '' })).toBeNull();
    expect(countryCapitalCoverSrc('KE', 'Nairobi', { maptilerKey: 'short' })).toBeNull();
  });
});
