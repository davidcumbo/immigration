// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { GuideChapter, GuideStep } from './chapters';
import { SOCIAL_CHAPTERS as GUIDE_CHAPTERS } from './social/chapters';
import {
  GUIDE_EPOCH, GUIDE_LATER_MS, SOCIAL_GUIDE_CHAPTERS, dismissGuideChapter, guideFinished, guideLaterSet,
  parseGuideState, mergeGuideProgress, readLocalGuide, readLocalGuideLater, writeLocalGuide, writeLocalGuideLater,
} from './core';
import { ADS_CHAPTERS } from '../ads/guide/chapters';
import { BUSINESS_CHAPTERS } from '../business/guide/chapters';
import { candidateChapters, decideStep, nextStep, passSettledSteps, stepMissing, type Found } from './engine';
import { bringGuideTargetIntoView, comfortablyVisible, guideViewport, isViewportPinned, makeFinder, mostlyInFrame, nearFrameCenter } from './GuideHost';
import { TAIL, bubblePath, cutOutMask, placeBubble } from './shapes';
import en from '../lib/i18n/locales/en';
import pt from '../lib/i18n/locales/pt';
import fr from '../lib/i18n/locales/fr';
import es from '../lib/i18n/locales/es';
import sw from '../lib/i18n/locales/sw';

const feed = GUIDE_CHAPTERS.find((c) => c.name === 'feed') as GuideChapter;

/** A screen where the given selectors are on show (and, optionally, some covered). */
function screen(visible: string[], covered: string[] = []) {
  return (step: GuideStep): Found<string> | null => {
    for (let which = 0; which < step.targets.length; which++) {
      const { selector } = step.targets[which];
      if (visible.includes(selector)) return { el: selector, which, state: 'visible' };
      if (covered.includes(selector)) return { el: selector, which, state: 'covered' };
    }
    return null;
  };
}
const PLUS = '[data-guide="feed-create"]';
const STORY = '[data-guide="feed-story"]';
const MEDIA = '[data-guide="story-media"]';
const PUBLISH = '[data-guide="story-publish"]';

describe('the chapters', () => {
  it('are exactly the social app names in the list the database and the Worker know', () => {
    expect(GUIDE_CHAPTERS.map((c) => c.name)).toEqual([...SOCIAL_GUIDE_CHAPTERS]);
  });

  it('point only at data-guide markers, never at a class or a text', () => {
    for (const chapter of GUIDE_CHAPTERS) {
      for (const step of chapter.steps) {
        expect(step.targets.length).toBeGreaterThan(0);
        for (const { selector, fallback } of step.targets) {
          expect(selector).toMatch(/^\[data-guide="[a-z0-9-]+"\]/);
          expect(fallback).toBeTruthy();
        }
      }
    }
  });

  it('have every sentence in every language', () => {
    const keys = ['guideLater', 'guideIgnore', 'guideStepCount', ...GUIDE_CHAPTERS.flatMap((c) => c.steps.flatMap((s) => s.targets.map((x) => x.text)))];
    for (const dictionary of [en, pt, fr, es, sw]) {
      for (const key of keys) expect(dictionary[key], key).toBeTruthy();
    }
  });

  it('offers Ignorar (done) on payment, booking and optional chapters — never forces a purchase', () => {
    // The owner, 2026-11-09: payment/subscription and steps that push a paid booking must not hold the score.
    const ignore = (chapters: readonly GuideChapter[]) => chapters.filter((c) => c.dismiss === 'ignore').map((c) => c.name).sort();
    expect(ignore(GUIDE_CHAPTERS)).toEqual(['accessibility', 'market', 'services', 'specialists']);
    expect(ignore(ADS_CHAPTERS)).toEqual(['ads_billing', 'ads_team']);
    expect(ignore(BUSINESS_CHAPTERS)).toEqual(['biz_members', 'biz_plan']);
  });

  it('keep the cloud for Panfilo.ai alone', () => {
    const clouds = GUIDE_CHAPTERS.flatMap((c) => c.steps).filter((s) => s.shape === 'cloud');
    // Where the member talks to Panfilo.ai (the Feed's box, the interview simulator), and nothing else.
    expect(clouds.flatMap((s) => s.targets.map((x) => x.selector))).toEqual([
      '[data-guide="feed-journey"]', '[data-guide="feed-panfilo"]', '[data-guide="journey-tool-prep"]', '[data-guide="interview-start"]',
    ]);
  });

  it('walk the Feed from the + to a story and on to Panfilo.ai', () => {
    expect(feed.steps.map((s) => s.until)).toEqual(['tap', 'tap', 'story-media', 'story-published', 'tap', 'tap', 'journey-sent']);
  });
});

