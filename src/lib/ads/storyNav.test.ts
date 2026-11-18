import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';
import { beginStoryNav, reportStoryScroll, storyNavAnchor, storyNavAt } from './storyNav';

describe('story page turns across a sponsored slide', () => {
  // Tray: story 0, ad 1, story 2. The failure was committing 0 or 2 while still crossing 1,
  // then snapping back there, so next and previous on the ad never stuck.
  const ad = storyNavAt(1);

  it('steps forward off the ad and ignores the story it is leaving', () => {
    const turning = beginStoryNav(ad, 1, 2);
    expect(turning).toEqual({ at: 1, target: 2 });
    expect(storyNavAnchor(turning!)).toBe(2);
    const mid = reportStoryScroll(turning!, 1);
    expect(mid.commit).toBe(false);
    expect(mid.nav.target).toBe(2);
    const arrived = reportStoryScroll(mid.nav, 2);
    expect(arrived).toEqual({ nav: { at: 2, target: null }, commit: true });
  });

  it('steps back onto the ad and does not commit the story beyond it', () => {
    const onNext = storyNavAt(2);
    const turning = beginStoryNav(onNext, -1, 2);
    expect(turning).toEqual({ at: 2, target: 1 });
    const past = reportStoryScroll(turning!, 0);
    expect(past.commit).toBe(false);
    expect(past.nav).toEqual(turning);
    const arrived = reportStoryScroll(turning!, 1);
    expect(arrived).toEqual({ nav: { at: 1, target: null }, commit: true });
  });

  it('a second press while the first turn is in flight steps one further', () => {
    const first = beginStoryNav(ad, 1, 3);
    const second = beginStoryNav(first!, 1, 3);
    expect(second).toEqual({ at: 2, target: 3 });
  });

  it('refuses to leave the tray', () => {
    expect(beginStoryNav(storyNavAt(0), -1, 2)).toBeNull();
    expect(beginStoryNav(storyNavAt(2), 1, 2)).toBeNull();
  });

  it('a free swipe commits each slide it reaches, including the ad', () => {
    let nav = storyNavAt(0);
    const ontoAd = reportStoryScroll(nav, 1);
    expect(ontoAd).toEqual({ nav: { at: 1, target: null }, commit: true });
    nav = ontoAd.nav;
    expect(reportStoryScroll(nav, 1).commit).toBe(false);
    expect(reportStoryScroll(nav, 2)).toEqual({ nav: { at: 2, target: null }, commit: true });
  });

  it('the viewer snaps to the turn destination and commits only when that slide is reached', () => {
    const lightbox = readSource('src/components/StoryLightbox.tsx');
    expect(lightbox).toContain('storyNavAnchor(navRef.current)');
    expect(lightbox).toContain('if (decision.commit) commitReached(decision.nav.at)');
    expect(lightbox).toMatch(/behavior: crossesAd \? 'auto' : 'smooth'/);
    expect(lightbox).toContain('const adFollowsVideo = onAd && adIsVideo && adVideoPlaying');
    const video = readSource('src/components/StoryVideo.tsx');
    expect(video).toContain('x > rect.width * 0.72');
  });
});
