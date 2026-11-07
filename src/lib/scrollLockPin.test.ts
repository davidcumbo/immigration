// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SCROLL_PINNED_ATTRIBUTE, acquireScrollLock, releaseOrphanScrollLocks, resetScrollLocksForTests } from './scrollLock';

function touchScreen(coarse: boolean) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: coarse && query.includes('coarse'),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  })) as unknown as typeof window.matchMedia;
}

const pinnedTop = () => document.body.style.getPropertyValue('--scroll-pinned-top');
const isPinned = () => document.body.hasAttribute(SCROLL_PINNED_ATTRIBUTE);

describe('the page is pinned under a lock on a touch screen (the page never scrolls under the menu on an iPhone)', () => {
  let scrollTo: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    resetScrollLocksForTests();
    scrollTo = vi.fn();
    window.scrollTo = scrollTo as unknown as typeof window.scrollTo;
    Object.defineProperty(window, 'scrollY', { value: 640, configurable: true });
    window.history.replaceState(null, '', '/feed');
  });
  afterEach(() => resetScrollLocksForTests());

  it('pins the body at its own offset while locked, and puts the page back where it was', () => {
    touchScreen(true);
    const release = acquireScrollLock('menu');
    expect(isPinned()).toBe(true);
    expect(pinnedTop()).toBe('-640px');
    release();
    expect(isPinned()).toBe(false);
    expect(pinnedTop()).toBe('');
    expect(scrollTo).toHaveBeenCalledWith({ top: 640, left: 0, behavior: 'instant' });
  });

  it('two overlapping locks pin once and unpin with the last one', () => {
    touchScreen(true);
    const a = acquireScrollLock('a');
    const b = acquireScrollLock('b');
    a();
    expect(isPinned()).toBe(true);
    b();
    expect(isPinned()).toBe(false);
    expect(scrollTo).toHaveBeenCalledTimes(1);
  });

  it('after a navigation the new page opens at the top: the old offset is not restored', () => {
    touchScreen(true);
    const release = acquireScrollLock('menu');
    window.history.pushState(null, '', '/my-groups');
    release();
    expect(isPinned()).toBe(false);
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('with a mouse nothing is pinned (the overflow lock is enough there)', () => {
    touchScreen(false);
    const release = acquireScrollLock('panel');
    expect(isPinned()).toBe(false);
    release();
    expect(scrollTo).not.toHaveBeenCalled();
  });

  it('an orphan pin with no holder is cleared by the guard\'s sweep', () => {
    document.body.setAttribute(SCROLL_PINNED_ATTRIBUTE, '');
    document.body.style.setProperty('--scroll-pinned-top', '-10px');
    expect(releaseOrphanScrollLocks()).toContain('body[data-scroll-pinned]');
    expect(isPinned()).toBe(false);
    expect(pinnedTop()).toBe('');
  });
});
