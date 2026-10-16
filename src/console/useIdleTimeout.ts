import { useEffect } from 'react';

const ACTIVITY_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
const CHECK_EVERY_MS = 15_000;

/**
 * Calls `onIdle` once after `minutes` without a key press, click, scroll or touch. It compares
 * wall-clock time rather than counting timer ticks, so a laptop that slept through the limit
 * signs out the moment it wakes instead of resuming as if no time had passed.
 */
export function useIdleTimeout(minutes: number, onIdle: () => void, enabled: boolean): void {
  useEffect(() => {
    if (!enabled) return;
    const limitMs = minutes * 60_000;
    let lastActivity = Date.now();
    let fired = false;
    const markActive = () => {
      lastActivity = Date.now();
    };
    const check = () => {
      if (fired || Date.now() - lastActivity < limitMs) return;
      fired = true;
      onIdle();
    };
    for (const event of ACTIVITY_EVENTS) window.addEventListener(event, markActive, { passive: true, capture: true });
    document.addEventListener('visibilitychange', check);
    const timer = window.setInterval(check, CHECK_EVERY_MS);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', check);
      for (const event of ACTIVITY_EVENTS) window.removeEventListener(event, markActive, { capture: true });
    };
  }, [minutes, onIdle, enabled]);
}
