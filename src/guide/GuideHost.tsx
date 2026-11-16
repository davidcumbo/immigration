import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { isPanfiloStep, type GuideChapter, type GuideStep } from './chapters';
import {
  dismissGuideChapter, guideFinished, guideLaterSet, mergeGuideProgress, onGuideSignal,
  readLocalGuide, readLocalGuideLater, writeLocalGuide, writeLocalGuideLater,
  type GuideChapterName, type GuideLaterUntil, type GuideOutcome, type GuideProgress,
} from './core';
import { candidateChapters, decideStep, nextStep, passSettledSteps, stepMissing, type Finder } from './engine';
import { GuideBubble, visibleScreen } from './GuideBubble';
import { useScrollLock } from '../lib/scrollLock';
import { cutOutMask, type Box } from './shapes';
import './guide.css';

/**
 * The first-visit guide, running (docs/guia-primeira-vez.md) — the same engine in the social app, HIMMIH
 * Ads and HIMMIH Business. It knows no product: each hands it its chapters, its words, the page it is on,
 * whether to move, and how to read and write the member's progress (social/SocialGuide.tsx,
 * src/ads/guide/, src/business/guide/). Loaded only while one of that product's chapters is still to do. While loaded it looks at the screen four times a second and decides, with
 * engine.ts, which bubble to show: the page's chapter at the step the member reached, or an earlier
 * step when the control of that one is gone.
 *
 * It never takes a tap: the dimmed screen and the ring let every touch through, and a step is done
 * when the member taps the real control (or the screen signals the action). "Mais tarde" puts the
 * chapter away for hours on this device; on payment / optional chapters "Ignorar" marks it done.
 */

const LOOK_EVERY_MS = 250;
/** How long a step's control must be gone before the chapter goes back to an earlier step. */
const GONE_FOR_MS = 700;
/** The pause between one bubble and the next, so the screen can finish what the tap started. */
const BETWEEN_MS = 450;
/** After a story is published the tray shows it going up; the next bubble waits for it. */
const AFTER_PUBLISH_MS = 1600;
/** Room between the target and the cut-out around it. */
const HOLE_PAD = 4;
/**
 * Margin inside the visible viewport before a target counts as comfortably on screen. On a phone the
 * browser chrome and the on-screen keyboard shrink what is really on show without changing
 * window.innerHeight (same reason GuideBubble uses visualViewport) — without this pad the ring sat
 * on the bottom edge and the member could not see the focus (the owner, 2026-11-09).
 */
const VIEW_PAD = 48;
/**
 * At most three scrolls per control toward the centre. More than that, with the guide looking every
 * 250 ms, turns into a loop that shakes the page (seen on the Feed "+", and on settings rows).
 */
const SCROLL_TRIES = 3;
/** Fraction of the target that must sit in the frame after scroll retries when centre is unreachable. */
const MOSTLY_VISIBLE = 0.7;

export interface View {
  chapter: GuideChapter;
  index: number;
  /** Which of the step's targets is on screen. */
  which: number;
  box: Box;
  radius: number;
  /** The screen's size when the target was measured: the cut-out is drawn to it. */
  screen: { width: number; height: number };
}

function boxOf(rect: DOMRect): Box {
  return { left: rect.left, top: rect.top, right: rect.right, bottom: rect.bottom, width: rect.width, height: rect.height };
}

function sameView(a: View | null, b: View | null): boolean {
  if (!a || !b) return a === b;
  const r = Math.round;
  return a.chapter === b.chapter && a.index === b.index && a.which === b.which
    && r(a.box.left) === r(b.box.left) && r(a.box.top) === r(b.box.top)
    && r(a.box.width) === r(b.box.width) && r(a.box.height) === r(b.box.height)
    && a.screen.width === b.screen.width && a.screen.height === b.screen.height;
}

/** Something that must not be talked over: the welcome stamp, any layer marked for it. */
function blocked(): boolean {
  return document.querySelector('[data-guide-block]') !== null;
}