describe('which chapter may open', () => {
  it('is the page’s own first, then the menu; never a done one or one put away', () => {
    const names = (path: string, progress = {}, later = new Set<never>()) => candidateChapters(GUIDE_CHAPTERS, path, progress, later).map((c) => c.name);
    expect(names('/')).toEqual(['feed', 'menu']);
    expect(names('/jobs')).toEqual(['jobs', 'menu']);
    expect(names('/jobs/profile')).toEqual(['talent', 'menu']);
    expect(names('/my-journey')).toEqual(['journey', 'interview', 'read_aloud', 'menu']);
    expect(names('/jobs/profile/123')).toEqual(['menu']);
    expect(names('/', { feed: { step: 7, done: true } })).toEqual(['menu']);
    expect(candidateChapters(GUIDE_CHAPTERS, '/', {}, new Set(['feed'] as const)).map((c) => c.name)).toEqual(['menu']);
  });
});

describe('which step to show', () => {
  it('shows the saved step when its control is on screen', () => {
    expect(decideStep(feed, 0, screen([PLUS]), false)?.index).toBe(0);
    expect(decideStep(feed, 1, screen([PLUS, STORY]), false)?.index).toBe(1);
  });

  it('waits, without going back, while the control is only covered', () => {
    expect(decideStep(feed, 1, screen([PLUS], [STORY]), true)).toBeNull();
  });

  it('goes back to the nearest step on screen once the control is gone (the story was abandoned)', () => {
    const shown = screen([PLUS]);
    expect(stepMissing(feed, 3, shown)).toBe(true);
    expect(decideStep(feed, 3, shown, false)).toBeNull();
    const back = decideStep(feed, 3, shown, true);
    expect(back).toMatchObject({ index: 0, rewound: true });
  });

  it('goes back to the second + when the Panfilo.ai box is closed', () => {
    expect(decideStep(feed, 6, screen([PLUS, PUBLISH]), true)?.index).toBe(4);
  });

  it('never skips forward', () => {
    expect(decideStep(feed, 2, screen([PLUS, STORY, PUBLISH]), true)?.index).toBe(1);
    expect(decideStep(feed, 2, screen([MEDIA, PUBLISH]), true)?.index).toBe(2);
  });

  it('passes a step only when its outcome is already on screen (a member cannot join twice)', () => {
    const group = GUIDE_CHAPTERS.find((c) => c.name === 'group') as GuideChapter;
    expect(passSettledSteps(group, 0, (s) => s === '[data-guide="group-member"]')).toBe(1);
    expect(passSettledSteps(group, 0, () => false)).toBe(0);
    expect(passSettledSteps(group, 1, () => true)).toBe(1);
    // The Feed has no such step: it starts the same for everyone.
    expect(feed.steps.every((s) => s.passedWhen === undefined)).toBe(true);
  });

  it('moves one step at a time and finishes after the last', () => {
    expect(nextStep(feed, 0)).toEqual({ step: 1, done: false });
    expect(nextStep(feed, 6)).toEqual({ step: 7, done: true });
  });
});

