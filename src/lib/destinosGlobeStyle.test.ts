import { describe, expect, it } from 'vitest';
import { declutterGlobeLayerIds, isDeclutterGlobeLayerId } from './destinosGlobeStyle';

describe('isDeclutterGlobeLayerId', () => {
  it('hides POI and transit pin layers', () => {
    expect(isDeclutterGlobeLayerId('poi')).toBe(true);
    expect(isDeclutterGlobeLayerId('poi-tourism')).toBe(true);
    expect(isDeclutterGlobeLayerId('Airport')).toBe(true);
    expect(isDeclutterGlobeLayerId('Transit')).toBe(true);
    expect(isDeclutterGlobeLayerId('housenumber')).toBe(true);
  });

  it('keeps place / country labels that orient the globe', () => {
    expect(isDeclutterGlobeLayerId('place-city')).toBe(false);
    expect(isDeclutterGlobeLayerId('place-country')).toBe(false);
    expect(isDeclutterGlobeLayerId('water-name')).toBe(false);
    expect(isDeclutterGlobeLayerId('satellite')).toBe(false);
  });
});

describe('declutterGlobeLayerIds', () => {
  it('returns only the dirty layer ids', () => {
    expect(
      declutterGlobeLayerIds([
        { id: 'satellite' },
        { id: 'poi' },
        { id: 'place-city' },
        { id: 'Transit' },
      ]),
    ).toEqual(['poi', 'Transit']);
  });
});
