import { cacheSet } from '../cache/cache';
import { cacheKeys } from '../cache/keys';
import type { RedisEnv } from '../cache/redis';
import { TTL } from '../cache/ttl';

/** Mirror a shadowban multiplier. 1 is normal reach; 0.1 is restricted. */
export async function setContentReach(env: RedisEnv, contentId: string, reach: number): Promise<boolean> {
  const value = reach >= 1 ? 1 : 0.1;
  return cacheSet(env, cacheKeys.contentReach(contentId), value, TTL.TRUST_STANDING, 'content_reach');
}
