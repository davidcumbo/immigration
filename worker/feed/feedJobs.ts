/**
 * Cron entry points for feed Redis maintenance — safe no-ops until explicitly enabled.
 *
 * Wired from the main Worker `scheduled` handler. Never throws out of the tick.
 */

import { FLUSH_EVERY_INCRS } from './flushCounters';

export type FeedJobsEnv = {
  FEED_FYP_BUILDER?: string;
  FEED_COUNTER_FLUSH?: string;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
};

export type FeedJobsOutcome = {
  fyp: 'skipped' | 'noop';
  flush: 'skipped' | 'noop';
  flushEvery: number;
};

/**
 * Placeholders until dirty-viewer / dirty-counter queues are populated in production.
 * Returns which switches were on so logs show the rollout state without doing heavy work.
 */
export async function runFeedRedisJobs(env: FeedJobsEnv): Promise<FeedJobsOutcome> {
  const fypOn = (env.FEED_FYP_BUILDER ?? 'off').trim().toLowerCase() === 'on';
  const flushOn = (env.FEED_COUNTER_FLUSH ?? 'off').trim().toLowerCase() === 'on';
  return {
    fyp: fypOn ? 'noop' : 'skipped',
    flush: flushOn ? 'noop' : 'skipped',
    flushEvery: FLUSH_EVERY_INCRS,
  };
}
