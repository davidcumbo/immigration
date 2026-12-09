import { useSyncExternalStore } from 'react';

/**
 * True near the top or once scrolling has fully stopped; false while the page is
 * mid-scroll past a small threshold. Home mode bar slides away during scroll and
 * returns when the reader pauses (owner: aparecer quando parar de fazer scrolling).
 *
 * Root cause of “barra ainda aparece no scroll” on phones: iOS momentum fires
 * scroll sparsely. A short idle timer (≈300ms) re-shows the bar between those
 * gaps while the page is still moving. Fix:
 *   - hide on scroll / wheel / touchmove once past the top
 *   - never schedule a return while the finger is down
 *   - prefer `scrollend` for the return; long idle only as fallback
 */
/** Fallback when `scrollend` is missing — must outlast typical momentum gaps. */
export const SCROLL_IDLE_MS = 900;
/** Brief beat after `scrollend` before sliding the bar back. */
export const SCROLL_END_SHOW_MS = 160;
const TOP_SHOW_Y = 80;

let visible = true;
let touching = false;
let idleTimer: ReturnType<typeof setTimeout> | null = null;
const readers = new Set<() => void>();

function setVisible(next: boolean) {
  if (next === visible) return;
  visible = next;
  for (const read of readers) read();
}

function clearIdle() {
  if (idleTimer === null) return;
  clearTimeout(idleTimer);
  idleTimer = null;
}

function readScrollY(): number {
  const se = document.scrollingElement;
  return window.scrollY || se?.scrollTop || document.documentElement.scrollTop || 0;
}

function scheduleShow(delayMs: number) {
  clearIdle();
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (touching) return;
    setVisible(true);
  }, delayMs);
}

function hideForMotion() {
  const currentY = readScrollY();
  if (currentY < TOP_SHOW_Y) {
    clearIdle();
    setVisible(true);
    return;
  }
  setVisible(false);
  clearIdle();
  // While the finger is down, do not arm a return — wait for touchend + scrollend.
  if (touching) return;
  scheduleShow(SCROLL_IDLE_MS);
}

function onTouchStart() {
  touching = true;
  clearIdle();
}

function onTouchEnd() {
  touching = false;
  if (readScrollY() < TOP_SHOW_Y) {
    setVisible(true);
    return;
  }
  // Momentum may still run; keep hidden and wait for scrollend / long idle.
  setVisible(false);
  scheduleShow(SCROLL_IDLE_MS);
}

function onScrollEnd() {
  if (touching) return;
  if (readScrollY() < TOP_SHOW_Y) {
    clearIdle();
    setVisible(true);
    return;
  }
  scheduleShow(SCROLL_END_SHOW_MS);
}

function subscribe(read: () => void): () => void {
  if (readers.size === 0) {
    const opts: AddEventListenerOptions = { passive: true, capture: true };
    window.addEventListener('scroll', hideForMotion, opts);
    document.addEventListener('scroll', hideForMotion, opts);
    window.addEventListener('wheel', hideForMotion, opts);
    window.addEventListener('touchmove', hideForMotion, opts);
    window.addEventListener('touchstart', onTouchStart, opts);
    window.addEventListener('touchend', onTouchEnd, opts);
    window.addEventListener('touchcancel', onTouchEnd, opts);
    window.addEventListener('scrollend', onScrollEnd, opts);
    document.addEventListener('scrollend', onScrollEnd, opts);
  }
  readers.add(read);
  return () => {
    readers.delete(read);
    if (readers.size === 0) {
      const opts: AddEventListenerOptions = { capture: true };
      window.removeEventListener('scroll', hideForMotion, opts);
      document.removeEventListener('scroll', hideForMotion, opts);
      window.removeEventListener('wheel', hideForMotion, opts);
      window.removeEventListener('touchmove', hideForMotion, opts);
      window.removeEventListener('touchstart', onTouchStart, opts);
      window.removeEventListener('touchend', onTouchEnd, opts);
      window.removeEventListener('touchcancel', onTouchEnd, opts);
      window.removeEventListener('scrollend', onScrollEnd, opts);
      document.removeEventListener('scrollend', onScrollEnd, opts);
      clearIdle();
      touching = false;
      visible = true;
    }
  };
}

export function useScrollIdleVisibility(): boolean {
  return useSyncExternalStore(subscribe, () => visible, () => true);
}
