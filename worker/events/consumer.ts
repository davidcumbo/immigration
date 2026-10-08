/**
 * Queue consumer for `himmih-engagement` — applies Shorts engagement batches to Postgres.
 *
 * One delivery of up to 25 messages becomes ONE database call (shorts_ingest_engagement_batch),
 * instead of 25 PostgREST calls each with its own transaction. The function answers per
 * message, and this consumer turns each answer into an acknowledgement or a delayed retry.
 *
 * THE BUDGET. PostgREST runs the call under the database role's statement_timeout (8 s today —
 * worker/events/fold.ts explains the setting). The function therefore stops STARTING messages
 * after ~4 s and answers only for those it processed; a message with no answer is simply retried
 * — partial progress commits instead of the whole delivery rolling back. Deliveries larger than
 * INGEST_CHUNK_SIZE are split into several calls so one slow chunk never fails the others.
 *
 * GUARANTEES
 *   - Idempotent. Delivery is at-least-once; the database records every message id it applied
 *     (engagement_ingest_receipts) and answers "duplicate" for a repeat, which is acknowledged.
 *   - Poison-proof. A message this consumer cannot read is acknowledged and counted, never
 *     retried: an unreadable body does not become readable on the fifth attempt.
 *   - Bounded retries. A failure is retried with exponential backoff and jitter (15 s up to
 *     10 min); after max_retries (wrangler config) the queue moves the message to the dead
 *     letter queue `himmih-engagement-dlq`, where it stays — inspectable and replayable — for
 *     the queue's retention period (7 days, the receipts' lifetime). Nothing loops forever,
 *     nothing is silently dropped.
 *   - Backpressure. While the database is failing, every message waits out its delay instead
 *     of being re-sent at once; `max_concurrency` (wrangler config) caps how many batches can
 *     ever be in flight against the database together. The queue holds the backlog meanwhile.
 *   - Honest about configuration. A 401 or 404 from PostgREST means the key or the migration is
 *     missing, not that the data is bad: the messages are kept, AND a short-lived "unhealthy"
 *     flag is written to KV so the ingest route answers PIPELINE_OFF and players fall back to
 *     the direct call within a minute instead of filling the queue with 202s nobody can apply.
 *
 * CREDENTIAL. The batch function runs for many accounts at once, so it cannot run as any one
 * of them: it is executable ONLY by service_role, and this consumer calls it with the
 * service-role key. The key never leaves the Worker; the function re-validates every field.
 */

import { isEngagementMessageV1, type EngagementMessageV1 } from './shortsEngagement';
import { fullJitter } from '../../src/lib/reconnectBackoff';
import { cacheSet } from '../cache/cache';
import { cacheKeys } from '../cache/keys';
import type { RedisEnv } from '../cache/redis';

export interface EngagementConsumerEnv extends RedisEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export const INGEST_RPC = 'shorts_ingest_engagement_batch';
/**
 * Must be ABOVE the database's own statement budget (8 s today, 30 s if the owner raises the
 * role setting): the Worker must never abandon a call Postgres is still running.
 */
export const INGEST_RPC_TIMEOUT_MS = 35_000;
/** Messages per database call: well inside the 8 s with the function's own 4 s start budget. */
export const INGEST_CHUNK_SIZE = 25;
/** How long the ingest route treats the pipeline as unusable after a configuration error. */
export const ENGAGEMENT_HEALTH_TTL_SECONDS = 120;

/** What the batch function reports for each message id. */
export type IngestStatus = 'applied' | 'duplicate' | 'rate_limited' | 'skipped' | 'failed';
const TERMINAL: ReadonlySet<IngestStatus> = new Set(['applied', 'duplicate', 'rate_limited', 'skipped']);

export interface IngestResult {
  status: IngestStatus;
  sqlstate?: string;
  bridge_sqlstate?: string;
}

export interface ConsumeSummary {
  received: number;
  poison: number;
  acked: number;
  retried: number;
  /** Messages the function did not reach within its time budget (retried). */
  unanswered: number;
  chunks: number;
  upstreamFailures: number;
  upstreamStatus: number | null;
  /** PostgREST's error code on the last failure (e.g. PGRST202, 57014), never a body. */
  upstreamCode: string | null;
  upstreamMs: number;
  /** SQLSTATEs the function reported for skipped/failed messages, tallied. */
  sqlstates: Record<string, number>;
  /** Messages whose learning credit (the recommendation bridge) failed and was skipped. */
  bridgeFailures: number;
}

export interface EngagementHealthFlag {
  unhealthy: true;
  status: number;
  at: number;
}

export function isEngagementHealthFlag(value: unknown): value is EngagementHealthFlag {
  return typeof value === 'object' && value !== null && (value as EngagementHealthFlag).unhealthy === true
    && typeof (value as EngagementHealthFlag).status === 'number' && typeof (value as EngagementHealthFlag).at === 'number';
}

/**
 * Seconds before a failed message is delivered again: windows of 15 s, 30 s, 60 s … capped at
 * 10 minutes, drawn with jitter so a backlog that failed together does not return together.
 */
export function retryDelaySeconds(attempts: number, random: () => number = Math.random): number {
  // The same jitter the browser uses for its reconnects (src/lib/reconnectBackoff.ts), in seconds.
  return Math.round(fullJitter(attempts, RETRY_POLICY, random) / 1000);
}

