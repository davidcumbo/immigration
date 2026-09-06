/**
 * Unified recommendation engine — batched behavioural signal emission.
 *
 * Modelled directly on src/lib/paths/signals.ts, which was in turn modelled on how
 * ShortPlayer batches Shorts engagement: buffer in memory, flush on a timer, on page-hide,
 * and when the buffer fills. Nothing here throws, blocks, or awaits on the render path —
 * a telemetry failure must be invisible to the person using the page.
 *
 * WHY BATCHING IS NOT OPTIONAL (§33). A per-action write would put one database round trip
 * on every impression, every card open and every scroll. This platform runs on a Postgres
 * instance with a 60-connection ceiling where an every-minute cron job once took the whole
 * site down. Coalescing a session's events into a handful of calls is a capacity
 * requirement, not an optimisation.
 *
 * WHAT MAY BE EMITTED. Only things actually observed. `dwellSeconds` is real elapsed time;
 * `percentWatched` is sent only by a player that can genuinely measure it. Inventing either
 * would corrupt the scoring with numbers nobody measured.
 */

import { sendRecEvents } from './client';
import type { RecEntityKind, RecEvent } from './types';

/** Long enough to coalesce a burst, short enough to survive a tab close. */
const FLUSH_INTERVAL_MS = 10_000;
/** Matches the database's own default clamp, so a full buffer maps to exactly one call. */
const MAX_BUFFER = 40;
/** Below this, opening something reads as a bounce rather than as interest. */
const QUICK_ABANDON_SECONDS = 5;

let buffer: RecEvent[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let listenersAttached = false;
let disabled = false;

/**
 * Entities already reported as seen this session.
 *
 * Impressions are the highest-volume event by far and are worth zero interest, so the only
 * thing repeating one buys is write load. Deduping in memory means a list that re-renders
 * twenty times still produces one impression per item.
 */
const impressionsSent = new Set<string>();

function flush(): void {
  if (buffer.length === 0) return;
  const batch = buffer;
  buffer = [];
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
  // Deliberately not awaited: the caller is usually a click handler or an unmount.
  void sendRecEvents(batch);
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
 * fires — and mobile is where most of this platform's usage happens.
 */
function attachLifecycleListeners(): void {
  if (listenersAttached || typeof document === 'undefined') return;
  listenersAttached = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flush();
  });
  window.addEventListener('pagehide', flush);
}

/** Turns collection off for this session (learning disabled, or viewer outside rollout). */
export function setRecSignalsDisabled(value: boolean): void {
  disabled = value;
  if (value) {
    buffer = [];
    impressionsSent.clear();
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
  }
}

/**
 * Queues one event.
 *
 * Safe to call from anywhere, including render-adjacent code: it does no I/O of its own
 * and cannot throw.
 */
export function recordRecEvent(event: RecEvent, surface?: string): void {
  if (disabled) return;
  try {
    attachLifecycleListeners();
    buffer.push(surface ? { ...event, surface } : event);
    if (buffer.length >= MAX_BUFFER) flush();
    else scheduleFlush();
  } catch {
    // Telemetry must never break the page it is observing.
  }
}

/** Sends everything buffered right now. Call before navigating away. */
export function flushRecSignals(): void {
  if (disabled) return;
  try {
    flush();
  } catch {
    /* ignore */
  }
}

/**
 * Records that an entity was actually shown, once per session.
 *
 * Impressions carry no interest weight — being shown something says nothing about wanting
 * it — but they are what drives fatigue control (§23), so a surface that never reports
 * them will keep re-showing content the viewer ignores.
 */
export function recordImpression(
  kind: RecEntityKind,
  id: string,
  surface?: string
): void {
  if (!id) return;
  const dedupeKey = `${kind}:${id}`;
  if (impressionsSent.has(dedupeKey)) return;
  impressionsSent.add(dedupeKey);
  recordRecEvent({ type: 'entity_impression', kind, id }, surface);
}

/** Records a batch of impressions — one call per visible list. */
export function recordImpressions(
  kind: RecEntityKind,
  ids: readonly string[],
  surface?: string
): void {
  for (const id of ids) recordImpression(kind, id, surface);
}

/** The viewer opened something. The most common positive signal on every surface. */
export function recordOpen(
  kind: RecEntityKind,
  id: string,
  surface?: string
): void {
  if (!id) return;
  recordRecEvent({ type: 'entity_open', kind, id }, surface);
}

/**
 * Search intent.
 *
 * The query string is sent, but the server stores only the topics and country it can
 * derive from it — never the raw text (§4, §34). Short queries are dropped: two characters
 * are a keystroke, not an intention.
 */
export function recordSearch(query: string, surface?: string): void {
  const trimmed = query.trim();
  if (trimmed.length < 3) return;
  recordRecEvent({ type: 'search', query: trimmed.slice(0, 200) }, surface);
}

/**
 * Tracks one viewing session on an entity.
 *
 * Returns a `close()` that reports what actually happened: a quick abandon when the viewer
 * bounced within a few seconds, otherwise real dwell time. There is no completion event
 * because most surfaces here genuinely cannot measure one.
 */
export function startDwell(
  kind: RecEntityKind,
  id: string,
  surface?: string
): { close: () => void } {
  const startedAt = Date.now();
  let closed = false;

  recordRecEvent({ type: 'entity_open', kind, id }, surface);

  return {
    close() {
      if (closed) return;
      closed = true;
      const elapsed = Math.max(0, Math.round((Date.now() - startedAt) / 1000));
      if (elapsed < QUICK_ABANDON_SECONDS) {
        recordRecEvent({ type: 'quick_abandon', kind, id }, surface);
      } else {
        recordRecEvent({ type: 'entity_dwell', kind, id, dwellSeconds: elapsed }, surface);
      }
      flushRecSignals();
    },
  };
}

/** Test seam. Not used in production code. */
export function __resetRecSignalsForTest(): void {
  buffer = [];
  disabled = false;
  impressionsSent.clear();
  if (timer) {
    clearTimeout(timer);
    timer = null;
  }
}

/** Test seam: what is currently buffered. */
export function __peekRecSignalBuffer(): readonly RecEvent[] {
  return buffer;
}
