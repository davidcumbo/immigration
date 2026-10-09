import { useSyncExternalStore } from 'react';

/**
 * Whether the viewport is at least `px` wide, kept current as it is resized.
 *
 * For data that only a wide layout draws: a section hidden below a breakpoint with CSS still
 * fetches unless the fetch itself is gated, and on a phone that is a request for nothing.
 */
export function useMinWidth(px: number): boolean {
  const media = `(min-width: ${px}px)`;
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window === 'undefined' || !window.matchMedia) return () => {};
      const list = window.matchMedia(media);
      list.addEventListener('change', onChange);
      return () => list.removeEventListener('change', onChange);
    },
    () => (typeof window !== 'undefined' && !!window.matchMedia && window.matchMedia(media).matches),
    () => false,
  );
}
