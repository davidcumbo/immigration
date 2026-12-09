/**
 * Cold-start / fresh viewer — never return an empty Home when Redis inboxes are empty.
 *
 * Builds an initial FYP candidate list from trending + interest overlap + top-creator
 * posts the caller already fetched. Exploration vs personalised mode is a pure decision
 * over counters the Worker stores on the viewer.
 */

import { pushFyp, setUserInterests, type RedisEnv } from '../cache/redisStructures';
import { FEED_TOPICS, type FeedTopic } from './keywords';

export type ColdStartSeed = {
  viewerId: string;
  interests: readonly string[];
  /** Trending post ids for the viewer's place (already scored). */
  trendingPostIds: readonly string[];
  /** Posts matching interests (topic overlap), newest/engaged first. */
  interestPostIds: readonly string[];
  /** Latest posts from top creators. */
  topCreatorPostIds: readonly string[];
};

export type ExplorationState = {
  impressionsDwell2s: number;
  follows: number;
  engagements: number;
};

/** Thresholds to leave exploration mode. */
export const EXPLORATION_EXIT = {
  impressionsDwell2s: 50,
  follows: 10,
  engagements: 5,
} as const;

export function isExplorationMode(state: ExplorationState): boolean {
  return !(
    state.impressionsDwell2s >= EXPLORATION_EXIT.impressionsDwell2s
    && state.follows >= EXPLORATION_EXIT.follows
    && state.engagements >= EXPLORATION_EXIT.engagements
  );
}

/** Interest weight update from dwell (exploration bandit). */
export function nextInterestWeight(current: number, dwellMs: number): number {
  const base = Number.isFinite(current) && current > 0 ? current : 1;
  if (dwellMs > 3000) return base * 1.2;
  if (dwellMs < 500) return Math.max(0.1, base * 0.7);
  return base;
}

export function normalizeInterests(raw: readonly string[]): FeedTopic[] {
  const allowed = new Set<string>(FEED_TOPICS);
  const out: FeedTopic[] = [];
  for (const value of raw) {
    const t = value.trim().toLowerCase();
    if (allowed.has(t) && !out.includes(t as FeedTopic)) out.push(t as FeedTopic);
  }
  return out;
}

/**
 * Seed Redis interests + FYP for a new viewer. Returns how many FYP members were written.
 * Fail-open: 0 when Redis is down (caller still has trending pools on the aggregator).
 */
export async function seedColdStart(env: RedisEnv, seed: ColdStartSeed): Promise<number> {
  const interests = normalizeInterests(seed.interests);
  if (interests.length > 0) await setUserInterests(env, seed.viewerId, interests);

  const ordered = uniqueIds([
    ...seed.interestPostIds,
    ...seed.trendingPostIds,
    ...seed.topCreatorPostIds,
  ]).slice(0, 20);

  let written = 0;
  // Relevance: interest hits highest, then trending, then creators.
  const interestSet = new Set(seed.interestPostIds);
  const trendingSet = new Set(seed.trendingPostIds);
  for (const postId of ordered) {
    const relevance = interestSet.has(postId) ? 0.9 : trendingSet.has(postId) ? 0.7 : 0.5;
    if (await pushFyp(env, seed.viewerId, 'post', postId, relevance)) written += 1;
  }
  return written;
}

function uniqueIds(ids: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(id);
  }
  return out;
}

/**
 * Exploration page: one post per interest topic when the caller supplies topic→id map.
 * Falls back to the ordered id list when topics are missing.
 */
export function explorationPick(
  topicToPostId: ReadonlyMap<string, string>,
  interests: readonly string[],
  limit = 10,
): string[] {
  const topics = normalizeInterests(interests.length > 0 ? interests : FEED_TOPICS);
  const out: string[] = [];
  for (const topic of topics) {
    const id = topicToPostId.get(topic);
    if (id && !out.includes(id)) out.push(id);
    if (out.length >= limit) break;
  }
  return out;
}
