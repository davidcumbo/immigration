// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  SCROLL_LOCK_ATTRIBUTE,
  acquireScrollLock,
  installScrollLockGuard,
  isScrollLocked,
  releaseOrphanScrollLocks,
  resetScrollLocksForTests,
  scrollLockCount,
} from './scrollLock';

const locked = () => document.body.hasAttribute(SCROLL_LOCK_ATTRIBUTE) && document.documentElement.hasAttribute(SCROLL_LOCK_ATTRIBUTE);
const unlocked = () =>
  !document.body.hasAttribute(SCROLL_LOCK_ATTRIBUTE)
  && !document.documentElement.hasAttribute(SCROLL_LOCK_ATTRIBUTE)
  && document.body.style.overflow === ''
  && document.documentElement.style.overflow === '';

describe('scrollLock — the one counted lock', () => {
  beforeEach(() => {
    resetScrollLocksForTests();
    document.body.style.overflow = '';
    document.documentElement.style.overflow = '';
  });
  afterEach(() => resetScrollLocksForTests());

  it('locks while any holder exists and unlocks only when the last one releases', () => {
    const a = acquireScrollLock('a');
    expect(locked()).toBe(true);
    const b = acquireScrollLock('b');
    expect(scrollLockCount()).toBe(2);
    a();
    expect(locked()).toBe(true);
    b();
    expect(unlocked()).toBe(true);
  });

  it('the order the holders close in does not matter — the 2026-10-08 bug: outer released first', () => {
    const outer = acquireScrollLock('viewer');
    const inner = acquireScrollLock('drawer');
    outer(); // React tears a deleted subtree down parent-first
    expect(locked()).toBe(true);
    inner();
    expect(unlocked()).toBe(true);
  });

  it('a release is idempotent: releasing twice cannot unlock someone else', () => {
    const a = acquireScrollLock('a');
    const b = acquireScrollLock('b');
    a();
    a();
    a();
    expect(locked()).toBe(true);
    expect(scrollLockCount()).toBe(1);
    b();
    expect(unlocked()).toBe(true);
  });

  it('never writes an inline style, and clears a legacy inline overflow with the last release', () => {
    const release = acquireScrollLock('x');
    expect(document.body.style.overflow).toBe('');
    document.body.style.overflow = 'hidden'; // a writer that bypassed the module
    release();
    expect(unlocked()).toBe(true);
  });

  it('releaseOrphanScrollLocks clears a stray lock only when nobody holds one, and says what it cleared', () => {
    document.body.style.overflow = 'hidden';
    document.documentElement.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
    expect(releaseOrphanScrollLocks().sort()).toEqual(['body.style.overflow', 'html[data-scroll-locked]']);
    expect(unlocked()).toBe(true);

    const release = acquireScrollLock('held');
    expect(releaseOrphanScrollLocks()).toEqual([]);
    expect(isScrollLocked()).toBe(true);
    release();
  });

  it('the guard clears an inline overflow the moment it appears with no holder', async () => {
    const reports: string[][] = [];
    const uninstall = installScrollLockGuard((cleared) => reports.push(cleared));
    document.body.style.overflow = 'hidden';
    await new Promise((resolve) => setTimeout(resolve, 0)); // MutationObserver delivers on a microtask
    expect(document.body.style.overflow).toBe('');
    expect(reports.flat()).toContain('body.style.overflow');

    // While a holder exists the guard leaves the lock alone.
    const release = acquireScrollLock('held');
    document.body.style.overflow = 'hidden';
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(isScrollLocked()).toBe(true);
    release();
    expect(unlocked()).toBe(true);
    uninstall();
  });
});
