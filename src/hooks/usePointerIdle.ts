import { useCallback, useEffect, useRef, useState } from 'react';
import { STORIES_IDLE_MS } from './useStoriesIdleCollapse';

/** Same quiet window as the Feed stories strip — keep Shorts chrome in step. */
export const POINTER_IDLE_MS = STORIES_IDLE_MS;

/**
 * After `idleMs` without pointer, touch, key or scroll, returns true.
 *
 * While idle, a pointer/touch down does NOT expand yet — the forthcoming click must reach
 * the remaining controls (avatar / repost / share) first; expand runs on the bubble `click`
 * (or shortly after pointerup if no click). Cursor move with no press still wakes at once.
 */
export function usePointerIdle(enabled: boolean, idleMs = POINTER_IDLE_MS): {
  idle: boolean;
  wake: () => void;
} {
  const [idle, setIdle] = useState(false);
  const idleRef = useRef(false);
  const timerRef = useRef(0);
  const rafRef = useRef(0);
  const deferWakeRef = useRef(false);

  const arm = useCallback(() => {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      idleRef.current = true;
      setIdle(true);
    }, idleMs);
  }, [idleMs]);

  const wake = useCallback(() => {
    deferWakeRef.current = false;
    if (idleRef.current) {
      idleRef.current = false;
      setIdle(false);
    }
    arm();
  }, [arm]);

  useEffect(() => {
    if (!enabled) {
      idleRef.current = false;
      deferWakeRef.current = false;
      setIdle(false);
      return undefined;
    }

    const bumpNow = () => {
      if (rafRef.current) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = 0;
        wake();
      });
    };

    /** Press while collapsed: hold expand until the click has fired on the control. */
    const onPress = () => {
      if (!idleRef.current) {
        bumpNow();
        return;
      }
      deferWakeRef.current = true;
    };

    const onClick = () => {
      if (deferWakeRef.current || idleRef.current) wake();
      else arm();
    };

    const onPointerUp = () => {
      if (!deferWakeRef.current) return;
      // Click usually follows; if the gesture produced none, still open shortly after.
      window.setTimeout(() => {
        if (deferWakeRef.current) wake();
      }, 50);
    };

    const onMove = () => {
      // Finger/cursor moving with no deferred press wakes immediately; during a tap on a
      // remaining button we keep deferring so the action is not stolen by a re-render.
      if (deferWakeRef.current) return;
      bumpNow();
    };

    arm();

    const opts: AddEventListenerOptions = { passive: true, capture: true };
    window.addEventListener('pointerdown', onPress, opts);
    window.addEventListener('touchstart', onPress, opts);
    window.addEventListener('pointermove', onMove, opts);
    window.addEventListener('pointerup', onPointerUp, opts);
    window.addEventListener('keydown', bumpNow, opts);
    window.addEventListener('scroll', bumpNow, opts);
    // Bubble: runs AFTER the button's onClick — action first, then expand.
    window.addEventListener('click', onClick, false);
    return () => {
      window.clearTimeout(timerRef.current);
      if (rafRef.current) window.cancelAnimationFrame(rafRef.current);
      window.removeEventListener('pointerdown', onPress, opts);
      window.removeEventListener('touchstart', onPress, opts);
      window.removeEventListener('pointermove', onMove, opts);
      window.removeEventListener('pointerup', onPointerUp, opts);
      window.removeEventListener('keydown', bumpNow, opts);
      window.removeEventListener('scroll', bumpNow, opts);
      window.removeEventListener('click', onClick, false);
    };
  }, [enabled, arm, wake]);

  return { idle, wake };
}
