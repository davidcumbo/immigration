import { describe, expect, it } from 'vitest';
import { normalizeVisitProofFaces, normalizeVisitSummary } from './profileVisitProof';

describe('profileVisitProof', () => {
  it('reads summary country_key for cache keys', () => {
    expect(normalizeVisitSummary({ count: 4, country_key: 'MZ,PT' })).toEqual({
      count: 4,
      countryKey: 'MZ,PT',
    });
  });

  it('keeps one face per country', () => {
    const faces = normalizeVisitProofFaces({
      faces: [
        {
          country_code: 'pt',
          user_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          avatar_url: '/media/a.jpg',
        },
        {
          country_code: 'PT',
          user_id: '45b3f6b5-f65c-4a50-ab5e-e6bcaf3ea5bd',
          avatar_url: '/media/b.jpg',
        },
      ],
    });
    expect(faces).toHaveLength(1);
    expect(faces[0]?.countryCode).toBe('PT');
  });
});
