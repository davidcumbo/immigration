import { describe, expect, it } from 'vitest';
import { capitalCoords } from './geo/capitalCoords.generated';
import { capitalCoverSrc } from './geo/capitalCovers.generated';
import {
  COUNTRY_CAPITAL_LOCAL_COVERS,
  countryCapitalCoverSrc,
  countryCapitalLocalCoverSrc,
  normalizeWikimediaCoverUrl,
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

describe('normalizeWikimediaCoverUrl', () => {
  it('rewrites rejected 1600px thumbs onto a width Wikimedia serves', () => {
    const raw = 'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/41/Lisbon.jpg/1600px-Lisbon.jpg';
    expect(normalizeWikimediaCoverUrl(raw)).toBe(
      'https://upload.wikimedia.org/wikipedia/commons/thumb/4/41/Lisbon.jpg/1280px-Lisbon.jpg',
    );
  });
});

describe('capitalCoverSrc (Commons)', () => {
  it('maps each ISO to a Wikimedia photograph of that capital', () => {
    expect(capitalCoverSrc('AO')).toMatch(/wikimedia\.org/i);
    expect(capitalCoverSrc('AO')!.toLowerCase()).toMatch(/luanda/);
    expect(capitalCoverSrc('PT')!.toLowerCase()).toMatch(/lisbon|lisboa/);
    expect(capitalCoverSrc('CG')!.toLowerCase()).toMatch(/brazzaville/);
    expect(capitalCoverSrc('US')!.toLowerCase()).toMatch(/washington/);
    expect(capitalCoverSrc('GR')!.toLowerCase()).toMatch(/athens|acropolis/);
    expect(capitalCoverSrc('BR')!.toLowerCase()).toMatch(/planalto|bras[ií]lia|brasilia/);
  });

  it('never ships the 1600px width Wikimedia refuses (HTTP 400)', () => {
    expect(capitalCoverSrc('PT')).not.toMatch(/1600px-/);
    expect(capitalCoverSrc('AO')).toMatch(/1280px-/);
    expect(capitalCoverSrc('PT')).toMatch(/^https:\/\/upload\.wikimedia\.org\//);
  });

  it('never reuses Congo-Kinshasa for Congo-Brazzaville', () => {
    const cg = (capitalCoverSrc('CG') || '').toLowerCase();
    const cd = (capitalCoverSrc('CD') || '').toLowerCase();
    expect(cg).toMatch(/brazzaville/);
    expect(cg).not.toMatch(/kinshasa/);
    expect(cd).toMatch(/kinshasa|gombe|congo/);
  });
});

describe('countryCapitalCoverSrc', () => {
  it('prefers the Commons capital photograph over MapTiler', () => {
    const src = countryCapitalCoverSrc('AO', 'Luanda', { maptilerKey: 'test-maptiler-key' });
    expect(src).toMatch(/wikimedia\.org/i);
    expect(src).not.toContain('api.maptiler.com');
  });

  it('falls back to MapTiler at the capital when Commons has no still', () => {
    // AX has no Commons photo in the generated set.
    const src = countryCapitalCoverSrc('AX', 'Mariehamn', { maptilerKey: 'test-maptiler-key' });
    expect(src).toContain('api.maptiler.com/maps/satellite/static/');
    expect(src).toContain('key=test-maptiler-key');
  });

  it('falls back only to a curated local still for that country', () => {
    expect(countryCapitalLocalCoverSrc('AO')).toBe('/covers/cities-orla-luanda.webp');
    expect(countryCapitalLocalCoverSrc('PT')).toBe('/covers/places-praca-comercio-lisboa.webp');
    // Curated pool must not claim another country's landmark.
    expect(COUNTRY_CAPITAL_LOCAL_COVERS.CG).toBeUndefined();
    expect(COUNTRY_CAPITAL_LOCAL_COVERS.US).toBeUndefined();
    expect(COUNTRY_CAPITAL_LOCAL_COVERS.GR).toBeUndefined();
    expect(COUNTRY_CAPITAL_LOCAL_COVERS.BR).toBeUndefined();
  });

  it('returns null when there is no Commons, MapTiler key, or curated still', () => {
    // Pick a rare code with coords but no Commons entry and no local still.
    expect(countryCapitalLocalCoverSrc('AX')).toBeNull();
    expect(capitalCoverSrc('AX')).toBeNull();
    expect(countryCapitalCoverSrc('AX', 'Mariehamn', { maptilerKey: '' })).toBeNull();
  });
});
