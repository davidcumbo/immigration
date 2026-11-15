import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.join(process.cwd(), 'src');
const postCard = readFileSync(path.join(root, 'components/PostCard.tsx'), 'utf8');
const feed = readFileSync(path.join(root, 'components/Feed.tsx'), 'utf8');
const catalog = readFileSync(path.join(root, 'lib/canvas/catalog.ts'), 'utf8');
const storyText = readFileSync(path.join(root, 'components/StoryText.tsx'), 'utf8');

describe('Canvas display quality (Cloudflare optimizes delivery)', () => {
  it('keeps feed covers on preview, never thumb', () => {
    expect(catalog).toContain("FEED_CANVAS_TIER: CanvasVariantTier = 'preview'");
    expect(postCard).toContain('FEED_CANVAS_TIER');
    expect(postCard).toContain("variant === 'feed' ? FEED_CANVAS_TIER : 'preview'");
    expect(catalog).not.toContain("FEED_CANVAS_TIER: CanvasVariantTier = 'thumb'");
  });

  it('stories viewers use the full Canvas tier for sharpness', () => {
    expect(storyText).toContain('resolveVariantUrls(canvasEntry.full)');
    expect(storyText).not.toContain('resolveVariantUrls(canvasEntry.preview)');
    expect(storyText).not.toContain('resolveVariantUrls(canvasEntry.thumb)');
  });

  it('warms category shards and prefetches display-tier bytes for the visible feed', () => {
    expect(feed).toContain('warmCanvasEntries');
    expect(catalog).toContain('export function warmCanvasEntries');
    expect(catalog).toContain('export function prefetchCanvasImages');
    expect(catalog).toContain("force-cache");
  });
});
