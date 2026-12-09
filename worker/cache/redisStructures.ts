/**
 * Redis data structures — the things Workers KV cannot be.
 *
 * KV is a key → blob store with eventual consistency; it is the right tier for a shared page
 * everyone reads. It has no sorted sets, no sets and no atomic counters. The pre-ranked feed
 * needs exactly those:
 *
 *   feed:following:{viewer}   ZSET  Home / following inbox (brief: feed:home) — score = publish
 *                                   time, member = post id — filled ON WRITE (fan-out).
 *   feed:fyp:{viewer}         ZSET  Suggested inbox — score = relevance, member = typed id.
 *   feed:story:{viewer}       ZSET  Stories tray — TTL 24h.
 *   feed:shorts:{viewer}      ZSET  Shorts inbox.
 *   feed:ads:{viewer}         LIST  Ads candidates for blending.
 *   feed:seen:{viewer}        SET   ids already shown (fatigue), TTL 7d.
 *   post:data:{id}            HASH  Hydration fields only (never media bytes), TTL 2h.
 *   counter:{kind}:{id}       INCR  Display counters — never lock a Postgres row per view.
 *   trending:global:…         ZSET  Place trending — cron-updated.
 *   user:interests:{viewer}   SET   Topic interests for cold-start / FYP.
 *
 * Every call goes through redisCall (worker/cache/redis.ts): fail-open, no retries, bounded
 * time, circuit breaker. A Redis outage therefore means "no following list this request" and
 * "assume unseen", never an error — the aggregator ranks from the shared pools alone.
 *
 * NOT AUTHORITATIVE. Nothing here is a source of truth. A following list that lost an entry is
 * rebuilt from Postgres by the next fan-out; a lost seen-set means a post may be shown again.
 * Keys follow worker/cache/keys.ts rule 2: opaque uuids only, never a token or an e-mail.
 * Never store images or videos in Redis — only ids, scores, and short display fields.
 */

import { cacheKeys } from './keys';
import { redisCall, type RedisEnv } from './redis';

export type { RedisEnv } from './redis';

/** How many entries a per-viewer list keeps. Older posts fall off the end. */
export const FOLLOWING_LIST_CAP = 500;
export const FOLLOWING_LIST_TTL_SECONDS = 7 * 24 * 3600;
export const SEEN_SET_TTL_SECONDS = 7 * 24 * 3600;
export const STORY_LIST_TTL_SECONDS = 24 * 3600;
export const FYP_LIST_CAP = 200;
export const FYP_LIST_TTL_SECONDS = 2 * 24 * 3600;
export const SHORTS_LIST_CAP = 200;
export const SHORTS_LIST_TTL_SECONDS = 2 * 24 * 3600;
export const ADS_LIST_CAP = 32;
export const ADS_LIST_TTL_SECONDS = 24 * 3600;
export const POST_DATA_TTL_SECONDS = 2 * 3600;
export const TRENDING_TTL_SECONDS = 2 * 3600;
export const INTERESTS_TTL_SECONDS = 30 * 24 * 3600;

/** Built in keys.ts like every other key (rule 1: versioned; rule 2: opaque uuids only). */
export const structureKeys = {
  following: cacheKeys.feedFollowing,
  home: cacheKeys.feedHome,
  fyp: cacheKeys.feedFyp,
  story: cacheKeys.feedStory,
  shorts: cacheKeys.feedShorts,
  ads: cacheKeys.feedAds,
  seen: cacheKeys.feedSeen,
  userSeen: cacheKeys.userSeen,
  seenCount: cacheKeys.userSeenCount,
  interests: cacheKeys.userInterests,
  postData: cacheKeys.postData,
  trending: cacheKeys.trendingGlobal,
  adsSeenDay: cacheKeys.adsSeenDay,
  counter: cacheKeys.counter,
  postLikes: cacheKeys.postLikes,
  postViews: cacheKeys.postViews,
  postComments: cacheKeys.postComments,
  counterDirty: cacheKeys.counterDirty,
  activeDay: cacheKeys.feedActiveDay,
} as const;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: string) => UUID_RE.test(value);
/** Country / city code segment for trending keys — short opaque tokens only. */
const PLACE_RE = /^[a-z0-9_-]{1,32}$/i;
const isPlace = (value: string) => PLACE_RE.test(value);

/** Typed FYP / shorts members: `post:{uuid}` or `short:{uuid}` (story uses bare uuid on story ZSET). */
export type FeedEntityKind = 'post' | 'short' | 'story' | 'ad';
export function feedMember(kind: 'post' | 'short', id: string): string | null {
  if (!isUuid(id)) return null;
  return `${kind}:${id}`;
}
export function parseFeedMember(member: string): { kind: 'post' | 'short'; id: string } | null {
  const m = /^(post|short):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(member);
  return m ? { kind: m[1] as 'post' | 'short', id: m[2] } : null;
}

