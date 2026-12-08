import { describe, expect, it } from 'vitest';
import { shortFeedItemAsExplorerContent } from './shortExplorerTile';
import type { ShortFeedItem } from './shortsClient';

function sample(partial: Partial<ShortFeedItem> = {}): ShortFeedItem {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    business_page_id: '22222222-2222-4222-8222-222222222222',
    page_name: 'Maria Da Costa',
    page_logo_url: 'https://example.com/a.png',
    page_category: null,
    page_public_id: null,
    author_user_id: '33333333-3333-4333-8333-333333333333',
    caption: 'Olá mundo',
    category: null,
    language: null,
    duration_seconds: 12,
    width: 720,
    height: 1280,
    aspect_ratio: 0.56,
    playback_type: 'mp4',
    video_path: 'shorts/v.mp4',
    master_manifest_path: null,
    poster_path: 'shorts/p.webp',
    thumbnail_path: 'shorts/t.webp',
    likes_count: 3,
    comments_count: 1,
    shares_count: 0,
    saves_count: 0,
    views_count: 104,
    is_sponsored: false,
    published_at: null,
    viewer_liked: false,
    viewer_saved: false,
    viewer_following: false,
    score: 1,
    ...partial,
  };
}

describe('shortFeedItemAsExplorerContent', () => {
  it('maps a feed Short onto the explorer short tile fields', () => {
    const item = shortFeedItemAsExplorerContent(sample());
    expect(item).toEqual({
      id: '11111111-1111-4111-8111-111111111111',
      kind: 'short',
      title: 'Olá mundo',
      content: null,
      imageUrl: null,
      videoUrl: null,
      backgroundId: null,
      textAlign: null,
      verticalAlign: null,
      posterPath: 'shorts/p.webp',
      thumbnailPath: 'shorts/t.webp',
      slug: null,
      recommendYesCount: 0,
      engagementScore: 0,
      viewsCount: 104,
      authorId: '33333333-3333-4333-8333-333333333333',
      authorName: 'Maria Da Costa',
      authorUsername: '',
      authorAvatar: 'https://example.com/a.png',
    });
  });

  it('falls back to the page name when the caption is empty', () => {
    const item = shortFeedItemAsExplorerContent(sample({ caption: null }));
    expect(item.title).toBe('Maria Da Costa');
  });
});
