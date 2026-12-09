import { describe, expect, it } from 'vitest';
import {
  AUDIO_MUTE_FILLS,
  AUDIO_POST_BACKGROUNDS,
  audioMuteTint,
  audioPostTint,
} from './audioPostTint';
import { WCAG_AA, contrastRatio, getSlidePalette } from './slideThemes';

describe('audioPostTint', () => {
  it('exposes more than 50 distinct face colours', () => {
    expect(AUDIO_POST_BACKGROUNDS.length).toBeGreaterThan(50);
    expect(new Set(AUDIO_POST_BACKGROUNDS.map((h) => h.toUpperCase())).size).toBe(
      AUDIO_POST_BACKGROUNDS.length,
    );
  });

  it('returns a stable palette for the same post id', () => {
    const a = audioPostTint('post-aaa');
    const b = audioPostTint('post-aaa');
    expect(a.background).toBe(b.background);
    expect(a.text).toBe(b.text);
  });

  it('spreads neighbouring posts across many colours', () => {
    const colours = new Set(
      Array.from({ length: AUDIO_POST_BACKGROUNDS.length * 4 }, (_, i) =>
        audioPostTint(`post-${i}-${i * 17}`).background.toUpperCase(),
      ),
    );
    expect(colours.size).toBeGreaterThan(40);
  });

  it('keeps AA contrast between face and ink for every background', () => {
    for (const hex of AUDIO_POST_BACKGROUNDS) {
      const tint = getSlidePalette(hex);
      expect(contrastRatio(tint.background, tint.text)).toBeGreaterThanOrEqual(WCAG_AA);
    }
  });

  it('gives each post a stable mute/speaker colour, hashed apart from the face', () => {
    expect(AUDIO_MUTE_FILLS.length).toBeGreaterThan(30);
    expect(audioMuteTint('post-aaa').background).toBe(audioMuteTint('post-aaa').background);
    const muteColours = new Set(
      Array.from({ length: AUDIO_MUTE_FILLS.length * 4 }, (_, i) =>
        audioMuteTint(`post-${i}-${i * 17}`).background.toUpperCase(),
      ),
    );
    expect(muteColours.size).toBeGreaterThan(20);
    for (const hex of AUDIO_MUTE_FILLS) {
      const tint = getSlidePalette(hex);
      expect(contrastRatio(tint.background, tint.text)).toBeGreaterThanOrEqual(WCAG_AA);
    }
  });
});
