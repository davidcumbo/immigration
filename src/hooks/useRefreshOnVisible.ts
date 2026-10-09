import { useEffect, useRef } from 'react';

/**
 * Keeps a screen's data reasonably current WITHOUT a Realtime channel.
 *
 * Realtime is reserved for chats (owner's rule, 2026-10-05): it is the one tier that does
 * not scale with compute, and its concurrent-connection cap is per plan. A screen that is
 * not a conversation — an owner's appointments, a list of requests — does not need each
 * change pushed to it the instant it happens. It needs to be right when someone looks.
 *
 * So this re-runs the screen's own fetch function:
 *   - when the tab becomes visible again or the window regains focus (throttled, because
 *     mobile browsers fire both events, repeatedly);
 *   - optionally on a slow timer, only while the tab is visible, for the few screens where
 *     someone genuinely sits and waits.
 *
 * It never runs on mount: the caller already fetches when it mounts, and mounting is
 * counted as "just refreshed" for the purposes of the throttle.
 */

/** Pure throttle rule, separate from the hook so it can be tested without rendering React. */
export function shouldRefreshNow(lastRefreshAt: number, now: number, minGapMs: number): boolean {
  return now - lastRefreshAt >= minGapMs;
}

export interface RefreshOnVisibleOptions {
  /** When false the hook is inert. Gate it on "this data is actually on screen". */
  enabled?: boolean;
  /** Floor between two refreshes, whatever triggered them. */
  minGapMs?: number;
  /** If set, also refresh this often while the tab is visible. Omit for focus-only. */
  pollMs?: number;
}

export function useRefreshOnVisible(
  refresh: () => void,
  { enabled = true, minGapMs = 30_000, pollMs }: RefreshOnVisibleOptions = {},
): void {
  // Always the latest closure, so the listeners below never call a fetch function captured
  // from a stale render — and the effect does not have to re-subscribe when it changes.
  const latestRefresh = useRef(refresh);
  latestRefresh.current = refresh;

  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;
    let lastRefreshAt = Date.now();

    const run = () => {
      if (document.visibilityState !== 'visible') return;
      const now = Date.now();
      if (!shouldRefreshNow(lastRefreshAt, now, minGapMs)) return;
      lastRefreshAt = now;
      latestRefresh.current();
    };

    document.addEventListener('visibilitychange', run);
    window.addEventListener('focus', run);
    const timer = pollMs ? window.setInterval(run, pollMs) : null;

    return () => {
      document.removeEventListener('visibilitychange', run);
      window.removeEventListener('focus', run);
      if (timer !== null) window.clearInterval(timer);
    };
  }, [enabled, minGapMs, pollMs]);
}
