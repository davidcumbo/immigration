import { describe, expect, it } from 'vitest';
import { mergeFeedAuthorStories } from './TurismoFeedCard';

describe('mergeFeedAuthorStories', () => {
  it('completes a feed fragment with the rest of the author sequence from the Worker', () => {
    const merged = mergeFeedAuthorStories(
      [
        {
          id: 's2',
          user_id: 'u1',
          media_url: '/s2.jpg',
          created_at: '2026-12-04T10:00:00Z',
          full_name: 'Janeth',
          avatar_url: '/avatar.jpg',
          reactions_count: 2,
          views_count: 7,
        },
        {
          id: 's1',
          user_id: 'u1',
          media_url: '/s1.jpg',
          created_at: '2026-12-04T09:00:00Z',
          full_name: 'Janeth',
          avatar_url: '/avatar.jpg',
          reactions_count: 1,
          views_count: 3,
        },
      ],
      [
        { id: 's8', user_id: 'u1', media_url: '/s8.jpg', created_at: '2026-12-04T16:00:00Z' },
        { id: 's7', user_id: 'u1', media_url: '/s7.jpg', created_at: '2026-12-04T15:00:00Z' },
        { id: 's6', user_id: 'u1', media_url: '/s6.jpg', created_at: '2026-12-04T14:00:00Z' },
        { id: 's5', user_id: 'u1', media_url: '/s5.jpg', created_at: '2026-12-04T13:00:00Z' },
        { id: 's4', user_id: 'u1', media_url: '/s4.jpg', created_at: '2026-12-04T12:00:00Z' },
        { id: 's3', user_id: 'u1', media_url: '/s3.jpg', created_at: '2026-12-04T11:00:00Z' },
        { id: 's2', user_id: 'u1', media_url: '/dup.jpg', created_at: '2026-12-04T10:00:00Z' },
      ],
    );

    expect(merged.map((story) => story.id)).toEqual(['s8', 's7', 's6', 's5', 's4', 's3', 's2', 's1']);
    expect(merged[0]).toMatchObject({ full_name: 'Janeth', avatar_url: '/avatar.jpg', reactions_count: 0, views_count: 0 });
    expect(merged[6]).toMatchObject({ media_url: '/s2.jpg', reactions_count: 2, views_count: 7 });
  });
});
