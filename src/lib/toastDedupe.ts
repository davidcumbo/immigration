/**
 * Duplicate-toast suppression, kept separate from ToastContext.tsx so the
 * decision itself can be tested without rendering React.
 *
 * Exists for the failure mode a flaky connection produces: several
 * independent queries/mutations fail within the same moment (a network drop
 * mid-scroll, a reconnect that's still settling) and each one's own catch
 * block calls addToast with essentially the same message. The global
 * OfflineIndicator banner already says "you're offline" once; a wall of
 * identical toasts on top of it is the "dozens of repetitive errors" this
 * exists to prevent (Phase 6 §12/§27).
 *
 * Scoped to EXACT duplicates (same type AND message) within a short window
 * only — never to error toasts in general. A real, unrelated error (client-
 * side validation, a genuine 5xx) must still show even while offline; only a
 * REPEAT of something already shown a moment ago is suppressed.
 */

/** How long an identical (type, message) pair is suppressed after being shown. */
export const DUPLICATE_SUPPRESSION_MS = 4000;

export function toastDedupeKey(type: string, message: string): string {
  return `${type}:${message}`;
}

/**
 * Whether a toast should be suppressed as a recent duplicate, given the map
 * of {key -> last-shown timestamp} and the current time. Pure — does not
 * mutate `recent`; the caller records the show/prune separately.
 */
export function isDuplicateToast(
  recent: ReadonlyMap<string, number>,
  key: string,
  now: number,
  windowMs: number = DUPLICATE_SUPPRESSION_MS,
): boolean {
  const lastShownAt = recent.get(key);
  return lastShownAt !== undefined && now - lastShownAt < windowMs;
}

/** Removes entries older than `windowMs`, mutating `recent` in place. */
export function pruneStaleToastKeys(
  recent: Map<string, number>,
  now: number,
  windowMs: number = DUPLICATE_SUPPRESSION_MS,
): void {
  for (const [key, at] of recent) {
    if (now - at >= windowMs) recent.delete(key);
  }
}
