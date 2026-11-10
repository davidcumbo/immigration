// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { GuideChapter } from './chapters';
import { SOCIAL_CHAPTERS } from './social/chapters';
import { ADS_CHAPTERS } from '../ads/guide/chapters';
import { BUSINESS_CHAPTERS } from '../business/guide/chapters';
import { candidateChapters } from './engine';
import {
  bringGuideTargetIntoView,
  comfortablyVisible,
  makeFinder,
  overlapsFrame,
  viewPadFor,
} from './GuideHost';
import { placeBubble } from './shapes';

/**
 * Every page that carries a first-visit guide chapter — social, HIMMIH Ads and HIMMIH Business —
 * exercised on a short phone frame. Compound selectors (e.g. `[data-guide="groups-list"] a`) get a
 * real DOM tree so the finder sees the same control the page draws.
 */

const PRODUCTS: { product: string; chapters: readonly GuideChapter[] }[] = [
  { product: 'social', chapters: SOCIAL_CHAPTERS },
  { product: 'HIMMIH Ads', chapters: ADS_CHAPTERS },
  { product: 'HIMMIH Business', chapters: BUSINESS_CHAPTERS },
];

const SAMPLE_PATH: Record<string, string> = {
  feed: '/',
  menu: '/my-journey',
  journey: '/my-journey',
  interview: '/my-journey',
  read_aloud: '/my-journey',
  community: '/community',
  country_community: '/countries/portugal',
  communities: '/discover-communities',
  groups: '/my-groups',
  group: '/chat-group/abc',
  relationships: '/relationships',
  jobs: '/jobs',
  talent: '/jobs/profile',
  specialists: '/specialists',
  services: '/services',
  market: '/market',
  events: '/eventos',
  event_create: '/eventos/criar',
  shorts: '/shorts',
  pins: '/pins',
  turismo: '/turismo',
  accessibility: '/settings',
  biz_start: '/',
  biz_create: '/new',
  biz_verify: '/verification',
  biz_members: '/members',
  biz_jobs: '/jobs',
  biz_job_editor: '/jobs/new',
  biz_talents: '/talents',
  biz_panfilo: '/panfilo',
  biz_plan: '/plan',
  biz_market: '/market',
  ads_start: '/',
  ads_overview: '/',
  ads_campaigns: '/campaigns',
  ads_builder: '/campaigns/new',
  ads_creatives: '/creatives',
  ads_billing: '/billing',
  ads_reports: '/reports',
  ads_team: '/team',
};

const SHORT = { top: 0, left: 0, right: 320, bottom: 480 };
const KEYBOARD = { top: 0, left: 0, right: 320, bottom: 280 };
const VIEWPORT = { width: 320, height: 480, top: 0, bottom: 0, margin: 10 };

function setRect(el: HTMLElement, top: number, height = 44, left = 16, width = 288): void {
  const rect = {
    x: left, y: top, top, left, width, height,
    right: left + width, bottom: top + height,
    toJSON() { return this; },
  };
  el.getBoundingClientRect = () => rect as DOMRect;
}

/**
 * Build a minimal DOM that matches a chapter selector:
 * `[data-guide="x"]`, `[data-guide="x"] a`, `[data-guide="x"] button:last-child`, …
 */
function mountTarget(selector: string): { root: HTMLElement; hit: HTMLElement } {
  const guide = /\[data-guide="([a-z0-9-]+)"\]/.exec(selector);
  if (!guide) throw new Error(`unsupported selector: ${selector}`);
  const host = document.createElement('div');
  host.setAttribute('data-guide', guide[1]);
  const rest = selector.slice(guide.index! + guide[0].length).trim();
  let hit: HTMLElement = host;
  if (rest) {
    const tag = (rest.split(/\s+/)[0] || 'span').replace(/:.*$/, '') || 'span';
    const child = document.createElement(tag);
    host.appendChild(child);
    hit = child;
  }
  return { root: host, hit };
}

describe('short screens', () => {
  it('shrinks the pad when the frame is shorter than the preferred margin', () => {
    expect(viewPadFor(44, 480)).toBe(48);
    expect(viewPadFor(200, 280)).toBe(40);
    expect(viewPadFor(300, 280)).toBe(0);
  });

  it('still treats a large control as visible on a keyboard-height frame when centred', () => {
    const tall = { top: 40, left: 16, right: 304, bottom: 240 };
    expect(comfortablyVisible(tall, KEYBOARD)).toBe(true);
    const flushBottom = { top: 236, left: 16, right: 304, bottom: 280 };
    expect(comfortablyVisible(flushBottom, KEYBOARD)).toBe(false);
    expect(overlapsFrame(flushBottom, KEYBOARD)).toBe(true);
  });

  it('keeps the guide card on the upper side when the focus is very low', () => {
    const low = { left: 16, top: 400, right: 304, bottom: 444, width: 288, height: 44 };
    // Prefer-below steps used to park the card under a bottom control; on a short phone that hid the text.
    const below = placeBubble('card', 260, 70, low, VIEWPORT, 'below');
    expect(below.side).toBe('down');
    expect(below.top + 70 + 12).toBeLessThanOrEqual(low.top);
    const above = placeBubble('card', 260, 70, low, VIEWPORT, 'above');
    expect(above.side).toBe('down');
  });
});