describe('the progress', () => {
  it('is done on either side is done, otherwise the further step', () => {
    expect(mergeGuideProgress({ feed: { step: 2, done: false } }, { feed: { step: 4, done: false } })).toEqual({ feed: { step: 4, done: false } });
    expect(mergeGuideProgress({ feed: { step: 7, done: true } }, { feed: { step: 1, done: false } })).toEqual({ feed: { step: 7, done: true } });
    expect(mergeGuideProgress({}, { jobs: { step: 1, done: true } })).toEqual({ jobs: { step: 1, done: true } });
  });

  it('survives on the device and refuses what it does not recognise', () => {
    writeLocalGuide('u1', { feed: { step: 3, done: false } });
    expect(readLocalGuide('u1')).toEqual({ feed: { step: 3, done: false } });
    window.localStorage.setItem('himmih:guide:v1:u2', JSON.stringify({ feed: { step: 'x', done: 1 }, nowhere: { step: 1, done: true } }));
    expect(readLocalGuide('u2')).toEqual({});
    window.localStorage.setItem('himmih:guide:v1:u3', '{broken');
    expect(readLocalGuide('u3')).toEqual({});
  });

  it('ignores a copy from an earlier run of the guide, so a repeat for everyone is not undone by a device', () => {
    // The first run wrote no epoch; a number from an older run is no better.
    window.localStorage.setItem('himmih:guide:v1:u4', JSON.stringify({ feed: { step: 1, done: true } }));
    expect(readLocalGuide('u4')).toEqual({});
    window.localStorage.setItem('himmih:guide:v1:u4', JSON.stringify({ feed: { step: 1, done: true }, _epoch: GUIDE_EPOCH - 1 }));
    expect(readLocalGuide('u4')).toEqual({});
    writeLocalGuide('u4', { feed: { step: 1, done: true } });
    expect(JSON.parse(window.localStorage.getItem('himmih:guide:v1:u4') as string)._epoch).toBe(GUIDE_EPOCH);
    expect(readLocalGuide('u4')).toEqual({ feed: { step: 1, done: true } });
  });

  it('is finished only when every chapter is done', () => {
    const all = Object.fromEntries(SOCIAL_GUIDE_CHAPTERS.map((n) => [n, { step: 1, done: true }]));
    expect(guideFinished(all, SOCIAL_GUIDE_CHAPTERS)).toBe(true);
    expect(guideFinished({ ...all, menu: { step: 0, done: false } }, SOCIAL_GUIDE_CHAPTERS)).toBe(false);
    // Each product counts only its own chapters: the social app finished says nothing of HIMMIH Ads.
    expect(guideFinished(all, ['ads_start'])).toBe(false);
  });

  it('reads the database\'s answer field by field', () => {
    expect(parseGuideState({ enabled: true, chapters: { feed: { step: 2, done: false }, unknown: { step: 1, done: true } } }))
      .toEqual({ enabled: true, progress: { feed: { step: 2, done: false } } });
    expect(parseGuideState({ enabled: 'yes', chapters: {} })).toBeNull();
    expect(parseGuideState({ enabled: true, chapters: { feed: { step: -1, done: false } } })).toBeNull();
    expect(parseGuideState(null)).toBeNull();
  });

  it('keeps "Mais tarde" on this device for hours and drops it when the time has passed', () => {
    // The owner, 2026-11-09: clicking Later must wait hours before the chapter returns — not just leaving the page.
    const now = 1_700_000_000_000;
    writeLocalGuide('u5', { feed: { step: 1, done: false } });
    writeLocalGuideLater('u5', { feed: now + GUIDE_LATER_MS, journey: now - 1 });
    expect(readLocalGuideLater('u5', now)).toEqual({ feed: now + GUIDE_LATER_MS });
    expect(guideLaterSet(readLocalGuideLater('u5', now), now).has('feed')).toBe(true);
    expect(guideLaterSet(readLocalGuideLater('u5', now), now).has('journey')).toBe(false);
    expect(readLocalGuideLater('u5', now + GUIDE_LATER_MS + 1)).toEqual({});
    // Writing progress must not wipe the snooze.
    writeLocalGuide('u5', { feed: { step: 2, done: false } });
    expect(readLocalGuideLater('u5', now)).toEqual({ feed: now + GUIDE_LATER_MS });
    expect(readLocalGuide('u5')).toEqual({ feed: { step: 2, done: false } });
  });

  it('Ignorar finishes the chapter; Mais tarde only snoozes it', () => {
    const now = 1_700_000_000_000;
    const pay = BUSINESS_CHAPTERS.find((c) => c.name === 'biz_plan')!;
    expect(dismissGuideChapter(pay, now)).toEqual({ kind: 'ignore', step: 1, done: true });
    const feedChapter = GUIDE_CHAPTERS.find((c) => c.name === 'feed')!;
    expect(dismissGuideChapter(feedChapter, now)).toEqual({ kind: 'later', until: now + GUIDE_LATER_MS });
  });
});

