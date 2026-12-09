import { describe, expect, it } from 'vitest';
import { audioPostTint } from './audioPostTint';
import { SLIDE_THEMES, WCAG_AA, contrastRatio } from './slideThemes';

describe('audioPostTint', () => {
  it('returns a stable palette for the same post id', () => {
    const a = audioPostTint('post-aaa');
    const b = audioPostTint('post-aaa');
    expect(a.background).toBe(b.background);
    expect(a.text).toBe(b.text);
  });

  it('spreads neighbouring posts across the slide palette', () => {
    const colours = new Set(
      Array.from({ length: SLIDE_THEMES.length * 3 }, (_, i) =>
        audioPostTint(`post-${i}`).background,
      ),
    );
    expect(colours.size).toBeGreaterThan(1);
  });

  it('keeps AA contrast between face and ink', () => {
    for (const theme of SLIDE_THEMES) {
      const tint = audioPostTint(`id-for-${theme.key}`);
      expect(contrastRatio(tint.background, tint.text)).toBeGreaterThanOrEqual(WCAG_AA);
    }
  });
});
