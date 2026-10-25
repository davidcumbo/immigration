import { useEffect, useRef, useState } from 'react';

/** The video's counters slow down as they land. */
export function easeOutCubic(progress: number): number {
  const t = Math.min(1, Math.max(0, progress));
  return 1 - (1 - t) ** 3;
}

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;
}

/**
 * A figure that counts up to `target` when it appears or changes (from 0 the first time, from
 * the last value after), in `duration` ms: one requestAnimationFrame loop per figure, ended when
 * it lands. Shows the target at once under reduced motion or where frames are not available.
 */
export function useCountUp(target: number, duration = 900): number {
  const instant = !Number.isFinite(target) || reducedMotion() || typeof requestAnimationFrame !== 'function';
  const [value, setValue] = useState(instant ? target : 0);
  const shown = useRef(instant ? target : 0);

  useEffect(() => {
    if (instant) {
      shown.current = target;
      setValue(target);
      return undefined;
    }
    const origin = shown.current;
    const started = performance.now();
    let frame = 0;
    const step = (now: number) => {
      const progress = (now - started) / duration;
      const next = origin + (target - origin) * easeOutCubic(progress);
      shown.current = next;
      setValue(progress >= 1 ? target : next);
      if (progress < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target, duration, instant]);

  return value;
}
