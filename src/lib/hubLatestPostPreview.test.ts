import { describe, expect, it } from 'vitest';
import { hubLatestPostPreview } from './hubLatestPostPreview';
import type { HubAnalyticsLatestPost } from './professionalHub';

function post(partial: Partial<HubAnalyticsLatestPost>): HubAnalyticsLatestPost {
  return {
    id: 'p1',
    title: null,
    content: null,
    image_url: null,
    youtube_url: null,
    background_id: null,
    created_at: '2026-12-06T10:00:00.000Z',
    likes_count: 0,
    comments_count: 0,
    views_count: 0,
    ...partial,
  };
}

describe('hubLatestPostPreview', () => {
  it('prefers the post image when present', () => {
    expect(hubLatestPostPreview(post({ image_url: '/media/posts/a.webp', youtube_url: 'https://youtu.be/dQw4w9WgXcQ' }))).toEqual({
      kind: 'image',
      src: '/media/posts/a.webp',
    });
  });

  it('uses the lightweight external video still when there is no image', () => {
    expect(hubLatestPostPreview(post({ youtube_url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }))).toEqual({
      kind: 'video',
      src: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg',
      srcSet: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/mqdefault.jpg 320w, https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg 480w',
    });
  });

  it('paints a CSS-only legacy text ground without fetching the Canvas catalog', () => {
    const preview = hubLatestPostPreview(post({ background_id: 'violet', content: 'hello' }));
    expect(preview?.kind).toBe('background');
    if (preview?.kind === 'background') {
      expect(preview.css).toContain('linear-gradient');
    }
  });

  it('falls back to a short text tile instead of an empty media box', () => {
    expect(hubLatestPostPreview(post({ content: 'The link goes!!!' }))).toEqual({
      kind: 'text',
      excerpt: 'The link goes!!!',
    });
  });

  it('returns a Short cover preview with poster paths', () => {
    expect(hubLatestPostPreview(post({
      id: 'short-1',
      kind: 'short',
      content: 'Elefantes na zona do Dinge',
      poster_path: 'shorts/thumbnails/short-1/poster.webp',
      thumbnail_path: 'shorts/thumbnails/short-1/thumb.webp',
    }))).toEqual({
      kind: 'short',
      shortId: 'short-1',
      posterPath: 'shorts/thumbnails/short-1/poster.webp',
      thumbnailPath: 'shorts/thumbnails/short-1/thumb.webp',
      excerpt: 'Elefantes na zona do Dinge',
    });
  });

  it('returns null when there is nothing to preview', () => {
    expect(hubLatestPostPreview(null)).toBeNull();
    expect(hubLatestPostPreview(post({}))).toBeNull();
  });
});
