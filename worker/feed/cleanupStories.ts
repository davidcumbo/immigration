/**
 * Stories cleanup — remove expired story ids from Redis trays.
 * Postgres deletion of expired `turismo_posts` stays on the existing cron/jobs path;
 * this only drops Redis members so trays do not keep dead ids past 24h.
 */

import { sampleActiveViewers, structureKeys } from '../cache/redisStructures';
import { redisCall, type RedisEnv } from '../cache/redis';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STORY_MAX_AGE_MS = 24 * 60 * 60 * 1000;

/**
 * Drop story ids from one viewer's tray. Returns how many ZREM calls succeeded (0/1).
 */
export async function removeStoriesFromTray(
  env: RedisEnv,
  viewerId: string,
  storyIds: readonly string[],
): Promise<number> {
  const ids = storyIds.filter((id) => UUID_RE.test(id));
  if (!UUID_RE.test(viewerId) || ids.length === 0) return 0;
  const result = await redisCall(env, (redis) => redis.zrem(structureKeys.story(viewerId), ...ids));
  return result.ok ? 1 : 0;
}

/**
 * Drop story members older than 24h (score = publishedAtMs) for a sample of active viewers.
 */
export async function pruneExpiredStories(
  env: RedisEnv,
  nowMs = Date.now(),
  sample = 50,
): Promise<{ viewers: number; pruned: number }> {
  const day = new Date(nowMs).toISOString().slice(0, 10);
  const viewerIds = await sampleActiveViewers(env, day, sample);
  if (viewerIds.length === 0) return { viewers: 0, pruned: 0 };
  const cutoff = nowMs - STORY_MAX_AGE_MS;
  let pruned = 0;
  for (const viewerId of viewerIds) {
    const result = await redisCall(env, (redis) =>
      redis.zremrangebyscore(structureKeys.story(viewerId), 0, cutoff),
    );
    if (result.ok && typeof result.value === 'number') pruned += result.value;
  }
  return { viewers: viewerIds.length, pruned };
}
