import { useEffect } from 'react';

/**
 * The ONE way the platform stops the document from scrolling.
 *
 * Why this exists (2026-10-08): fourteen dialogs, sheets and viewers each did
 * `const prev = document.body.style.overflow; body.style.overflow = 'hidden'; cleanup: body.style.overflow = prev`.
 * With two of them open at once that "previous" value is the OTHER lock's `hidden`, and React runs the
 * cleanups of a deleted subtree parent-first — so the system Back button, a route change, or one Escape
 * handled by both layers restored `''` and then `'hidden'`. `<body style="overflow:hidden">` then survived
 * every navigation: buttons worked, the page never scrolled again until the app was closed and reopened.
 *
 * The rules that make the bug impossible rather than unlikely:
 *   1. No caller ever writes `overflow` itself. A lock is a token in a set; the page is locked while the
 *      set is non-empty. Releasing is idempotent and never "restores a previous value", so the order in
 *      which overlapping locks close cannot matter.
 *   2. The lock is an attribute (`data-scroll-locked` on <html> and <body>), styled in index.css. No inline
 *      style, so nothing can be "left behind" by a writer that forgot to clean up.
 *   3. A guard (installScrollLockGuard) clears any orphan — an inline `overflow` or the attribute with no
 *      holder — on every route change, when the tab comes back, and the moment such a style appears.
 *   4. `scrollLockInvariant.test.ts` and the security gate refuse any new `document.body.style.overflow`
 *      write outside this file.
 */

export const SCROLL_LOCK_ATTRIBUTE = 'data-scroll-locked';

const holders = new Set<symbol>();
const canUseDom = () => typeof document !== 'undefined' && !!document.documentElement && !!document.body;

/**
 * On a touch screen the page is also PINNED while locked (the owner, 2026-11-07: the page under the menu still
 * scrolled on an iPhone). iOS Safari scrolls <body> under a fixed layer whatever `overflow` says, and a touchmove
 * guard can lose to its momentum; a body that is `position: fixed` at its own scroll offset cannot move at all.
 * index.css styles `body[data-scroll-pinned]` from `--scroll-pinned-top`; the offset is put back on release — only
 * on the same page: after a navigation the new page opens at the top (the platform's rule).
 */
export const SCROLL_PINNED_ATTRIBUTE = 'data-scroll-pinned';
const PINNED_TOP = '--scroll-pinned-top';
let pinned: { y: number; href: string } | null = null;
const touchScreen = () => typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;

function pin(body: HTMLElement): void {
  if (pinned || !touchScreen()) return;
  pinned = { y: window.scrollY, href: window.location.href };
  body.style.setProperty(PINNED_TOP, `${-pinned.y}px`);
  body.setAttribute(SCROLL_PINNED_ATTRIBUTE, '');
}

function unpin(body: HTMLElement): void {
  const was = pinned;
  pinned = null;
  body.removeAttribute(SCROLL_PINNED_ATTRIBUTE);
  body.style.removeProperty(PINNED_TOP);
  if (was && was.href === window.location.href && was.y > 0) window.scrollTo({ top: was.y, left: 0, behavior: 'instant' });
}

function apply(): void {
  if (!canUseDom()) return;
  const { documentElement, body } = document;
  if (holders.size > 0) {
    if (!documentElement.hasAttribute(SCROLL_LOCK_ATTRIBUTE)) documentElement.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
    if (!body.hasAttribute(SCROLL_LOCK_ATTRIBUTE)) body.setAttribute(SCROLL_LOCK_ATTRIBUTE, '');
    pin(body);
    return;
  }
  documentElement.removeAttribute(SCROLL_LOCK_ATTRIBUTE);
  body.removeAttribute(SCROLL_LOCK_ATTRIBUTE);
  unpin(body);
  // Whatever a legacy writer may have left inline goes with the last lock.
  if (body.style.overflow) body.style.overflow = '';
  if (documentElement.style.overflow) documentElement.style.overflow = '';
}

/**
 * Locks document scrolling until the returned function is called. Safe to call the release twice;
 * safe to release in any order; safe during server rendering (no-op without a document).
 */
export function acquireScrollLock(owner = 'scroll-lock'): () => void {
  const token = Symbol(owner);
  holders.add(token);
  apply();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holders.delete(token);
    apply();
  };
}

/** How many surfaces hold the lock right now. */
export function scrollLockCount(): number {
  return holders.size;
}

/** Whether the document is locked by a holder (not by a stray style — see releaseOrphanScrollLocks). */
export function isScrollLocked(): boolean {
  return holders.size > 0;
}

/**
 * With no holder left, removes anything that still freezes the document: an inline `overflow` on
 * <body>/<html> (a writer that bypassed this module) or the attribute itself. Returns what it cleared,
 * so the guard can log it and tests can assert it. Never touches anything while a holder exists.
 */
export function releaseOrphanScrollLocks(): string[] {
  if (!canUseDom() || holders.size > 0) return [];
  const cleared: string[] = [];
  const { documentElement, body } = document;
  if (body.style.overflow) { body.style.overflow = ''; cleared.push('body.style.overflow'); }
  if (documentElement.style.overflow) { documentElement.style.overflow = ''; cleared.push('html.style.overflow'); }
  if (body.hasAttribute(SCROLL_LOCK_ATTRIBUTE)) { body.removeAttribute(SCROLL_LOCK_ATTRIBUTE); cleared.push('body[data-scroll-locked]'); }
  if (documentElement.hasAttribute(SCROLL_LOCK_ATTRIBUTE)) { documentElement.removeAttribute(SCROLL_LOCK_ATTRIBUTE); cleared.push('html[data-scroll-locked]'); }
  if (body.hasAttribute(SCROLL_PINNED_ATTRIBUTE)) { pinned = null; body.removeAttribute(SCROLL_PINNED_ATTRIBUTE); body.style.removeProperty(PINNED_TOP); cleared.push('body[data-scroll-pinned]'); }
  return cleared;
}

