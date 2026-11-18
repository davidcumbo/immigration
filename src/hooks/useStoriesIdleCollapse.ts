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
 * only quiet time at the top does. Leaving the top opens it again.
 *
 * While collapsed, a press does NOT expand yet — the forthcoming click must reach the feed /
 * menu button first (same as Shorts `usePointerIdle`); expand runs on the bubble `click`
 * (or shortly after pointerup if no click). Cursor move with no press still wakes at once.
 * One rAF coalesces pointermove / scroll noise so the feed does not re-render on every pixel.
 */
export function useStoriesIdleCollapse(enabled: boolean, idleMs = STORIES_IDLE_MS): boolean {
  const [collapsed, setCollapsed] = useState(false);
  const collapsedRef = useRef(false);
  const atTopRef = useRef(true);
  const deferExpandRef = useRef(false);

  useEffect(() => {
    if (!enabled) {
      collapsedRef.current = false;
      deferExpandRef.current = false;
      setCollapsed(false);
      return undefined;
    }

    let timer = 0;
    let raf = 0;

    const expand = () => {
      deferExpandRef.current = false;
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

    /** Press while collapsed: hold expand until the click has fired on the control. */
    const onPress = () => {
      if (!collapsedRef.current) {
        bumpActivity();
        return;
      }
      deferExpandRef.current = true;
    };

    const onClick = () => {
      if (deferExpandRef.current || collapsedRef.current) {
        expand();
        armIdle();
      } else {
        armIdle();
      }
    };

    const onPointerUp = () => {
      if (!deferExpandRef.current) return;
      // Click usually follows; if the gesture produced none, still open shortly after.
      window.setTimeout(() => {
        if (deferExpandRef.current) {
          expand();
          armIdle();
        }
      }, 50);
    };

    const onMove = () => {
      // Finger/cursor moving with no deferred press wakes immediately; during a tap on a
      // feed/menu button we keep deferring so the action is not stolen by a re-render.
      if (deferExpandRef.current) return;
      bumpActivity();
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
    window.addEventListener('pointerdown', onPress, opts);
    window.addEventListener('touchstart', onPress, opts);
    window.addEventListener('pointermove', onMove, opts);
    window.addEventListener('pointerup', onPointerUp, opts);
    window.addEventListener('keydown', bumpActivity, opts);
    window.addEventListener('scroll', onScroll, opts);
    // Bubble: runs AFTER the button's onClick — action first, then expand.
    window.addEventListener('click', onClick, false);
    return () => {
      window.clearTimeout(timer);
      if (raf) window.cancelAnimationFrame(raf);
      window.removeEventListener('pointerdown', onPress, opts);
      window.removeEventListener('touchstart', onPress, opts);
      window.removeEventListener('pointermove', onMove, opts);
      window.removeEventListener('pointerup', onPointerUp, opts);
      window.removeEventListener('keydown', bumpActivity, opts);
      window.removeEventListener('scroll', onScroll, opts);
      window.removeEventListener('click', onClick, false);
    };
  }, [enabled, idleMs]);

  return collapsed;
}
