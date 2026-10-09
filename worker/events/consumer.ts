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
 * TWO TRANSPORTS, ONE FUNCTION. The same call can go over the pooled edge connection
 * (worker/db/hyperdrive.ts — role himmih_edge, a 30 s statement budget) when the switch says so
 * (worker/db/transport.ts: EDGE_DB "on", path "engagement", and the delivery's share by
 * EDGE_DB_PERCENT). The transport is chosen ONCE per delivery, keyed on the first valid message's
 * id — never an account id — so a delivery is one thing or the other and the share is
 * deterministic. Over the edge a chunk is 100 messages (the function's own cap) with its 7 s
 * start budget; over PostgREST it stays 25 with 4 s. An edge chunk that fails — the connection
 * (`transient`), the statement budget (`timeout`), the configuration (`config`, which also opens
 * the circuit for every path) or a `statement` answer — is applied once more over PostgREST, the
 * SAME messages: the receipts make whatever the edge call committed before the failure answer
 * "duplicate", so nothing is counted twice. A `statement` answer from the edge is not the data's
 * fault: the arguments are this consumer's (validated messages, a constant budget) and the
 * function answers per message with a savepoint around each, so what reaches here is a shape the
 * module refused (NOROW, ARGS) or an error code nobody mapped yet — holding counted engagement
 * for the dead letter queue over that would lose it, while PostgREST either applies the chunk or
 * refuses it with today's retry path. Both transports record one metrics point per call
 * (worker/platform/dbMetrics.ts), so the comparison is like for like.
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
 * of them: it is executable ONLY by service_role and himmih_edge. Over PostgREST this consumer
 * calls it with the service-role key, which never leaves the Worker; over the edge the
 * credential lives in the Hyperdrive config, not here. The function re-validates every field.
 */

import { isEngagementMessageV1, type EngagementMessageV1 } from './shortsEngagement';
import { fullJitter } from '../../src/lib/reconnectBackoff';
import { cacheSet } from '../cache/cache';
import { cacheKeys } from '../cache/keys';
import { edgeDbCall, type EdgeAnswer } from '../db/hyperdrive';
import { edgeTransportFor, noteEdgeAnswer, type EdgeTransportEnv, type Transport } from '../db/transport';
import { recordDbCall, type DbOutcome } from '../platform/dbMetrics';

export interface EngagementConsumerEnv extends EdgeTransportEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

export const INGEST_RPC = 'shorts_ingest_engagement_batch';
/**
 * Must be ABOVE the database's own statement budget (8 s under PostgREST, 30 s as the edge
 * role): the Worker must never abandon a call Postgres is still running.
 */
export const INGEST_RPC_TIMEOUT_MS = 35_000;
/** Messages per PostgREST call: well inside the 8 s with the function's own 4 s start budget. */
export const INGEST_CHUNK_SIZE = 25;
/** Messages per edge call: the function's own cap (it stops reading past 100), with its 7 s start budget under the role's 30 s. */
export const INGEST_CHUNK_SIZE_EDGE = 100;
/** The function's start budget per transport. It clamps at 7 000 ms itself. */
export const INGEST_BUDGET_MS: Readonly<Record<Transport, number>> = Object.freeze({ postgrest: 4_000, edge: 7_000 });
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
  /** Database calls made, over either transport (a fallback is a second call). */
  chunks: number;
  upstreamFailures: number;
  upstreamStatus: number | null;
  /** PostgREST's error code on the last failure (e.g. PGRST202, 57014), or the edge's SQLSTATE; never a body. */
  upstreamCode: string | null;
  /** Wall time in database calls, both transports together — the per-message cost is upstreamMs / acked. */
  upstreamMs: number;
  /** SQLSTATEs the function reported for skipped/failed messages, tallied. */
  sqlstates: Record<string, number>;
  /** Messages whose learning credit (the recommendation bridge) failed and was skipped. */
  bridgeFailures: number;
  /** Which transport applied this delivery: edge, postgrest, or mixed when an edge chunk fell back. */
  transport: Transport | 'mixed';
  /** Edge chunks applied once more over PostgREST after a transient, timeout or config answer. */
  edgeFallbacks: number;
  /** The share of upstreamMs spent in edge calls. */
  edgeMs: number;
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

/** The function's per-message answers, from either transport's payload. */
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

/** AbortSignal.timeout fires a DOMException named TimeoutError; anything else thrown by fetch is the network. */
function isTimeout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'TimeoutError';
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

const bodies = (messages: readonly Message<unknown>[]): EngagementMessageV1[] => messages.map((message) => message.body as EngagementMessageV1);

type PostgrestAnswer =
  | { ok: true; data: unknown; status: number; ms: number }
  | { ok: false; status: number | null; code: string | null; ms: number };

/**
 * One chunk over PostgREST, as service_role — today's path, and what an edge chunk falls back
 * to. Records its metrics point itself so every caller is measured the same way.
 */
async function applyChunkViaPostgrest(
  env: EngagementConsumerEnv,
  doFetch: typeof fetch,
  messages: readonly Message<unknown>[],
  now: () => number,
): Promise<PostgrestAnswer> {
  const startedAt = now();
  const record = (outcome: DbOutcome, code: string | null, ms: number): void =>
    recordDbCall(env, { fn: INGEST_RPC, transport: 'postgrest', outcome, code, ms, units: messages.length });
  let response: Response;
  try {
    response = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${INGEST_RPC}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: env.SUPABASE_SERVICE_ROLE_KEY!,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY!}`,
      },
      body: JSON.stringify({ p_batch: bodies(messages), p_budget_ms: INGEST_BUDGET_MS.postgrest }),
      signal: AbortSignal.timeout(INGEST_RPC_TIMEOUT_MS),
    });
  } catch (error) {
    // Timeout or network: the caller retries the chunk like a 5xx.
    const ms = Math.max(0, now() - startedAt);
    record(isTimeout(error) ? 'timeout' : 'transient', null, ms);
    return { ok: false, status: null, code: null, ms };
  }
  const ms = Math.max(0, now() - startedAt);
  if (!response.ok) {
    record('http', String(response.status), ms);
    return { ok: false, status: response.status, code: await upstreamErrorCode(response), ms };
  }
  record('ok', null, ms);
  return { ok: true, data: await response.json().catch(() => null), status: response.status, ms };
}

/** One chunk over the edge connection, as himmih_edge, with the larger start budget the role's 30 s allows. */
function applyChunkViaEdge(env: EngagementConsumerEnv, messages: readonly Message<unknown>[]): Promise<EdgeAnswer> {
  return edgeDbCall(env, INGEST_RPC, { p_batch: bodies(messages), p_budget_ms: INGEST_BUDGET_MS.edge }, { units: messages.length });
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
    transport: 'postgrest', edgeFallbacks: 0, edgeMs: 0,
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

  /** Turns the function's per-message answers into acknowledgements and delayed retries. */
  const settle = (messages: Message<unknown>[], results: Map<string, IngestResult>) => {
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
  };

  /** One chunk over PostgREST, settled: acknowledged per answer, or the whole chunk retried. */
  const settleViaPostgrest = async (messages: Message<unknown>[]) => {
    summary.chunks += 1;
    const answer = await applyChunkViaPostgrest(env, doFetch, messages, now);
    summary.upstreamMs += answer.ms;
    summary.upstreamStatus = answer.status;
    if (!answer.ok) {
      // Every non-success is retried, including a 404 (migration not applied yet) and a 401
      // (key rotated): both are configuration, and dropping counted engagement over a
      // configuration slip would be worse than holding it for the dead letter queue.
      summary.upstreamFailures += 1;
      if (answer.status !== null) summary.upstreamCode = answer.code;
      if (answer.status === 401 || answer.status === 404) {
        await markEngagementUnhealthy(env, answer.status, now()).catch(() => undefined);
      }
      retryAll(messages);
      return;
    }
    settle(messages, readResults(answer.data));
  };

  if (valid.length > 0 && !env.SUPABASE_SERVICE_ROLE_KEY) {
    // Misconfiguration, not bad data: keep every message. Past max_retries they reach the dead
    // letter queue, from which they can be replayed once the secret exists. The key is also what
    // every edge fallback needs, so the edge is not an alternative here.
    retryAll(valid);
    await markEngagementUnhealthy(env, 0, now()).catch(() => undefined);
  } else if (valid.length > 0) {
    // One transport per delivery, keyed on the first valid message's id (deterministic, never an
    // account id): the chunk size follows it.
    const transport = await edgeTransportFor(env, 'engagement', (valid[0].body as EngagementMessageV1).id);
    summary.transport = transport;
    for (const messages of chunk(valid, transport === 'edge' ? INGEST_CHUNK_SIZE_EDGE : INGEST_CHUNK_SIZE)) {
      if (transport === 'postgrest') {
        await settleViaPostgrest(messages);
        continue;
      }
      summary.chunks += 1;
      const answer = await applyChunkViaEdge(env, messages);
      summary.upstreamMs += answer.ms;
      summary.edgeMs += answer.ms;
      await noteEdgeAnswer(env, answer);
      if (answer.ok) {
        settle(messages, readResults(answer.data));
        continue;
      }
      // Payload-free: the path, the kind and the code — never a body or an id.
      console.log(JSON.stringify({ msg: 'edge_db_failure', path: 'engagement', kind: answer.kind, code: answer.code }));
      // Whatever the kind — transient, timeout, config or statement — the SAME chunk once more
      // over PostgREST. Whatever the edge call committed before failing answers "duplicate" there
      // (receipts), so nothing doubles; a payload PostgREST refuses too takes today's retry path.
      // The circuit has already been told (noteEdgeAnswer), so a dead transport is left alone
      // after three transient answers, and a statement answer says nothing about it.
      summary.edgeFallbacks += 1;
      summary.transport = 'mixed';
      await settleViaPostgrest(messages);
    }
  }

  // One payload-free line per delivery: sizes, outcome, latency. Never a body or an account id.
  console.log(JSON.stringify({ msg: 'engagement_batch', ...summary }));
  return summary;
}
