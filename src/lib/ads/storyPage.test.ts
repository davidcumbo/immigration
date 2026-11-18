import { describe, expect, it } from 'vitest';
import { readSource } from '../../test/readSource';
import {
  applyPageCommands,
  beginPageTurn,
  finishPageTurn,
  releasePageTurn,
  reportPageScroll,
  snapPage,
  storyPageAt,
  storySeamCubes,
  turnTo,
  flickPageDir,
  fingerLanding,
  fingerTravelTop,
  type PageCommand,
  type PageScrollElement,
  type PageTurn,
} from './storyPage';

const HEIGHT = 800;

function writes(commands: readonly PageCommand[]): PageCommand[] {
  return commands.filter((command) => command.type === 'scroll' || command.type === 'stop');
}

function fake(height = HEIGHT, top = 0): PageScrollElement & { calls: { top: number; behavior?: string }[] } {
  const el = {
    scrollTop: top,
    style: { scrollSnapType: '' },
    calls: [] as { top: number; behavior?: string }[],
    scrollTo(options: { top: number; behavior?: 'smooth' | 'auto' }) {
      this.calls.push(options);
      this.scrollTop = options.top;
    },
  };
  void height;
  return el;
}

describe('one page turn, shared by a story and the ad beside it', () => {
  it('steps onto the ad with a single smooth scroll and turns snap off', () => {
    const started = beginPageTurn(storyPageAt(0), 1, 2, HEIGHT, 0);
    expect(started.page).toEqual({ at: 0, dest: 1, seating: false });
    expect(started.commands).toEqual([
      { type: 'snap', on: false },
      { type: 'scroll', top: HEIGHT, behavior: 'smooth' },
    ]);
    expect(writes(started.commands)).toHaveLength(1);
  });

  it('ignores every position crossed on the way, including the story it left', () => {
    let page = beginPageTurn(storyPageAt(0), 1, 2, HEIGHT, 0).page;
    const crossed = [0, 40, 399, 400, 700, 790];
    const issued: PageCommand[] = [];
    for (const top of crossed) {
      const report = reportPageScroll(page, top, HEIGHT);
      page = report.page;
      issued.push(...report.commands);
    }
    expect(page).toEqual({ at: 0, dest: 1, seating: false });
    expect(issued).toEqual([]);
    expect(snapPage(page, 700, HEIGHT)).toEqual([]);
    const early = finishPageTurn(page, 700, HEIGHT);
    const again = finishPageTurn(early.page, 700, HEIGHT);
    expect(writes(early.commands)).toEqual([{ type: 'scroll', top: HEIGHT, behavior: 'auto' }]);
    expect(again.commands).toEqual([]);
    expect(again.page.dest).toBe(1);
  });

  it('commits the ad only when the scroller is on it, without scrolling again', () => {
    const moving = beginPageTurn(storyPageAt(0), 1, 2, HEIGHT, 0).page;
    const landed = reportPageScroll(moving, HEIGHT, HEIGHT);
    expect(landed.page).toEqual({ at: 1, dest: null, seating: false });
    expect(landed.commands).toEqual([{ type: 'snap', on: true }]);
    expect(writes(landed.commands)).toEqual([]);
    expect(reportPageScroll(landed.page, HEIGHT, HEIGHT).commands).toEqual([]);
    expect(finishPageTurn(landed.page, HEIGHT, HEIGHT).commands).toEqual([]);
  });

  it('goes back from the ad to the story before it, then forward again', () => {
    const onAd = storyPageAt(1);
    const back = beginPageTurn(onAd, -1, 2, HEIGHT, HEIGHT);
    expect(back.page.dest).toBe(0);
    expect(writes(back.commands)).toEqual([{ type: 'scroll', top: 0, behavior: 'smooth' }]);
    const story = reportPageScroll(back.page, 0, HEIGHT).page;
    expect(story.at).toBe(0);
    const forward = beginPageTurn(story, 1, 2, HEIGHT, 0);
    const ad = reportPageScroll(forward.page, HEIGHT, HEIGHT).page;
    expect(ad.at).toBe(1);
    const onward = beginPageTurn(ad, 1, 2, HEIGHT, HEIGHT);
    expect(onward.page.dest).toBe(2);
    expect(writes(onward.commands)).toEqual([{ type: 'scroll', top: HEIGHT * 2, behavior: 'smooth' }]);
  });

  it('a second press while the first turn is moving retargets once, from the destination', () => {
    const first = beginPageTurn(storyPageAt(0), 1, 3, HEIGHT, 0);
    const second = beginPageTurn(first.page, 1, 3, HEIGHT, 120);
    expect(second.page).toEqual({ at: 1, dest: 2, seating: false });
    expect(writes(second.commands)).toEqual([{ type: 'scroll', top: HEIGHT * 2, behavior: 'smooth' }]);
    const mid = reportPageScroll(second.page, HEIGHT, HEIGHT);
    expect(mid.commands).toEqual([]);
    expect(mid.page.dest).toBe(2);
  });

  it('does not leave the tray', () => {
    expect(beginPageTurn(storyPageAt(0), -1, 2, HEIGHT, 0).commands).toEqual([]);
    expect(beginPageTurn(storyPageAt(2), 1, 2, HEIGHT, HEIGHT * 2).commands).toEqual([]);
  });

  it('a finger releases the turn without sending the scroll somewhere else', () => {
    const moving = beginPageTurn(storyPageAt(0), 1, 2, HEIGHT, 0).page;
    const released = releasePageTurn(moving);
    expect(released.page).toEqual({ at: 0, dest: null, seating: false });
    expect(released.commands).toEqual([{ type: 'stop' }, { type: 'snap', on: true }]);
    const el = fake();
    el.scrollTop = 300;
    applyPageCommands(el, released.commands);
    expect(el.calls).toEqual([]);
    expect(el.scrollTop).toBe(300);
    expect(el.style.scrollSnapType).toBe('');
  });

  it('an idle snap jumps straight to the committed slide and never animates', () => {
    expect(snapPage(storyPageAt(2), 10, HEIGHT)).toEqual([
      { type: 'scroll', top: HEIGHT * 2, behavior: 'auto' },
    ]);
    expect(snapPage(storyPageAt(2), HEIGHT * 2, HEIGHT)).toEqual([]);
    const moving = beginPageTurn(storyPageAt(0), 1, 2, HEIGHT, 0).page;
    expect(snapPage(moving, 10, HEIGHT)).toEqual([]);
  });

  it('the end of the tray returns to the first slide by the same turn', () => {
    const wrapped = turnTo(storyPageAt(3), 0, HEIGHT, HEIGHT * 3);
    expect(writes(wrapped.commands)).toEqual([{ type: 'scroll', top: 0, behavior: 'smooth' }]);
    expect(reportPageScroll(wrapped.page, 0, HEIGHT).page.at).toBe(0);
  });

  it('applies the commands in order and a smooth scroll happens once', () => {
    const el = fake();
    const started = beginPageTurn(storyPageAt(0), 1, 2, HEIGHT, 0);
    applyPageCommands(el, started.commands);
    expect(el.style.scrollSnapType).toBe('none');
    expect(el.calls).toEqual([{ top: HEIGHT, behavior: 'smooth' }]);
    let page: PageTurn = started.page;
    for (let top = 0; top < HEIGHT; top += 50) {
      const report = reportPageScroll(page, top, HEIGHT);
      page = report.page;
      applyPageCommands(el, report.commands);
    }
    expect(el.calls).toHaveLength(1);
    const landed = reportPageScroll(page, HEIGHT, HEIGHT);
    applyPageCommands(el, landed.commands);
    expect(el.calls).toHaveLength(1);
    expect(el.style.scrollSnapType).toBe('');
    expect(landed.page.at).toBe(1);
  });

  it('a short upward flick turns the page, and a tap does not', () => {
    const base = { height: 800, scrollTop: 0, pageAt: 0, dx: 2 };
    expect(flickPageDir({ ...base, dy: -22, dt: 140 })).toBe(1);
    expect(flickPageDir({ ...base, dy: 22, dt: 140 })).toBe(-1);
    expect(flickPageDir({ ...base, dy: -8, dt: 80 })).toBe(0);
    expect(flickPageDir({ ...base, dy: -40, dx: 80, dt: 100 })).toBe(0);
    expect(flickPageDir({ ...base, dy: -20, dt: 900 })).toBe(0);
    expect(flickPageDir({ ...base, dy: -48, dt: 900 })).toBe(1);
    // The scroller already drifted forward. The flick still advances, in one jump.
    expect(flickPageDir({ ...base, dy: -30, dt: 100, scrollTop: 400 })).toBe(1);
  });

  it('a finger advance is one instant scroll, even if the page already drifted', () => {
    const started = beginPageTurn(storyPageAt(0), 1, 2, HEIGHT, 400, 'auto');
    expect(started.page.dest).toBe(1);
    expect(started.commands).toEqual([
      { type: 'snap', on: false },
      { type: 'stop' },
      { type: 'scroll', top: HEIGHT, behavior: 'auto' },
    ]);
    const mid = reportPageScroll(started.page, 500, HEIGHT);
    expect(mid.commands).toEqual([]);
    expect(mid.page.dest).toBe(1);
  });

  it('a short finger lands on one line', () => {
    expect(fingerTravelTop(0, -80, HEIGHT * 2)).toBe(80);
    expect(fingerTravelTop(HEIGHT, 70, HEIGHT * 2)).toBe(HEIGHT - 70);
    expect(fingerLanding(0, 1, 2, false)).toBe(1);
    expect(fingerLanding(1, -1, 2, false)).toBe(0);
    expect(fingerLanding(1, 0, 2, false)).toBe(1);
    expect(fingerLanding(2, 1, 2, true)).toBe(0);
    expect(fingerLanding(0, -1, 2, false)).toBe(0);
  });

  it('an ad slides flat, the way the next story of the same person does', () => {
    expect(storySeamCubes('story', 'story', 'a', 'a')).toBe(false);
    expect(storySeamCubes('story', 'story', 'a', 'b')).toBe(true);
    expect(storySeamCubes('story', 'ad', 'a', 'sponsored')).toBe(true);
    expect(storySeamCubes('ad', 'story', 'sponsored', 'b')).toBe(true);
    expect(storySeamCubes('ad', 'ad', 'taag', 'hotel')).toBe(true);
    expect(storySeamCubes('ad', 'ad', 'same', 'same')).toBe(false);
    expect(storySeamCubes('story', 'end', 'a', 'end')).toBe(true);
    const lightbox = readSource('src/components/StoryLightbox.tsx');
    expect(lightbox).toContain('storySeamCubes(');
  });

  it('the viewer has no second scroll of its own', () => {
    const lightbox = readSource('src/components/StoryLightbox.tsx');
    const page = readSource('src/lib/ads/storyPage.ts');
    expect(lightbox).toContain('beginPageTurn(');
    expect(lightbox).toContain('flickPageDir(');
    expect(lightbox).toContain('fingerLanding(');
    expect(lightbox).toContain('fingerTravelTop(');
    expect(lightbox).toContain("el.style.scrollSnapType = 'none'");
    expect(lightbox).not.toContain("go(dir, 'auto')");
    expect(lightbox).toContain('applyPageCommands(');
    expect(lightbox).not.toContain('scheduleSettle');
    expect(lightbox).not.toContain('.scrollTo(');
    expect(lightbox).not.toContain('beginStoryNav');
    expect(page).toContain("behavior: motion === 'auto' ? 'auto' : 'smooth'");
    expect(lightbox).toContain('const adFollowsVideo = onAd && adIsVideo && adVideoPlaying');
  });
});