/** Fields allowed on post:data HASH — short strings only; never binary media. */
export type PostDataFields = {
  author_id?: string;
  caption?: string;
  media_url?: string;
  media_type?: string;
  type?: string;
  likes_count?: string;
  comments_count?: string;
  views_count?: string;
  topics?: string;
  created_at?: string;
  /** Whisper / media transcript for Level-2 keyword classify. */
  transcript?: string;
  /** Rolling 1h comment count string — viral exception for age gate. */
  comments_last_hour?: string;
};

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
  const counterKey = structureKeys.counter(kind, id);
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    pipeline.incrby(counterKey, delta);
    pipeline.expire(counterKey, ttlSeconds, 'NX');
    // Track for flush cron — SET of full counter keys (not PII).
    pipeline.sadd(structureKeys.counterDirty(), counterKey);
    pipeline.expire(structureKeys.counterDirty(), 7 * 24 * 3600, 'NX');
    // Engagement also lifts global trending (FYP candidate pool).
    if (kind === 'post_likes' || kind === 'post_views' || kind === 'post_comments') {
      const trendKey = structureKeys.trending('global');
      pipeline.zincrby(trendKey, Math.max(1, Math.abs(delta)), id);
      pipeline.zremrangebyrank(trendKey, 0, -201);
      pipeline.expire(trendKey, TRENDING_TTL_SECONDS, 'NX');
    }
    const [value] = (await pipeline.exec()) as [number, unknown];
    return value;
  });
  return result.ok ? (result.value as number) : null;
}

/** Pop up to `limit` dirty counter keys for flush (SPOP). Empty when Redis off. */
export async function takeDirtyCounterKeys(env: RedisEnv, limit = 100): Promise<string[]> {
  const n = Math.max(1, Math.min(500, Math.trunc(limit)));
  const result = await redisCall(env, async (redis) => {
    // SPOP with count — Upstash supports it.
    const popped = await redis.spop<string[]>(structureKeys.counterDirty(), n);
    return Array.isArray(popped) ? popped : popped ? [String(popped)] : [];
  });
  return result.ok && Array.isArray(result.value)
    ? result.value.filter((k): k is string => typeof k === 'string')
    : [];
}

/** Remember a viewer opened Home today (for FYP cron). Fail-open. */
export async function markFeedActive(env: RedisEnv, viewerId: string, day: string): Promise<boolean> {
  if (!isUuid(viewerId) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const result = await redisCall(env, async (redis) => {
    const key = structureKeys.activeDay(day);
    const pipeline = redis.pipeline();
    pipeline.sadd(key, viewerId);
    pipeline.expire(key, 48 * 3600, 'NX');
    await pipeline.exec();
    return true;
  });
  return result.ok;
}

/** Sample active viewers for FYP build (SRANDMEMBER). */
export async function sampleActiveViewers(env: RedisEnv, day: string, limit = 200): Promise<string[]> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return [];
  const n = Math.max(1, Math.min(500, Math.trunc(limit)));
  const result = await redisCall(env, (redis) => redis.srandmember<string[]>(structureKeys.activeDay(day), n));
  if (!result.ok) return [];
  const value = result.value;
  if (Array.isArray(value)) return value.filter(isUuid);
  return typeof value === 'string' && isUuid(value) ? [value] : [];
}

async function zaddCapped(
  env: RedisEnv,
  key: string,
  member: string,
  score: number,
  cap: number,
  ttlSeconds: number,
): Promise<boolean> {
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    pipeline.zadd(key, { score, member });
    pipeline.zremrangebyrank(key, 0, -(cap + 1));
    pipeline.expire(key, ttlSeconds);
    await pipeline.exec();
    return true;
  });
  return result.ok;
}

async function zrangeRev(env: RedisEnv, key: string, limit: number, cap: number): Promise<string[]> {
  const n = Math.max(1, Math.min(cap, Math.trunc(limit)));
  const result = await redisCall(env, (redis) => redis.zrange<string[]>(key, 0, n - 1, { rev: true }));
  return result.ok && Array.isArray(result.value)
    ? result.value.filter((id): id is string => typeof id === 'string')
    : [];
}

/** Home inbox alias — same key as `followingList`. */
export async function homeList(env: RedisEnv, viewerId: string, limit = 100): Promise<string[]> {
  return followingList(env, viewerId, limit);
}

