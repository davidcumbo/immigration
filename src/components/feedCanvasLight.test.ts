import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

const root = path.join(process.cwd(), 'src');
const postCard = readFileSync(path.join(root, 'components/PostCard.tsx'), 'utf8');
const feed = readFileSync(path.join(root, 'components/Feed.tsx'), 'utf8');
const catalog = readFileSync(path.join(root, 'lib/canvas/catalog.ts'), 'utf8');

describe('the feed keeps Canvas covers light', () => {
  it('uses the thumb tier on feed cards, not the heavy preview', () => {
    expect(catalog).toContain("FEED_CANVAS_TIER: CanvasVariantTier = 'thumb'");
    expect(postCard).toContain('FEED_CANVAS_TIER');
    expect(postCard).toContain("variant === 'feed' ? FEED_CANVAS_TIER : 'preview'");
    expect(postCard).not.toMatch(/resolveCanvasUrl\(canvasEntry,\s*'preview'\)/);
  });

  it('warms category shards once for the visible feed, before each card asks alone', () => {
    expect(feed).toContain('warmCanvasEntries');
    expect(catalog).toContain('export function warmCanvasEntries');
  });
});
