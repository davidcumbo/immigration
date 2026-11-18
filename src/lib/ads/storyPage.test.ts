import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';
import { nextStoryPage, storyPageIndex } from './storyPage';

describe('one page step for stories and the ads between them', () => {
  it('steps one slide either way and stops at the ends', () => {
    expect(nextStoryPage(0, 1, 2)).toBe(1);
    expect(nextStoryPage(1, 1, 2)).toBe(2);
    expect(nextStoryPage(1, -1, 2)).toBe(0);
    expect(nextStoryPage(0, -1, 2)).toBeNull();
    expect(nextStoryPage(2, 1, 2)).toBeNull();
  });

  it('reads the slide the scroller is on', () => {
    expect(storyPageIndex(0, 800)).toBe(0);
    expect(storyPageIndex(799, 800)).toBe(1);
    expect(storyPageIndex(400, 800)).toBe(1);
    expect(storyPageIndex(10, 0)).toBeNull();
  });

  it('the viewer turns an ad with the same smooth scroll it uses for a story', () => {
    const lightbox = readSource('src/components/StoryLightbox.tsx');
    expect(lightbox).toContain('nextStoryPage(from, dir, lastSlot)');
    expect(lightbox).toContain("el.scrollTo({ top: next * height, behavior: 'smooth' })");
    expect(lightbox).not.toContain('beginStoryNav');
    expect(lightbox).not.toContain('crossesAd');
    expect(lightbox).toContain('if (turningTo.current !== null) return');
    expect(lightbox).toContain('const adFollowsVideo = onAd && adIsVideo && adVideoPlaying');
  });
});