/** Push one scored member into the viewer's FYP ZSET. */
export async function pushFyp(
  env: RedisEnv,
  viewerId: string,
  kind: 'post' | 'short',
  id: string,
  relevance: number,
): Promise<boolean> {
  const member = feedMember(kind, id);
  if (!isUuid(viewerId) || !member || !Number.isFinite(relevance)) return false;
  const score = Math.max(0, Math.min(1, relevance));
  return zaddCapped(env, structureKeys.fyp(viewerId), member, score, FYP_LIST_CAP, FYP_LIST_TTL_SECONDS);
}

export async function fypList(env: RedisEnv, viewerId: string, limit = 20): Promise<string[]> {
  if (!isUuid(viewerId)) return [];
  return zrangeRev(env, structureKeys.fyp(viewerId), limit, FYP_LIST_CAP);
}

/** Stories tray — 24h TTL on the key. */
export async function pushStory(
  env: RedisEnv,
  followerIds: readonly string[],
  storyId: string,
  publishedAtMs: number,
): Promise<number> {
  const followers = followerIds.filter(isUuid);
  if (followers.length === 0 || !isUuid(storyId)) return 0;
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    for (const follower of followers) {
      const key = structureKeys.story(follower);
      pipeline.zadd(key, { score: publishedAtMs, member: storyId });
      pipeline.expire(key, STORY_LIST_TTL_SECONDS);
    }
    await pipeline.exec();
    return followers.length;
  });
  return result.ok ? (result.value as number) : 0;
}

export async function storyList(env: RedisEnv, viewerId: string, limit = 20): Promise<string[]> {
  if (!isUuid(viewerId)) return [];
  const rows = await zrangeRev(env, structureKeys.story(viewerId), limit, 100);
  return rows.filter(isUuid);
}

export async function pushShort(
  env: RedisEnv,
  viewerId: string,
  shortId: string,
  score: number,
): Promise<boolean> {
  if (!isUuid(viewerId) || !isUuid(shortId) || !Number.isFinite(score)) return false;
  return zaddCapped(env, structureKeys.shorts(viewerId), shortId, score, SHORTS_LIST_CAP, SHORTS_LIST_TTL_SECONDS);
}

export async function shortsList(env: RedisEnv, viewerId: string, limit = 20): Promise<string[]> {
  if (!isUuid(viewerId)) return [];
  const rows = await zrangeRev(env, structureKeys.shorts(viewerId), limit, SHORTS_LIST_CAP);
  return rows.filter(isUuid);
}

/** Push ad ids onto the viewer's ads list (newest first). Caps length. */
export async function pushAds(env: RedisEnv, viewerId: string, adIds: readonly string[]): Promise<boolean> {
  const ids = adIds.filter(isUuid);
  if (!isUuid(viewerId) || ids.length === 0) return false;
  const result = await redisCall(env, async (redis) => {
    const key = structureKeys.ads(viewerId);
    const pipeline = redis.pipeline();
    for (const id of ids) pipeline.lpush(key, id);
    pipeline.ltrim(key, 0, ADS_LIST_CAP - 1);
    pipeline.expire(key, ADS_LIST_TTL_SECONDS);
    await pipeline.exec();
    return true;
  });
  return result.ok;
}

export async function adsList(env: RedisEnv, viewerId: string, limit = 3): Promise<string[]> {
  if (!isUuid(viewerId)) return [];
  const n = Math.max(1, Math.min(ADS_LIST_CAP, Math.trunc(limit)));
  const result = await redisCall(env, (redis) => redis.lrange(structureKeys.ads(viewerId), 0, n - 1));
  if (!result.ok || !Array.isArray(result.value)) return [];
  const rows = result.value as unknown[];
  return rows.filter((id): id is string => typeof id === 'string' && isUuid(id));
}

/** Ads frequency cap: incr daily impressions; returns new count or null if Redis down. */
export async function bumpAdImpression(env: RedisEnv, viewerId: string, adId: string, day: string): Promise<number | null> {
  if (!isUuid(viewerId) || !isUuid(adId) || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const key = structureKeys.adsSeenDay(viewerId, adId, day);
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    pipeline.incrby(key, 1);
    pipeline.expire(key, 48 * 3600, 'NX');
    const [value] = (await pipeline.exec()) as [number, unknown];
    return value;
  });
  return result.ok ? (result.value as number) : null;
}

/** Mark seen + bump per-id delivery counts in one pipeline. */
export async function markSeenWithCounts(env: RedisEnv, viewerId: string, ids: readonly string[]): Promise<boolean> {
  const members = ids.filter(isUuid);
  if (!isUuid(viewerId) || members.length === 0) return false;
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    pipeline.sadd(structureKeys.seen(viewerId), members[0], ...members.slice(1));
    pipeline.expire(structureKeys.seen(viewerId), SEEN_SET_TTL_SECONDS);
    for (const id of members) {
      const ck = structureKeys.seenCount(viewerId, id);
      pipeline.incrby(ck, 1);
      pipeline.expire(ck, SEEN_SET_TTL_SECONDS, 'NX');
    }
    await pipeline.exec();
    return true;
  });
  return result.ok;
}

