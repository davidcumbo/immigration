import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'CallVideo.tsx'), 'utf8');

describe('CallVideo Safari fit', () => {
  it('screen-share TrackVideo uses width-first contain (not inset fill + object-contain)', () => {
    expect(src).toContain('inset-x-0 top-1/2 w-full h-auto -translate-y-1/2');
    expect(src).toContain('object-contain');
    // Participant cameras stay cover-fill; only TrackVideo must avoid the collapsed recipe.
    expect(src).not.toMatch(/TrackVideo[\s\S]{0,400}inset-0 h-full w-full[^"']*object-contain/);
    expect(src).not.toContain("cn(VIDEO_CLASS, 'object-contain'");
  });

  it('participant cameras keep inset cover', () => {
    expect(src).toContain('inset-0 h-full w-full');
    expect(src).toContain('object-cover');
  });
});
