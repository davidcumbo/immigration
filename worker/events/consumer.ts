/**
 * Queue consumer for `himmih-engagement` — applies Shorts engagement batches to Postgres.
 *
 * One delivery of up to 100 messages becomes ONE database call
 * (shorts_ingest_engagement_batch), instead of up to 100 PostgREST calls each with its own
 * transaction. The function answers per message, and this consumer turns each answer into an
 * acknowledgement or a delayed retry.
 *
 * GUARANTEES
 *   - Idempotent. Delivery is at-least-once; the database records every message id it applied
 *     (engagement_ingest_receipts) and answers "duplicate" for a repeat, which is acknowledged.
 *   - Poison-proof. A message this consumer cannot read is acknowledged and counted, never
 *     retried: an unreadable body does not become readable on the fifth attempt.
 *   - Bounded retries. A failure is retried with exponential backoff and jitter (15 s up to
 *     10 min); after max_retries (wrangler config) the queue moves the message to the dead
 *     letter queue `himmih-engagement-dlq`, where it stays — inspectable and replayable — for
 *     the queue's retention period. Nothing loops forever, nothing is silently dropped.
 *   - Backpressure. While the database is failing, every message waits out its delay instead
 *     of being re-sent at once; `max_concurrency` (wrangler config) caps how many batches can
 *     ever be in flight against the database together. The queue holds the backlog meanwhile.
 *
 * CREDENTIAL. The batch function runs for many accounts at once, so it cannot run as any one
 * of them: it is executable ONLY by service_role, and this consumer calls it with the
 * service-role key. The key never leaves the Worker; the function re-validates every field.
 */

import { isEngagementMessageV1, type EngagementMessageV1 } from './shortsEngagement';
import { fullJitter } from '../../src/lib/reconnectBackoff';

export interface EngagementConsumerEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export const INGEST_RPC = 'shorts_ingest_engagement_batch';
export const INGEST_RPC_TIMEOUT_MS = 25_000;

/** What the batch function reports for each message id. */
export type IngestStatus = 'applied' | 'duplicate' | 'rate_limited' | 'skipped' | 'failed';
const TERMINAL: ReadonlySet<IngestStatus> = new Set(['applied', 'duplicate', 'rate_limited', 'skipped']);

export interface ConsumeSummary {
  received: number;
  poison: number;
  acked: number;
  retried: number;
  upstreamStatus: number | null;
  upstreamMs: number;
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

function readResults(data: unknown): Map<string, IngestStatus> {
  const results = new Map<string, IngestStatus>();
  const list = (data as { results?: unknown } | null)?.results;
  if (!Array.isArray(list)) return results;
  for (const entry of list) {
    if (!entry || typeof entry !== 'object') continue;
    const { id, status } = entry as { id?: unknown; status?: unknown };
    if (typeof id === 'string' && typeof status === 'string') results.set(id, status as IngestStatus);
  }
  return results;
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
    received: batch.messages.length, poison: 0, acked: 0, retried: 0, upstreamStatus: null, upstreamMs: 0,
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

  if (valid.length > 0) {
    if (!env.SUPABASE_SERVICE_ROLE_KEY) {
      // Misconfiguration, not bad data: keep every message. Past max_retries they reach the dead
      // letter queue, from which they can be replayed once the secret exists.
      retryAll(valid);
    } else {
      const startedAt = now();
      let response: Response | null = null;
      try {
        response = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${INGEST_RPC}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: env.SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          },
          body: JSON.stringify({ p_batch: valid.map((message) => message.body as EngagementMessageV1) }),
          signal: AbortSignal.timeout(INGEST_RPC_TIMEOUT_MS),
        });
      } catch {
        response = null; // timeout or network: retried below like a 5xx
      }
      summary.upstreamMs = Math.max(0, now() - startedAt);
      summary.upstreamStatus = response?.status ?? null;

      if (!response || !response.ok) {
        // Every non-success is retried, including a 404 (migration not applied yet) and a 401
        // (key rotated): both are configuration, and dropping counted engagement over a
        // configuration slip would be worse than holding it for the dead letter queue.
        await response?.body?.cancel().catch(() => undefined);
        retryAll(valid);
      } else {
        const results = readResults(await response.json().catch(() => null));
        for (const message of valid) {
          const status = results.get((message.body as EngagementMessageV1).id);
          if (status && TERMINAL.has(status)) {
            message.ack();
            summary.acked += 1;
          } else {
            // "failed", or no answer for this id at all: the function rolled that message back.
            retryAll([message]);
          }
        }
      }
    }
  }

  // One payload-free line per delivery: sizes, outcome, latency. Never a body or an account id.
  console.log(JSON.stringify({ msg: 'engagement_batch', ...summary }));
  return summary;
}
