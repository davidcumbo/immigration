/**
 * Engagement path — Redis-first counters + seen, no Postgres UPDATE on the hot path.
 *
 * Postgres remains SoT via the flush cron / social consumer; this module only touches Redis.
 */

import {
  bumpCounter,
  markSeenWithCounts,
  removeFromFollowing,
  seenCount,
  type RedisEnv,
} from '../cache/redisStructures';
import { shouldKillLowValue } from './seenFilter';

export type EngageAction = 'like' | 'view' | 'comment' | 'save' | 'unlike';

export type EngageInput = {
  viewerId: string;
  postId: string;
  action: EngageAction;
  dwellTimeMs?: number;
};

export type EngageResult = {
  ok: boolean;
  counter: number | null;
  killedFromHome: boolean;
};

const ACTION_COUNTER: Record<EngageAction, { kind: string; delta: number } | null> = {
  like: { kind: 'post_likes', delta: 1 },
  unlike: { kind: 'post_likes', delta: -1 },
  view: { kind: 'post_views', delta: 1 },
  comment: { kind: 'post_comments', delta: 1 },
  save: null,
};

/**
 * Apply one engage event to Redis. Fail-open: ok=false when Redis is down (caller may
 * still enqueue the durable social path).
 */
export async function engageRedis(env: RedisEnv, input: EngageInput): Promise<EngageResult> {
  const { viewerId, postId, action } = input;
  await markSeenWithCounts(env, viewerId, [postId]);

  const counterSpec = ACTION_COUNTER[action];
  let counter: number | null = null;
  if (counterSpec) {
    counter = await bumpCounter(env, counterSpec.kind, postId, counterSpec.delta);
  }

  let killedFromHome = false;
  const dwell = typeof input.dwellTimeMs === 'number' ? input.dwellTimeMs : Number.POSITIVE_INFINITY;
  const count = await seenCount(env, viewerId, postId);
  if (shouldKillLowValue(dwell, count)) {
    killedFromHome = await removeFromFollowing(env, viewerId, [postId]);
  }

  return { ok: counterSpec ? counter != null : true, counter, killedFromHome };
}
