/**
 * The only page turn in the story viewer.
 *
 * A sponsored slide is a slide in the same tray as a turismo story, so it has no turn of
 * its own. One call moves the scroller once. While that move is running, scroll reports,
 * snaps and a second finish do not move it again — a second move is what shook the page.
 */

export interface PageTurn {
  /** Slide the viewer has committed. */
  at: number;
  /** Slide a turn is moving to. Null when nothing is moving. */
  dest: number | null;
  /** The one correction that seats a turn has already been issued. */
  seating: boolean;
}

type ScrollMotion = 'smooth' | 'auto';

export type PageCommand =
  | { type: 'snap'; on: boolean }
  | { type: 'scroll'; top: number; behavior: ScrollMotion }
  | { type: 'stop' };

export interface PageScrollElement {
  scrollTop: number;
  style: { scrollSnapType: string };
  scrollTo(options: { top: number; behavior?: ScrollMotion }): void;
}

export function storyPageAt(at: number): PageTurn {
  return { at, dest: null, seating: false };
}

/**
 * Two faces of the cube meet when the author changes — one person's story against the next
 * person's, a sponsored slide against a turismo story, or one sponsor against another.
 * The same author keeps an ordinary slide.
 */
export function storySeamCubes(
  _kind: 'story' | 'ad' | 'end',
  _neighbour: 'story' | 'ad' | 'end',
  author: string,
  neighbourAuthor: string,
): boolean {
  return author !== neighbourAuthor;
}
export function storyPageIndex(scrollTop: number, height: number): number | null {
  if (!(height > 0) || !Number.isFinite(scrollTop)) return null;
  const index = Math.round(scrollTop / height);
  if (!Number.isInteger(index) || index < 0) return null;
  return index;
}

/**
 * Where the finger is, in pixels. Mandatory scroll-snap cannot hold this value: anything
 * short of the next snap line is forced back to the current slide, which is the shake
 * on the way forward. The caller turns snap off before applying it.
 */
export function fingerTravelTop(originTop: number, dy: number, maxTop: number): number {
  const next = originTop - dy;
  if (!Number.isFinite(next)) return originTop;
  return Math.min(Math.max(0, next), Math.max(0, maxTop));
}

/** The one snap line a finger lands on. `dir` 0 stays. A forward step off the end wraps when asked. */
export function fingerLanding(from: number, dir: number, lastSlot: number, wrapForward: boolean): number {
  if (!Number.isInteger(from) || from < 0) return 0;
  if (dir === 0) return from;
  if (wrapForward && dir > 0 && from >= lastSlot) return 0;
  return nextStoryPage(from, dir, lastSlot) ?? from;
}

/** One step. Null at either end. The end-of-tray wrap is `turnTo` back to 0. */
export function nextStoryPage(from: number, dir: number, lastSlot: number): number | null {
  if (!Number.isInteger(from) || !Number.isInteger(dir) || !Number.isInteger(lastSlot)) return null;
  if (dir === 0 || from < 0 || lastSlot < 0) return null;
  const next = from + dir;
  if (next < 0 || next > lastSlot) return null;
  return next;
}

export interface PageResult {
  page: PageTurn;
  commands: PageCommand[];
}

/** Move to `index`. Snap is off for the move, so it cannot pull the other way. A finger uses `auto`: one jump, after the native scroll is stopped, so it cannot shake against the snap. */
export function turnTo(
  page: PageTurn,
  index: number,
  height: number,
  scrollTop: number,
  motion: ScrollMotion = 'smooth',
): PageResult {
  if (!(height > 0) || !Number.isInteger(index) || index < 0) return { page, commands: [] };
  const top = index * height;
  if (Math.abs(scrollTop - top) <= 1) {
    return { page: { at: index, dest: null, seating: false }, commands: [{ type: 'snap', on: true }] };
  }
  const commands: PageCommand[] = [{ type: 'snap', on: false }];
  if (motion === 'auto') commands.push({ type: 'stop' });
  commands.push({ type: 'scroll', top, behavior: motion === 'auto' ? 'auto' : 'smooth' });
  return {
    page: { at: page.dest ?? page.at, dest: index, seating: false },
    commands,
  };
}

