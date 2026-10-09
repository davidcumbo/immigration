/**
 * Redis data structures — the things Workers KV cannot be.
 *
 * KV is a key → blob store with eventual consistency; it is the right tier for a shared page
 * everyone reads. It has no sorted sets, no sets and no atomic counters. Three things in the
 * Facebook-shaped feed need exactly those:
 *
 *   feed:following:{viewer}   ZSET  score = publish time, member = post id — the per-viewer list
 *                                   of posts by the accounts and pages the viewer follows, filled
 *                                   ON WRITE (fan-out) so the read is one ZREVRANGE and no join.
 *   feed:seen:{viewer}        SET   ids already shown to this viewer (fatigue control), with a TTL.
 *   counter:{kind}:{id}       INCR  display counters that must not lock a Postgres row per view.
 *
 * Every call goes through redisCall (worker/cache/redis.ts): fail-open, no retries, bounded
 * time, circuit breaker. A Redis outage therefore means "no following list this request" and
 * "assume unseen", never an error — the aggregator ranks from the shared pools alone.
 *
 * NOT AUTHORITATIVE. Nothing here is a source of truth. A following list that lost an entry is
 * rebuilt from Postgres by the next fan-out; a lost seen-set means a post may be shown again.
 * Keys follow worker/cache/keys.ts rule 2: opaque uuids only, never a token or an e-mail.
 */

import { cacheKeys } from './keys';
import { redisCall, type RedisEnv } from './redis';

/** How many entries a per-viewer list keeps. Older posts fall off the end. */
export const FOLLOWING_LIST_CAP = 500;
export const FOLLOWING_LIST_TTL_SECONDS = 7 * 24 * 3600;
export const SEEN_SET_TTL_SECONDS = 7 * 24 * 3600;

/** Built in keys.ts like every other key (rule 1: versioned; rule 2: opaque uuids only). */
export const structureKeys = {
  following: cacheKeys.feedFollowing,
  seen: cacheKeys.feedSeen,
  counter: cacheKeys.counter,
} as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: string) => UUID_RE.test(value);

/**
 * Fan-out on write: puts one post at the head of each follower's list, in one pipelined
 * round trip per batch of followers. Caps every list and refreshes its TTL. Returns how many
 * lists were written (0 when Redis is off or down).
 */
export async function fanOutToFollowing(
  env: RedisEnv,
  followerIds: readonly string[],
  postId: string,
  publishedAtMs: number,
): Promise<number> {
  const followers = followerIds.filter(isUuid);
  if (followers.length === 0 || !isUuid(postId)) return 0;
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    for (const follower of followers) {
      const key = structureKeys.following(follower);
      pipeline.zadd(key, { score: publishedAtMs, member: postId });
      // Keep the newest CAP entries: ranks 0 .. -(CAP+1) are the oldest beyond the cap.
      pipeline.zremrangebyrank(key, 0, -(FOLLOWING_LIST_CAP + 1));
      pipeline.expire(key, FOLLOWING_LIST_TTL_SECONDS);
    }
    await pipeline.exec();
    return followers.length;
  });
  return result.ok ? (result.value as number) : 0;
}

/** The viewer's following list, newest first, as post ids. Empty when Redis is off or down. */
export async function followingList(env: RedisEnv, viewerId: string, limit = 100): Promise<string[]> {
  if (!isUuid(viewerId)) return [];
  const n = Math.max(1, Math.min(FOLLOWING_LIST_CAP, Math.trunc(limit)));
  const result = await redisCall(env, (redis) => redis.zrange<string[]>(structureKeys.following(viewerId), 0, n - 1, { rev: true }));
  return result.ok && Array.isArray(result.value) ? result.value.filter((id): id is string => typeof id === 'string' && isUuid(id)) : [];
}

/** Removes posts from a viewer's list (a deleted post, an unfollow). */
export async function removeFromFollowing(env: RedisEnv, viewerId: string, postIds: readonly string[]): Promise<boolean> {
  const ids = postIds.filter(isUuid);
  if (!isUuid(viewerId) || ids.length === 0) return false;
  const result = await redisCall(env, (redis) => redis.zrem(structureKeys.following(viewerId), ...ids));
  return result.ok;
}

/** Marks ids as shown to the viewer. One round trip; refreshes the set's TTL. */
export async function markSeen(env: RedisEnv, viewerId: string, ids: readonly string[]): Promise<boolean> {
  const members = ids.filter(isUuid);
  if (!isUuid(viewerId) || members.length === 0) return false;
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    pipeline.sadd(structureKeys.seen(viewerId), members[0], ...members.slice(1));
    pipeline.expire(structureKeys.seen(viewerId), SEEN_SET_TTL_SECONDS);
    await pipeline.exec();
    return true;
  });
  return result.ok;
}

/** Which of these ids the viewer has already seen. Empty (assume unseen) when Redis is off or down. */
export async function seenAmong(env: RedisEnv, viewerId: string, ids: readonly string[]): Promise<Set<string>> {
  const members = ids.filter(isUuid);
  if (!isUuid(viewerId) || members.length === 0) return new Set();
  const result = await redisCall(env, (redis) => redis.smismember(structureKeys.seen(viewerId), members));
  if (!result.ok || !Array.isArray(result.value)) return new Set();
  const flags = result.value as unknown[];
  return new Set(members.filter((_, index) => flags[index] === 1));
}

/**
 * A display counter. `delta` may be negative. Returns the new value, or null when Redis is off
 * or down — the caller then shows the database's number, which is never wrong, only slower.
 */
export async function bumpCounter(env: RedisEnv, kind: string, id: string, delta: number, ttlSeconds = 24 * 3600): Promise<number | null> {
  if (!/^[a-z_]{1,32}$/.test(kind) || !isUuid(id) || !Number.isInteger(delta)) return null;
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    pipeline.incrby(structureKeys.counter(kind, id), delta);
    pipeline.expire(structureKeys.counter(kind, id), ttlSeconds, 'NX');
    const [value] = (await pipeline.exec()) as [number, unknown];
    return value;
  });
  return result.ok ? (result.value as number) : null;
}
