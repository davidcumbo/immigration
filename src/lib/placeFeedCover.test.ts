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
  it('stays null until Maps Static is entitled (CSP + key)', () => {
    expect(placeFeedMapsStaticSrc({ lat: 14.6, lon: -90.5, key: 'x' })).toBeNull();
    expect(placeFeedMapsStaticSrc({ lat: null, lon: null })).toBeNull();
  });
});
