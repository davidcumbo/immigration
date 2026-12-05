import { describe, expect, it } from 'vitest';
import { placeMapHref } from './placeMapHref';

describe('placeMapHref', () => {
  it('prefers coordinates when both are valid', () => {
    expect(placeMapHref({
      placeName: 'Maputo',
      countryName: 'Moçambique',
      lat: -25.969248,
      lon: 32.573093,
    })).toBe('https://www.google.com/maps/search/?api=1&query=-25.969248%2C32.573093');
  });

  it('falls back to place and country search', () => {
    expect(placeMapHref({
      placeName: 'Maputo',
      countryName: 'Moçambique',
    })).toBe('https://www.google.com/maps/search/?api=1&query=Maputo%2C%20Mo%C3%A7ambique');
  });

  it('returns null without a place name or coordinates', () => {
    expect(placeMapHref({ placeName: '  ' })).toBeNull();
    expect(placeMapHref({ placeName: '', lat: 91, lon: 0 })).toBeNull();
  });
});