describe('bringing the focus into view', () => {
  it('needs the whole target inside the visible frame with padding, not just touching the edge', () => {
    // A row flush with the bottom of the visual viewport used to count as "in view" and the ring was cut off.
    const frame = { top: 0, left: 0, right: 390, bottom: 700 };
    const flush = { top: 652, left: 16, right: 374, bottom: 700 };
    expect(comfortablyVisible(flush, frame)).toBe(false);
    const centred = { top: 300, left: 16, right: 374, bottom: 360 };
    expect(comfortablyVisible(centred, frame)).toBe(true);
  });

  it('on a short / keyboard frame, shrinks the pad so a large control can still count as visible', () => {
    const keyboard = { top: 0, left: 0, right: 390, bottom: 280 };
    const field = { top: 40, left: 10, right: 380, bottom: 240 };
    expect(comfortablyVisible(field, keyboard)).toBe(true);
  });

  it('does not scroll a fixed "+" — scrolling under it only shakes the screen', () => {
    // The owner, 2026-11-09: the Feed/menu create button is fixed; centering the page made the ring tremble.
    document.body.innerHTML = '';
    const bar = document.createElement('div');
    bar.style.position = 'fixed';
    bar.style.top = '0';
    const plus = document.createElement('button');
    plus.setAttribute('data-guide', 'feed-create');
    bar.appendChild(plus);
    document.body.appendChild(bar);
    expect(isViewportPinned(plus)).toBe(true);
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    expect(bringGuideTargetIntoView(plus, { top: 0, bottom: 480 })).toBe(0);
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
    document.body.innerHTML = '';
  });

  it('stops re-centering once a list row is already near the centre of a short screen', () => {
    // Journey / market rows must sit mid-phone; "mostly visible" at the top is not enough.
    const frame = { top: 0, left: 0, right: 320, bottom: 480 };
    const centred = { top: 216, left: 16, right: 304, bottom: 264 };
    expect(nearFrameCenter(centred, frame)).toBe(true);
    expect(mostlyInFrame(centred, frame)).toBe(true);
    const topHeavy = { top: 40, left: 16, right: 304, bottom: 100 };
    expect(nearFrameCenter(topHeavy, frame)).toBe(false);
    const barely = { top: 450, left: 16, right: 304, bottom: 520 };
    expect(mostlyInFrame(barely, frame)).toBe(false);
  });

  it('centres a settings row on a small phone and never re-scrolls (no tremor)', () => {
    // The owner, 2026-11-10: Definições › Acessibilidade must land mid-screen and stay still.
    document.body.innerHTML = '';
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 480 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 320 });
    const row = document.createElement('button');
    row.setAttribute('data-guide', 'settings-accessibility');
    let top = 900;
    row.getBoundingClientRect = () => ({
      x: 16, y: top, top, left: 16, width: 288, height: 48,
      right: 304, bottom: top + 48, toJSON() { return this; },
    }) as DOMRect;
    document.body.appendChild(row);
    document.elementFromPoint = () => row;
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => {
      top = 216; // land at the vertical centre of a 480 px phone
    });
    const tries = new WeakMap<Element, number>();
    const find = makeFinder(tries);
    const chapter = GUIDE_CHAPTERS.find((c) => c.name === 'accessibility')!;
    const first = find(chapter.steps[0]);
    expect(first?.state).toBe('visible');
    expect(nearFrameCenter({ top, bottom: top + 48 }, { top: 0, bottom: 480 })).toBe(true);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    // Later looks (and scroll events) must not scroll again — tries stay locked.
    find(chapter.steps[0]);
    find(chapter.steps[0]);
    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(tries.get(row)).toBe(3);
    scrollTo.mockRestore();
    document.body.innerHTML = '';
  });

  it('finder never scrolls a fixed Feed "+" even when the pad says it is uncomfortable', () => {
    document.body.innerHTML = '';
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 480 });
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 320 });
    const bar = document.createElement('div');
    bar.style.position = 'fixed';
    bar.style.top = '0';
    const plus = document.createElement('button');
    plus.setAttribute('data-guide', 'feed-create');
    plus.getBoundingClientRect = () => ({
      x: 280, y: 8, top: 8, left: 280, width: 36, height: 36,
      right: 316, bottom: 44, toJSON() { return this; },
    }) as DOMRect;
    bar.appendChild(plus);
    document.body.appendChild(bar);
    document.elementFromPoint = () => plus;
    const scrollTo = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
    const find = makeFinder();
    const feed = GUIDE_CHAPTERS.find((c) => c.name === 'feed')!;
    const create = feed.steps.find((s) => s.targets.some((t) => t.selector === PLUS))!;
    expect(find(create)?.state).toBe('visible');
    expect(scrollTo).not.toHaveBeenCalled();
    // Looking again must not start scrolling either.
    expect(find(create)?.state).toBe('visible');
    expect(scrollTo).not.toHaveBeenCalled();
    scrollTo.mockRestore();
    document.body.innerHTML = '';
  });
});

