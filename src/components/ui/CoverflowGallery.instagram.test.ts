import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const GALLERY = readFileSync(new URL('./CoverflowGallery.tsx', import.meta.url), 'utf8');
const CSS = readFileSync(new URL('./coverflowGallery.css', import.meta.url), 'utf8');
const COVERFLOW = readFileSync(new URL('../StoriesCoverflow.tsx', import.meta.url), 'utf8');

describe('Home stories coverflow — Instagram ring + label', () => {
  it('keeps the current avatar circle size (80 / 112)', () => {
    expect(CSS).toMatch(/--cf-w:\s*80px/);
    expect(CSS).toMatch(/--cf-h:\s*80px/);
    expect(CSS).toMatch(/--cf-w:\s*112px/);
    expect(CSS).toMatch(/--cf-h:\s*112px/);
  });

  it('draws Instagram gradient ring with a black/band gap and label under the circle', () => {
    expect(GALLERY).toContain('avatar-story-ring');
    expect(GALLERY).toContain('avatar-story-ring-gap');
    expect(GALLERY).toContain('avatar-story-ring-face');
    expect(GALLERY).toContain('cf-label');
    expect(GALLERY).not.toContain('cf-scrim');
    expect(GALLERY).not.toContain('textPath');
    expect(CSS).toMatch(/\.cf-label[\s\S]*?text-overflow:\s*ellipsis/);
    expect(CSS).toMatch(/\.cf-label[\s\S]*?white-space:\s*nowrap/);
    expect(CSS).toContain('height: calc(var(--cf-h) + var(--cf-label-gap) + var(--cf-label-h))');
  });

  it('wires author ids so unseen/seen rings follow opened stories', () => {
    expect(COVERFLOW).toContain('userId: story.user_id');
    expect(GALLERY).toContain('useStoryRingState');
    expect(GALLERY).toContain('avatar-story-ring--unseen');
    expect(GALLERY).toContain('avatar-story-ring--seen');
    expect(GALLERY).toContain('cf-avatar--sponsored');
  });
});
