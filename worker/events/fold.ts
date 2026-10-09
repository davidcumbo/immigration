/**
 * Engagement maintenance — the cron side of the queued pipeline (worker/events/consumer.ts is
 * the delivery side). Every 5 minutes, at minutes 3, 8, 13 … — off the minutes the database's
 * own pg_cron jobs use (0/5, 2/7, 4/9) — three bounded loops, each a sequence of small calls:
 *
 *   1. FOLD     shorts_fold_counter_deltas(2 000)   pending deltas → shorts + day rows, Shorts
 *                                                    whose impressions crossed a stride queued
 *   2. RESCORE  shorts_rescore_pending_apply(200)   those Shorts rescored, outside the fold
 *   3. PRUNE    engagement_prune(20 000)            receipts > 7 days, stale rate-limit windows
 *
 * WHY LOOPS OF SMALL CALLS. PostgREST runs service_role under the `authenticator` role's
 * statement_timeout = 8 s (pg_roles, verified 2026-10-07). One call that tries to do everything
 * is cancelled when the backlog is large — and then retried against the same backlog forever.
 * Each call here is sized for well under a second; the loop runs until the function reports
 * nothing pending or the tick's wall-time budget (45 s of a 5-minute slot) is spent, and the
 * next tick continues. A viral Short's row is still written once per fold, not once per viewer.
 *
 * TWO TRANSPORTS. The same three functions can run over the pooled edge connection
 * (worker/db/hyperdrive.ts — role himmih_edge, a 30 s statement budget instead of 8 s) when the
 * switch says so (worker/db/transport.ts: EDGE_DB "on", path "maintenance"). The transport is
 * chosen once per tick; over the edge every call takes the larger batch (10 000 / 500 / 50 000,
 * inside the functions' own caps of 20 000 / 1 000 / 50 000), so the same backlog drains in a
 * fifth of the calls. Any edge failure hands the rest of the tick to PostgREST at PostgREST's
 * sizes — the call that failed is simply made again there, because every one of them is
 * idempotent (advisory-locked, `for update skip locked`, `delete … where id = any`). The 45 s
 * budget is the same on both. Both transports record one metrics point per call
 * (worker/platform/dbMetrics.ts).
 *
 * The maintenance runs in EVERY mode, "off" included: an empty fold is one cheap call, and a
 * backlog left by a switch flipped to "off" before the drain finished must still reach the
 * counters (it is logged as `offWithBacklog` so the operator sees it).
 */

import { parseEngagementMode, type EngagementPipelineMode } from './api';
import { edgeDbCall, type EdgeFailureKind } from '../db/hyperdrive';
import { edgeTransportFor, noteEdgeAnswer, type EdgeTransportEnv, type Transport } from '../db/transport';
import { recordDbCall, type DbOutcome } from '../platform/dbMetrics';

export const FOLD_CRON = '3-59/5 * * * *';
export const FOLD_RPC = 'shorts_fold_counter_deltas';
export const RESCORE_RPC = 'shorts_rescore_pending_apply';
export const PRUNE_RPC = 'engagement_prune';
/** Delta rows per fold call (PostgREST). */
export const FOLD_BATCH_ROWS = 2_000;
/** Shorts rescored per call (three statements each; PostgREST). */
export const RESCORE_BATCH = 200;
/** Receipts / rate-limit windows deleted per prune call (PostgREST). */
export const PRUNE_BATCH_ROWS = 20_000;
/** The same three, sized for the edge role's 30 s — each inside the function's own cap. */
export const FOLD_BATCH_ROWS_EDGE = 10_000;
export const RESCORE_BATCH_EDGE = 500;
export const PRUNE_BATCH_ROWS_EDGE = 50_000;
/** Wall-time budget of one tick, leaving the rest of the 5-minute slot free. */
export const MAINTENANCE_BUDGET_MS = 45_000;
/** Above the database's own statement budget (8 s today): never abandon a running call. */
const RPC_TIMEOUT_MS = 35_000;

