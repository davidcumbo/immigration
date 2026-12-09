/**
 * Stories cleanup — remove expired story ids from Redis trays.
 * Postgres deletion of expired `turismo_posts` stays on the existing cron/jobs path;
 * this only drops Redis members so trays do not keep dead ids past 24h.
 */

import { structureKeys } from '../cache/redisStructures';
import { redisCall, type RedisEnv } from '../cache/redis';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
