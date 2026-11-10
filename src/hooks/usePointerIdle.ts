import { useEffect, useRef, useState } from 'react';
import { STORIES_IDLE_MS } from './useStoriesIdleCollapse';

/** Same quiet window as the Feed stories strip — keep Shorts chrome in step. */
export const POINTER_IDLE_MS = STORIES_IDLE_MS;

/**
 * After `idleMs` without pointer, touch, key or scroll, returns true. Any of those wakes it
 * again. One rAF coalesces pointermove noise so a full-screen surface (Shorts) does not
 * re-render on every pixel while chrome is already showing.
 */
export function usePointerIdle(enabled: boolean, idleMs = POINTER_IDLE_MS): boolean {
  const [idle, setIdle] = useState(false);
  const idleRef = useRef(false);

  useEffect(() => {
    if (!enabled) {
      idleRef.current = false;
      setIdle(false);
      return undefined;
    }

    let timer = 0;
    let raf = 0;

    const wake = () => {
      if (idleRef.current) {
        idleRef.current = false;
        setIdle(false);
      }
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        idleRef.current = true;
        setIdle(true);
      }, idleMs);
    };

    const bump = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        wake();
      });
    };

    wake();

    const opts: AddEventListenerOptions = { passive: true, capture: true };
    window.addEventListener('pointerdown', bump, opts);
    window.addEventListener('pointermove', bump, opts);
    window.addEventListener('touchstart', bump, opts);
    window.addEventListener('keydown', bump, opts);
    window.addEventListener('scroll', bump, opts);
    return () => {
      window.clearTimeout(timer);
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('pointerdown', bump, opts);
      window.removeEventListener('pointermove', bump, opts);
      window.removeEventListener('touchstart', bump, opts);
      window.removeEventListener('keydown', bump, opts);
      window.removeEventListener('scroll', bump, opts);
    };
  }, [enabled, idleMs]);

  return idle;
}
