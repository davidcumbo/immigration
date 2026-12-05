import { describe, expect, it } from 'vitest';
import {
  MAPTILER_INTERACTIVE_STYLE,
  MAPTILER_STATIC_STYLE,
  isPlatformPoiLayerId,
  maptilerStaticStillUrl,
  maptilerStyleUrl,
  platformPoiLayerIds,
} from './maptilerPlatform';

describe('maptilerPlatform styles', () => {
  it('keeps interactive hybrid and static satellite (no baked POIs)', () => {
    expect(MAPTILER_INTERACTIVE_STYLE).toBe('hybrid');
    expect(MAPTILER_STATIC_STYLE).toBe('satellite');
    expect(maptilerStyleUrl('hybrid', 'key12345')).toContain('/maps/hybrid/style.json?key=key12345');
    expect(
      maptilerStaticStillUrl({
        style: MAPTILER_STATIC_STYLE,
        lon: -90.525,
        lat: 14.6919,
        zoom: 12,
        width: 960,
        height: 720,
        key: 'key12345',
      }),
    ).toBe(
      'https://api.maptiler.com/maps/satellite/static/-90.525000,14.691900,12/960x720@2x.webp?key=key12345',
    );
  });
});

describe('isPlatformPoiLayerId', () => {
  it('hides POI / amenity / transit pin layers everywhere', () => {
    expect(isPlatformPoiLayerId('poi')).toBe(true);
    expect(isPlatformPoiLayerId('poi-tourism')).toBe(true);
    expect(isPlatformPoiLayerId('Amenity')).toBe(true);
    expect(isPlatformPoiLayerId('Airport')).toBe(true);
    expect(isPlatformPoiLayerId('Transit')).toBe(true);
    expect(isPlatformPoiLayerId('restaurant')).toBe(true);
    expect(isPlatformPoiLayerId('housenumber')).toBe(true);
  });

  it('keeps place / country / water labels', () => {
    expect(isPlatformPoiLayerId('place-city')).toBe(false);
    expect(isPlatformPoiLayerId('place-country')).toBe(false);
    expect(isPlatformPoiLayerId('water-name')).toBe(false);
    expect(isPlatformPoiLayerId('satellite')).toBe(false);
  });
});

describe('platformPoiLayerIds', () => {
  it('returns only dirty layer ids', () => {
    expect(
      platformPoiLayerIds([
        { id: 'satellite' },
        { id: 'poi' },
        { id: 'place-city' },
        { id: 'Transit' },
      ]),
    ).toEqual(['poi', 'Transit']);
  });
});
