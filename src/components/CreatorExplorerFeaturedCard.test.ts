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

  it('draws posts with PostCoverView / canvas / picked cover, Shorts with token cover', () => {
    expect(face).toContain('PostCoverView');
    expect(face).toContain('useCanvasEntry');
    expect(face).toContain('isPickedCover');
    expect(face).toContain("kind === 'short'");
    expect(face).toContain('shortMediaUrl');
    expect(face).toContain('posterPath');
    expect(face).toContain('thumbnailPath');
  });

  it('keeps creator and author avatars circular', () => {
    expect(page).toMatch(/Avatar[\s\S]*rounded-full/);
    expect(face).toMatch(/Avatar[\s\S]*rounded-full/);
    expect(page).toContain('overflow-hidden rounded-full');
    expect(face).toContain('overflow-hidden rounded-full');
  });
});
