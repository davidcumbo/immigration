/**
 * The typed cache abstraction application code actually calls.
 *
 * Business logic never touches `redisCall` or the Redis client — it calls `cacheGetOrSet`
 * with a loader and a validator and gets a correct answer whether or not Redis is healthy.
 *
 * CACHE-ASIDE contract, in the order it executes:
 *
 *   1. deterministic key (built in keys.ts)
 *   2. Redis GET
 *   3. HIT  -> validate the payload -> return it
 *   4. MISS -> take a short lock -> load from Postgres
 *   5. validate the loaded result
 *   6. Redis SET with a jittered TTL
 *   7. return
 *
 * And the rule that matters most: if step 6 fails, step 7 still happens. A cache write
 * failure must never turn a successful database read into a user-facing error. The same
 * applies to steps 2 and 4 — every Redis interaction here is best-effort, and the loader's
 * result is authoritative in all cases.
 */

import { cacheKeys } from './keys';
import { logCacheOutcome, recordCacheEvent, recordRedisLatency } from './metrics';
import { cacheIsEnabled, kvCacheIsEnabled, redisCall, type RedisEnv } from './redis';
import { TTL, withJitter } from './ttl';

/**
 * How long a caller that lost the stampede lock waits before re-reading, hoping the winner
 * has published. One short beat only — never a retry loop.
 */
const STAMPEDE_REREAD_DELAY_MS = 60;
const KV_EDGE_CACHE_TTL_SECONDS = 30;
const KV_MIN_EXPIRATION_TTL_SECONDS = 60;

interface KvEnvelope {
  value: unknown;
  expiresAt: number;
}

function isKvEnvelope(value: unknown): value is KvEnvelope {
  if (!value || typeof value !== 'object') return false;
  const candidate = value as Partial<KvEnvelope>;
  return 'value' in candidate
    && typeof candidate.expiresAt === 'number'
    && Number.isFinite(candidate.expiresAt);
}

async function kvGet(env: RedisEnv, key: string): Promise<unknown | null> {
  if (!kvCacheIsEnabled(env)) return null;
  try {
    const envelope = await env.CACHE_KV!.get<KvEnvelope>(key, {
      type: 'json',
      cacheTtl: KV_EDGE_CACHE_TTL_SECONDS,
    });
    if (!isKvEnvelope(envelope)) {
      if (envelope !== null) void env.CACHE_KV!.delete(key);
      return null;
    }
    if (envelope.expiresAt <= Date.now()) {
      void env.CACHE_KV!.delete(key);
      return null;
    }
    return envelope.value;
  } catch {
    return null;
  }
}

async function kvSet(env: RedisEnv, key: string, value: unknown, ttlSeconds: number): Promise<boolean> {
  if (!kvCacheIsEnabled(env)) return false;
  try {
    await env.CACHE_KV!.put(key, JSON.stringify({
      value,
      expiresAt: Date.now() + ttlSeconds * 1_000,
    } satisfies KvEnvelope), {
      expirationTtl: Math.max(KV_MIN_EXPIRATION_TTL_SECONDS, ttlSeconds),
    });
    return true;
  } catch {
    return false;
  }
}

