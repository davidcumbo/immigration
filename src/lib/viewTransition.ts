/**
 * Guarded document View Transitions for navigation morphs.
 * No-ops when unsupported, reduced-motion, or data-reduce-motion is on.
 * Does not change layout, fonts, header, or BottomNav — only the paint morph.
 */

function motionBlocked(): boolean {
  if (typeof document === 'undefined') return true;
  if (document.documentElement.getAttribute('data-reduce-motion') === 'true') return true;
  try {
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return true;
  } catch {
    /* ignore */
  }
  return false;
}

export function supportsViewTransition(): boolean {
  return typeof document !== 'undefined'
    && typeof (document as Document & { startViewTransition?: unknown }).startViewTransition === 'function'
    && !motionBlocked();
}

/** Run `update` inside a view transition when available; otherwise run immediately. */
export function withViewTransition(update: () => void): void {
  if (!supportsViewTransition()) {
    update();
    return;
  }
  try {
    (document as Document & {
      startViewTransition: (cb: () => void) => { finished: Promise<void> };
    }).startViewTransition(update);
  } catch {
    update();
  }
}

/** CSS view-transition-name for a post media morph (grid ↔ permalink). */
export function postMediaTransitionName(postId: string): string {
  return `himmih-post-media-${postId}`;
}

/** CSS view-transition-name for an avatar morph (feed ↔ profile). */
export function avatarTransitionName(userId: string): string {
  return `himmih-avatar-${userId}`;
}
