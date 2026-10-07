/**
 * The counter fold — moves queued Shorts deltas into the shared rows, on a schedule.
 *
 * shorts_ingest_engagement_batch only APPENDS per-Short deltas (short_counter_deltas); this is
 * the one place the Shorts' own counters and day rows are written on the queued path. Run from
 * the Worker's cron every 5 minutes, at minutes 3, 8, 13 … — off the minutes the database's own
 * pg_cron jobs use (0/5, 2/7, 4/9), so the two never compete for the same minute. A viral
 * Short's row is therefore written once per fold, not once per viewer.
 *
 * It runs while the pipeline is "on" and while it is draining ("drain"): deltas accepted before
 * a rollback must still reach the counters. It is a no-op for "off".
 */

import { parseEngagementMode } from './api';

export const FOLD_CRON = '3-59/5 * * * *';
export const FOLD_RPC = 'shorts_fold_counter_deltas';
/** Rows per run. At one row per Short per delivery, 20 000 covers a large backlog per run. */
export const FOLD_BATCH_ROWS = 20_000;
const FOLD_TIMEOUT_MS = 25_000;

export interface FoldEnv {
  SUPABASE_URL: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
  ENGAGEMENT_PIPELINE?: string;
}

export interface FoldOutcome {
  ran: boolean;
  reason?: 'off' | 'no_service_role_key' | 'upstream';
  status?: number;
  result?: unknown;
}

export async function foldEngagementCounters(env: FoldEnv, doFetch: typeof fetch = fetch): Promise<FoldOutcome> {
  if (parseEngagementMode(env.ENGAGEMENT_PIPELINE) === 'off') return { ran: false, reason: 'off' };
  if (!env.SUPABASE_SERVICE_ROLE_KEY) return { ran: false, reason: 'no_service_role_key' };
  try {
    const response = await doFetch(`${env.SUPABASE_URL}/rest/v1/rpc/${FOLD_RPC}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: env.SUPABASE_SERVICE_ROLE_KEY,
        Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
      },
      body: JSON.stringify({ p_limit: FOLD_BATCH_ROWS }),
      signal: AbortSignal.timeout(FOLD_TIMEOUT_MS),
    });
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined);
      return { ran: false, reason: 'upstream', status: response.status };
    }
    return { ran: true, status: response.status, result: await response.json().catch(() => null) };
  } catch {
    // The next run picks up where this one stopped: deltas stay in the table until folded.
    return { ran: false, reason: 'upstream' };
  }
}
