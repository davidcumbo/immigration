import { useSyncExternalStore } from 'react';

/**
 * True while near the top or scrolling up; false once scrolling down past a small threshold.
 * Drives Feed/Home only: the Navbar's mobile hide-on-scroll-down (Navigation.tsx, `isHome`)
 * and Feed's sticky mode bar, which reclaims the Navbar's 32px once it's hidden (Feed.tsx).
 * Every other page keeps its header stuck (profile toolbar / `.ui-bar`).
 *
 * ONE answer for every reader (the owner, 2026-10-24: "a barra desaparece quando se clica
 * enquanto scrolling"): each reader used to keep its own copy, and a copy that started late — a
 * Feed mounted again mid-scroll — could say "hidden" while the Navbar's said "shown", so the mode
 * bar moved up to the screen's top, under the visible Navbar, and vanished. Now there is one
 * scroll listener and one value, which every reader shares.
 */
let visible = true;
let lastY = 0;
const readers = new Set<() => void>();

function onScroll() {
  const currentY = window.scrollY;
  let next = visible;
  if (currentY < 80) next = true;
  else if (currentY > lastY + 4) next = false;
  else if (currentY < lastY - 4) next = true;
  lastY = currentY;
  if (next === visible) return;
  visible = next;
  for (const read of readers) read();
}

function subscribe(read: () => void): () => void {
  if (readers.size === 0) {
    lastY = window.scrollY;
    window.addEventListener('scroll', onScroll, { passive: true });
  }
  readers.add(read);
  return () => {
    readers.delete(read);
    if (readers.size === 0) window.removeEventListener('scroll', onScroll);
  };
}

export function useHeaderScrollVisibility(): boolean {
  return useSyncExternalStore(subscribe, () => visible, () => true);
}