/** The first element matching `selector` that is drawn (has a size): a control can exist twice, one hidden. */
function firstDrawn(selector: string): { el: HTMLElement; rect: DOMRect } | null {
  for (const el of document.querySelectorAll<HTMLElement>(selector)) {
    const rect = el.getBoundingClientRect();
    if (rect.width >= 2 && rect.height >= 2) return { el, rect };
  }
  return null;
}

const isDrawn = (selector: string) => firstDrawn(selector) !== null;

/**
 * The box the blur has to cover: every pixel the platform draws, not a short `innerHeight`
 * (browser chrome, the safe area, a frozen first measure). The mask is stretched onto the
 * fixed layer, so this and that layer stay the same size and the hole does not warp.
 */
export function guideViewport(): { width: number; height: number } {
  if (typeof window === 'undefined') return { width: 0, height: 0 };
  const root = document.documentElement;
  const visual = window.visualViewport;
  const width = Math.max(window.innerWidth, root?.clientWidth ?? 0, visual ? visual.offsetLeft + visual.width : 0);
  const height = Math.max(window.innerHeight, root?.clientHeight ?? 0, visual ? visual.offsetTop + visual.height : 0);
  return { width: Math.ceil(width), height: Math.ceil(height) };
}

/** The rectangle of the screen the member can actually see (visual viewport, not the layout window). */
export function visibleFrame(): { top: number; left: number; right: number; bottom: number } {
  const band = visibleScreen();
  const visual = typeof window !== 'undefined' ? window.visualViewport : null;
  const left = visual?.offsetLeft ?? 0;
  const width = visual?.width ?? (typeof window !== 'undefined' ? window.innerWidth : 0);
  return { top: band.top, bottom: band.bottom, left, right: left + width };
}

/**
 * How much vertical margin the target can afford inside the frame. On a short phone (or with the
 * keyboard up) a fixed 48 px pad can be larger than the free space, so the target would NEVER count
 * as visible and the guide would keep scrolling forever without showing the ring.
 */
export function viewPadFor(rectHeight: number, frameHeight: number, preferred = VIEW_PAD): number {
  const room = Math.max(0, frameHeight - rectHeight);
  return Math.min(preferred, Math.floor(room / 2));
}

/** True when the whole target sits inside the visible frame with as much ring room as the screen allows. */
export function comfortablyVisible(
  rect: { top: number; left: number; right: number; bottom: number },
  frame: { top: number; left: number; right: number; bottom: number },
  preferredPad = VIEW_PAD,
): boolean {
  const padY = viewPadFor(rect.bottom - rect.top, frame.bottom - frame.top, preferredPad);
  return rect.top >= frame.top + padY
    && rect.bottom <= frame.bottom - padY
    && rect.left >= frame.left
    && rect.right <= frame.right;
}

/** Any part of the target overlaps the visible frame (used after scroll retries on a short screen). */
export function overlapsFrame(
  rect: { top: number; left: number; right: number; bottom: number },
  frame: { top: number; left: number; right: number; bottom: number },
): boolean {
  return rect.bottom > frame.top && rect.top < frame.bottom && rect.right > frame.left && rect.left < frame.right;
}

/** Ignore tiny deltas so the 250 ms look does not fight itself into a tremor. */
const SCROLL_DEADZONE = 24;

/**
 * Enough of the target is on show that the ring can still appear after scroll retries when the
 * control cannot reach the exact centre (tall row, end of a list).
 */
export function mostlyInFrame(
  rect: { top: number; left: number; right: number; bottom: number },
  frame: { top: number; left: number; right: number; bottom: number },
  minRatio = MOSTLY_VISIBLE,
): boolean {
  if (rect.right <= frame.left || rect.left >= frame.right) return false;
  const visible = Math.max(0, Math.min(rect.bottom, frame.bottom) - Math.max(rect.top, frame.top));
  return visible / Math.max(1, rect.bottom - rect.top) >= minRatio;
}

/**
 * The target's vertical middle sits near the middle of what is on show. On a small phone the owner
 * wants the focus dead-centre — "mostly visible" at the top still looked wrong and kept re-scrolling.
 */
