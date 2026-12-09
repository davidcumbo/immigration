/**
 * Cron entry points for feed Redis maintenance.
 *
 * Wired from the main Worker `scheduled` handler. Never throws out of the tick.
 */

import { sampleActiveViewers, trendingList, userInterests } from '../cache/redisStructures';
import { buildFypForViewers } from './fypCron';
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
  fypViewers?: number;
  fypWritten?: number;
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

async function runFypBuilder(env: FeedJobsEnv): Promise<{ viewers: number; written: number }> {
  const day = new Date().toISOString().slice(0, 10);
  const viewerIds = await sampleActiveViewers(env, day, 100);
  if (viewerIds.length === 0) return { viewers: 0, written: 0 };
  const trending = await trendingList(env, 'global', null, 50);
  if (trending.length === 0) return { viewers: viewerIds.length, written: 0 };
  const viewers = await Promise.all(viewerIds.map(async (viewerId) => ({
    viewerId,
    interests: await userInterests(env, viewerId),
  })));
  const candidates = trending.map((postId, index) => ({
    postId,
    topics: [] as string[],
    engagementRate: Math.max(0.1, 1 - index / Math.max(1, trending.length)),
    recency: 0.8,
  }));
  const written = await buildFypForViewers(env, viewers, candidates, 20);
  return { viewers: viewerIds.length, written };
}

/**
 * Runs enabled feed Redis jobs.
 * - FYP: sample today's active Home viewers + global trending → ZADD feed:fyp
 * - Flush: pop dirty counters → feed_flush_display_counters
 */
export async function runFeedRedisJobs(env: FeedJobsEnv): Promise<FeedJobsOutcome> {
  const fypOn = (env.FEED_FYP_BUILDER ?? 'off').trim().toLowerCase() === 'on';
  const flushOn = (env.FEED_COUNTER_FLUSH ?? 'off').trim().toLowerCase() === 'on';
  const outcome: FeedJobsOutcome = {
    fyp: fypOn ? 'noop' : 'skipped',
    flush: flushOn ? 'noop' : 'skipped',
    flushEvery: FLUSH_EVERY_INCRS,
  };

  if (fypOn) {
    try {
      const fyp = await runFypBuilder(env);
      outcome.fyp = 'ran';
      outcome.fypViewers = fyp.viewers;
      outcome.fypWritten = fyp.written;
    } catch {
      outcome.fyp = 'noop';
    }
  }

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