describe('every guide page', () => {
  const pages = PRODUCTS.flatMap(({ product, chapters }) =>
    chapters.map((chapter) => ({ product, chapter })),
  );

  it('lists a sample path for every chapter (including the menu)', () => {
    for (const { chapter } of pages) {
      expect(SAMPLE_PATH[chapter.name], chapter.name).toBeTruthy();
    }
  });

  it.each(pages)('$product · $chapter.name opens on its page', ({ chapter }) => {
    const path = SAMPLE_PATH[chapter.name];
    if (chapter.route === null) {
      expect(candidateChapters([chapter], path, {}, new Set()).map((c) => c.name)).toEqual([chapter.name]);
      return;
    }
    expect(chapter.route.test(path), `${chapter.name} vs ${path}`).toBe(true);
    expect(candidateChapters([chapter], path, {}, new Set()).map((c) => c.name)).toEqual([chapter.name]);
    // biz_start / ads_start use /^\// and open on every path — they have no "wrong page".
    if (!chapter.route.test('/no-such-guide-page')) {
      expect(candidateChapters([chapter], '/no-such-guide-page', {}, new Set())).toEqual([]);
    }
  });

  it.each(pages)('$product · $chapter.name puts the card above a low focus on a short phone', ({ chapter }) => {
    const low = { left: 16, top: 390, right: 304, bottom: 434, width: 288, height: 44 };
    for (const step of chapter.steps) {
      const placed = placeBubble(step.shape, 260, 72, low, VIEWPORT, step.place);
      expect(placed.side, `${chapter.name}:${step.targets[0].text}`).toBe('down');
      expect(placed.top + 72).toBeLessThanOrEqual(low.top);
    }
  });

  describe.each(pages)('$product · $chapter.name focus scroll on a short phone', ({ chapter }) => {
    let scroller: HTMLDivElement;
    let target: HTMLElement;
    let scrollToSpy: ReturnType<typeof vi.spyOn>;

    beforeEach(() => {
      document.body.innerHTML = '';
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: SHORT.bottom });
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: SHORT.right });
      scroller = document.createElement('div');
      scroller.style.overflow = 'auto';
      Object.defineProperty(scroller, 'clientHeight', { configurable: true, value: SHORT.bottom });
      Object.defineProperty(scroller, 'scrollHeight', { configurable: true, value: 2000 });
      let scrollTop = 0;
      Object.defineProperty(scroller, 'scrollTop', {
        configurable: true,
        get: () => scrollTop,
        set: (v: number) => { scrollTop = v; },
      });
      const mounted = mountTarget(chapter.steps[0].targets[0].selector);
      target = mounted.hit;
      scroller.appendChild(mounted.root);
      document.body.appendChild(scroller);
      setRect(target, 900, 48);
      scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
      document.elementFromPoint = () => target;
    });

    afterEach(() => {
      vi.restoreAllMocks();
      document.body.innerHTML = '';
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: 768 });
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: 1024 });
    });

    it('scrolls the first step toward the centre of a short frame', () => {
      const before = scroller.scrollTop;
      bringGuideTargetIntoView(target, SHORT);
      expect(scroller.scrollTop !== before || scrollToSpy.mock.calls.length > 0).toBe(true);
    });

    it('finder scrolls at most twice, then shows once the row is mostly on screen — no loop', () => {
      const tries = new WeakMap<Element, number>();
      const find = makeFinder(tries);
      // Off-screen → one scroll attempt (rect is mocked so it stays off → covered).
      const first = find(chapter.steps[0]);
      expect(first?.state).toBe('covered');
      expect(tries.get(target)).toBeGreaterThanOrEqual(1);

      // Mostly on a short phone — must show and LOCK tries (a scroll event must not restart).
      setRect(target, 180, 48);
      const second = find(chapter.steps[0]);
      expect(second?.state).toBe('visible');
      expect(second?.which).toBe(0);
      expect(tries.get(target)).toBe(2);

      const callsBefore = scrollToSpy.mock.calls.length;
      find(chapter.steps[0]);
      find(chapter.steps[0]);
      expect(tries.get(target)).toBe(2);
      expect(scrollToSpy.mock.calls.length).toBe(callsBefore);
    });

    it('still shows the ring on a keyboard-height screen after scroll retries', () => {
      const tries = new WeakMap<Element, number>();
      const find = makeFinder(tries);
      tries.set(target, 2);
      Object.defineProperty(window, 'innerHeight', { configurable: true, value: KEYBOARD.bottom });
      Object.defineProperty(window, 'innerWidth', { configurable: true, value: KEYBOARD.right });
      // Partly on show under a 280 px keyboard frame — past retries, the ring must still appear.
      setRect(target, 240, 48);
      expect(find(chapter.steps[0])?.state).toBe('visible');
    });
  });
});