/**
 * Self-healing: watches <body> and <html> for an inline `overflow` or the lock attribute appearing with
 * no holder, and clears it; also sweeps when the tab becomes visible again or a bfcache page is shown.
 * Route changes call releaseOrphanScrollLocks() from RouteScrollRestoration. Returns the uninstaller.
 */
export function installScrollLockGuard(report: (cleared: string[]) => void = () => {}): () => void {
  if (!canUseDom()) return () => {};
  const sweep = () => {
    const cleared = releaseOrphanScrollLocks();
    if (cleared.length > 0) report(cleared);
  };
  const observer = typeof MutationObserver === 'function' ? new MutationObserver(sweep) : null;
  observer?.observe(document.body, { attributes: true, attributeFilter: ['style', SCROLL_LOCK_ATTRIBUTE] });
  observer?.observe(document.documentElement, { attributes: true, attributeFilter: ['style', SCROLL_LOCK_ATTRIBUTE] });
  const onVisible = () => { if (document.visibilityState === 'visible') sweep(); };
  document.addEventListener('visibilitychange', onVisible);
  window.addEventListener('pageshow', sweep);
  sweep();
  return () => {
    observer?.disconnect();
    document.removeEventListener('visibilitychange', onVisible);
    window.removeEventListener('pageshow', sweep);
  };
}

/** The document is frozen: by a holder, or by index.css's own lock selectors (`:has([aria-modal])` and friends). */
function documentIsFrozen(): boolean {
  if (holders.size > 0 || document.documentElement.hasAttribute(SCROLL_LOCK_ATTRIBUTE)) return true;
  // The inline value is a legacy writer's; the computed one covers index.css's `:has()` locks (jsdom,
  // which runs the tests, reports a default computed `overflow` whatever the inline style says).
  const html = document.documentElement;
  const computed = getComputedStyle(html);
  const overflow = html.style.overflowY || html.style.overflow || computed.overflowY || computed.overflow;
  return overflow === 'hidden' || overflow === 'clip';
}

/** Whether `target` is in the text field that has focus (an input, a textarea, an editable block). */
function draggingInFocusedField(target: EventTarget | null): boolean {
  const focused = document.activeElement;
  if (!(target instanceof Node) || !(focused instanceof HTMLElement) || !focused.contains(target)) return false;
  return focused instanceof HTMLTextAreaElement || focused instanceof HTMLInputElement || focused.isContentEditable;
}

/** The nearest element under `target` (below <body>) that can still move in the direction of the finger. */
function scrollerThatCanMove(target: EventTarget | null, dx: number, dy: number): boolean {
  const vertical = Math.abs(dy) >= Math.abs(dx);
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body && el !== document.documentElement) {
    const style = getComputedStyle(el);
    const overflow = vertical ? style.overflowY : style.overflowX;
    if (overflow === 'auto' || overflow === 'scroll') {
      const size = vertical ? el.clientHeight : el.clientWidth;
      const total = vertical ? el.scrollHeight : el.scrollWidth;
      if (total > size + 1) {
        const at = vertical ? el.scrollTop : el.scrollLeft;
        const delta = vertical ? dy : dx;
        // Finger moving down scrolls towards the start; up, towards the end.
        if (delta > 0 && at > 0) return true;
        if (delta < 0 && at + size < total - 1) return true;
        // At this scroller's edge the gesture would chain to the page: it must not.
        return false;
      }
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * While the document is frozen, a touch may move only a scroller inside the open layer — never the page
 * under it. iOS ignores `overflow: hidden` on <html>/<body> for touch scrolling, so with the CSS lock
 * alone a swipe on a modal's edge, on the menu's scrim or past the end of a sheet's list dragged the page
 * beneath (the owner, 2026-11-07: "quando deslizo no menu, ele desliza a página abaixo… em nenhuma página
 * deve acontecer isso"). One non-passive touchmove listener for the whole app; a no-op while nothing is
 * locked. Returns the uninstaller.
 */
export function installTouchScrollGuard(): () => void {
  if (!canUseDom()) return () => {};
  let startX = 0;
  let startY = 0;
  const onStart = (e: TouchEvent) => {
    if (e.touches.length !== 1) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
  };
  const onMove = (e: TouchEvent) => {
    if (e.touches.length !== 1 || !e.cancelable || !documentIsFrozen()) return;
    // A drag inside the field the member is typing in moves its caret or its selection, not a page:
    // the platform menu's Panfilo input (and any sheet's) keeps those.
    if (draggingInFocusedField(e.target)) return;
    const dx = e.touches[0].clientX - startX;
    const dy = e.touches[0].clientY - startY;
    if (!scrollerThatCanMove(e.target, dx, dy)) e.preventDefault();
  };
  document.addEventListener('touchstart', onStart, { passive: true, capture: true });
  document.addEventListener('touchmove', onMove, { passive: false, capture: true });
  return () => {
    document.removeEventListener('touchstart', onStart, { capture: true });
    document.removeEventListener('touchmove', onMove, { capture: true });
  };
}

/**
 * Holds the scroll lock while `active` is true. Depends on `active` ONLY — never on an `onClose`
 * callback — so a parent re-render can neither re-run the lock nor swap its ownership.
 */
export function useScrollLock(active: boolean, owner?: string): void {
  useEffect(() => {
    if (!active) return;
    return acquireScrollLock(owner);
  }, [active, owner]);
}

/** Test seam: forget every holder (a test's leftovers must not leak into the next one). */
export function resetScrollLocksForTests(): void {
  holders.clear();
  apply();
}
