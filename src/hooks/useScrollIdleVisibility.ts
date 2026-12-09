import { useSyncExternalStore } from 'react';

/**
 * True near the top or once scrolling has stopped; false while the page is mid-scroll
 * past a small threshold. Used by the Home mode bar so it slides away during scroll and
 * returns when the reader pauses (owner: aparecer quando parar de fazer scrolling).
 *
 * One shared listener — same pattern as useHeaderScrollVisibility — so every reader agrees.
 *
 * Scroll alone is not enough on phones: momentum gaps and document-targeted scroll events
 * would leave the bar stuck. Touch/wheel also hide it; idle only after the gesture settles.
 */
export const SCROLL_IDLE_MS = 320;
const TOP_SHOW_Y = 80;

let visible = true;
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
  return window.scrollY || document.documentElement.scrollTop || 0;
}

/** Hide while past the top; schedule a smooth return once motion stops. */
function bumpFromMotion() {
  const currentY = readScrollY();
  if (currentY < TOP_SHOW_Y) {
    clearIdle();
    setVisible(true);
    return;
  }
  setVisible(false);
  clearIdle();
  idleTimer = setTimeout(() => {
    idleTimer = null;
    setVisible(true);
  }, SCROLL_IDLE_MS);
}

function subscribe(read: () => void): () => void {
  if (readers.size === 0) {
    const opts: AddEventListenerOptions = { passive: true, capture: true };
    window.addEventListener('scroll', bumpFromMotion, opts);
    document.addEventListener('scroll', bumpFromMotion, opts);
    window.addEventListener('wheel', bumpFromMotion, opts);
    window.addEventListener('touchmove', bumpFromMotion, opts);
  }
  readers.add(read);
  return () => {
    readers.delete(read);
    if (readers.size === 0) {
      const opts: AddEventListenerOptions = { capture: true };
      window.removeEventListener('scroll', bumpFromMotion, opts);
      document.removeEventListener('scroll', bumpFromMotion, opts);
      window.removeEventListener('wheel', bumpFromMotion, opts);
      window.removeEventListener('touchmove', bumpFromMotion, opts);
      clearIdle();
      visible = true;
    }
  };
}

export function useScrollIdleVisibility(): boolean {
  return useSyncExternalStore(subscribe, () => visible, () => true);
}
