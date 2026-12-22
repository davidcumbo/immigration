import { cacheGet, cacheSet } from '../cache/cache';
import { cacheKeys } from '../cache/keys';
import type { RedisEnv } from '../cache/redis';
import { TTL } from '../cache/ttl';

function isReach(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}

/** Mirror a shadowban multiplier. 1 is normal reach; 0.1 is restricted. */
export async function setContentReach(env: RedisEnv, contentId: string, reach: number): Promise<boolean> {
  const value = reach >= 1 ? 1 : 0.1;
  return cacheSet(env, cacheKeys.contentReach(contentId), value, TTL.CONTENT_REACH, 'content_reach');
}

/** Cached reach, or null when the mirror has no answer. Null must not hide the item. */
export async function readContentReach(env: RedisEnv, contentId: string): Promise<number | null> {
  return cacheGet(env, cacheKeys.contentReach(contentId), isReach, 'content_reach');
}
