/**
 * Where a Shorts engagement batch goes: the Worker's queue, or the direct database call.
 *
 * POST /api/events/shorts (worker/events/) accepts the batch, queues it and records the raw
 * events in Workers Analytics Engine; the database applies it later, many batches per call, and
 * the Short's shared counters are written once per fold instead of once per viewer. Whether an
 * account is routed there is decided by the server (ENGAGEMENT_PIPELINE and its rollout share),
 * so this module learns it from the answers it gets and never needs a deploy to follow a switch:
 *
 *   202  the pipeline serves this account          → keep using it
 *   404  PIPELINE_OFF (off, draining, not in share,
 *        or not ready)                             → direct RPC, ask again in 10 minutes
 *   503 QUEUE_UNAVAILABLE / 429 RATE_LIMITED       → the pipeline is under pressure: try ONCE
 *                                                     more after its Retry-After, then drop
 *   any other 5xx / network failure               → the Worker, not the queue, is failing: try
 *                                                     once more; after three such failures in a
 *                                                     row treat the pipeline as off for 10 min
 *                                                     (the database is healthy — use it)
 *   401 / 400 / 413                                 → drop (a direct call would fail too)
 *
 * Two rules matter more than the rest:
 *   - A pipeline under PRESSURE never pushes its batch onto the direct RPC. That would move the
 *     load onto the database at exactly the moment the queue exists to keep it away from it.
 *     Telemetry is the first thing the platform gives up under pressure; playback is never
 *     touched. A Worker that is simply broken is a different case, and the direct RPC is right.
 *   - A page that is closing gets one request, with no chance to fall back. It uses the
 *     pipeline only when the pipeline already answered 202 in this tab; otherwise the direct
 *     RPC, exactly as before this module existed.
 */

import { fullJitter, jitterAbove, type RandomSource } from './reconnectBackoff';
import { platformUrl } from './platform';

export const ENGAGEMENT_ROUTE = '/api/events/shorts';
/** How long a "not for you" answer is trusted before asking again. */
export const PIPELINE_OFF_RECHECK_MS = 10 * 60_000;
/** Consecutive failures that are NOT queue pressure before the pipeline is treated as off. */
export const FAILURES_BEFORE_OFF = 3;
/** The single retry of a busy pipeline lands 2–8 s later when the server named no delay. */
const BUSY_RETRY_POLICY = Object.freeze({ baseMs: 8_000, capMs: 8_000, floorMs: 2_000 });
/** A Retry-After longer than this is not waited for inside a tab. */
const RETRY_AFTER_CAP_MS = 60_000;

export type PipelineState = 'unknown' | 'serving' | 'off';
export type PipelineOutcome = 'accepted' | 'off' | 'busy' | 'drop';

export interface EngagementBatch {
  shortId: string;
  surface: string;
  events: ReadonlyArray<{ type: string; watch_ms?: number; percent?: number }>;
}

let state: PipelineState = 'unknown';
let offUntil = 0;
let failureStreak = 0;
let retryAfterMs: number | null = null;

export function engagementPipelineState(now: number = Date.now()): PipelineState {
  if (state === 'off' && now >= offUntil) state = 'unknown';
  return state;
}

/** Test-only. */
export function resetEngagementPipeline(): void {
  state = 'unknown';
  offUntil = 0;
  failureStreak = 0;
  retryAfterMs = null;
}

export interface PipelineTransport {
  fetch: typeof fetch;
  now: () => number;
}

/** Codes the Worker answers with when the QUEUE, not the Worker, is the limit. */
const PRESSURE_CODES = new Set(['QUEUE_UNAVAILABLE', 'RATE_LIMITED']);

function parseRetryAfter(response: Response): number | null {
  const seconds = Number(response.headers.get('Retry-After'));
  return Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds * 1000, RETRY_AFTER_CAP_MS) : null;
}

async function responseCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { code?: unknown } | null;
    return typeof body?.code === 'string' ? body.code : null;
  } catch {
    return null;
  }
}

function markOff(now: number): PipelineOutcome {
  state = 'off';
  offUntil = now + PIPELINE_OFF_RECHECK_MS;
  failureStreak = 0;
  return 'off';
}

/**
 * One attempt. `id` is the idempotency key: a retry of the same batch reuses it, and the
 * database applies it at most once.
 */
export async function sendToPipeline(
  batch: EngagementBatch,
  token: string,
  id: string,
  transport: PipelineTransport,
  options: { keepalive?: boolean } = {},
): Promise<PipelineOutcome> {
  let response: Response;
  try {
    response = await transport.fetch(platformUrl(ENGAGEMENT_ROUTE), {
      method: 'POST',
      keepalive: options.keepalive === true,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id, items: [{ shortId: batch.shortId, surface: batch.surface, events: batch.events }] }),
    });
  } catch {
    // No answer at all: the Worker (or the network to it) is failing, not the queue.
    retryAfterMs = null;
    failureStreak += 1;
    return failureStreak >= FAILURES_BEFORE_OFF ? markOff(transport.now()) : 'busy';
  }
  if (response.status === 202) {
    state = 'serving';
    failureStreak = 0;
    retryAfterMs = null;
    return 'accepted';
  }
  if (response.status === 404 || response.status === 405) return markOff(transport.now());
  if (response.status === 429 || response.status >= 500) {
    retryAfterMs = parseRetryAfter(response);
    const code = await responseCode(response);
    if (code && PRESSURE_CODES.has(code)) {
      // Queue pressure: wait what the server asked, never onto the database.
      failureStreak = 0;
      return 'busy';
    }
    failureStreak += 1;
    return failureStreak >= FAILURES_BEFORE_OFF ? markOff(transport.now()) : 'busy';
  }
  return 'drop';
}

/** The delay before the one retry of a busy pipeline: the server's Retry-After (jittered) when it gave one. */
export function busyRetryDelayMs(random: RandomSource = Math.random): number {
  if (retryAfterMs !== null) return jitterAbove(retryAfterMs, RETRY_AFTER_CAP_MS, 0.2, random);
  return fullJitter(1, BUSY_RETRY_POLICY, random);
}
