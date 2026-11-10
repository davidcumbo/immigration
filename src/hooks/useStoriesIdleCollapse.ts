import { useEffect, useRef, useState } from 'react';

/** Quiet seconds before the Home stories strip shrinks to the empty-band height. */
export const STORIES_IDLE_MS = 3200;
/** Treat the feed as at the top within this many pixels (rubber-band / sub-pixel scroll). */
export const STORIES_TOP_SLACK_PX = 8;

function feedAtTop(): boolean {
  return (typeof window !== 'undefined' ? window.scrollY : 0) <= STORIES_TOP_SLACK_PX;
}

/**
 * After `idleMs` without pointer, touch or key WHILE the feed is at the top, returns true so
 * the stories strip can take the empty-band height. Scroll away from the top never collapses —
 * only quiet time at the top does. Any pointer/touch/key, or leaving the top, opens it again.
 * One rAF coalesces pointermove / scroll noise so the feed does not re-render on every pixel.
 */
export function useStoriesIdleCollapse(enabled: boolean, idleMs = STORIES_IDLE_MS): boolean {
  const [collapsed, setCollapsed] = useState(false);
  const collapsedRef = useRef(false);
  const atTopRef = useRef(true);

  useEffect(() => {
    if (!enabled) {
      collapsedRef.current = false;
      setCollapsed(false);
      return undefined;
    }

    let timer = 0;
    let raf = 0;

    const expand = () => {
      if (!collapsedRef.current) return;
      collapsedRef.current = false;
      setCollapsed(false);
    };

    const armIdle = () => {
      window.clearTimeout(timer);
      if (!atTopRef.current) return;
      timer = window.setTimeout(() => {
        if (!atTopRef.current) return;
        collapsedRef.current = true;
        setCollapsed(true);
      }, idleMs);
    };

    const bumpActivity = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        expand();
        armIdle();
      });
    };

    const onScroll = () => {
      if (raf) return;
      raf = window.requestAnimationFrame(() => {
        raf = 0;
        const top = feedAtTop();
        atTopRef.current = top;
        if (!top) {
          window.clearTimeout(timer);
          expand();
          return;
        }
        // Back at the top: open if it was collapsed mid-scroll, then wait for quiet again.
        expand();
        armIdle();
      });
    };

    atTopRef.current = feedAtTop();
    armIdle();

    const opts: AddEventListenerOptions = { passive: true, capture: true };
    window.addEventListener('pointerdown', bumpActivity, opts);
    window.addEventListener('pointermove', bumpActivity, opts);
    window.addEventListener('touchstart', bumpActivity, opts);
    window.addEventListener('keydown', bumpActivity, opts);
    window.addEventListener('scroll', onScroll, opts);
    return () => {
      window.clearTimeout(timer);
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('pointerdown', bumpActivity, opts);
      window.removeEventListener('pointermove', bumpActivity, opts);
      window.removeEventListener('touchstart', bumpActivity, opts);
      window.removeEventListener('keydown', bumpActivity, opts);
      window.removeEventListener('scroll', onScroll, opts);
    };
  }, [enabled, idleMs]);

  return collapsed;
}
