/**
 * Light device feedback. No-ops when the browser refuses vibrate or the member
 * has disabled vibration at the OS / browser level (`navigator.vibrate` returns false).
 */
export function haptic(ms: number): void {
  if (typeof navigator === 'undefined') return;
  if (typeof navigator.vibrate !== 'function') return;
  try {
    navigator.vibrate(ms);
  } catch {
    /* ignore — some browsers throw when vibration is blocked */
  }
}

/** Like / stamp only — 10ms, never used for unlike or other actions. */
export function hapticLike(): void {
  haptic(10);
}
