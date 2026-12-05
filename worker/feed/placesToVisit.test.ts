import { describe, expect, it } from 'vitest';
import {
  normalizePlacesToVisitRows,
  parsePlacesToVisitLimit,
} from './placesToVisit';

describe('parsePlacesToVisitLimit', () => {
  it('defaults and clamps', () => {
    expect(parsePlacesToVisitLimit(new URL('https://x/api/feed/places-to-visit'))).toBe(6);
    expect(parsePlacesToVisitLimit(new URL('https://x/?limit=3'))).toBe(3);
    expect(parsePlacesToVisitLimit(new URL('https://x/?limit=99'))).toBe(12);
    expect(parsePlacesToVisitLimit(new URL('https://x/?limit=0'))).toBe(1);
  });
});

describe('normalizePlacesToVisitRows', () => {
  it('keeps a country with places and proof avatars', () => {
    const rows = normalizePlacesToVisitRows({
      items: [{
        id: 'pt',
        country_code: 'pt',
        country_name: 'Portugal',
        reason: 'mutual_companions',
        place_total: 2,
        places: [
          {
            place_name: 'Lisboa',
            place_name_norm: 'lisboa',
            visit_count: 3,
            proof_avatars: ['/media/a.jpg', 'https://cdn.example/b.png'],
            proof_count: 4,
          },
          {
            place_name: 'Porto',
            place_name_norm: 'porto',
            visit_count: 1,
            proof_avatars: [],
            proof_count: 0,
          },
        ],
      }],
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]?.country_code).toBe('PT');
    expect(rows[0]?.places).toHaveLength(2);
    expect(rows[0]?.places[0]?.proof_avatars).toEqual(['/media/a.jpg', 'https://cdn.example/b.png']);
    expect(rows[0]?.places[0]?.lat).toBeNull();
    expect(rows[0]?.places[0]?.lon).toBeNull();
  });

  it('keeps place coordinates when present', () => {
    const rows = normalizePlacesToVisitRows({
      items: [{
        country_code: 'MZ',
        country_name: 'Moçambique',
        places: [{
          place_name: 'Maputo',
          place_name_norm: 'maputo',
          visit_count: 2,
          proof_avatars: [],
          proof_count: 0,
          lat: -25.9692,
          lon: 32.5731,
        }],
      }],
    });
    expect(rows[0]?.places[0]).toMatchObject({ lat: -25.9692, lon: 32.5731 });
  });

  it('drops countries without places or with bad codes', () => {
    expect(normalizePlacesToVisitRows({
      items: [
        { country_code: 'XXZ', places: [{ place_name: 'A', place_name_norm: 'a' }] },
        { country_code: 'FR', places: [] },
      ],
    })).toEqual([]);
  });
});
