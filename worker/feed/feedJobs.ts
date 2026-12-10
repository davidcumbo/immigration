/**
 * Cron entry points for feed Redis maintenance.
 *
 * Wired from the main Worker `scheduled` handler. Never throws out of the tick.
 * Flush / AI callers are injected by index.ts (this module never touches the service key).
 */

import { sampleActiveViewers, trendingList, userInterests, type RedisEnv } from '../cache/redisStructures';
import { runClassifyBatch, CLASSIFY_BATCH_LIMIT } from './classifyBatch';
import { pruneExpiredStories } from './cleanupStories';
import { buildFypForViewers } from './fypCron';
import { FLUSH_EVERY_INCRS, flushDirtyCounters, type CounterFlushRow } from './flushCounters';

export type FeedJobsEnv = RedisEnv & {
  FEED_FYP_BUILDER?: string;
  FEED_COUNTER_FLUSH?: string;
  FEED_CLASSIFY_BATCH?: string;
};

export type FeedJobsDeps = {
  /** Apply flushed counter rows via service-role RPC (provided by index.ts). */
  applyFlushRows?: (rows: CounterFlushRow[]) => Promise<number>;
  /** One Workers AI (glm) classify prompt — provided by index.ts when AI is configured. */
  runClassifyPrompt?: (prompt: string) => Promise<string | null>;
};

export type FeedJobsOutcome = {
  fyp: 'skipped' | 'noop' | 'ran';
  flush: 'skipped' | 'noop' | 'ran' | 'failed';
  classify: 'skipped' | 'noop' | 'ran' | 'failed';
  stories: 'noop' | 'ran' | 'failed';
  flushEvery: number;
  flushDirty?: number;
  flushApplied?: number;
  flushRows?: number;
  flushSkippedInvalid?: number;
  fypViewers?: number;
  fypWritten?: number;
  classifyPending?: number;
  classifyDone?: number;
  classifyFailed?: number;
  storiesViewers?: number;
  storiesPruned?: number;
};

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
 * - Flush: pop dirty counters → applyFlushRows (service RPC from index.ts)
 * - Classify: Level 3 glm batch for posts that failed Level 1+2
 */
export async function runFeedRedisJobs(env: FeedJobsEnv, deps: FeedJobsDeps = {}): Promise<FeedJobsOutcome> {
  const fypOn = (env.FEED_FYP_BUILDER ?? 'off').trim().toLowerCase() === 'on';
  const flushOn = (env.FEED_COUNTER_FLUSH ?? 'off').trim().toLowerCase() === 'on';
  const classifyOn = (env.FEED_CLASSIFY_BATCH ?? 'off').trim().toLowerCase() === 'on';
  const outcome: FeedJobsOutcome = {
    fyp: fypOn ? 'noop' : 'skipped',
    flush: flushOn ? 'noop' : 'skipped',
    classify: classifyOn ? 'noop' : 'skipped',
    stories: 'noop',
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
    if (!deps.applyFlushRows) {
      outcome.flush = 'noop';
    } else {
      try {
        const result = await flushDirtyCounters(env, {
          applyRows: deps.applyFlushRows,
          limit: FLUSH_EVERY_INCRS,
        });
        outcome.flush = 'ran';
        outcome.flushDirty = result.dirty;
        outcome.flushApplied = result.applied;
        outcome.flushRows = result.rows;
        outcome.flushSkippedInvalid = result.skippedInvalid;
      } catch {
        outcome.flush = 'failed';
      }
    }
  }

  if (classifyOn) {
    if (!deps.runClassifyPrompt) {
      outcome.classify = 'noop';
    } else {
      try {
        const result = await runClassifyBatch(env, {
          runPrompt: deps.runClassifyPrompt,
          limit: CLASSIFY_BATCH_LIMIT,
        });
        outcome.classify = 'ran';
        outcome.classifyPending = result.pending;
        outcome.classifyDone = result.classified;
        outcome.classifyFailed = result.failed;
      } catch {
        outcome.classify = 'failed';
      }
    }
  }

  // Always try a light story-tray prune for today's active viewers (fail-open).
  try {
    const pruned = await pruneExpiredStories(env);
    outcome.stories = 'ran';
    outcome.storiesViewers = pruned.viewers;
    outcome.storiesPruned = pruned.pruned;
  } catch {
    outcome.stories = 'failed';
  }

  return outcome;
}
