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
 * The maintenance runs in EVERY mode, "off" included: an empty fold is one cheap call, and a
 * backlog left by a switch flipped to "off" before the drain finished must still reach the
 * counters (it is logged as `offWithBacklog` so the operator sees it).
 */

import { parseEngagementMode, type EngagementPipelineMode } from './api';

export const FOLD_CRON = '3-59/5 * * * *';
export const FOLD_RPC = 'shorts_fold_counter_deltas';
export const RESCORE_RPC = 'shorts_rescore_pending_apply';
export const PRUNE_RPC = 'engagement_prune';
/** Delta rows per fold call. */
export const FOLD_BATCH_ROWS = 2_000;
/** Shorts rescored per call (three statements each). */
export const RESCORE_BATCH = 200;
/** Receipts / rate-limit windows deleted per prune call. */
export const PRUNE_BATCH_ROWS = 20_000;
/** Wall-time budget of one tick, leaving the rest of the 5-minute slot free. */
export const MAINTENANCE_BUDGET_MS = 45_000;
/** Above the database's own statement budget (8 s today): never abandon a running call. */
const RPC_TIMEOUT_MS = 35_000;

export interface FoldEnv {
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
}

type RpcAnswer = { ok: true; data: Record<string, unknown> } | { ok: false; status: number | null };

async function rpc(env: FoldEnv, doFetch: typeof fetch, fn: string, args: Record<string, unknown>): Promise<RpcAnswer> {
  try {
    const response = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${fn}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: env.SUPABASE_SERVICE_ROLE_KEY!,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY!}`,
      },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return { ok: false, status: response.status };
    }
    const data = await response.json().catch(() => null);
    return data && typeof data === 'object' ? { ok: true, data: data as Record<string, unknown> } : { ok: false, status: response.status };
  } catch {
    return { ok: false, status: null };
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
  };
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return { ...outcome, reason: 'no_service_role_key' };
  const withinBudget = () => now() - startedAt < MAINTENANCE_BUDGET_MS;
  const fail = (status: number | null): FoldOutcome => ({ ...outcome, reason: 'upstream', ...(status === null ? {} : { status }), elapsedMs: now() - startedAt });

  // 1. Fold until nothing is pending (or the budget is spent — the next tick continues).
  while (withinBudget()) {
    const answer = await rpc(env, doFetch, FOLD_RPC, { p_limit: FOLD_BATCH_ROWS });
    if (!answer.ok) return fail(answer.status);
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
    const answer = await rpc(env, doFetch, RESCORE_RPC, { p_limit: RESCORE_BATCH });
    if (!answer.ok) return fail(answer.status);
    if (answer.data.skipped === 'busy') break;
    outcome.rescored += num(answer.data.rescored);
    if (num(answer.data.remaining_at_least) === 0) break;
  }

  // 3. Prune receipts and stale rate-limit windows.
  while (withinBudget()) {
    const answer = await rpc(env, doFetch, PRUNE_RPC, { p_limit: PRUNE_BATCH_ROWS });
    if (!answer.ok) return fail(answer.status);
    if (answer.data.skipped === 'busy') break;
    outcome.receiptsPruned += num(answer.data.receipts_pruned);
    outcome.windowsPruned += num(answer.data.rate_limit_windows_pruned);
    if (num(answer.data.receipts_remaining_at_least) === 0 && num(answer.data.rate_limit_windows_pruned) < PRUNE_BATCH_ROWS) break;
  }

  outcome.elapsedMs = now() - startedAt;
  return outcome;
}
