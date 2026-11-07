// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { acquireScrollLock, installTouchScrollGuard, resetScrollLocksForTests } from './scrollLock';

/** A touch gesture from (x0, y0) to (x1, y1) on `target`; answers whether the move was allowed to scroll. */
function swipe(target: Element, y0: number, y1: number, x0 = 100, x1 = 100): boolean {
  const touch = (x: number, y: number) => ({ clientX: x, clientY: y, identifier: 1, target } as unknown as Touch);
  const start = new Event('touchstart', { bubbles: true, cancelable: true }) as TouchEvent;
  Object.defineProperty(start, 'touches', { value: [touch(x0, y0)] });
  target.dispatchEvent(start);
  const move = new Event('touchmove', { bubbles: true, cancelable: true }) as TouchEvent;
  Object.defineProperty(move, 'touches', { value: [touch(x1, y1)] });
  target.dispatchEvent(move);
  return !move.defaultPrevented;
}

/** A box that scrolls vertically: `total` px of content in a `size` px window, scrolled to `at`. */
function scroller(size: number, total: number, at: number): HTMLDivElement {
  const el = document.createElement('div');
  el.style.overflowY = 'auto';
  Object.defineProperty(el, 'clientHeight', { value: size, configurable: true });
  Object.defineProperty(el, 'scrollHeight', { value: total, configurable: true });
  el.scrollTop = at;
  document.body.appendChild(el);
  return el;
}

describe('the touch guard (the page never scrolls under an open layer)', () => {
  let uninstall = () => {};
  let release = () => {};
  beforeEach(() => {
    resetScrollLocksForTests();
    document.body.innerHTML = '';
    uninstall = installTouchScrollGuard();
  });
  afterEach(() => {
    release();
    uninstall();
    resetScrollLocksForTests();
  });

  it('lets every touch through while nothing is locked', () => {
    const plain = document.createElement('div');
    document.body.appendChild(plain);
    expect(swipe(plain, 300, 100)).toBe(true);
  });

  it('stops a swipe on something that does not scroll while a layer holds the lock', () => {
    release = acquireScrollLock('test');
    const scrim = document.createElement('div');
    document.body.appendChild(scrim);
    expect(swipe(scrim, 300, 100)).toBe(false);
    expect(swipe(scrim, 100, 300)).toBe(false);
  });

  it('lets a scroller inside the layer move, in the directions it still can', () => {
    release = acquireScrollLock('test');
    const middle = scroller(200, 1000, 400);
    const inner = document.createElement('p');
    middle.appendChild(inner);
    expect(swipe(inner, 300, 100)).toBe(true); // towards the end
    expect(swipe(inner, 100, 300)).toBe(true); // towards the start
  });

  it('stops the gesture at the scroller\'s edges, where it would chain to the page', () => {
    release = acquireScrollLock('test');
    const atTop = scroller(200, 1000, 0);
    expect(swipe(atTop, 100, 300)).toBe(false); // finger down at the top: nothing to scroll
    expect(swipe(atTop, 300, 100)).toBe(true);
    const atEnd = scroller(200, 1000, 800);
    expect(swipe(atEnd, 300, 100)).toBe(false); // finger up at the end
    expect(swipe(atEnd, 100, 300)).toBe(true);
  });

  it('a scroller whose content fits is no scroller', () => {
    release = acquireScrollLock('test');
    const fits = scroller(500, 400, 0);
    expect(swipe(fits, 300, 100)).toBe(false);
  });

  it('is a guard of the lock, not of the menu: index.css\'s own lock (aria-modal) counts too', () => {
    document.documentElement.style.overflow = 'hidden';
    const scrim = document.createElement('div');
    document.body.appendChild(scrim);
    expect(swipe(scrim, 300, 100)).toBe(false);
    document.documentElement.style.overflow = '';
    expect(swipe(scrim, 300, 100)).toBe(true);
  });

  it('leaves a drag inside the focused text field to the field: its caret and its selection', () => {
    release = acquireScrollLock('test');
    const field = document.createElement('textarea');
    document.body.appendChild(field);
    expect(swipe(field, 300, 100)).toBe(false); // not focused: an edge like any other
    field.focus();
    expect(swipe(field, 300, 100)).toBe(true);
    const other = document.createElement('div');
    document.body.appendChild(other);
    expect(swipe(other, 300, 100)).toBe(false); // the rest of the layer is still held
  });

  it('uninstalls cleanly', () => {
    release = acquireScrollLock('test');
    uninstall();
    const scrim = document.createElement('div');
    document.body.appendChild(scrim);
    expect(swipe(scrim, 300, 100)).toBe(true);
    uninstall = () => {};
  });
});