async function kvDelete(env: RedisEnv, key: string): Promise<boolean> {
  if (!kvCacheIsEnabled(env)) return false;
  try {
    await env.CACHE_KV!.delete(key);
    return true;
  } catch {
    return false;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Rejects a cached payload that is not what this version of the code expects.
 *
 * Every cached resource must supply one. It is the defense against a payload written by an
 * older deploy, a truncated write, or anything else that would otherwise be handed to the
 * UI as if it were a fresh database read. A failed validation is treated as a miss AND the
 * poisoned key is dropped, so the bad value cannot be re-served for the rest of its TTL.
 */
export type CacheValidator<T> = (value: unknown) => value is T;

export async function cacheGet<T>(
  env: RedisEnv,
  key: string,
  validate: CacheValidator<T>,
  resource: string,
): Promise<T | null> {
  if (!cacheIsEnabled(env)) return null;

  const result = await redisCall(env, (redis) => redis.get<unknown>(key));
  if (result.latencyMs > 0) recordRedisLatency(resource, result.latencyMs);

  if (!result.ok) {
    if (!result.skipped) recordCacheEvent(resource, 'cache_error');
    else recordCacheEvent(resource, 'circuit_open');
  } else if (result.value !== null && result.value !== undefined && validate(result.value)) {
    return result.value;
  } else if (result.value !== null && result.value !== undefined) {
    // Poisoned or stale-shaped payload: drop it rather than let it be re-served.
    recordCacheEvent(resource, 'cache_error');
    void cacheDelete(env, key, resource);
  }

  const kvValue = await kvGet(env, key);
  if (kvValue === null || kvValue === undefined) return null;
  if (!validate(kvValue)) {
    recordCacheEvent(resource, 'cache_error');
    void kvDelete(env, key);
    return null;
  }
  return kvValue;
}

export async function cacheSet<T>(
  env: RedisEnv,
  key: string,
  value: T,
  ttlSeconds: number,
  resource: string,
): Promise<boolean> {
  if (!cacheIsEnabled(env)) return false;

  const ttl = withJitter(ttlSeconds);
  const [result, kvWritten] = await Promise.all([
    redisCall(env, (redis) => redis.set(key, value as unknown, { ex: ttl })),
    kvSet(env, key, value, ttl),
  ]);
  if (result.latencyMs > 0) recordRedisLatency(resource, result.latencyMs);
  if (result.ok || kvWritten) recordCacheEvent(resource, 'cache_write');
  else if (!result.skipped || kvCacheIsEnabled(env)) recordCacheEvent(resource, 'cache_error');
  return result.ok || kvWritten;
}

export async function cacheDelete(env: RedisEnv, key: string, resource: string): Promise<boolean> {
  if (!cacheIsEnabled(env)) return false;
  const [result, kvDeleted] = await Promise.all([
    redisCall(env, (redis) => redis.del(key)),
    kvDelete(env, key),
  ]);
  if (result.ok || kvDeleted) recordCacheEvent(resource, 'cache_invalidation');
  return result.ok || kvDeleted;
}

/**
 * Explicit invalidation for mutable cached resources.
 *
 * Call this ONLY after the Postgres mutation has already succeeded. Invalidating first (or
 * on a failed mutation) creates cache state describing a write that never happened, which
 * is worse than a stale read: the next reader repopulates from a database that disagrees
 * with what the user was just told.
 */
export async function cacheInvalidate(
  env: RedisEnv,
  keys: string[],
  resource: string,
): Promise<void> {
  if (!cacheIsEnabled(env) || keys.length === 0) return;
  // One pipelined round trip rather than one per key — the free tier bills commands, and a
  // multi-key invalidation is the common case.
  await Promise.all([
    redisCall(env, (redis) => redis.del(...keys)),
    ...keys.map((key) => kvDelete(env, key)),
  ]);
  recordCacheEvent(resource, 'cache_invalidation');
}

/**
 * Non-authoritative counter. Safe for rate-limit windows and derived metrics ONLY.
 *
 * Never use this for anything a business decision depends on — credits, balances, quotas
 * that gate spend. Those live in Postgres (or, for spend control in this Worker, in the
 * RateLimiter Durable Object, which is strongly consistent). Redis losing this counter must
 * be survivable by definition.
 */
export async function cacheIncrement(
  env: RedisEnv,
  key: string,
  ttlSeconds: number,
  resource: string,
): Promise<number | null> {
  if (!cacheIsEnabled(env)) return null;
  const result = await redisCall(env, async (redis) => {
    const pipeline = redis.pipeline();
    pipeline.incr(key);
    pipeline.expire(key, ttlSeconds, 'NX');
    const [count] = (await pipeline.exec()) as [number, unknown];
    return count;
  });
  return result.ok ? (result.value as number) : null;
}

export interface GetOrSetOptions<T> {
  key: string;
  ttlSeconds: number;
  /** Stable, human-readable name for metrics. A constant — never interpolated with an id. */
  resource: string;
  /** Authoritative read. Its result always wins over anything the cache says. */
  load: () => Promise<T>;
  validate: CacheValidator<T>;
  /**
   * Optional per-value TTL, overriding `ttlSeconds` for the payload actually loaded.
   *
   * Exists for negative caching: "this id is not public" is worth holding for seconds so a
   * crawler enumerating dead ids cannot hammer Postgres, but must not be held for the same
   * duration as a real hit, or a newly published row stays invisible. Keeping the decision
   * here rather than at the call site means the negative TTL is still declared in ttl.ts.
   */
  ttlForValue?: (value: T) => number;
}

/**
 * Cache-aside read with stampede protection.
 *
 * Command cost, which matters on the Upstash free tier:
 *   hit                  1 command  (GET)
 *   miss, lock winner    3 commands (GET + SET NX lock + SET value)
 *   miss, lock loser     2 commands (GET + SET NX lock) + 1 re-read
 * There is deliberately no EXISTS-before-GET anywhere — GET alone distinguishes hit from
 * miss, and the extra round trip would double the read cost for nothing.
 */
export async function cacheGetOrSet<T>(
  env: RedisEnv,
  options: GetOrSetOptions<T>,
): Promise<T> {
  const { key, ttlSeconds, resource, load, validate, ttlForValue } = options;
  const startedAt = Date.now();

  if (!cacheIsEnabled(env)) {
    recordCacheEvent(resource, 'postgres_fallback');
    logCacheOutcome(resource, 'bypass', 0);
    return load();
  }

  const cached = await cacheGet(env, key, validate, resource);
  if (cached !== null) {
    recordCacheEvent(resource, 'cache_hit');
    logCacheOutcome(resource, 'hit', Date.now() - startedAt);
    return cached;
  }

  recordCacheEvent(resource, 'cache_miss');

  // Anti-stampede: the first caller to set the lock key refreshes; everyone else gets one
  // short re-read before falling through. The lock is never deleted — it is left to expire
  // on its own short TTL. That costs one fewer command per refresh and, more importantly,
  // makes an abandoned lock impossible: there is no path where a killed isolate leaves a
  // lock behind that outlives TTL.STAMPEDE_LOCK.
  const lock = await redisCall(env, (redis) =>
    redis.set(cacheKeys.lock(key), 1, { nx: true, ex: TTL.STAMPEDE_LOCK }),
  );
  const holdsLock = lock.ok && lock.value !== null;

  if (!holdsLock && lock.ok) {
    await sleep(STAMPEDE_REREAD_DELAY_MS);
    const republished = await cacheGet(env, key, validate, resource);
    if (republished !== null) {
      recordCacheEvent(resource, 'cache_hit');
      logCacheOutcome(resource, 'hit', Date.now() - startedAt);
      return republished;
    }
  }

  // Authoritative read. If this throws, the error propagates — a Postgres failure is a real
  // failure and must not be masked by the cache layer.
  recordCacheEvent(resource, 'postgres_fallback');
  const fresh = await load();

  // Only publish a payload this deploy would itself accept back.
  if (validate(fresh)) {
    // Awaited, but its failure is ignored on purpose: `cacheSet` already resolves false
    // rather than throwing, so a write failure cannot turn this successful read into an error.
    await cacheSet(env, key, fresh, ttlForValue ? ttlForValue(fresh) : ttlSeconds, resource);
  }

  logCacheOutcome(resource, 'miss', Date.now() - startedAt);
  return fresh;
}
