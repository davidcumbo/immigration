/**
 * The one and only Redis entry point in this codebase.
 *
 * Nothing outside `worker/cache/` may import `@upstash/redis` directly — a scattered
 * client is how retry storms, missing timeouts and un-namespaced keys get introduced.
 * The security gate asserts this file holds the only import (see scripts/security-gate.mjs).
 *
 * Transport: Upstash's REST API over `fetch`, which is the correct shape for the
 * Cloudflare Workers runtime. A traditional TCP Redis client cannot be used here — Workers
 * have no long-lived socket to hold a connection pool on, and a per-request TCP handshake
 * to eu-west-1 would cost more than the Postgres query being avoided.
 *
 * Three invariants this module enforces on every caller:
 *
 *   FAIL-OPEN     Every operation resolves to null/false on failure and never throws.
 *                 A request Postgres can serve must never fail because Redis did.
 *   NO RETRIES    `retry: false`. The SDK's default (5 retries with backoff) turns one
 *                 slow Upstash region into a request-amplifying storm against the same
 *                 degraded dependency, and holds the Worker's CPU budget while doing it.
 *   BOUNDED TIME  Every call is raced against a hard timeout. Upstash-side slowness is
 *                 converted into a fast cache miss, not into user-visible latency.
 *
 * Credentials (UPSTASH_REDIS_REST_URL / UPSTASH_REDIS_REST_TOKEN) arrive as Cloudflare
 * Worker Secrets. They are read from `env` here and nowhere else, are never logged, never
 * returned in a response, and never cross into a client bundle — Vite only inlines
 * `VITE_`-prefixed variables, and these are not build-time values at all.
 */

import { Redis } from '@upstash/redis/cloudflare';

/** Redis-relevant slice of the Worker env. Kept structural so Env stays the source of truth. */
export interface RedisEnv {
  CACHE_KV?: KVNamespace;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  /** Kill switch. Set to the string "false" to run the platform with the cache bypassed. */
  REDIS_CACHE_ENABLED?: string;
  /** Independent kill switch for the persistent Workers KV fallback. */
  KV_CACHE_ENABLED?: string;
}

/** Hard ceiling on any single Redis round trip. Past this the answer is worth less than the wait. */
const REDIS_TIMEOUT_MS = 1_000;

/** Consecutive failures that trip the breaker. */
const CIRCUIT_FAILURE_THRESHOLD = 5;

/** How long the breaker stays open before a single probe request is allowed through. */
const CIRCUIT_COOLDOWN_MS = 30_000;

/**
 * Circuit breaker state, per isolate.
 *
 * Deliberately isolate-local rather than distributed. Sharing breaker state through Redis
 * would mean talking to the dependency we already believe is down, and Cloudflare recycles
 * isolates often enough that a stuck-open breaker self-heals. Simple beats correct-in-theory
 * here, exactly as required.
 */
let consecutiveFailures = 0;
let circuitOpenedAt = 0;

function circuitIsOpen(): boolean {
  if (consecutiveFailures < CIRCUIT_FAILURE_THRESHOLD) return false;
  if (Date.now() - circuitOpenedAt >= CIRCUIT_COOLDOWN_MS) {
    // Half-open: let exactly one caller through to probe. A success resets the breaker,
    // a failure re-arms the cooldown from now.
    consecutiveFailures = CIRCUIT_FAILURE_THRESHOLD - 1;
    return false;
  }
  return true;
}

function noteSuccess(): void {
  consecutiveFailures = 0;
}

function noteFailure(): void {
  consecutiveFailures += 1;
  if (consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD) circuitOpenedAt = Date.now();
}

/** Test-only: return the breaker to its cold state. */
export function resetCircuitBreaker(): void {
  consecutiveFailures = 0;
  circuitOpenedAt = 0;
}

export function circuitBreakerIsOpen(): boolean {
  return consecutiveFailures >= CIRCUIT_FAILURE_THRESHOLD
    && Date.now() - circuitOpenedAt < CIRCUIT_COOLDOWN_MS;
}

let client: Redis | null = null;
let clientKey = '';

/**
 * True when the cache is configured and switched on. Callers use this to skip the cache
 * path entirely — in local development with no `.dev.vars` credentials, and in production
 * if REDIS_CACHE_ENABLED is flipped to "false" without a redeploy of application code.
 */
export function cacheIsEnabled(env: RedisEnv): boolean {
  return redisCacheIsEnabled(env) || kvCacheIsEnabled(env);
}

export function redisCacheIsEnabled(env: RedisEnv): boolean {
  if (env.REDIS_CACHE_ENABLED === 'false') return false;
  return Boolean(env.UPSTASH_REDIS_REST_URL && env.UPSTASH_REDIS_REST_TOKEN);
}

export function kvCacheIsEnabled(env: RedisEnv): boolean {
  return env.KV_CACHE_ENABLED !== 'false' && Boolean(env.CACHE_KV);
}

function getClient(env: RedisEnv): Redis | null {
  if (!redisCacheIsEnabled(env)) return null;
  // Re-create only if the binding actually changed (it does not, in practice). The URL is
  // used as the identity probe rather than the token so no secret is compared or retained
  // beyond the client the SDK already holds.
  const identity = env.UPSTASH_REDIS_REST_URL as string;
  if (!client || clientKey !== identity) {
    client = new Redis({
      url: env.UPSTASH_REDIS_REST_URL as string,
      token: env.UPSTASH_REDIS_REST_TOKEN as string,
      // See NO RETRIES above.
      retry: false,
      // The SDK serializes/deserializes JSON itself; letting it do so avoids the
      // double-encoding bug you get from hand-rolling JSON.stringify around it.
      automaticDeserialization: true,
    });
    clientKey = identity;
  }
  return client;
}

/** Test-only: drop the memoized client so a fresh env is picked up. */
export function resetRedisClient(): void {
  client = null;
  clientKey = '';
}

export interface RedisCallResult<T> {
  ok: boolean;
  value: T | null;
  /** Round-trip time in ms, or 0 when the call never left the isolate. */
  latencyMs: number;
  /** True when the breaker (not Redis) refused the call. */
  skipped: boolean;
}

/**
 * Runs one Redis operation under the three invariants documented at the top of this file.
 * The `operation` callback receives the live client; everything else — timeout, breaker
 * accounting, error suppression, latency measurement — is handled here so no call site can
 * forget it.
 */
export async function redisCall<T>(
  env: RedisEnv,
  operation: (redis: Redis) => Promise<T>,
): Promise<RedisCallResult<T>> {
  const redis = getClient(env);
  if (!redis) return { ok: false, value: null, latencyMs: 0, skipped: true };
  if (circuitIsOpen()) return { ok: false, value: null, latencyMs: 0, skipped: true };

  const startedAt = Date.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error('redis_timeout')), REDIS_TIMEOUT_MS);
    });
    const value = await Promise.race([operation(redis), timeout]);
    noteSuccess();
    return { ok: true, value, latencyMs: Date.now() - startedAt, skipped: false };
  } catch {
    // Intentionally swallowed and never rethrown. The error object can carry the request
    // URL, which contains the Upstash host — it is not logged for that reason, and because
    // a failed cache read is not an application error worth alerting on.
    noteFailure();
    return { ok: false, value: null, latencyMs: Date.now() - startedAt, skipped: false };
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}
