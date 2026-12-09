/**
 * Build the Aggregator's blended first-page plan from Redis inboxes + ranked fallbacks.
 * Fail-open: empty Redis sources → blend from ranked home ids only.
 */

import { blendFeedPage, type BlendItem } from './blending';
import {
  adsList, followingList, fypList, parseFeedMember, shortsList, storyList, structureKeys,
  type RedisEnv,
} from '../cache/redisStructures';
import { redisCall } from '../cache/redis';
import { filterSeenCandidates, type SeenCandidate } from './seenFilter';
import { seenAmong } from '../cache/redisStructures';

export type AssembleBlendInput = {
  env: RedisEnv;
  viewerId: string;
  /** Ranked / pool post ids used when Redis home is thin (cold start). */
  rankedHomeIds: readonly string[];
  /** ISO day YYYY-MM-DD for ads frequency caps. */
  day: string;
  /** Max ad impressions per ad per day (default 2). */
  adFrequencyCap?: number;
  pageSize?: number;
};

export type AssembleBlendResult = {
  items: BlendItem[];
  homeIds: string[];
  fypIds: string[];
  storyIds: string[];
  shortIds: string[];
  adIds: string[];
};

async function filterBySeen(
  env: RedisEnv,
  viewerId: string,
  ids: readonly string[],
  kind: SeenCandidate['kind'],
): Promise<string[]> {
  if (ids.length === 0) return [];
  const seen = await seenAmong(env, viewerId, ids);
  // One SISMEMBER round-trip; treat already-seen posts as appearance #1 (decay), shorts/stories exclude.
  const candidates = ids.map((id) => ({
    id,
    kind,
    score: 1,
    seenCount: seen.has(id) ? 1 : 0,
    alreadySeen: seen.has(id),
  } satisfies SeenCandidate));
  return filterSeenCandidates(candidates).map((row) => row.id);
}

/** Ads under the daily frequency cap (read-only peek; delivery path bumps separately). */
export async function adsUnderCap(
  env: RedisEnv,
  viewerId: string,
  adIds: readonly string[],
  day: string,
  cap = 2,
): Promise<string[]> {
  if (adIds.length === 0) return [];
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    for (const id of adIds) pipeline.get(structureKeys.adsSeenDay(viewerId, id, day));
    return (await pipeline.exec()) as Array<string | number | null>;
  });
  if (!result.ok || !Array.isArray(result.value)) return [...adIds]; // fail-open
  return adIds.filter((id, index) => {
    const raw = result.value![index];
    if (raw == null) return true;
    const n = typeof raw === 'number' ? raw : Number(raw);
    return !Number.isFinite(n) || n < cap;
  });
}

/**
 * Parallel Redis fetch → seen filter → ads cap → blend. Never throws.
 */
export async function assembleBlendedFeed(input: AssembleBlendInput): Promise<AssembleBlendResult> {
  const { env, viewerId, rankedHomeIds, day } = input;
  const pageSize = input.pageSize ?? 10;
  const cap = input.adFrequencyCap ?? 2;

  const [rawHome, rawFyp, rawStories, rawShorts, rawAds] = await Promise.all([
    followingList(env, viewerId, 50),
    fypList(env, viewerId, 20),
    storyList(env, viewerId, 20),
    shortsList(env, viewerId, 20),
    adsList(env, viewerId, 8),
  ]);

  const fypPostIds = rawFyp
    .map((m) => parseFeedMember(m))
    .filter((row): row is { kind: 'post' | 'short'; id: string } => Boolean(row) && row!.kind === 'post')
    .map((row) => row.id);
  const fypShortIds = rawFyp
    .map((m) => parseFeedMember(m))
    .filter((row): row is { kind: 'post' | 'short'; id: string } => Boolean(row) && row!.kind === 'short')
    .map((row) => row.id);

  const homeIds = await filterBySeen(env, viewerId, rawHome.length > 0 ? rawHome : rankedHomeIds, 'post');
  const fypIds = await filterBySeen(env, viewerId, fypPostIds, 'post');
  const storyIds = await filterBySeen(env, viewerId, rawStories, 'story');
  const shortIds = await filterBySeen(env, viewerId, Array.from(new Set([...rawShorts, ...fypShortIds])), 'short');
  const adIds = await adsUnderCap(env, viewerId, rawAds, day, cap);

  const items = blendFeedPage({
    homeIds,
    fypIds,
    shortIds,
    adIds,
    storyIds,
    fallbackIds: rankedHomeIds,
    pageSize,
  });

  return { items, homeIds, fypIds, storyIds, shortIds, adIds };
}
