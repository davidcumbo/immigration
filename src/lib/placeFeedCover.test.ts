import { describe, expect, it } from 'vitest';
import { PLACE_FEED_COVERS, placeFeedCoverSrc, placeFeedMapsStaticSrc } from './placeFeedCover';

describe('placeFeedCoverSrc', () => {
  it('returns a stable local cover for the same seed', () => {
    expect(PLACE_FEED_COVERS.length).toBeGreaterThan(4);
    const a = placeFeedCoverSrc('GT:guatemala');
    const b = placeFeedCoverSrc('GT:guatemala');
    expect(a).toBe(b);
    expect(a.startsWith('/covers/places-')).toBe(true);
  });

  it('spreads different seeds across the cover set', () => {
    const covers = new Set(
      ['GT', 'PT', 'BR', 'AO', 'FR', 'KE', 'JP', 'US'].map((code) => placeFeedCoverSrc(code)),
    );
    expect(covers.size).toBeGreaterThan(1);
  });
});

describe('placeFeedMapsStaticSrc', () => {
  it('builds a MapTiler satellite still when coordinates and key are present', () => {
    const src = placeFeedMapsStaticSrc({ lat: 14.6919, lon: -90.525, key: 'test-maptiler-key' });
    expect(src).toBe(
      'https://api.maptiler.com/maps/satellite/static/-90.525000,14.691900,12/960x720@2x.webp?key=test-maptiler-key',
    );
  });

  it('returns null without coordinates or without a usable key', () => {
    expect(placeFeedMapsStaticSrc({ lat: 14.6, lon: -90.5, key: '' })).toBeNull();
    expect(placeFeedMapsStaticSrc({ lat: 14.6, lon: -90.5, key: 'short' })).toBeNull();
    expect(placeFeedMapsStaticSrc({ lat: null, lon: -90.5, key: 'test-maptiler-key' })).toBeNull();
    expect(placeFeedMapsStaticSrc({ lat: 14.6, lon: null, key: 'test-maptiler-key' })).toBeNull();
  });
});
