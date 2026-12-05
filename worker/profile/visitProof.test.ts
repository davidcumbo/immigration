import { describe, expect, it } from 'vitest';
import { normalizeVisitProof, normalizeVisitSummary } from './visitProof';

describe('visitProof normalize', () => {
  it('keeps one face per country with a usable avatar', () => {
    const out = normalizeVisitProof({
      country_key: 'MZ,PT',
      faces: [
        {
          country_code: 'mz',
          user_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          avatar_url: '/media/a.jpg',
        },
        {
          country_code: 'MZ',
          user_id: '45b3f6b5-f65c-4a50-ab5e-e6bcaf3ea5bd',
          avatar_url: '/media/b.jpg',
        },
        {
          country_code: 'PT',
          user_id: '56c4f6b5-f65c-4a50-ab5e-e6bcaf3ea5be',
          avatar_url: 'https://cdn.example/c.png',
        },
        {
          country_code: 'ZA',
          user_id: 'not-uuid',
          avatar_url: '/media/z.jpg',
        },
      ],
    });
    expect(out.country_key).toBe('MZ,PT');
    expect(out.faces).toHaveLength(2);
    expect(out.faces[0]).toMatchObject({ country_code: 'MZ', avatar_url: '/media/a.jpg' });
    expect(out.faces[1]).toMatchObject({ country_code: 'PT' });
  });

  it('reads summary count and country_key', () => {
    expect(normalizeVisitSummary({ count: 3, country_key: 'AO,MZ' })).toEqual({
      count: 3,
      country_key: 'AO,MZ',
    });
    expect(normalizeVisitSummary(7)).toEqual({ count: 7, country_key: '' });
  });
});