type MaintenanceFn = typeof FOLD_RPC | typeof RESCORE_RPC | typeof PRUNE_RPC;

interface BatchSizes {
  fold: number;
  rescore: number;
  prune: number;
}
const POSTGREST_SIZES: BatchSizes = Object.freeze({ fold: FOLD_BATCH_ROWS, rescore: RESCORE_BATCH, prune: PRUNE_BATCH_ROWS });
const EDGE_SIZES: BatchSizes = Object.freeze({ fold: FOLD_BATCH_ROWS_EDGE, rescore: RESCORE_BATCH_EDGE, prune: PRUNE_BATCH_ROWS_EDGE });

export interface FoldEnv extends EdgeTransportEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  ENGAGEMENT_PIPELINE?: string;
}

export interface FoldOutcome {
  ran: boolean;
  reason?: 'no_service_role_key' | 'upstream';
  mode: EngagementPipelineMode;
  folds: number;
  rows: number;
  shorts: number;
  rescoreQueued: number;
  rescored: number;
  receiptsPruned: number;
  windowsPruned: number;
  /** What the last fold call said was still pending (bounded by its limit). */
  backlogRemaining: number;
  /** The mode is "off" and deltas were still arriving: the drain was not finished. */
  offWithBacklog: boolean;
  status?: number;
  elapsedMs: number;
  /** Which transport the tick ran on: edge, postgrest, or mixed when an edge call fell back. */
  transport: Transport | 'mixed';
  /** Edge calls that failed; PostgREST made them again and served the rest of the tick. */
  edgeFallbacks: number;
}

type RpcAnswer =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; transport: 'postgrest'; status: number | null }
  | { ok: false; transport: 'edge'; kind: EdgeFailureKind; code: string | null };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** AbortSignal.timeout fires a DOMException named TimeoutError; anything else thrown by fetch is the network. */
function isTimeout(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { name?: unknown }).name === 'TimeoutError';
}

/**
 * One call on the given transport. Units for the metrics are the batch limit requested — known
 * before the call on both transports, so the two are charged alike; when the backlog is deep
 * (the case the comparison is about) it is also the rows done. The `engagement_maintenance`
 * line carries the rows actually folded per tick.
 */