export function nearFrameCenter(
  rect: { top: number; bottom: number },
  frame: { top: number; bottom: number },
  deadzone = SCROLL_DEADZONE,
): boolean {
  const targetMid = (rect.top + rect.bottom) / 2;
  const frameMid = (frame.top + frame.bottom) / 2;
  return Math.abs(targetMid - frameMid) < deadzone;
}

/**
 * The Feed "+" and the menu "+" live in a fixed/sticky bar. Scrolling the page under them never
 * moves the control — it only shakes the screen and drifts the ring (the owner, 2026-11-09).
 */
export function isViewportPinned(el: HTMLElement): boolean {
  let node: HTMLElement | null = el;
  while (node && node !== document.documentElement) {
    const pos = getComputedStyle(node).position;
    if (pos === 'fixed' || pos === 'sticky') return true;
    node = node.parentElement;
  }
  return false;
}
/** After a programmatic scroll, ignore scroll events briefly — they used to re-enter look() and shake. */
const SCROLL_EVENT_QUIET_MS = 400;
let scrollEventQuietUntil = 0;

/** True while the guide's own scroll is still settling (scroll listener must not call look). */
export function guideScrollEventQuiet(now = performance.now()): boolean {
  return now < scrollEventQuietUntil;
}

/**
 * Scroll every scrollable ancestor so `el` lands near the centre of what is on show. Nested
 * `overflow: auto` trays (journey tools, modals) often own the scroll. Fixed/sticky targets are
 * left alone — the Feed/menu "+" does not need scroll at all.
 */
export function bringGuideTargetIntoView(el: HTMLElement, frame: { top: number; bottom: number }): number {
  if (isViewportPinned(el)) return 0;
  const rect = el.getBoundingClientRect();
  const targetMid = (rect.top + rect.bottom) / 2;
  const frameMid = (frame.top + frame.bottom) / 2;
  let delta = targetMid - frameMid;
  if (Math.abs(delta) < SCROLL_DEADZONE) return 0;
  const wanted = delta;
  let node: HTMLElement | null = el.parentElement;
  while (node && Math.abs(delta) >= SCROLL_DEADZONE) {
    const style = getComputedStyle(node);
    const canY = /(auto|scroll|overlay)/.test(style.overflowY) || /(auto|scroll|overlay)/.test(style.overflow);
    if (canY && node.scrollHeight > node.clientHeight + 1) {
      const before = node.scrollTop;
      const max = node.scrollHeight - node.clientHeight;
      node.scrollTop = Math.max(0, Math.min(max, before + delta));
      delta -= node.scrollTop - before;
    }
    node = node.parentElement;
  }
  if (Math.abs(delta) >= SCROLL_DEADZONE) {
    const before = window.scrollY;
    window.scrollTo({ top: before + delta, left: window.scrollX, behavior: 'auto' });
    delta -= window.scrollY - before;
  }
  const moved = wanted - delta;
  if (Math.abs(moved) >= SCROLL_DEADZONE) scrollEventQuietUntil = performance.now() + SCROLL_EVENT_QUIET_MS;
  return moved;
}

function hitVisible(el: HTMLElement, rect: DOMRect): boolean {
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return !!(hit && el.contains(hit));
}

/**
 * How a step's target is found on the page: the first of its targets that is drawn, and whether
 * the member can tap it now. Scroll toward the centre of the phone (not just "mostly on screen"),
 * never for fixed chrome, and once settled do NOT clear the try count or re-measure the ring —
 * clearing / re-centering let Settings › Acessibilidade tremble forever.
 */