describe('the bubbles', () => {
  const viewport = { width: 320, height: 568, top: 20, bottom: 0, margin: 10 };

  it('draw a closed outline for every shape, on either side', () => {
    for (const shape of ['pill', 'card', 'tile', 'cloud'] as const) {
      for (const side of ['up', 'down'] as const) {
        const d = bubblePath(shape, 200, 60, 100, side);
        expect(d.startsWith('M')).toBe(true);
        expect(d.trim().endsWith('Z')).toBe(true);
        expect(d).not.toMatch(/NaN|Infinity/);
      }
    }
  });

  it('go below a target near the top and above one near the bottom', () => {
    const top = { left: 140, top: 30, right: 180, bottom: 70, width: 40, height: 40 };
    expect(placeBubble('pill', 200, 44, top, viewport, 'above').side).toBe('up');
    const bottom = { left: 140, top: 500, right: 180, bottom: 540, width: 40, height: 40 };
    expect(placeBubble('card', 260, 70, bottom, viewport, 'below').side).toBe('down');
  });

  it('keeps the card on the upper side when the focus is very low, even if the step prefers below', () => {
    // The owner, 2026-11-09: with the ring at the bottom of a short phone the text must sit above it.
    const low = { left: 20, top: 480, right: 300, bottom: 520, width: 280, height: 40 };
    const short = { width: 320, height: 568, top: 0, bottom: 0, margin: 10 };
    const p = placeBubble('card', 260, 70, low, short, 'below');
    expect(p.side).toBe('down');
    expect(p.top + 70 + TAIL.card).toBeLessThanOrEqual(low.top);
  });

  it('go above a field when the keyboard covers the room below it, and the Panfilo.ai field asks for above anyway', () => {
    // The owner, 2026-11-07: the cloud under the Panfilo.ai box was behind the keyboard. A phone's keyboard does not
    // shorten the window; what is on show ends at the keyboard's top (GuideBubble's visibleScreen), so that is `height`.
    const field = { left: 10, top: 330, right: 380, bottom: 460, width: 370, height: 130 };
    const whole = { width: 390, height: 844, top: 0, bottom: 0, margin: 10 };
    expect(placeBubble('cloud', 300, 110, field, whole, 'below').side).toBe('up');
    const keyboardUp = { ...whole, height: 590 };
    expect(placeBubble('cloud', 300, 110, field, keyboardUp, 'below').side).toBe('down');
    const above = placeBubble('cloud', 300, 110, field, keyboardUp, 'below');
    expect(above.top + 110 + TAIL.cloud).toBeLessThanOrEqual(field.top);
    const send = feed.steps.find((s) => s.targets.some((t) => t.selector === '[data-guide="feed-panfilo"]'));
    expect(send?.place).toBe('above');
  });

  it('stay inside the smallest phone and point the tail at the target', () => {
    const edge = { left: 290, top: 200, right: 316, bottom: 226, width: 26, height: 26 };
    const p = placeBubble('card', 280, 70, edge, viewport, 'below');
    expect(p.left).toBeGreaterThanOrEqual(10);
    expect(p.left + 280).toBeLessThanOrEqual(310);
    expect(p.tx).toBeLessThanOrEqual(280 - 28);
    expect(p.top).toBe(226 + 10);
    expect(TAIL.card).toBeGreaterThan(0);
  });
});

