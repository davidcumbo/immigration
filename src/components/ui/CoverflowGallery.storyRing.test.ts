import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const GALLERY = readFileSync(new URL('./CoverflowGallery.tsx', import.meta.url), 'utf8');
const CSS = readFileSync(new URL('./coverflowGallery.css', import.meta.url), 'utf8');
const COVERFLOW = readFileSync(new URL('../StoriesCoverflow.tsx', import.meta.url), 'utf8');

describe('Home stories coverflow — story ring + label', () => {
  it('uses a smaller avatar circle so ~5 chips fit and rings clear the status bar', () => {
    expect(CSS).toMatch(/--cf-w:\s*58px/);
    expect(CSS).toMatch(/--cf-h:\s*58px/);
    expect(CSS).toMatch(/--cf-w:\s*80px/);
    expect(CSS).toMatch(/--cf-h:\s*80px/);
    expect(GALLERY).toContain('FALLBACK_SIZE = { w: 58, h: 58 }');
  });

  it('keeps the coverflow spring slide with a tighter neighbour pitch', () => {
    expect(GALLERY).toContain('const SPREAD = [0, 0.64, 1.12, 1.52, 1.85]');
    expect(GALLERY).toContain('const SCALE = [1, 0.88, 0.74, 0.60, 0.5]');
    expect(GALLERY).toContain('const TILT = 26');
    expect(GALLERY).toContain('type: \'spring\'');
    expect(CSS).toMatch(/\.cf-card[\s\S]*?position:\s*absolute/);
    expect(CSS).toMatch(/\.cf-card--s1l[\s\S]*?0\.64/);
  });

  it('draws story gradient ring with a band gap and label under the circle', () => {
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