export function makeFinder(scrollTries: WeakMap<Element, number> = new WeakMap()): Finder<HTMLElement> {
  return (step: GuideStep) => {
    for (let which = 0; which < step.targets.length; which++) {
      const drawn = firstDrawn(step.targets[which].selector);
      if (!drawn) continue;
      let { el, rect } = drawn;
      if (el.closest('[inert], [aria-hidden="true"]')) return { el, which, state: 'covered' };
      const frame = visibleFrame();
      const pinned = isViewportPinned(el);
      const tries = scrollTries.get(el) ?? 0;
      const settled = tries >= SCROLL_TRIES;
      const centred = nearFrameCenter(rect, frame);

      if (pinned) {
        // Top chrome (Feed/menu "+"): no scroll — only show when already on screen.
        if (!overlapsFrame(rect, frame)) return { el, which, state: 'covered' };
      } else if (!settled && !centred) {
        const moved = bringGuideTargetIntoView(el, frame);
        // No movement (already at the end of the scroller) → stop. Else count this try.
        scrollTries.set(el, Math.abs(moved) < SCROLL_DEADZONE ? SCROLL_TRIES : tries + 1);
        rect = el.getBoundingClientRect();
        const nowSettled = (scrollTries.get(el) ?? 0) >= SCROLL_TRIES;
        const nowCentred = nearFrameCenter(rect, frame);
        // Only show once centred. After max tries, fall back to "mostly on screen" so a tall row
        // at the end of a list still gets a ring instead of looping forever.
        if (nowCentred || (nowSettled && (mostlyInFrame(rect, frame) || overlapsFrame(rect, frame)))) {
          scrollTries.set(el, SCROLL_TRIES);
          return { el, which, state: hitVisible(el, rect) ? 'visible' : 'covered' };
        }
        return { el, which, state: 'covered' };
      } else if (!pinned && settled && !overlapsFrame(rect, frame)) {
        return { el, which, state: 'covered' };
      } else if (!pinned && (centred || mostlyInFrame(rect, frame) || comfortablyVisible(rect, frame))) {
        // Lock: a later scroll event must not wipe tries and start centering again.
        scrollTries.set(el, SCROLL_TRIES);
      }
      return { el, which, state: hitVisible(el, rect) ? 'visible' : 'covered' };
    }
    return null;
  };
}

/** The dimmed, blurred screen with the target cut out of it, and the ring around the cut-out. */
export function spotlight(view: View) {
  const hole = {
    left: view.box.left - HOLE_PAD,
    top: view.box.top - HOLE_PAD,
    width: view.box.width + HOLE_PAD * 2,
    height: view.box.height + HOLE_PAD * 2,
    borderRadius: Math.min(view.radius + HOLE_PAD, (view.box.height + HOLE_PAD * 2) / 2),
  };
  const ring = {
    left: hole.left - 2,
    top: hole.top - 2,
    width: hole.width + 4,
    height: hole.height + 4,
    borderRadius: hole.borderRadius + 2,
  };
  const mask = cutOutMask(view.screen, { ...hole, radius: hole.borderRadius });
  // Same box as the mask, pinned to the viewport origin. `inset: 0` in the stylesheet is the
  // floor; these pixels keep the hole lined up with the ring when the window is larger than
  // `innerHeight` alone.
  // The four panels around the cut-out that take the taps meant for the rest of the screen (the owner, 2026-11-07:
  // "quando ofuscado outros botões não podem manusear"). A mask cuts the blur but not the hit-test, so the screen
  // under the blur is kept from the member's finger by these instead; the target and the bubble stay free.
  const { width, height } = view.screen;
  const right = hole.left + hole.width;
  const bottom = hole.top + hole.height;
  const panel = (left: number, top: number, w: number, h: number) => ({ left, top, width: Math.max(0, w), height: Math.max(0, h) });
  const blocks = [
    panel(0, 0, width, hole.top),
    panel(0, bottom, width, height - bottom),
    panel(0, hole.top, hole.left, hole.height),
    panel(right, hole.top, width - right, hole.height),
  ];
  return {
    dim: {
      maskImage: mask,
      WebkitMaskImage: mask,
      maskSize: '100% 100%',
      WebkitMaskSize: '100% 100%',
      maskRepeat: 'no-repeat',
      WebkitMaskRepeat: 'no-repeat',
      width: view.screen.width,
      height: view.screen.height,
    },
    ring,
    blocks,
  };
}

