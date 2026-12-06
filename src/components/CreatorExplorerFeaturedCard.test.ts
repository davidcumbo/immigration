import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

describe('CreatorExplorerFeaturedCard', () => {
  const face = readFileSync(new URL('./CreatorExplorerFeaturedCard.tsx', import.meta.url), 'utf8');
  const page = readFileSync(new URL('../pages/CreatorExplorerPage.tsx', import.meta.url), 'utf8');

  it('keeps the existing featured tile size (w-40 · aspect 3/4)', () => {
    expect(page).toContain('w-40 shrink-0');
    expect(face).toContain('aspect-[3/4]');
    expect(face).not.toContain('aspect-[4/5]');
    expect(face).not.toContain('aspect-[9/16]');
  });

  it('draws posts with PostCoverView / canvas / picked cover, Shorts with token cover, articles with cover', () => {
    expect(face).toContain('PostCoverView');
    expect(face).toContain('useCanvasEntry');
    expect(face).toContain('isPickedCover');
    expect(face).toContain("kind === 'short'");
    expect(face).toContain("kind === 'article'");
    expect(face).toContain('BookOpen');
    expect(face).toContain('ThumbsUp');
    expect(face).toContain('recommendYesCount');
    expect(face).toContain('engagementScore');
    expect(face).toContain('shortMediaUrl');
    expect(face).toContain('posterPath');
    expect(face).toContain('thumbnailPath');
  });

  it('opens articles on /blog/:slug from the explorer page', () => {
    expect(page).toContain('/blog/');
    expect(page).toContain("kind === 'article'");
    expect(page).toContain('item.slug');
  });

  it('shows articles, posts, videos and Shorts as separate content columns (max 5 each)', () => {
    expect(page).toContain('creatorExplorerArticles');
    expect(page).toContain('creatorExplorerPosts');
    expect(page).toContain('creatorExplorerVideos');
    expect(page).toContain('creatorExplorerShorts');
    expect(page).toContain('CREATOR_EXPLORER_COLUMN_LIMIT');
    expect(page).toContain("kind === 'article'");
    expect(page).toContain("kind === 'post'");
    expect(page).toContain("kind === 'video'");
    expect(page).toContain("kind === 'short'");
    expect(page).toContain('creator-explorer-articles');
    expect(page).toContain('creator-explorer-posts');
    expect(page).toContain('creator-explorer-videos');
    expect(page).toContain('creator-explorer-shorts');
  });

  it('prefers the external-video still for video tiles', () => {
    expect(face).toContain("kind === 'video'");
    expect(face).toContain('isVideo && videoId');
    expect(face).toContain('externalVideoStill');
  });

  it('keeps creator and author avatars circular', () => {
    expect(page).toMatch(/Avatar[\s\S]*rounded-full/);
    expect(face).toMatch(/Avatar[\s\S]*rounded-full/);
    expect(page).toContain('overflow-hidden rounded-full');
    expect(face).toContain('overflow-hidden rounded-full');
  });
});
