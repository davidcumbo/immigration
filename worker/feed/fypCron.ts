/**
 * FYP builder — cron-friendly pure planner + Redis writes.
 *
 * For each active viewer segment (by interest), take top posts from the last window with
 * engagement, compute relevance, ZADD feed:fyp:{viewer}. The caller supplies candidate rows
 * already loaded from Postgres/leaves so this module stays free of PostgREST.
 */

import { pushFyp, type RedisEnv } from '../cache/redisStructures';
import { normalizeInterests } from './coldStart';

export type FypCandidate = {
  postId: string;
  topics: readonly string[];
  engagementRate: number;
  /** 0..1 how recent (1 = just now). */
  recency: number;
};

export type FypViewer = {
  viewerId: string;
  interests: readonly string[];
};

export function relevanceScore(candidate: FypCandidate, interests: readonly string[]): number {
  const want = new Set(normalizeInterests(interests));
  const overlap = candidate.topics.filter((t) => want.has(t.trim().toLowerCase() as never)).length;
  const topicOverlap = want.size === 0 ? 0 : Math.min(1, overlap / Math.max(1, want.size));
  const engagement = Math.max(0, Math.min(1, candidate.engagementRate));
  const recency = Math.max(0, Math.min(1, candidate.recency));
  return topicOverlap * 0.6 + engagement * 0.3 + recency * 0.1;
}

/**
 * Write FYP members for many viewers. Caps at `perViewer` posts each.
 * Returns total successful ZADDs (fail-open per write).
 */
export async function buildFypForViewers(
  env: RedisEnv,
  viewers: readonly FypViewer[],
  candidates: readonly FypCandidate[],
  perViewer = 20,
): Promise<number> {
  let written = 0;
  const limit = Math.max(1, Math.min(50, Math.trunc(perViewer)));
  for (const viewer of viewers) {
    const ranked = candidates
      .map((c) => ({ c, score: relevanceScore(c, viewer.interests) }))
      .filter((row) => row.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, limit);
    for (const row of ranked) {
      if (await pushFyp(env, viewer.viewerId, 'post', row.c.postId, row.score)) written += 1;
    }
  }
  return written;
}
