/**
 * Where a Shorts engagement batch goes: the Worker's queue, or the direct database call.
 *
 * POST /api/events/shorts (worker/events/) accepts the batch, records the raw events in Workers
 * Analytics Engine and queues it; the database applies it later, many batches per call, and
 * the Short's shared counters are written once per fold instead of once per viewer. Whether an
 * account is routed there is decided by the server (ENGAGEMENT_PIPELINE and its rollout share),
 * so this module learns it from the answers it gets and never needs a deploy to follow a switch:
 *
 *   202  the pipeline serves this account          → keep using it
 *   404  PIPELINE_OFF (off, draining, not in share) → direct RPC, ask again in 10 minutes
 *   429 / 503 / network                             → the pipeline is busy: try ONCE more a few
 *                                                     seconds later, then drop the batch
 *   401 / 400 / 413                                 → drop (a direct call would fail too)
 *
 * Two rules matter more than the rest:
 *   - A busy pipeline never pushes its batch onto the direct RPC. That would move the load onto
 *     the database at exactly the moment the queue exists to keep it away from it. Telemetry is
 *     the first thing the platform gives up under pressure; playback is never touched.
 *   - A page that is closing gets one request, with no chance to fall back. It uses the
 *     pipeline only when the pipeline already answered 202 in this tab; otherwise the direct
 *     RPC, exactly as before this module existed.
 */

import { fullJitter, type RandomSource } from './reconnectBackoff';

export const ENGAGEMENT_ROUTE = '/api/events/shorts';
/** How long a "not for you" answer is trusted before asking again. */
export const PIPELINE_OFF_RECHECK_MS = 10 * 60_000;
/** The single retry of a busy pipeline lands 2–8 s later. */
const BUSY_RETRY_POLICY = Object.freeze({ baseMs: 8_000, capMs: 8_000, floorMs: 2_000 });

export type PipelineState = 'unknown' | 'serving' | 'off';
export type PipelineOutcome = 'accepted' | 'off' | 'busy' | 'drop';

export interface EngagementBatch {
  shortId: string;
  surface: string;
  events: ReadonlyArray<{ type: string; watch_ms?: number; percent?: number }>;
}

let state: PipelineState = 'unknown';
let offUntil = 0;

export function engagementPipelineState(now: number = Date.now()): PipelineState {
  if (state === 'off' && now >= offUntil) state = 'unknown';
  return state;
}

/** Test-only. */
export function resetEngagementPipeline(): void {
  state = 'unknown';
  offUntil = 0;
}

export interface PipelineTransport {
  fetch: typeof fetch;
  now: () => number;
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
    response = await transport.fetch(ENGAGEMENT_ROUTE, {
      method: 'POST',
      keepalive: options.keepalive === true,
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ id, items: [{ shortId: batch.shortId, surface: batch.surface, events: batch.events }] }),
    });
  } catch {
    return 'busy';
  }
  if (response.status === 202) {
    state = 'serving';
    return 'accepted';
  }
  if (response.status === 404 || response.status === 405) {
    state = 'off';
    offUntil = transport.now() + PIPELINE_OFF_RECHECK_MS;
    return 'off';
  }
  if (response.status === 429 || response.status >= 500) return 'busy';
  return 'drop';
}

/** The delay before the one retry of a busy pipeline. */
export function busyRetryDelayMs(random: RandomSource = Math.random): number {
  return fullJitter(1, BUSY_RETRY_POLICY, random);
}
