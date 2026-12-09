/**
 * Build the Aggregator's blended first-page plan from Redis inboxes + ranked fallbacks.
 * Fail-open: empty Redis sources → blend from ranked home ids only.
 */

import { blendFeedPage, type BlendItem } from './blending';
import {
  adsList, followingList, fypList, getPostData, parseFeedMember, shortsList, storyList, structureKeys,
  type RedisEnv,
} from '../cache/redisStructures';
import { redisCall } from '../cache/redis';
import { applyAgeDecay, filterSeenCandidates, isEligibleByAge, type SeenCandidate } from './seenFilter';
import { seenAmong } from '../cache/redisStructures';
import { isExplorationMode, explorationPick, type ExplorationState } from './coldStart';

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
  /** When set and still exploring, prefer topic variety on FYP slots. */
  exploration?: ExplorationState;
  /** topic → postId map used only while exploration mode is active. */
  explorationTopicPosts?: ReadonlyMap<string, string>;
  /** Interest topics for explorationPick. */
  interests?: readonly string[];
  /** Now (ms) for age decay; defaults to Date.now(). */
  nowMs?: number;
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

  let homeIds = await filterBySeen(env, viewerId, rawHome.length > 0 ? rawHome : rankedHomeIds, 'post');
  let fypIds = await filterBySeen(env, viewerId, fypPostIds, 'post');
  const storyIds = await filterBySeen(env, viewerId, rawStories, 'story');
  const shortIds = await filterBySeen(env, viewerId, Array.from(new Set([...rawShorts, ...fypShortIds])), 'short');
  const adIds = await adsUnderCap(env, viewerId, rawAds, day, cap);

  // Age decay + viral exception (48h+) — applied AFTER seen filter, BEFORE blend.
  const nowMs = input.nowMs ?? Date.now();
  homeIds = await applyAgeGate(env, homeIds, nowMs);
  fypIds = await applyAgeGate(env, fypIds, nowMs);

  // Exploration mode: ensure FYP variety across interest topics when still exploring.
  if (input.exploration && isExplorationMode(input.exploration) && input.explorationTopicPosts) {
    const picked = explorationPick(input.explorationTopicPosts, input.interests ?? [], pageSize);
    if (picked.length > 0) {
      fypIds = Array.from(new Set([...picked, ...fypIds]));
    }
  }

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

/** Drop posts older than 48h unless viral; attach decayed score order (higher first). */
async function applyAgeGate(env: RedisEnv, ids: readonly string[], nowMs: number): Promise<string[]> {
  if (ids.length === 0) return [];
  const scored: Array<{ id: string; score: number }> = [];
  for (const id of ids) {
    const data = await getPostData(env, id);
    const created = data?.created_at ? Date.parse(String(data.created_at)) : NaN;
    const ageHours = Number.isFinite(created) ? Math.max(0, (nowMs - created) / 3_600_000) : 0;
    const commentsLastHour = Number(data?.comments_last_hour ?? 0) || 0;
    if (!isEligibleByAge(ageHours, commentsLastHour)) continue;
    scored.push({ id, score: applyAgeDecay(1, ageHours) });
  }
  // Fail-open: if every post:data miss left age=0, keep original order.
  if (scored.length === 0) return [...ids];
  return scored.sort((a, b) => b.score - a.score).map((row) => row.id);
}
