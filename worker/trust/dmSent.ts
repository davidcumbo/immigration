/**
 * DM send counters for the trust caps.
 *
 * The Durable Object limiter and the database trigger stay the hard caps. This mirror
 * refuses only when the cache already shows the window is full. A cache miss falls
 * through, so a Redis or KV outage cannot open the cap and cannot lock messaging.
 */

import { cacheGet, cacheSet } from '../cache/cache';
import { cacheKeys } from '../cache/keys';
import type { RedisEnv } from '../cache/redis';
import { TTL } from '../cache/ttl';
import { trustDmCaps, type TrustLevel } from './dmCaps';

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

export function dmSentKey(userId: string, level: TrustLevel, now = new Date()): { key: string; ttl: number } {
  if (level <= 0) {
    return { key: cacheKeys.dmSentDay(userId, now.toISOString().slice(0, 10)), ttl: TTL.DM_SENT_DAY };
  }
  return { key: cacheKeys.dmSentHour(userId, now.toISOString().slice(0, 13)), ttl: TTL.DM_SENT_HOUR };
}

export async function dmSentCount(env: RedisEnv, userId: string, level: TrustLevel, now = new Date()): Promise<number | null> {
  const { key } = dmSentKey(userId, level, now);
  return cacheGet(env, key, isCount, 'dm_sent');
}

export function dmSentOverCap(count: number | null, level: TrustLevel): boolean {
  if (count === null) return false;
  return count >= trustDmCaps(level).max;
}

/** Record one accepted send. A failed write leaves the Durable Object and the database in charge. */
export async function recordDmSent(env: RedisEnv, userId: string, level: TrustLevel, now = new Date()): Promise<void> {
  const { key, ttl } = dmSentKey(userId, level, now);
  const current = await cacheGet(env, key, isCount, 'dm_sent');
  await cacheSet(env, key, (current ?? 0) + 1, ttl, 'dm_sent').catch(() => false);
}
