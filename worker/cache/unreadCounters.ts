/**
 * Per-account unread badge counters (messages / notifications).
 *
 * Source of truth for the NUMBER is this store (Redis, KV fallback) — updated on write via
 * the himmih-unread-counters queue, never by COUNT(*) on every pulse. The boolean flags in
 * session_pulse() stay authoritative for "is there anything?"; the number is best-effort and
 * fail-open (missing counter → UI keeps the dot until a bump/set lands).
 */

import { cacheKeys } from './keys';
import { redisCall, type RedisEnv } from './redis';
import { UNREAD_COUNTER_KIND, type UnreadChannel } from '../events/unreadCounter';

export const UNREAD_COUNTER_TTL_SECONDS = 7 * 24 * 3600;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const isUuid = (value: string) => UUID_RE.test(value);

function counterKey(channel: UnreadChannel, userId: string): string {
  return cacheKeys.counter(UNREAD_COUNTER_KIND[channel], userId);
}

function kvEnabled(env: RedisEnv): boolean {
  return !!env.CACHE_KV && (env.KV_CACHE_ENABLED ?? 'true').trim().toLowerCase() !== 'false';
}

async function readKv(env: RedisEnv, key: string): Promise<number | null> {
  if (!kvEnabled(env) || !env.CACHE_KV) return null;
  try {
    const raw = await env.CACHE_KV.get(key);
    if (raw == null) return null;
    const n = Number(raw);
    return Number.isInteger(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

async function writeKv(env: RedisEnv, key: string, value: number): Promise<void> {
  if (!kvEnabled(env) || !env.CACHE_KV) return;
  try {
    await env.CACHE_KV.put(key, String(Math.max(0, value)), { expirationTtl: UNREAD_COUNTER_TTL_SECONDS });
  } catch {
    // fail-open
  }
}

/** Current counter, or null when neither Redis nor KV has one. */
export async function readUnreadCounter(
  env: RedisEnv,
  channel: UnreadChannel,
  userId: string,
): Promise<number | null> {
  if (!isUuid(userId)) return null;
  const key = counterKey(channel, userId);
  const fromRedis = await redisCall(env, (redis) => redis.get<number | string>(key));
  if (fromRedis.ok && fromRedis.value != null) {
    const n = Number(fromRedis.value);
    if (Number.isInteger(n) && n >= 0) return n;
  }
  return readKv(env, key);
}

/**
 * Atomic +delta (may be negative). Clamps at 0. Returns the new value, or null if Redis and
 * KV both refused the write.
 */
export async function bumpUnreadCounter(
  env: RedisEnv,
  channel: UnreadChannel,
  userId: string,
  delta: number,
): Promise<number | null> {
  if (!isUuid(userId) || !Number.isInteger(delta) || delta === 0) return null;
  const key = counterKey(channel, userId);
  const fromRedis = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    pipeline.incrby(key, delta);
    pipeline.expire(key, UNREAD_COUNTER_TTL_SECONDS);
    const [value] = (await pipeline.exec()) as [number, unknown];
    return value;
  });
  if (fromRedis.ok && typeof fromRedis.value === 'number') {
    let next = fromRedis.value;
    if (next < 0) {
      await redisCall(env, (redis) => redis.set(key, 0, { ex: UNREAD_COUNTER_TTL_SECONDS }));
      next = 0;
    }
    await writeKv(env, key, next);
    return next;
  }
  const current = (await readKv(env, key)) ?? 0;
  const next = Math.max(0, current + delta);
  await writeKv(env, key, next);
  return kvEnabled(env) ? next : null;
}

/** Absolute set (after mark-read / inbox sync). */
export async function setUnreadCounter(
  env: RedisEnv,
  channel: UnreadChannel,
  userId: string,
  value: number,
): Promise<number | null> {
  if (!isUuid(userId) || !Number.isInteger(value) || value < 0) return null;
  const key = counterKey(channel, userId);
  const next = value;
  const fromRedis = await redisCall(env, (redis) => redis.set(key, next, { ex: UNREAD_COUNTER_TTL_SECONDS }));
  await writeKv(env, key, next);
  if (fromRedis.ok) return next;
  return kvEnabled(env) ? next : null;
}

/** Both channels for a pulse answer. Missing entries stay null (UI falls back to the boolean). */
export async function readUnreadCounterPair(
  env: RedisEnv,
  userId: string,
): Promise<{ unread_messages_count: number | null; unread_notifications_count: number | null }> {
  const [messages, notifications] = await Promise.all([
    readUnreadCounter(env, 'messages', userId),
    readUnreadCounter(env, 'notifications', userId),
  ]);
  return { unread_messages_count: messages, unread_notifications_count: notifications };
}
