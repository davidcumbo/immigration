/**
 * Paths — batched behavioural signal emission.
 *
 * Modelled on how ShortPlayer already batches Shorts engagement: buffer in memory, flush
 * on a timer, on page-hide, and when the buffer fills. Nothing here ever throws, ever
 * blocks, or ever awaits on the render path — a telemetry failure must be invisible to
 * someone watching a video (§24, §27).
 *
 * WHAT MAY BE EMITTED (§19). The platform embeds external video as a plain <iframe> without
 * the host's player API, so from that surface we genuinely cannot know whether a video finished or
 * what fraction was watched. This module therefore never emits `video_complete` and never
 * sets `percentWatched` for embed playback; it reports real elapsed dwell time instead.
 * Fabricating a completion figure would corrupt the scoring with data nobody measured.
 */

import { sendPathSignals } from './pathsClient';
import type { PathSignal, PathSurface } from './types';

/** Flush cadence. Long enough to coalesce a burst, short enough to survive a tab close. */
const FLUSH_INTERVAL_MS = 10_000;
/** Matches the database's own default clamp, so a full buffer maps to exactly one call. */
const MAX_BUFFER = 20;
/** Below this, opening a video reads as a bounce rather than as interest. */
const QUICK_ABANDON_SECONDS = 10;

let buffer: PathSignal[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let listenersAttached = false;

/** True once Paths is known to be off for this viewer, so we stop buffering entirely. */
let disabled = false;

function flush(): void {
  if (buffer.length === 0) return;
  const batch = buffer;
  buffer = [];
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  // Deliberately not awaited: the caller is usually a click handler or an unmount.
  void sendPathSignals(batch);
}

function scheduleFlush(): void {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush();
  }, FLUSH_INTERVAL_MS);
}

/**
 * Flushes when the tab is hidden or torn down.
 *
 * `visibilitychange` is the reliable one on mobile, where `beforeunload` frequently never
 * fires — and mobile is where most of this platform's video watching happens.
 */
function attachLifecycleListeners(): void {
  if (listenersAttached || typeof document === 'undefined') return;
  listenersAttached = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  window.addEventListener('pagehide', flush);
}

/** Turns signal collection off for this session (viewer outside the rollout, flag off). */
export function setPathSignalsDisabled(value: boolean): void {
  disabled = value;
  if (value) {
    buffer = [];
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }
}

/**
 * Queues one signal.
 *
 * Safe to call from anywhere, including render-adjacent code: it does no I/O of its own
 * and cannot throw.
 */
export function recordPathSignal(signal: PathSignal, surface?: PathSurface): void {
  if (disabled) return;
  try {
    attachLifecycleListeners();
    buffer.push(surface ? { ...signal, surface } : signal);
    if (buffer.length >= MAX_BUFFER) flush();
    else scheduleFlush();
  } catch {
    // Telemetry must never break the page it is observing.
  }
}

/** Sends everything buffered right now. Call before navigating away from a video. */
export function flushPathSignals(): void {
  if (disabled) return;
  try {
    flush();
  } catch {
    /* ignore */
  }
}

/**
 * Tracks one embedded-video viewing session.
 *
 * Returns a `close()` that reports what actually happened: a quick abandon when the
 * viewer bounced within a few seconds, otherwise dwell time on a `video_watch`. There is
 * no completion event because the embed cannot measure completion.
 */
export function startVideoWatch(
  postId: string,
  surface: PathSurface = 'video_page',
  options: { isRepeat?: boolean } = {}
): { close: () => void } {
  const startedAt = Date.now();
  let closed = false;

  recordPathSignal(
    { type: options.isRepeat ? 'video_repeat' : 'video_open', postId },
    surface
  );

  return {
    close() {
      if (closed) return;
      closed = true;
      const elapsedSeconds = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
      if (elapsedSeconds < QUICK_ABANDON_SECONDS) {
        recordPathSignal({ type: 'quick_abandon', postId }, surface);
      } else {
        // No percentWatched: it is not measurable here and must not be invented.
        recordPathSignal({ type: 'video_watch', postId, watchSeconds: elapsedSeconds }, surface);
      }
      flushPathSignals();
    },
  };
}

/** Test seam. Not used in production code. */
export function __resetPathSignalsForTest(): void {
  buffer = [];
  disabled = false;
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

/** Test seam: what is currently buffered. */
export function __peekPathSignalBuffer(): readonly PathSignal[] {
  return buffer;
}