describe('the screen under the blur', () => {
  // The owner, 2026-11-07: "quando ofuscado outros botões não podem manusear" — only the target and the bubble take a tap.
  const view = (left: number, top: number, width: number, height: number) => ({
    chapter: feed, index: 0, which: 0, radius: 12, screen: { width: 390, height: 844 },
    box: { left, top, right: left + width, bottom: top + height, width, height },
  });
  // Only what lies on the screen counts: a panel may run a few pixels past its edge, which no finger can reach.
  const area = (p: { left: number; top: number; width: number; height: number }) =>
    Math.max(0, Math.min(p.left + p.width, 390) - Math.max(p.left, 0)) * Math.max(0, Math.min(p.top + p.height, 844) - Math.max(p.top, 0));

  it('is kept from taps by four panels that cover everything but the target\'s cut-out', async () => {
    const { spotlight } = await import('./GuideHost');
    for (const v of [view(300, 700, 44, 44), view(0, 0, 390, 60), view(100, 400, 190, 40), view(346, 784, 44, 60)]) {
      const lit = spotlight(v);
      const hole = { left: v.box.left - 4, top: v.box.top - 4, width: v.box.width + 8, height: v.box.height + 8 };
      const covered = lit.blocks.reduce((sum, p) => sum + area(p), 0);
      // The panels tile the screen minus the (padded) hole: no gap for a tap to reach another control, none on the target.
      const clipped = (Math.min(hole.left + hole.width, 390) - Math.max(hole.left, 0)) * (Math.min(hole.top + hole.height, 844) - Math.max(hole.top, 0));
      expect(covered).toBe(390 * 844 - clipped);
      const centre = { x: v.box.left + v.box.width / 2, y: v.box.top + v.box.height / 2 };
      expect(lit.blocks.some((p) => centre.x >= p.left && centre.x < p.left + p.width && centre.y >= p.top && centre.y < p.top + p.height)).toBe(false);
      expect(lit.blocks.every((p) => p.width >= 0 && p.height >= 0)).toBe(true);
    }
  });

  it('cuts the blur out of a white mask that stretches to the whole viewport', async () => {
    const mask = cutOutMask({ width: 390, height: 844 }, { left: 10, top: 20, width: 40, height: 40, radius: 8 });
    const svg = decodeURIComponent(mask);
    expect(svg).toContain("fill='white'");
    expect(svg).toContain("preserveAspectRatio='none'");
    expect(svg).toContain('390');
    expect(svg).toContain('844');
    const { spotlight } = await import('./GuideHost');
    const lit = spotlight(view(40, 80, 44, 44));
    expect(lit.dim.width).toBe(390);
    expect(lit.dim.height).toBe(844);
    expect(lit.dim.maskSize).toBe('100% 100%');
  });
});

describe('the blur covers the viewport', () => {
  it('uses the larger of the layout window and the visual viewport', () => {
    Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 });
    Object.defineProperty(window, 'innerHeight', { configurable: true, value: 700 });
    Object.defineProperty(document.documentElement, 'clientWidth', { configurable: true, value: 390 });
    Object.defineProperty(document.documentElement, 'clientHeight', { configurable: true, value: 844 });
    expect(guideViewport()).toEqual({ width: 390, height: 844 });
  });
});
