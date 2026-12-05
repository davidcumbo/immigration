import { describe, expect, it } from 'vitest';
import {
  groupVisitsByCountry,
  parseCheckInBody,
  parseProfileIdQuery,
  parseReverseGeocode,
  placeNameFromAddress,
  type ProfileVisitRow,
} from './visits';

describe('parseProfileIdQuery', () => {
  it('accepts a uuid and capped limit', () => {
    const url = new URL('https://x/api/profile/visits?id=34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc&limit=10');
    expect(parseProfileIdQuery(url)).toEqual({
      id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
      limit: 10,
    });
  });

  it('refuses a bad id or oversize limit', () => {
    expect(parseProfileIdQuery(new URL('https://x/api/profile/visits?id=nope'))).toBeNull();
    expect(parseProfileIdQuery(new URL('https://x/api/profile/visits?id=34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc&limit=9999'))).toBeNull();
  });
});

describe('parseCheckInBody', () => {
  it('accepts finite coords and rounds them', () => {
    expect(parseCheckInBody({ lat: 38.72231234, lon: -9.13911234 })).toEqual({
      lat: 38.722312,
      lon: -9.139112,
    });
  });

  it('refuses out-of-range and non-numbers', () => {
    expect(parseCheckInBody({ lat: 91, lon: 0 })).toBeNull();
    expect(parseCheckInBody({ lat: 'x', lon: 0 })).toBeNull();
    expect(parseCheckInBody(null)).toBeNull();
  });
});

describe('reverse geocode parsing', () => {
  it('reads country and a place label from the address', () => {
    const parsed = parseReverseGeocode({
      name: '',
      display_name: 'Praça do Comércio, Lisboa, Portugal',
      address: {
        city: 'Lisboa',
        country: 'Portugal',
        country_code: 'pt',
      },
    });
    expect(parsed).toEqual({
      placeName: 'Lisboa',
      countryCode: 'PT',
      countryName: 'Portugal',
    });
  });

  it('prefers the named feature when present', () => {
    expect(placeNameFromAddress({ tourism: 'Torre de Belém', city: 'Lisboa' }, 'x')).toBe('Torre de Belém');
  });

  it('refuses a payload without an ISO country', () => {
    expect(parseReverseGeocode({ address: { country: 'Portugal' } })).toBeNull();
  });
});

describe('groupVisitsByCountry', () => {
  it('keeps first-seen country order and nests places', () => {
    const rows: ProfileVisitRow[] = [
      {
        id: '1', place_name: 'Lisboa', country_code: 'PT', country_name: 'Portugal',
        lat: 1, lon: 2, visited_at: '2026-01-01T00:00:00Z',
      },
      {
        id: '2', place_name: 'Madrid', country_code: 'ES', country_name: 'Spain',
        lat: 3, lon: 4, visited_at: '2026-01-02T00:00:00Z',
      },
      {
        id: '3', place_name: 'Porto', country_code: 'PT', country_name: 'Portugal',
        lat: 5, lon: 6, visited_at: '2026-01-03T00:00:00Z',
      },
    ];
    const groups = groupVisitsByCountry(rows);
    expect(groups.map((g) => g.code)).toEqual(['PT', 'ES']);
    expect(groups[0].places.map((p) => p.place_name)).toEqual(['Lisboa', 'Porto']);
  });
});
