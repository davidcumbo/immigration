import { describe, expect, it } from 'vitest';
import {
  MAPTILER_INTERACTIVE_STYLE,
  MAPTILER_STATIC_STYLE,
  SATELLITE_RASTER_ENHANCE,
  isPlatformPoiLayerId,
  maptilerStaticStillUrl,
  maptilerStyleUrl,
  platformPoiLayerIds,
  satelliteRasterLayerIds,
} from './maptilerPlatform';

describe('maptilerPlatform styles', () => {
  it('uses pure satellite for interactive and static (no baked POIs)', () => {
    expect(MAPTILER_INTERACTIVE_STYLE).toBe('satellite');
    expect(MAPTILER_STATIC_STYLE).toBe('satellite');
    expect(maptilerStyleUrl('satellite', 'key12345')).toContain('/maps/satellite/style.json?key=key12345');
    expect(SATELLITE_RASTER_ENHANCE.saturation).toBeGreaterThan(0);
    expect(SATELLITE_RASTER_ENHANCE.contrast).toBeGreaterThan(0);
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

  it('finds satellite raster layers to enhance', () => {
    expect(
      satelliteRasterLayerIds([
        { id: 'satellite', type: 'raster' },
        { id: 'place-city', type: 'symbol' },
        { id: 'MapTiler Satellite', type: 'raster' },
      ]),
    ).toEqual(['satellite', 'MapTiler Satellite']);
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
