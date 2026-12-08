import { useSyncExternalStore } from 'react';

/**
 * True while near the top or scrolling up; false once scrolling down past a small threshold.
 * Kept for Navigation.tsx's Home-only `max-md:-translate-y-full` guard (desktop Navbar when
 * mounted). Phone Home no longer mounts the site Navbar (App immersive top); Feed's mode bar
 * sticks under the safe area only. Every other page keeps its header stuck (profile / `.ui-bar`).
 *
 * ONE answer for every reader (the owner, 2026-10-24): each reader used to keep its own copy,
 * and a late Feed mount could disagree with the Navbar. One scroll listener, one shared value.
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
