import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const GALLERY = readFileSync(new URL('./CoverflowGallery.tsx', import.meta.url), 'utf8');
const CSS = readFileSync(new URL('./coverflowGallery.css', import.meta.url), 'utf8');
const COVERFLOW = readFileSync(new URL('../StoriesCoverflow.tsx', import.meta.url), 'utf8');

describe('Home stories coverflow — story ring + label', () => {
  it('keeps a mid equal-size avatar (64 / 88) with compact usernames', () => {
    expect(CSS).toMatch(/--cf-w:\s*64px/);
    expect(CSS).toMatch(/--cf-h:\s*64px/);
    expect(CSS).toMatch(/--cf-w:\s*88px/);
    expect(CSS).toMatch(/--cf-h:\s*88px/);
    expect(CSS).toMatch(/--cf-gap:\s*8px/);
    expect(CSS).toMatch(/--cf-label-h:\s*11px/);
    expect(CSS).toMatch(/\.cf-label[\s\S]*?font-size:\s*10px/);
    expect(GALLERY).toContain('FALLBACK_SIZE = { w: 64, h: 64 }');
  });

  it('draws story gradient ring with a black/band gap and label under the circle', () => {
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

  it('aligns every chip the same size in a flat horizontal row', () => {
    expect(CSS).toMatch(/\.cf-stage[\s\S]*?display:\s*flex/);
    expect(CSS).toMatch(/\.cf-stage[\s\S]*?overflow-x:\s*auto/);
    expect(CSS).toMatch(/\.cf-card[\s\S]*?flex:\s*0 0 var\(--cf-w\)/);
    expect(CSS).toContain('--cf-gap:');
    expect(CSS).not.toMatch(/scale\(0\.83\)/);
    expect(CSS).not.toMatch(/rotateY\(26deg\)/);
    expect(GALLERY).not.toContain('const SCALE');
    expect(GALLERY).not.toContain('const TILT');
  });

  it('matches the live-story row: mode-adaptive gap plate, ink labels, thin gradient rim', () => {
    expect(CSS).toMatch(/\.cf-avatar[\s\S]*?--color-background:\s*var\(--home-stories-band-bg/);
    expect(CSS).toMatch(/\.cf-avatar \.avatar-story-ring-gap[\s\S]*?background:\s*var\(--home-stories-band-bg/);
    expect(CSS).toMatch(/\.cf-label[\s\S]*?color:\s*var\(--color-foreground\)/);
    expect(CSS).toMatch(/--story-ring-width:\s*2px/);
    expect(CSS).toMatch(/--story-ring-gap:\s*2px/);
    expect(CSS).toContain('conic-gradient(');
  });

  it('wires author ids so unseen/seen rings follow opened stories', () => {
    expect(COVERFLOW).toContain('userId: story.user_id');
    expect(GALLERY).toContain('useStoryRingState');
    expect(GALLERY).toContain('avatar-story-ring--unseen');
    expect(GALLERY).toContain('avatar-story-ring--seen');
    expect(GALLERY).toContain('cf-avatar--sponsored');
  });
});
