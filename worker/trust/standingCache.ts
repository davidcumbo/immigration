/**
 * Short-TTL Redis (or KV) cache of the DM trust gate snapshot.
 *
 * Keys: cacheKeys.userTrustLevel / userCanDm / userStrikes (worker/cache/keys.ts).
 * Miss → trust_my_snapshot as the member. Redis fail-open still reaches Postgres;
 * a failed load returns L0 (fail closed for privileged DM volume).
 */

import { cacheDelete, cacheGet, cacheGetOrSet, cacheSet } from '../cache/cache';
import { cacheKeys } from '../cache/keys';
import type { RedisEnv } from '../cache/redis';
import { TTL } from '../cache/ttl';
import { normalizeTrustLevel, parseTrustSnapshot, type TrustLevel } from './dmCaps';

export type TrustGateSnapshot = {
  level: TrustLevel;
  restrictedDm: boolean;
  restrictedComment: boolean;
  restrictedPost: boolean;
  strikes: number;
  unavailable: boolean;
};

export type TrustSnapshotCaller = (
  name: 'trust_my_snapshot',
  body: Record<string, never>,
  token: string,
) => Promise<{ ok: boolean; data: unknown }>;

function isTrustGateSnapshot(value: unknown): value is TrustGateSnapshot {
  if (!value || typeof value !== 'object') return false;
  const row = value as TrustGateSnapshot;
  return (
    typeof row.level === 'number' &&
    Number.isInteger(row.level) &&
    row.level >= 0 &&
    row.level <= 4 &&
    typeof row.restrictedDm === 'boolean' &&
    typeof row.restrictedComment === 'boolean' &&
    typeof row.restrictedPost === 'boolean' &&
    row.unavailable === false &&
    typeof row.strikes === 'number' &&
    Number.isInteger(row.strikes) &&
    row.strikes >= 0
  );
}

function snapshotFromRpc(data: unknown): TrustGateSnapshot {
  const gate = parseTrustSnapshot(data);
  const row = data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  const strikesRaw = row?.strikes;
  const strikes =
    typeof strikesRaw === 'number' && Number.isInteger(strikesRaw) && strikesRaw >= 0
      ? strikesRaw
      : 0;
  return {
    level: normalizeTrustLevel(gate.level),
    restrictedDm: gate.restrictedDm,
    restrictedComment: row?.restricted_comment === true,
    restrictedPost: row?.restricted_post === true,
    strikes,
    unavailable: false,
  };
}

function isTrustFlag(value: unknown): value is 0 | 1 {
  return value === 0 || value === 1;
}

/** Mirrored allow flag. Null means the mirror has no answer and the snapshot decides. */
export async function readTrustFlag(env: RedisEnv, key: string, resource: string): Promise<0 | 1 | null> {
  return cacheGet(env, key, isTrustFlag, resource);
}

/** Forget one member's standing keys. A miss reloads trust_my_snapshot. */
export async function forgetTrustStanding(env: RedisEnv, userId: string): Promise<void> {
  await Promise.all([
    cacheDelete(env, cacheKeys.userTrustLevel(userId), 'trust_standing'),
    cacheDelete(env, cacheKeys.userCanDm(userId), 'trust_can_dm'),
    cacheDelete(env, cacheKeys.userCanPost(userId), 'trust_can_post'),
    cacheDelete(env, cacheKeys.userCanComment(userId), 'trust_can_comment'),
    cacheDelete(env, cacheKeys.userCanCreateService(userId), 'trust_can_create_service'),
    cacheDelete(env, cacheKeys.userStrikes(userId), 'trust_strikes'),
  ]);
}

async function mirrorSideKeys(env: RedisEnv, userId: string, snap: TrustGateSnapshot): Promise<void> {
  const ttl = TTL.TRUST_STANDING;
  await Promise.all([
    cacheSet(env, cacheKeys.userCanDm(userId), snap.restrictedDm ? 0 : 1, ttl, 'trust_can_dm').catch(() => false),
    cacheSet(env, cacheKeys.userCanPost(userId), snap.restrictedPost ? 0 : 1, ttl, 'trust_can_post').catch(() => false),
    cacheSet(env, cacheKeys.userCanComment(userId), snap.restrictedComment ? 0 : 1, ttl, 'trust_can_comment').catch(() => false),
    cacheSet(env, cacheKeys.userStrikes(userId), snap.strikes, ttl, 'trust_strikes').catch(() => false),
    cacheSet(env, cacheKeys.userCanCreateService(userId), snap.level >= 1 ? 1 : 0, ttl, 'trust_can_create_service').catch(() => false),
  ]);
}

/**
 * DM-gate snapshot for one member. Prefer Redis; on miss load trust_my_snapshot.
 * Never throws — returns L0 when the authoritative read cannot answer.
 */
export async function trustGateSnapshotCached(
  env: RedisEnv,
  args: {
    userId: string;
    token: string;
    call: TrustSnapshotCaller;
  },
): Promise<TrustGateSnapshot> {
  try {
    const snap = await cacheGetOrSet(env, {
      key: cacheKeys.userTrustLevel(args.userId),
      ttlSeconds: TTL.TRUST_STANDING,
      resource: 'trust_standing',
      validate: isTrustGateSnapshot,
      load: async () => {
        const result = await args.call('trust_my_snapshot', {}, args.token);
        if (!result.ok) throw new Error('trust_my_snapshot_failed');
        return snapshotFromRpc(result.data);
      },
    });
    await mirrorSideKeys(env, args.userId, snap);
    return snap;
  } catch {
    return { level: 0, restrictedDm: true, restrictedComment: true, restrictedPost: true, strikes: 0, unavailable: true };
  }
}
