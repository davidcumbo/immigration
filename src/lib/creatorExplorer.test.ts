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
          poster_path: 'shorts/thumbnails/s1/poster.webp',
          thumbnail_path: 'shorts/thumbnails/s1/thumb.webp',
          views_count: 50,
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          author_name: 'Ana',
          author_username: 'ana',
          author_avatar: '/a.jpg',
        },
        {
          id: '64a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          kind: 'post',
          title: 'Visa tip',
          content: 'Bring the form',
          background_id: 'portugal-lisboa',
          text_align: 'left',
          vertical_align: 'top',
          image_url: '/covers/picked.webp',
          engagement_score: 42,
          views_count: 90,
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          author_name: 'Ana',
          author_username: 'ana',
          author_avatar: '/a.jpg',
        },
        {
          id: '74a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          kind: 'article',
          title: 'Path to stay',
          content: 'How to prepare',
          image_url: '/covers/article.webp',
          slug: 'path-to-stay',
          recommend_yes_count: 7,
          engagement_score: 7,
          views_count: 7,
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          author_name: 'Ana',
          author_username: 'ana',
          author_avatar: '/a.jpg',
        },
        {
          id: '94a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          kind: 'video',
          title: 'Airport tip',
          video_url: '/watch?v=abc',
          engagement_score: 15,
          views_count: 200,
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          author_name: 'Ana',
          author_username: 'ana',
          author_avatar: '/a.jpg',
        },
        {
          id: '84a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
          kind: 'article',
          title: 'Missing slug',
          author_id: '34a2f6b5-f65c-4a50-ab5e-e6bcaf3ea5bc',
        },
      ],
    });
    expect(out.creators[0]).toMatchObject({
      fullName: 'Ana',
      bookingCount: 8,
      isVerified: true,
    });
    expect(out.content[0]).toMatchObject({
      kind: 'short',
      viewsCount: 50,
      posterPath: 'shorts/thumbnails/s1/poster.webp',
      thumbnailPath: 'shorts/thumbnails/s1/thumb.webp',
    });
    expect(out.content[1]).toMatchObject({
      kind: 'post',
      backgroundId: 'portugal-lisboa',
      textAlign: 'left',
      verticalAlign: 'top',
      content: 'Bring the form',
      engagementScore: 42,
    });
    expect(out.content[2]).toMatchObject({
      kind: 'article',
      slug: 'path-to-stay',
      recommendYesCount: 7,
    });
    expect(out.content[3]).toMatchObject({
      kind: 'video',
      engagementScore: 15,
      videoUrl: '/watch?v=abc',
    });
    expect(out.content).toHaveLength(4);
  });

  it('exports a column cap of 5', async () => {
    const { CREATOR_EXPLORER_COLUMN_LIMIT } = await import('./creatorExplorer');
    expect(CREATOR_EXPLORER_COLUMN_LIMIT).toBe(5);
  });

  it('returns empty lists on garbage', () => {
    expect(normalizeCreatorExplorer(null)).toEqual({ creators: [], content: [] });
  });
});