const RETRY_POLICY = Object.freeze({ baseMs: 15_000, capMs: 600_000, floorMs: 5_000 });

function readResults(data: unknown): Map<string, IngestResult> {
  const results = new Map<string, IngestResult>();
  const list = (data as { results?: unknown } | null)?.results;
  if (!Array.isArray(list)) return results;
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const { id, status, sqlstate, bridge_sqlstate } = entry as Record<string, unknown>;
    if (typeof id !== 'string' || typeof status !== 'string') continue;
    results.set(id, {
      status: status as IngestStatus,
      ...(typeof sqlstate === 'string' ? { sqlstate: sqlstate.slice(0, 8) } : {}),
      ...(typeof bridge_sqlstate === 'string' ? { bridge_sqlstate: bridge_sqlstate.slice(0, 8) } : {}),
    });
  }
  return results;
}

/** PostgREST's error `code` from a failed response body, if any — never the message. */
async function upstreamErrorCode(response: Response): Promise<string | null> {
  try {
    const body = (await response.json()) as { code?: unknown } | null;
    return typeof body?.code === 'string' ? body.code.slice(0, 32) : null;
  } catch {
    return null;
  }
}

/** A configuration failure the route should react to: the key is wrong (401) or the function is absent (404). */
export async function markEngagementUnhealthy(env: EngagementConsumerEnv, status: number, now: number): Promise<void> {
  await cacheSet(env, cacheKeys.engagementHealth(), { unhealthy: true, status, at: now } satisfies EngagementHealthFlag, ENGAGEMENT_HEALTH_TTL_SECONDS, 'engagement_health');
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) chunks.push(items.slice(i, i + size));
  return chunks;
}

export async function consumeEngagementBatch(
  batch: MessageBatch<unknown>,
  env: EngagementConsumerEnv,
  deps: { fetch?: typeof fetch; now?: () => number; random?: () => number } = {},
): Promise<ConsumeSummary> {
  const doFetch = deps.fetch ?? fetch;
  const now = deps.now ?? Date.now;
  const random = deps.random ?? Math.random;
  const summary: ConsumeSummary = {
    received: batch.messages.length, poison: 0, acked: 0, retried: 0, unanswered: 0, chunks: 0,
    upstreamFailures: 0, upstreamStatus: null, upstreamCode: null, upstreamMs: 0, sqlstates: {}, bridgeFailures: 0,
  };

  const valid: Message<unknown>[] = [];
  for (const message of batch.messages) {
    if (isEngagementMessageV1(message.body)) {
      valid.push(message);
    } else {
      message.ack();
      summary.poison += 1;
    }
  }

  const retryAll = (messages: Message<unknown>[]) => {
    for (const message of messages) {
      message.retry({ delaySeconds: retryDelaySeconds(message.attempts, random) });
      summary.retried += 1;
    }
  };

  if (valid.length > 0 && !env.SUPABASE_SERVICE_ROLE_KEY) {
    // Misconfiguration, not bad data: keep every message. Past max_retries they reach the dead
    // letter queue, from which they can be replayed once the secret exists.
    retryAll(valid);
    await markEngagementUnhealthy(env, 0, now()).catch(() => undefined);
  } else {
    for (const messages of chunk(valid, INGEST_CHUNK_SIZE)) {
      summary.chunks += 1;
      const startedAt = now();
      let response: Response | null = null;
      try {
        response = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${INGEST_RPC}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: env.SUPABASE_SERVICE_ROLE_KEY!,
            Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY!}`,
          },
          body: JSON.stringify({ p_batch: messages.map((message) => message.body as EngagementMessageV1) }),
          signal: AbortSignal.timeout(INGEST_RPC_TIMEOUT_MS),
        });
      } catch {
        response = null; // timeout or network: retried below like a 5xx
      }
      summary.upstreamMs += Math.max(0, now() - startedAt);
      summary.upstreamStatus = response?.status ?? null;

      if (!response || !response.ok) {
        // Every non-success is retried, including a 404 (migration not applied yet) and a 401
        // (key rotated): both are configuration, and dropping counted engagement over a
        // configuration slip would be worse than holding it for the dead letter queue.
        summary.upstreamFailures += 1;
        if (response) summary.upstreamCode = await upstreamErrorCode(response);
        if (response && (response.status === 401 || response.status === 404)) {
          await markEngagementUnhealthy(env, response.status, now()).catch(() => undefined);
        }
        retryAll(messages);
        continue;
      }

      const results = readResults(await response.json().catch(() => null));
      for (const message of messages) {
        const result = results.get((message.body as EngagementMessageV1).id);
        if (result?.sqlstate) summary.sqlstates[result.sqlstate] = (summary.sqlstates[result.sqlstate] ?? 0) + 1;
        if (result?.bridge_sqlstate) summary.bridgeFailures += 1;
        if (result && TERMINAL.has(result.status)) {
          message.ack();
          summary.acked += 1;
        } else {
          // "failed" (its savepoint rolled back), or not reached within the function's time
          // budget: retried, individually, with a delay.
          if (!result) summary.unanswered += 1;
          retryAll([message]);
        }
      }
    }
  }

  // One payload-free line per delivery: sizes, outcome, latency. Never a body or an account id.
  console.log(JSON.stringify({ msg: 'engagement_batch', ...summary }));
  return summary;
}
