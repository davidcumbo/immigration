import { useCallback, useRef } from 'react';
import type React from 'react';

/**
 * Double tap to like, as on Instagram (the owner, 2026-10-24: "o usuario também pode gostar post ou
 * short clicando duas vezes nele"): two taps close in time and place on the media. Built on clicks,
 * not on the browser's dblclick, which iOS does not send for a tap.
 */
export const DOUBLE_TAP_MS = 300;
const DOUBLE_TAP_SLOP_PX = 40;

export interface Tap { at: number; x: number; y: number }

/** Whether `next` completes a double tap begun by `previous`. */
export function isDoubleTap(previous: Tap | null, next: Tap): boolean {
  if (!previous) return false;
  const elapsed = next.at - previous.at;
  return elapsed >= 0 && elapsed <= DOUBLE_TAP_MS
    && Math.hypot(next.x - previous.x, next.y - previous.y) <= DOUBLE_TAP_SLOP_PX;
}

/** A tap on a link, a field or a control is that control's, never half of a double tap. */
const OWN_TAP = 'a, input, textarea, select, label, [contenteditable="true"], button:not([data-double-tap])';

/**
 * A click handler that calls `onDoubleTap` on the second of two quick taps on the same spot. It
 * only observes: single taps keep doing whatever they did. A button that should still count (the
 * Short's pause target) carries `data-double-tap`.
 */
export function useDoubleTap(onDoubleTap: () => void): (event: React.MouseEvent) => void {
  const last = useRef<Tap | null>(null);
  return useCallback((event: React.MouseEvent) => {
    if (event.target instanceof Element && event.target.closest(OWN_TAP)) {
      last.current = null;
      return;
    }
    const tap = { at: event.timeStamp, x: event.clientX, y: event.clientY };
    if (isDoubleTap(last.current, tap)) {
      last.current = null;
      onDoubleTap();
    } else {
      last.current = tap;
    }
  }, [onDoubleTap]);
}