export async function seenCount(env: RedisEnv, viewerId: string, entityId: string): Promise<number> {
  if (!isUuid(viewerId) || !isUuid(entityId)) return 0;
  const result = await redisCall(env, (redis) => redis.get<string | number>(structureKeys.seenCount(viewerId, entityId)));
  if (!result.ok || result.value == null) return 0;
  const n = typeof result.value === 'number' ? result.value : Number(result.value);
  return Number.isFinite(n) ? n : 0;
}

const POST_DATA_FIELDS = [
  'author_id', 'caption', 'media_url', 'media_type', 'type',
  'likes_count', 'comments_count', 'views_count', 'topics', 'created_at',
  'transcript', 'comments_last_hour',
] as const;

/** Write hydration HASH (strings only). Returns false when Redis is off/down. */
export async function setPostData(env: RedisEnv, postId: string, fields: PostDataFields): Promise<boolean> {
  if (!isUuid(postId)) return false;
  const entries: string[] = [];
  for (const name of POST_DATA_FIELDS) {
    const value = fields[name];
    if (typeof value === 'string' && value.length > 0 && value.length <= 2048) {
      entries.push(name, value);
    }
  }
  if (entries.length === 0) return false;
  const key = structureKeys.postData(postId);
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    pipeline.hset(key, Object.fromEntries(
      Array.from({ length: entries.length / 2 }, (_, i) => [entries[i * 2], entries[i * 2 + 1]]),
    ));
    pipeline.expire(key, POST_DATA_TTL_SECONDS);
    await pipeline.exec();
    return true;
  });
  return result.ok;
}

/** Read one post:data HASH. Empty object on miss / Redis down. */
export async function getPostData(env: RedisEnv, postId: string): Promise<PostDataFields | null> {
  if (!isUuid(postId)) return null;
  const result = await redisCall(env, (redis) => redis.hgetall<PostDataFields>(structureKeys.postData(postId)));
  if (!result.ok || !result.value || typeof result.value !== 'object') return null;
  return result.value;
}

/** Pipeline HMGET-style hydrate for many ids — one round trip. */
export async function getPostDataMany(env: RedisEnv, postIds: readonly string[]): Promise<Map<string, PostDataFields>> {
  const ids = postIds.filter(isUuid);
  const out = new Map<string, PostDataFields>();
  if (ids.length === 0) return out;
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    for (const id of ids) pipeline.hgetall(structureKeys.postData(id));
    return (await pipeline.exec()) as Array<PostDataFields | null>;
  });
  if (!result.ok || !Array.isArray(result.value)) return out;
  result.value.forEach((row, index) => {
    if (row && typeof row === 'object' && Object.keys(row).length > 0) out.set(ids[index], row);
  });
  return out;
}

export async function setUserInterests(env: RedisEnv, viewerId: string, topics: readonly string[]): Promise<boolean> {
  const clean = topics.map((t) => t.trim().toLowerCase()).filter((t) => /^[a-z0-9_]{1,32}$/.test(t));
  if (!isUuid(viewerId) || clean.length === 0) return false;
  const result = await redisCall(env, async (redis) => {
    const key = structureKeys.interests(viewerId);
    const pipeline = redis.pipeline();
    pipeline.sadd(key, clean[0], ...clean.slice(1));
    pipeline.expire(key, INTERESTS_TTL_SECONDS);
    await pipeline.exec();
    return true;
  });
  return result.ok;
}

export async function userInterests(env: RedisEnv, viewerId: string): Promise<string[]> {
  if (!isUuid(viewerId)) return [];
  const result = await redisCall(env, (redis) => redis.smembers<string[]>(structureKeys.interests(viewerId)));
  return result.ok && Array.isArray(result.value)
    ? result.value.filter((t): t is string => typeof t === 'string')
    : [];
}

export async function setTrendingScore(
  env: RedisEnv,
  country: string,
  city: string | null,
  postId: string,
  score: number,
): Promise<boolean> {
  if (!isPlace(country) || (city && !isPlace(city)) || !isUuid(postId) || !Number.isFinite(score)) return false;
  const key = structureKeys.trending(country, city ?? undefined);
  return zaddCapped(env, key, postId, score, 200, TRENDING_TTL_SECONDS);
}

export async function trendingList(
  env: RedisEnv,
  country: string,
  city: string | null,
  limit = 20,
): Promise<string[]> {
  if (!isPlace(country) || (city && !isPlace(city))) return [];
  const rows = await zrangeRev(env, structureKeys.trending(country, city ?? undefined), limit, 200);
  return rows.filter(isUuid);
}