async function rpc(env: FoldEnv, doFetch: typeof fetch, now: () => number, transport: Transport, fn: MaintenanceFn, limit: number): Promise<RpcAnswer> {
  if (transport === 'edge') {
    const answer = await edgeDbCall(env, fn, { p_limit: limit }, { units: limit });
    await noteEdgeAnswer(env, answer);
    if (!answer.ok) return { ok: false, transport: 'edge', kind: answer.kind, code: answer.code };
    return isRecord(answer.data) ? { ok: true, data: answer.data } : { ok: false, transport: 'edge', kind: 'statement', code: 'SHAPE' };
  }
  const startedAt = now();
  const record = (outcome: DbOutcome, code: string | null): void =>
    recordDbCall(env, { fn, transport: 'postgrest', outcome, code, ms: Math.max(0, now() - startedAt), units: limit });
  try {
    const response = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: env.SUPABASE_SERVICE_ROLE_KEY!,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY!}`,
      },
      body: JSON.stringify({ p_limit: limit }),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      record('http', String(response.status));
      return { ok: false, transport: 'postgrest', status: response.status };
    }
    const data = await response.json().catch(() => null);
    if (isRecord(data)) {
      record('ok', null);
      return { ok: true, data };
    }
    record('statement', null);
    return { ok: false, transport: 'postgrest', status: response.status };
  } catch (error) {
    record(isTimeout(error) ? 'timeout' : 'transient', null);
    return { ok: false, transport: 'postgrest', status: null };
  }
}

const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

export async function foldEngagementCounters(env: FoldEnv, doFetch: typeof fetch = fetch, deps: { now?: () => number } = {}): Promise<FoldOutcome> {
  const now = deps.now ?? Date.now;
  const startedAt = now();
  const mode = parseEngagementMode(env.ENGAGEMENT_PIPELINE);
  const outcome: FoldOutcome = {
    ran: false, mode, folds: 0, rows: 0, shorts: 0, rescoreQueued: 0, rescored: 0,
    receiptsPruned: 0, windowsPruned: 0, backlogRemaining: 0, offWithBacklog: false, elapsedMs: 0,
    transport: 'postgrest', edgeFallbacks: 0,
  };
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return { ...outcome, reason: 'no_service_role_key' };
  const withinBudget = () => now() - startedAt < MAINTENANCE_BUDGET_MS;
  const fail = (status: number | null): FoldOutcome => ({ ...outcome, reason: 'upstream', ...(status === null ? {} : { status }), elapsedMs: now() - startedAt });

  // One transport per tick, and one set of batch sizes with it.
  let transport: Transport = await edgeTransportFor(env, 'maintenance');
  outcome.transport = transport;
  const sizes = (): BatchSizes => (transport === 'edge' ? EDGE_SIZES : POSTGREST_SIZES);
  /**
   * One call on the tick's current transport. An edge failure of any kind — the connection, the
   * statement budget, the configuration (the circuit opens through noteEdgeAnswer), the data —
   * hands the rest of the tick to PostgREST; the loop that asked makes the call again there.
   */
  const call = async (fn: MaintenanceFn, size: keyof BatchSizes): Promise<RpcAnswer> => {
    const answer = await rpc(env, doFetch, now, transport, fn, sizes()[size]);
    if (!answer.ok && answer.transport === 'edge') {
      // Payload-free: the path, the kind and the code.
      console.log(JSON.stringify({ msg: 'edge_db_failure', path: 'maintenance', kind: answer.kind, code: answer.code }));
      transport = 'postgrest';
      outcome.transport = 'mixed';
      outcome.edgeFallbacks += 1;
    }
    return answer;
  };

  // 1. Fold until nothing is pending (or the budget is spent — the next tick continues).
  while (withinBudget()) {
    const answer = await call(FOLD_RPC, 'fold');
    if (!answer.ok) {
      if (answer.transport === 'edge') continue; // made again over PostgREST, budget permitting
      return fail(answer.status);
    }
    outcome.ran = true;
    if (answer.data.skipped === 'busy') break; // another tick is still folding
    outcome.folds += 1;
    outcome.rows += num(answer.data.rows);
    outcome.shorts += num(answer.data.shorts);
    outcome.rescoreQueued += num(answer.data.rescore_queued);
    outcome.backlogRemaining = num(answer.data.remaining_at_least);
    if (outcome.backlogRemaining === 0) break;
  }
  outcome.offWithBacklog = mode === 'off' && outcome.rows > 0;

  // 2. Rescore what the folds queued.
  while (withinBudget()) {
    const answer = await call(RESCORE_RPC, 'rescore');
    if (!answer.ok) {
      if (answer.transport === 'edge') continue;
      return fail(answer.status);
    }
    if (answer.data.skipped === 'busy') break;
    outcome.rescored += num(answer.data.rescored);
    if (num(answer.data.remaining_at_least) === 0) break;
  }

  // 3. Prune receipts and stale rate-limit windows.
  while (withinBudget()) {
    const answer = await call(PRUNE_RPC, 'prune');
    if (!answer.ok) {
      if (answer.transport === 'edge') continue;
      return fail(answer.status);
    }
    if (answer.data.skipped === 'busy') break;
    outcome.receiptsPruned += num(answer.data.receipts_pruned);
    outcome.windowsPruned += num(answer.data.rate_limit_windows_pruned);
    // A success never switches the transport, so sizes() is still the limit this call ran with.
    if (num(answer.data.receipts_remaining_at_least) === 0 && num(answer.data.rate_limit_windows_pruned) < sizes().prune) break;
  }

  outcome.elapsedMs = now() - startedAt;
  return outcome;
}
