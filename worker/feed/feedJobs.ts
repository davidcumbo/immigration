/**
 * Cron entry points for feed Redis maintenance.
 *
 * Wired from the main Worker `scheduled` handler. Never throws out of the tick.
 */

import { FLUSH_EVERY_INCRS, FEED_FLUSH_RPC, flushDirtyCounters, type CounterFlushRow } from './flushCounters';

const FLUSH_RPC_TIMEOUT_MS = 8_000;

export type FeedJobsEnv = {
  FEED_FYP_BUILDER?: string;
  FEED_COUNTER_FLUSH?: string;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  SUPABASE_URL?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
};

export type FeedJobsOutcome = {
  fyp: 'skipped' | 'noop' | 'ran';
  flush: 'skipped' | 'noop' | 'ran' | 'failed';
  flushEvery: number;
  flushDirty?: number;
  flushApplied?: number;
  flushRows?: number;
};

async function applyFlushRows(env: FeedJobsEnv, rows: CounterFlushRow[]): Promise<number> {
  const url = env.SUPABASE_URL;
  const key = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key || rows.length === 0) return 0;
  const response = await fetch(`${url.replace(/\/$/, '')}/rest/v1/rpc/${FEED_FLUSH_RPC}`, {
    method: 'POST',
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
    },
    body: JSON.stringify({ p_rows: rows }),
    signal: AbortSignal.timeout(FLUSH_RPC_TIMEOUT_MS),
  });
  if (!response.ok) return 0;
  const data = await response.json().catch(() => 0);
  return typeof data === 'number' ? data : Number(data) || 0;
}

/**
 * Runs enabled feed Redis jobs. FYP builder stays a noop until dirty-viewer segments are wired;
 * counter flush pops the dirty SET and UPSERTs via feed_flush_display_counters.
 */
export async function runFeedRedisJobs(env: FeedJobsEnv): Promise<FeedJobsOutcome> {
  const fypOn = (env.FEED_FYP_BUILDER ?? 'off').trim().toLowerCase() === 'on';
  const flushOn = (env.FEED_COUNTER_FLUSH ?? 'off').trim().toLowerCase() === 'on';
  const outcome: FeedJobsOutcome = {
    fyp: fypOn ? 'noop' : 'skipped',
    flush: flushOn ? 'noop' : 'skipped',
    flushEvery: FLUSH_EVERY_INCRS,
  };

  if (flushOn) {
    try {
      const result = await flushDirtyCounters(env, {
        applyRows: (rows) => applyFlushRows(env, rows),
        limit: FLUSH_EVERY_INCRS,
      });
      outcome.flush = 'ran';
      outcome.flushDirty = result.dirty;
      outcome.flushApplied = result.applied;
      outcome.flushRows = result.rows;
    } catch {
      outcome.flush = 'failed';
    }
  }

  return outcome;
}
