import { describe, expect, it } from 'vitest';
import { normalizeCreatorExplorer, parseCreatorExplorerLimit } from './creatorExplorer';

describe('creator explorer feed', () => {
  it('caps the limit', () => {
    expect(parseCreatorExplorerLimit(new URL('https://x/api/feed/creator-explorer?limit=4'))).toBe(4);
    expect(parseCreatorExplorerLimit(new URL('https://x/api/feed/creator-explorer?limit=99'))).toBe(24);
  });

  it('keeps ranked creators and content, drops bad rows', () => {
    const out = normalizeCreatorExplorer({
      creators: [
        {
          id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          business_id: '44a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          full_name: 'Ana Specialist',
          username: 'ana',
          avatar_url: '/a.jpg',
          is_verified: true,
          booking_count: 12,
          companion_count: 40,
          content_views: 900,
        },
        { id: 'bad', booking_count: 1 },
      ],
      content: [
        {
          id: '54a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          kind: 'post',
          title: 'Visa tip',
          image_url: '/p.webp',
          video_url: null,
          views_count: 1200,
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          author_name: 'Ana Specialist',
          author_username: 'ana',
          author_avatar: '/a.jpg',
        },
        {
          id: '64a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          kind: 'weird',
          views_count: 9,
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
        },
      ],
    });
    expect(out.creators).toHaveLength(1);
    expect(out.creators[0]).toMatchObject({ booking_count: 12, is_verified: true });
    expect(out.content).toHaveLength(1);
    expect(out.content[0].kind).toBe('post');
  });
});
