import { useEffect, useRef, useState } from 'react';

/** Finger travel (already damped) needed before a release triggers a refresh. */
const PULL_THRESHOLD = 64;
/** Indicator never travels further than this, no matter how far the finger does. */
const MAX_PULL = 96;
/** Rubber-band factor — each extra pixel of finger travel moves the indicator less. */
const RESISTANCE = 0.5;
/** Below this many px of raw finger travel, a touch is still a tap/scroll, not a pull. */
const COMMIT_THRESHOLD = 6;

export type PullPhase = 'idle' | 'pulling' | 'ready' | 'refreshing';

/**
 * Pull to refresh that arms at the top: it only arms when the page is already scrolled
 * to the very top (so it never fires mid-scroll), rubber-bands the indicator
 * distance rather than following the finger 1:1, and calls `onRefresh` once on
 * release past the threshold — staying pinned at the threshold distance while
 * `onRefresh`'s promise is in flight, then springing back.
 *
 * Reads/writes nothing about scroll position itself: the caller owns an
 * indicator that reads `phase`/`pullDistance` back and decides how to render
 * it (see PullToRefresh.tsx), so this hook has no DOM opinions beyond the
 * touch listeners it needs to track the gesture.
 *
 * Deliberately window-scoped, not container-scoped: this app's pages scroll at
 * the document level (see useHeaderScrollVisibility's own header comment for
 * the same convention), so `window.scrollY`/`window` touch listeners are the
 * existing pattern here, not a new one.
 */
export function usePullToRefresh(
  onRefresh: () => void | Promise<void>,
  options: { enabled?: boolean } = {},
): { phase: PullPhase; pullDistance: number; threshold: number } {
  const { enabled = true } = options;
  const [phase, setPhase] = useState<PullPhase>('idle');
  const [pullDistance, setPullDistance] = useState(0);

  // Read inside the touch handlers via a ref rather than a dependency, so the
  // listeners are attached once per mount instead of re-subscribing whenever
  // the caller passes a fresh (e.g. inline) onRefresh function.
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    if (!enabled) return;

    let startY: number | null = null;
    let committed = false; // true once the gesture has moved enough to count as a pull
    let refreshing = false;

    const reset = () => {
      startY = null;
      committed = false;
      setPullDistance(0);
      setPhase('idle');
    };

    const onTouchStart = (event: TouchEvent) => {
      if (refreshing || window.scrollY > 0 || event.touches.length !== 1) return;
      startY = event.touches[0].clientY;
      committed = false;
    };

    const onTouchMove = (event: TouchEvent) => {
      if (startY === null || refreshing) return;
      const rawDelta = event.touches[0].clientY - startY;

      if (rawDelta <= 0) {
        // Finger went back up, or the page scrolled out from under it (e.g. a
        // fling that resolved after this started) — not a pull.
        if (committed) reset();
        return;
      }
      if (!committed && rawDelta < COMMIT_THRESHOLD) return; // still could be a tap
      committed = true;

      const damped = Math.min(rawDelta * RESISTANCE, MAX_PULL);
      setPullDistance(damped);
      setPhase(damped >= PULL_THRESHOLD ? 'ready' : 'pulling');

      // Stop the browser's own pull-to-refresh/reload (Chrome/Android) and the
      // native overscroll bounce from also reacting to this same gesture — our
      // indicator is standing in for both. Only once committed: preventDefault
      // on every touchmove here would also swallow ordinary small scrolls.
      event.preventDefault();
    };

    const onTouchEnd = () => {
      if (startY === null) return;
      if (!committed) {
        reset();
        return;
      }
      startY = null;
      committed = false;

      setPullDistance((current) => {
        if (current < PULL_THRESHOLD) {
          setPhase('idle');
          return 0;
        }
        refreshing = true;
        setPhase('refreshing');
        Promise.resolve(onRefreshRef.current())
          .catch(() => {
            // A failed refresh still needs to spring the indicator back —
            // whatever surfaced the error (toast, inline state) is the
            // caller's job, not this gesture's.
          })
          .finally(() => {
            refreshing = false;
            reset();
          });
        return PULL_THRESHOLD; // pinned while refreshing, see the JSDoc above
      });
    };

    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: false });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [enabled]);

  return { phase, pullDistance, threshold: PULL_THRESHOLD };
}
