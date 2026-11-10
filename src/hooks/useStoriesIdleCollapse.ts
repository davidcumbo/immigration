import { useEffect, useRef, useState } from 'react';

/** Quiet seconds before the Home stories strip shrinks to the empty-band height. */
export const STORIES_IDLE_MS = 3200;

/**
 * After `idleMs` without pointer, touch, key or scroll, returns true so the stories strip can
 * take the empty-band height. Any of those wakes it again. One rAF coalesces pointermove noise so
 * the feed does not re-render on every pixel while the strip is already open.
 */
export function useStoriesIdleCollapse(enabled: boolean, idleMs = STORIES_IDLE_MS): boolean {
  const [collapsed, setCollapsed] = useState(false);
  const collapsedRef = useRef(false);

  useEffect(() => {
    if (!enabled) {
      collapsedRef.current = false;
      setCollapsed(false);
      return undefined;
    }

    let timer = window.setTimeout(() => {
      collapsedRef.current = true;
      setCollapsed(true);
    }, idleMs);
    let raf = 0;

    const bump = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        if (collapsedRef.current) {
          collapsedRef.current = false;
          setCollapsed(false);
        }
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          collapsedRef.current = true;
          setCollapsed(true);
        }, idleMs);
      });
    };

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

  return collapsed;
}
