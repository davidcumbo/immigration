/**
 * Parallel Redis fetch for one Aggregator page — Promise.all over home/fyp/story/shorts/ads.
 * Fail-open: any empty list when Redis is off; never throws.
 */

import {
  adsList, followingList, fypList, shortsList, storyList, type RedisEnv,
} from '../cache/redisStructures';

export type ParallelRedisFeed = {
  homeIds: string[];
  fypIds: string[];
  storyIds: string[];
  shortIds: string[];
  adIds: string[];
};

export async function fetchParallelRedisFeed(
  env: RedisEnv,
  viewerId: string,
  limits?: { home?: number; fyp?: number; story?: number; shorts?: number; ads?: number },
): Promise<ParallelRedisFeed> {
  const [homeIds, fypIds, storyIds, shortIds, adIds] = await Promise.all([
    followingList(env, viewerId, limits?.home ?? 50),
    fypList(env, viewerId, limits?.fyp ?? 20),
    storyList(env, viewerId, limits?.story ?? 20),
    shortsList(env, viewerId, limits?.shorts ?? 20),
    adsList(env, viewerId, limits?.ads ?? 3),
  ]);
  return { homeIds, fypIds, storyIds, shortIds, adIds };
}