export interface GuideHostProps {
  /** Whose progress this is; also names this device's copy. */
  storageId: string;
  chapters: readonly GuideChapter[];
  /** The page the member is on. */
  pathname: string;
  reduceMotion: boolean;
  /** The product's words for a key, or '' when it has none (the step's own fallback is shown). */
  translate: (key: string) => string;
  laterLabel: string;
  /** "Ignorar" / "Ignore" — used on chapters that must not force a payment or optional step. */
  ignoreLabel: string;
  /** "2 de 7", in the product's language. */
  stepCount: (n: number, total: number) => string;
  load: () => Promise<GuideOutcome>;
  save: (chapter: GuideChapterName, step: number, done: boolean) => Promise<unknown>;
  /** The product's class on the guide's root, where its stylesheet gives the guide its colours. */
  className?: string;
}

export function GuideHost({
  storageId, chapters, pathname, reduceMotion, translate, laterLabel, ignoreLabel, stepCount, load, save, className,
}: GuideHostProps) {
  const names = useMemo(() => chapters.map((c) => c.name), [chapters]);
  const [state, setState] = useState<'loading' | 'on' | 'off'>('loading');
  const [view, setView] = useState<View | null>(null);

  const progress = useRef<GuideProgress>(readLocalGuide(storageId));
  /** Chapters put away with "Mais tarde" until a timestamp on this device (hours, not just this visit). */
  const laterUntil = useRef<GuideLaterUntil>(readLocalGuideLater(storageId));
  /** Since when each chapter's current control has been missing. */
  const goneSince = useRef(new Map<GuideChapterName, number>());
  const quietUntil = useRef(0);
  const viewRef = useRef<View | null>(null);
  const targetRef = useRef<HTMLElement | null>(null);
  const pathnameRef = useRef(pathname);
  const scrollTries = useRef(new WeakMap<Element, number>());
  /** The last step written per chapter, so the same write is never sent twice. */
  const lastSent = useRef(new Map<GuideChapterName, string>());

  // ── Progress ──────────────────────────────────────────────────────────────────────────────

  const send = useCallback((name: GuideChapterName, step: number, done: boolean) => {
    const key = `${step}:${done}`;
    if (lastSent.current.get(name) === key) return;
    lastSent.current.set(name, key);
    void save(name, step, done).catch(() => undefined);
  }, [save]);

  const record = useCallback((name: GuideChapterName, step: number, done: boolean) => {
    if (progress.current[name]?.done) return; // a finished chapter never reopens, here or in the database
    progress.current = { ...progress.current, [name]: { step, done } };
    writeLocalGuide(storageId, progress.current);
    send(name, step, done);
    if (guideFinished(progress.current, names)) setState('off');
  }, [names, send, storageId]);

  // One read when the guide loads. Anything but a clear answer keeps the guide quiet.
  useEffect(() => {
    let live = true;
    void load().catch((): GuideOutcome => ({ status: 'failed' })).then((outcome) => {
      if (!live) return;
      if (outcome.status !== 'ok' || !outcome.enabled) {
        setState('off');
        return;
      }
      const merged = mergeGuideProgress(progress.current, outcome.progress);
      progress.current = merged;
      writeLocalGuide(storageId, merged);
      // What this device knows and the database does not (a step passed offline) goes up now.
      for (const name of names) {
        const mine = merged[name];
        if (!mine) continue;
        const theirs = outcome.progress[name];
        const ahead = !theirs || (!theirs.done && (mine.done || mine.step > theirs.step));
        if (ahead) send(name, mine.step, mine.done);
        else lastSent.current.set(name, `${theirs.step}:${theirs.done}`);
      }
      setState(guideFinished(merged, names) ? 'off' : 'on');
    });
    return () => { live = false; };
  }, [load, names, send, storageId]);

  // A new page clears "gone" timers; "Mais tarde" is kept for hours on this device (not cleared here).
  useEffect(() => {
    pathnameRef.current = pathname;
    goneSince.current.clear();
    scrollTries.current = new WeakMap();
    laterUntil.current = readLocalGuideLater(storageId);
  }, [pathname, storageId]);

  // ── Moving on ─────────────────────────────────────────────────────────────────────────────

  const hide = useCallback(() => {
    targetRef.current = null;
    if (viewRef.current) {
      viewRef.current = null;
      setView(null);
    }
  }, []);

  const advance = useCallback((chapter: GuideChapter, index: number, pause = BETWEEN_MS) => {
    const next = nextStep(chapter, index);
    record(chapter.name, next.step, next.done);
    quietUntil.current = performance.now() + pause;
    goneSince.current.delete(chapter.name);
    hide();
  }, [hide, record]);

  const putAway = useCallback(() => {
    const current = viewRef.current;
    if (!current) return;
    const action = dismissGuideChapter(current.chapter);
    if (action.kind === 'ignore') {
      // Payment / booking / optional invites: count as done so the score is not held to a purchase.
      record(current.chapter.name, action.step, action.done);
      hide();
      return;
    }
    const next: GuideLaterUntil = {
      ...readLocalGuideLater(storageId),
      [current.chapter.name]: action.until,
    };
    laterUntil.current = next;
    writeLocalGuideLater(storageId, next);
    hide();
  }, [hide, record, storageId]);

  // ── Looking at the screen ─────────────────────────────────────────────────────────────────

  const look = useCallback(() => {
    const now = performance.now();
    if (document.hidden || blocked() || now < quietUntil.current) {
      hide();
      return;
    }
    const find = makeFinder(scrollTries.current);
    const savedStep = (name: GuideChapterName) => progress.current[name]?.step ?? 0;
    // Drop chapters whose "Mais tarde" hours have passed, and keep the set in sync with storage.
    const clock = Date.now();
    const activeLater = guideLaterSet(laterUntil.current, clock);
    if (Object.keys(laterUntil.current).length !== activeLater.size) {
      const trimmed: GuideLaterUntil = {};
      for (const name of activeLater) trimmed[name] = laterUntil.current[name]!;
      laterUntil.current = trimmed;
      writeLocalGuideLater(storageId, trimmed);
    }

    for (const chapter of candidateChapters(chapters, pathnameRef.current, progress.current, activeLater)) {
      let saved = savedStep(chapter.name);
      const settled = passSettledSteps(chapter, saved, isDrawn);
      if (settled !== saved) {
        record(chapter.name, settled, settled >= chapter.steps.length);
        if (settled >= chapter.steps.length) continue;
        saved = settled;
      }
      const missing = stepMissing(chapter, saved, find);
      if (!missing) goneSince.current.delete(chapter.name);
      else if (!goneSince.current.has(chapter.name)) goneSince.current.set(chapter.name, now);
      const allowRewind = missing && now - goneSince.current.get(chapter.name)! >= GONE_FOR_MS;

      const decision = decideStep(chapter, saved, find, allowRewind);
      if (!decision) continue;
      if (decision.rewound) {
        record(chapter.name, decision.index, false);
        goneSince.current.delete(chapter.name);
      }
      const el = decision.found.el;
      // Keep the ring frozen once this step is on — the scroll lock's body pin and visualViewport
      // jitter used to rewrite the box every 250 ms and the focus trembled on small phones.
      const frozen = viewRef.current;
      if (
        frozen
        && frozen.chapter === chapter
        && frozen.index === decision.index
        && frozen.which === decision.found.which
      ) {
        targetRef.current = el;
        // The ring stays put. The blur's box follows the window, or a short first measure
        // leaves the navbar, the rail and the bottom bar sharp.
        const screen = guideViewport();
        if (screen.width !== frozen.screen.width || screen.height !== frozen.screen.height) {
          const next = { ...frozen, screen };
          viewRef.current = next;
          setView(next);
        }
        return;
      }
      const next: View = {
        chapter,
        index: decision.index,
        which: decision.found.which,
        box: boxOf(el.getBoundingClientRect()),
        radius: parseFloat(getComputedStyle(el).borderTopLeftRadius) || 12,
        screen: guideViewport(),
      };
      targetRef.current = el;
      viewRef.current = next;
      setView(next);
      return;
    }
    hide();
  }, [chapters, hide, record, reduceMotion, storageId]);

  useEffect(() => {
    if (state !== 'on') return;
    look();
    const timer = window.setInterval(look, LOOK_EVERY_MS);
    window.addEventListener('resize', look);
    // While a bubble is up the page is scroll-locked — ignore scroll noise (and our own scrolls)
    // so Settings › Acessibilidade cannot re-enter look() and shake the focus.
    const onScroll = () => {
      if (viewRef.current || guideScrollEventQuiet()) return;
      look();
    };
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('resize', look);
      window.removeEventListener('scroll', onScroll, { capture: true });
    };
  }, [look, state]);

  // A tap on the highlighted control is the step done. Capture phase: it is seen before the
  // control's own handler moves the screen on.
  useEffect(() => {
    if (state !== 'on') return;
    const onTap = (event: MouseEvent) => {
      const current = viewRef.current;
      const target = targetRef.current;
      if (!current || !target || !(event.target instanceof Node)) return;
      if (current.chapter.steps[current.index].until === 'tap' && target.contains(event.target)) {
        advance(current.chapter, current.index);
      }
    };
    document.addEventListener('click', onTap, true);
    return () => document.removeEventListener('click', onTap, true);
  }, [advance, state]);

  // What a screen signals (a story published, a message sent to Panfilo.ai) completes the step that
  // waits for it — even when its bubble is hidden or was put away: the member did the action.
  useEffect(() => {
    if (state !== 'on') return;
    return onGuideSignal((signal) => {
      const none = new Set<GuideChapterName>();
      for (const chapter of candidateChapters(chapters, pathnameRef.current, progress.current, none)) {
        const saved = progress.current[chapter.name]?.step ?? 0;
        if (chapter.steps[saved]?.until !== signal) continue;
        advance(chapter, saved, signal === 'story-published' ? AFTER_PUBLISH_MS : BETWEEN_MS);
        return;
      }
    });
  }, [advance, chapters, state]);

  // Escape is the same exit as the bubble button (Mais tarde or Ignorar).
  useEffect(() => {
    if (!view) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') putAway();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [putAway, view]);

  // The blurred screen does not scroll (the owner, 2026-11-07: "NÃO PODE FAZER SCROLLING na tela fusca"): the platform's one
  // counted lock (lib/scrollLock.ts — overflow, the touch guard and the iOS pin) is held while a bubble points at something
  // and let go the moment it does not, so a step that needs the page to move (a control just out of reach, which the guide
  // brings into view itself) is never held still. The bubble's own exit is the way out.
  useScrollLock(state === 'on' && view !== null, 'first-visit-guide');

  if (state !== 'on') return null;

  const step = view?.chapter.steps[view.index];
  const lit = view ? spotlight(view) : null;
  const count = view?.chapter.steps.length ?? 0;
  const tag = !view || !step ? null
    : isPanfiloStep(step) ? 'Panfilo.ai'
    : count > 1 ? stepCount(view.index + 1, count)
    : null;
  const exitLabel = view?.chapter.dismiss === 'ignore' ? ignoreLabel : laterLabel;

  return createPortal(
    <div className={['guide-root', reduceMotion && 'guide-root--still', className].filter(Boolean).join(' ')}>
      <div className={`guide-dim${lit ? ' is-on' : ''}`} style={lit?.dim} aria-hidden="true" />
      <div className={`guide-ring${lit ? ' is-on' : ''}`} style={lit?.ring} aria-hidden="true" />
      {lit?.blocks.map((style, index) => <div key={index} className="guide-block" style={style} aria-hidden="true" />)}
      {view && step && (
        <GuideBubble
          key={`${view.chapter.name}:${view.index}:${view.which}`}
          text={translate(step.targets[view.which].text) || step.targets[view.which].fallback}
          tag={tag}
          laterLabel={exitLabel}
          shape={step.shape}
          place={step.place}
          target={view.box}
          onLater={putAway}
        />
      )}
    </div>,
    document.body,
  );
}
