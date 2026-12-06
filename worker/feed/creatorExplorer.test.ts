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
          content: 'Bring the form',
          image_url: '/p.webp',
          video_url: null,
          background_id: 'portugal-lisboa',
          text_align: 'center',
          vertical_align: 'center',
          views_count: 1200,
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          author_name: 'Ana Specialist',
          author_username: 'ana',
          author_avatar: '/a.jpg',
        },
        {
          id: '74a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          kind: 'short',
          title: 'Clip',
          poster_path: 'shorts/thumbnails/s1/poster.webp',
          thumbnail_path: 'shorts/thumbnails/s1/thumb.webp',
          views_count: 80,
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          author_name: 'Ana Specialist',
          author_username: 'ana',
          author_avatar: '/a.jpg',
        },
        {
          id: '94a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          kind: 'article',
          title: 'Path to stay',
          content: 'How to prepare',
          image_url: '/covers/article.webp',
          slug: 'path-to-stay',
          recommend_yes_count: 7,
          engagement_score: 7,
          views_count: 7,
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          author_name: 'Ana Specialist',
          author_username: 'ana',
          author_avatar: '/a.jpg',
        },
        {
          id: 'b4a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          kind: 'video',
          title: 'Airport tip',
          video_url: '/watch?v=abc',
          engagement_score: 15,
          views_count: 200,
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          author_name: 'Ana Specialist',
          author_username: 'ana',
          author_avatar: '/a.jpg',
        },
        {
          id: 'a4a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          kind: 'article',
          title: 'No slug',
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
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
    expect(out.content).toHaveLength(4);
    expect(out.content[0]).toMatchObject({
      kind: 'post',
      background_id: 'portugal-lisboa',
      text_align: 'center',
      content: 'Bring the form',
    });
    expect(out.content[1]).toMatchObject({
      kind: 'short',
      poster_path: 'shorts/thumbnails/s1/poster.webp',
      thumbnail_path: 'shorts/thumbnails/s1/thumb.webp',
    });
    expect(out.content[2]).toMatchObject({
      kind: 'article',
      slug: 'path-to-stay',
      recommend_yes_count: 7,
    });
    expect(out.content[3]).toMatchObject({
      kind: 'video',
      video_url: '/watch?v=abc',
      engagement_score: 15,
    });
  });
});
