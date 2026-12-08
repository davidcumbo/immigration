import { useSyncExternalStore } from 'react';

/**
 * True near the top or once scrolling has stopped; false while the page is mid-scroll
 * past a small threshold. Used by the Home mode bar so it slides away during scroll and
 * returns when the reader pauses (owner: aparecer quando parar de fazer scrolling).
 *
 * One shared listener — same pattern as useHeaderScrollVisibility — so every reader agrees.
 */
const IDLE_MS = 140;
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

function onScroll() {
  const currentY = window.scrollY;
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
  }, IDLE_MS);
}

function subscribe(read: () => void): () => void {
  if (readers.size === 0) {
    window.addEventListener('scroll', onScroll, { passive: true });
  }
  readers.add(read);
  return () => {
    readers.delete(read);
    if (readers.size === 0) {
      window.removeEventListener('scroll', onScroll);
      clearIdle();
      visible = true;
    }
  };
}

export function useScrollIdleVisibility(): boolean {
  return useSyncExternalStore(subscribe, () => visible, () => true);
}