/** Next or previous. A press while a turn is in flight steps on from its destination. */
export function beginPageTurn(
  page: PageTurn,
  dir: number,
  lastSlot: number,
  height: number,
  scrollTop: number,
  motion: ScrollMotion = 'smooth',
): PageResult {
  const from = page.dest ?? page.at;
  const next = nextStoryPage(from, dir, lastSlot);
  if (next === null) return { page, commands: [] };
  return turnTo(page, next, height, scrollTop, motion);
}

/**
 * A scroll report. Positions crossed on the way to `dest` produce nothing: no commit and
 * no second scroll. The destination commits only once the scroller is actually on it.
 */
export function reportPageScroll(page: PageTurn, scrollTop: number, height: number): PageResult {
  if (!(height > 0) || !Number.isFinite(scrollTop)) return { page, commands: [] };
  if (page.dest !== null) {
    if (Math.abs(scrollTop - page.dest * height) > 1) return { page, commands: [] };
    return { page: { at: page.dest, dest: null, seating: false }, commands: [{ type: 'snap', on: true }] };
  }
  const reported = storyPageIndex(scrollTop, height);
  if (reported === null || reported === page.at) return { page, commands: [] };
  return { page: { at: reported, dest: null, seating: false }, commands: [] };
}

/**
 * The scroll stopped short of its destination. One instant seat, and only the first time.
 * A second call does not move anything.
 */
export function finishPageTurn(page: PageTurn, scrollTop: number, height: number): PageResult {
  if (page.dest === null || !(height > 0)) return { page, commands: [] };
  const top = page.dest * height;
  if (Math.abs(scrollTop - top) <= 1) {
    return { page: { at: page.dest, dest: null, seating: false }, commands: [{ type: 'snap', on: true }] };
  }
  if (page.seating) return { page, commands: [] };
  return {
    page: { ...page, seating: true },
    commands: [{ type: 'scroll', top, behavior: 'auto' }],
  };
}

/** A finger takes over. The turn stops where it is; the scroll position is not sent elsewhere. */
export function releasePageTurn(page: PageTurn): PageResult {
  if (page.dest === null) return { page, commands: [] };
  return {
    page: { at: page.at, dest: null, seating: false },
    commands: [{ type: 'stop' }, { type: 'snap', on: true }],
  };
}

/** Open, resize, or the end of a gesture. Never runs during a turn, and never animates. */
export function snapPage(page: PageTurn, scrollTop: number, height: number): PageCommand[] {
  if (page.dest !== null || !(height > 0)) return [];
  const top = page.at * height;
  if (Math.abs(scrollTop - top) <= 1) return [];
  return [{ type: 'scroll', top, behavior: 'auto' }];
}

export function applyPageCommands(el: PageScrollElement, commands: readonly PageCommand[]): void {
  for (const command of commands) {
    if (command.type === 'snap') el.style.scrollSnapType = command.on ? '' : 'none';
    else if (command.type === 'stop') el.scrollTop = el.scrollTop;
    else el.scrollTo({ top: command.top, behavior: command.behavior });
  }
}

/**
 * A short finger move finishes the page. Finger up is the next slide, finger down the
 * previous one. A tap or a sideways move returns 0.
 *
 * The distance the scroller already drifted does not cancel the flick. Forward drifts
 * past half the screen and, if ignored here, the snap pulls back while another scroll
 * pulls forward — that is the shake on advance. Back rarely drifts that far, which is
 * why only back felt reliable.
 */
export function flickPageDir(input: {
  dx: number;
  dy: number;
  dt: number;
  height: number;
  scrollTop: number;
  pageAt: number;
}): -1 | 0 | 1 {
  const { dx, dy, dt, height } = input;
  if (!(height > 0) || !Number.isFinite(dx) || !Number.isFinite(dy) || !Number.isFinite(dt)) return 0;
  const adx = Math.abs(dx);
  const ady = Math.abs(dy);
  if (ady < 16 || ady <= adx) return 0;
  const quick = dt >= 0 && dt <= 320 && ady >= 16;
  const clear = ady >= 28;
  if (!quick && !clear) return 0;
  return dy < 0 ? 1 : -1;
}
