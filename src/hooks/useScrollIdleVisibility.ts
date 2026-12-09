import { useSyncExternalStore } from 'react';

/**
 * True near the top or once scrolling has stopped; false while the page is mid-scroll
 * past a small threshold. Home mode bar hides on scroll motion and returns when idle —
 * the same model as FeedToTopButton (owner: exactamente como o botão de subir ao topo).
 *
 * Depends only on scroll movement, not on whether a finger is on the screen.
 */
/** Same idle as FeedToTopButton (`IDLE_MS = 700`). */
export const SCROLL_IDLE_MS = 700;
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
  const se = document.scrollingElement;
  return window.scrollY || se?.scrollTop || document.documentElement.scrollTop || 0;
}

/**
 * Mirror of FeedToTopButton's onScroll: hide on motion, arm idle show when still
 * past the top threshold.
 */
function onScroll() {
  const currentY = readScrollY();
  clearIdle();
  if (currentY < TOP_SHOW_Y) {
    setVisible(true);
    return;
  }
  setVisible(false);
  idleTimer = setTimeout(() => {
    idleTimer = null;
    if (readScrollY() >= TOP_SHOW_Y) setVisible(true);
  }, SCROLL_IDLE_MS);
}

function subscribe(read: () => void): () => void {
  if (readers.size === 0) {
    // window + document (capture), same dual listen the rest of Home uses for scroll.
    const opts: AddEventListenerOptions = { passive: true, capture: true };
    window.addEventListener('scroll', onScroll, opts);
    document.addEventListener('scroll', onScroll, opts);
  }
  readers.add(read);
  return () => {
    readers.delete(read);
    if (readers.size === 0) {
      const opts: AddEventListenerOptions = { capture: true };
      window.removeEventListener('scroll', onScroll, opts);
      document.removeEventListener('scroll', onScroll, opts);
      clearIdle();
      visible = true;
    }
  };
}

export function useScrollIdleVisibility(): boolean {
  return useSyncExternalStore(subscribe, () => visible, () => true);
}
