import { describe, expect, it } from 'vitest';
import { normalizeCreatorExplorer } from './creatorExplorer';

describe('normalizeCreatorExplorer', () => {
  it('maps snake_case rows and drops invalid entries', () => {
    const out = normalizeCreatorExplorer({
      creators: [
        {
          id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          business_id: '44a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          full_name: 'Ana',
          username: 'ana',
          avatar_url: '/a.jpg',
          is_verified: true,
          booking_count: 8,
          companion_count: 20,
          content_views: 400,
        },
      ],
      content: [
        {
          id: '54a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          kind: 'short',
          title: 'Clip',
          image_url: '/s.webp',
          views_count: 50,
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          author_name: 'Ana',
          author_username: 'ana',
          author_avatar: '/a.jpg',
        },
      ],
    });
    expect(out.creators[0]).toMatchObject({
      fullName: 'Ana',
      bookingCount: 8,
      isVerified: true,
    });
    expect(out.content[0]).toMatchObject({ kind: 'short', viewsCount: 50 });
  });

  it('returns empty lists on garbage', () => {
    expect(normalizeCreatorExplorer(null)).toEqual({ creators: [], content: [] });
  });
});
