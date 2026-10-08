import { beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Redis client is replaced with a scriptable fake so every failure mode can be forced
 * deterministically. What is under test is this repository's behaviour when Redis
 * misbehaves — not the Upstash SDK.
 */
const behaviour = {
  get: vi.fn(),
  set: vi.fn(),
  del: vi.fn(),
};

vi.mock('@upstash/redis/cloudflare', () => ({
  Redis: class {
    get = (...args: unknown[]) => behaviour.get(...args);
    set = (...args: unknown[]) => behaviour.set(...args);
    del = (...args: unknown[]) => behaviour.del(...args);
  },
}));

import { cacheGetOrSet, cacheInvalidate } from './cache';
import { CACHE_NAMESPACE_PREFIX, cacheKeys } from './keys';
import { resetCircuitBreaker, resetRedisClient, cacheIsEnabled, circuitBreakerIsOpen } from './redis';
import { TTL, withJitter } from './ttl';
import { isReferenceGeo } from './referenceGeo';
import { resetMetrics, readMetrics } from './metrics';

const ENV = {
  UPSTASH_REDIS_REST_URL: 'https://example.upstash.io',
  UPSTASH_REDIS_REST_TOKEN: 'test-token-not-a-real-secret',
};

const kvStore = new Map<string, string>();
const kv = {
  get: vi.fn(async (key: string) => {
    const raw = kvStore.get(key);
    return raw ? JSON.parse(raw) : null;
  }),
  put: vi.fn(async (key: string, value: string) => {
    kvStore.set(key, value);
  }),
  delete: vi.fn(async (key: string) => {
    kvStore.delete(key);
  }),
} as unknown as KVNamespace;
const KV_ENV = { CACHE_KV: kv };

const GEO = {
  continents: [{ id: 1, name: 'Europa' }],
  countries: [{ id: 10, name: 'Portugal', continent_id: 1 }],
};

function options(load: () => Promise<typeof GEO>) {
  return {
    key: cacheKeys.referenceGeo(),
    ttlSeconds: TTL.REFERENCE_GEO,
    resource: 'reference_geo',
    validate: isReferenceGeo,
    load,
  };
}

beforeEach(() => {
  behaviour.get.mockReset();
  behaviour.set.mockReset();
  behaviour.del.mockReset();
  behaviour.set.mockResolvedValue('OK');
  behaviour.del.mockResolvedValue(1);
  kvStore.clear();
  vi.mocked(kv.get).mockClear();
  vi.mocked(kv.put).mockClear();
  vi.mocked(kv.delete).mockClear();
  resetCircuitBreaker();
  resetRedisClient();
  resetMetrics();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

describe('A. Redis healthy', () => {
  it('serves a cache hit without touching Postgres', async () => {
    behaviour.get.mockResolvedValue(GEO);
    const load = vi.fn().mockResolvedValue(GEO);

    const result = await cacheGetOrSet(ENV, options(load));

    expect(result).toEqual(GEO);
    expect(load).not.toHaveBeenCalled();
    expect(readMetrics('reference_geo').cache_hit).toBe(1);
  });

  it('costs exactly one Redis command on a hit', async () => {
    behaviour.get.mockResolvedValue(GEO);
    await cacheGetOrSet(ENV, options(vi.fn().mockResolvedValue(GEO)));

    // One GET, and crucially no EXISTS-then-GET pair: the free tier bills per command.
    expect(behaviour.get).toHaveBeenCalledTimes(1);
    expect(behaviour.set).not.toHaveBeenCalled();
  });
});

describe('B. Cache miss', () => {
  it('falls through to Postgres and writes the result back with a TTL', async () => {
    behaviour.get.mockResolvedValue(null);
    behaviour.set.mockResolvedValue('OK');
    const load = vi.fn().mockResolvedValue(GEO);

    const result = await cacheGetOrSet(ENV, options(load));

    expect(result).toEqual(GEO);
    expect(load).toHaveBeenCalledTimes(1);

    const valueWrite = behaviour.set.mock.calls.find((call) => call[0] === cacheKeys.referenceGeo());
    expect(valueWrite).toBeDefined();
    const ttl = (valueWrite?.[2] as { ex: number }).ex;
    expect(ttl).toBeGreaterThan(0);
    expect(ttl).toBeLessThanOrEqual(TTL.REFERENCE_GEO);
  });
});

describe('C. Redis down', () => {
  it('still returns the Postgres result when every Redis call throws', async () => {
    behaviour.get.mockRejectedValue(new Error('ECONNREFUSED'));
    behaviour.set.mockRejectedValue(new Error('ECONNREFUSED'));
    const load = vi.fn().mockResolvedValue(GEO);

    const result = await cacheGetOrSet(ENV, options(load));

    expect(result).toEqual(GEO);
    expect(load).toHaveBeenCalledTimes(1);
    expect(readMetrics('reference_geo').cache_error).toBeGreaterThan(0);
  });

  it('opens the circuit breaker after repeated failures and stops calling Redis', async () => {
    behaviour.get.mockRejectedValue(new Error('down'));
    behaviour.set.mockRejectedValue(new Error('down'));
    const load = vi.fn().mockResolvedValue(GEO);

    for (let attempt = 0; attempt < 6; attempt += 1) {
      await cacheGetOrSet(ENV, options(load));
    }
    expect(circuitBreakerIsOpen()).toBe(true);

    const callsBefore = behaviour.get.mock.calls.length;
    const result = await cacheGetOrSet(ENV, options(load));

    // Breaker open: the request is served entirely from Postgres and Redis is left alone,
    // which is what stops a failing cache becoming a second request storm.
    expect(result).toEqual(GEO);
    expect(behaviour.get.mock.calls.length).toBe(callsBefore);
  });
});

describe('D. Redis write failure', () => {
  it('returns the successful Postgres read even though the cache write failed', async () => {
    behaviour.get.mockResolvedValue(null);
    behaviour.set.mockRejectedValue(new Error('quota exceeded'));
    const load = vi.fn().mockResolvedValue(GEO);

    const result = await cacheGetOrSet(ENV, options(load));

    expect(result).toEqual(GEO);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

describe('Workers KV fallback', () => {
  it('serves the second read from KV without touching Postgres', async () => {
    const firstLoad = vi.fn().mockResolvedValue(GEO);
    await cacheGetOrSet(KV_ENV, options(firstLoad));

    const secondLoad = vi.fn().mockResolvedValue(GEO);
    const result = await cacheGetOrSet(KV_ENV, options(secondLoad));

    expect(result).toEqual(GEO);
    expect(firstLoad).toHaveBeenCalledTimes(1);
    expect(secondLoad).not.toHaveBeenCalled();
    expect(kv.put).toHaveBeenCalledTimes(1);
    expect(kv.get).toHaveBeenCalled();
  });

  it('writes a bounded expiration TTL and deletes KV during invalidation', async () => {
    await cacheGetOrSet(KV_ENV, options(vi.fn().mockResolvedValue(GEO)));
    const putOptions = vi.mocked(kv.put).mock.calls[0]?.[2] as { expirationTtl?: number };
    expect(putOptions.expirationTtl).toBeGreaterThanOrEqual(60);
    expect(putOptions.expirationTtl).toBeLessThanOrEqual(TTL.REFERENCE_GEO);

    await cacheInvalidate(KV_ENV, [cacheKeys.referenceGeo()], 'reference_geo');
    expect(kv.delete).toHaveBeenCalledWith(cacheKeys.referenceGeo());
    expect(kvStore.has(cacheKeys.referenceGeo())).toBe(false);
  });

  /**
   * The production shape: both tiers bound at once. Nothing covered this before, which is
   * how a Redis-first ordering survived into production and put a ~500ms (measured: up to
   * 4537ms) cross-region round trip on every feed request. See the tier-order note in
   * cache.ts for the numbers.
   */
  describe('with BOTH tiers bound (the production configuration)', () => {
    const BOTH = { ...ENV, ...KV_ENV };

    it('reads KV and never touches Redis on a hit', async () => {
      await cacheGetOrSet(BOTH, options(vi.fn().mockResolvedValue(GEO)));
      behaviour.get.mockClear();
      behaviour.set.mockClear();

      const secondLoad = vi.fn().mockResolvedValue(GEO);
      const result = await cacheGetOrSet(BOTH, options(secondLoad));

      expect(result).toEqual(GEO);
      expect(secondLoad).not.toHaveBeenCalled();
      expect(kv.get).toHaveBeenCalled();
      expect(behaviour.get).not.toHaveBeenCalled();
    });

    it('never touches Redis on a miss either — no GET, no stampede lock, no write', async () => {
      const load = vi.fn().mockResolvedValue(GEO);

      await cacheGetOrSet(BOTH, options(load));

      expect(load).toHaveBeenCalledTimes(1);
      expect(kv.put).toHaveBeenCalledTimes(1);
      // The three Redis round trips a miss used to pay, all gone.
      expect(behaviour.get).not.toHaveBeenCalled();
      expect(behaviour.set).not.toHaveBeenCalled();
    });

    it('still serves from Postgres when KV itself fails (fail-open is unchanged)', async () => {
      vi.mocked(kv.get).mockRejectedValueOnce(new Error('kv unavailable'));
      const load = vi.fn().mockResolvedValue(GEO);

      const result = await cacheGetOrSet(BOTH, options(load));

      expect(result).toEqual(GEO);
      expect(load).toHaveBeenCalledTimes(1);
    });

    it('falls back to the Redis tier when KV is switched off', async () => {
      behaviour.get.mockResolvedValue(GEO);
      const load = vi.fn().mockResolvedValue(GEO);

      const result = await cacheGetOrSet({ ...BOTH, KV_CACHE_ENABLED: 'false' }, options(load));

      expect(result).toEqual(GEO);
      expect(load).not.toHaveBeenCalled();
      expect(behaviour.get).toHaveBeenCalledTimes(1);
    });
  });

  it('honours the independent KV kill switch', async () => {
    const load = vi.fn().mockResolvedValue(GEO);
    await cacheGetOrSet({ ...KV_ENV, KV_CACHE_ENABLED: 'false' }, options(load));
    expect(load).toHaveBeenCalledTimes(1);
    expect(kv.get).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
  });
});

describe('E. Bad cache payload', () => {
  it('rejects a malformed payload, drops the key, and falls back to Postgres', async () => {
    behaviour.get.mockResolvedValue({ continents: 'not-an-array', countries: null });
    const load = vi.fn().mockResolvedValue(GEO);

    const result = await cacheGetOrSet(ENV, options(load));

    expect(result).toEqual(GEO);
    expect(load).toHaveBeenCalledTimes(1);
    expect(behaviour.del).toHaveBeenCalledWith(cacheKeys.referenceGeo());
  });

  it('refuses to cache an empty result, so a failed upstream read cannot blank the platform', async () => {
    behaviour.get.mockResolvedValue(null);
    const load = vi.fn().mockResolvedValue({ continents: [], countries: [] });

    const result = await cacheGetOrSet(ENV, options(load));

    expect(result).toEqual({ continents: [], countries: [] });
    const valueWrite = behaviour.set.mock.calls.find((call) => call[0] === cacheKeys.referenceGeo());
    expect(valueWrite).toBeUndefined();
  });
});

describe('cache stampede protection', () => {
  it('lets one caller refresh while the others re-read instead of all hitting Postgres', async () => {
    behaviour.get.mockResolvedValue(null);
    // First caller wins the NX lock, the rest are refused it.
    let lockTaken = false;
    behaviour.set.mockImplementation(async (key: string, _value: unknown, opts: { nx?: boolean }) => {
      if (!opts?.nx) return 'OK';
      if (lockTaken) return null;
      lockTaken = true;
      return 'OK';
    });

    const load = vi.fn().mockResolvedValue(GEO);
    await Promise.all([
      cacheGetOrSet(ENV, options(load)),
      cacheGetOrSet(ENV, options(load)),
      cacheGetOrSet(ENV, options(load)),
    ]);

    const lockWrites = behaviour.set.mock.calls.filter(
      (call) => call[0] === cacheKeys.lock(cacheKeys.referenceGeo()),
    );
    expect(lockWrites.length).toBe(3);
    // The lock TTL is short and the lock is never deleted, so an abandoned lock always
    // expires on its own rather than blocking refreshes indefinitely.
    for (const write of lockWrites) {
      expect((write[2] as { ex: number }).ex).toBe(TTL.STAMPEDE_LOCK);
      expect((write[2] as { nx: boolean }).nx).toBe(true);
    }
    expect(behaviour.del).not.toHaveBeenCalledWith(cacheKeys.lock(cacheKeys.referenceGeo()));
  });
});

describe('cache can be disabled without breaking the platform', () => {
  it('is disabled when credentials are absent (local development)', async () => {
    expect(cacheIsEnabled({})).toBe(false);
    const load = vi.fn().mockResolvedValue(GEO);

    const result = await cacheGetOrSet({}, options(load));

    expect(result).toEqual(GEO);
    expect(load).toHaveBeenCalledTimes(1);
    expect(behaviour.get).not.toHaveBeenCalled();
  });

  it('honours the REDIS_CACHE_ENABLED=false kill switch', async () => {
    const disabled = { ...ENV, REDIS_CACHE_ENABLED: 'false' };
    expect(cacheIsEnabled(disabled)).toBe(false);

    const load = vi.fn().mockResolvedValue(GEO);
    await expect(cacheGetOrSet(disabled, options(load))).resolves.toEqual(GEO);
    expect(behaviour.get).not.toHaveBeenCalled();
  });
});

describe('key policy', () => {
  it('namespaces and versions every key', () => {
    expect(cacheKeys.referenceGeo().startsWith(CACHE_NAMESPACE_PREFIX)).toBe(true);
    // Built from the exported prefix rather than pinned to a literal version.
    // Bumping NAMESPACE_VERSION is the documented way to orphan every key at
    // once (keys.ts, rule 1), so hardcoding the current number turns a supported
    // operation into a test failure. Everything after the prefix is still
    // asserted exactly — that part is the contract this test exists for.
    expect(cacheKeys.referenceGeo()).toBe(`${CACHE_NAMESPACE_PREFIX}reference:geo`);
  });

  it('builds keys that carry no credential or personal data', () => {
    const key = cacheKeys.referenceGeo();
    for (const forbidden of [ENV.UPSTASH_REDIS_REST_TOKEN, ENV.UPSTASH_REDIS_REST_URL, '@', 'Bearer', 'eyJ']) {
      expect(key).not.toContain(forbidden);
    }
  });

  it('names the edge database transport’s two switches, global and operator-writable', () => {
    // The kill key is what the runbook tells an operator to `wrangler kv key put`; it must stay exactly this.
    expect(cacheKeys.edgeDbKill()).toBe(`${CACHE_NAMESPACE_PREFIX}edge-db:kill`);
    expect(cacheKeys.edgeDbHealth()).toBe(`${CACHE_NAMESPACE_PREFIX}edge-db:health`);
    expect(cacheKeys.edgeDbHealth()).not.toBe(cacheKeys.engagementHealth());
  });
});

describe('TTL policy', () => {
  it('never returns a jittered TTL above the reviewed value', () => {
    for (let i = 0; i < 200; i += 1) {
      const jittered = withJitter(TTL.REFERENCE_GEO);
      expect(jittered).toBeLessThanOrEqual(TTL.REFERENCE_GEO);
      expect(jittered).toBeGreaterThan(TTL.REFERENCE_GEO * 0.85);
    }
  });

  it('keeps the stampede lock short enough that an abandoned lock self-heals', () => {
    expect(TTL.STAMPEDE_LOCK).toBeLessThanOrEqual(30);
  });
});

describe('invalidation', () => {
  it('deletes the given keys in a single round trip', async () => {
    await cacheInvalidate(ENV, ['himmi:v1:a', 'himmi:v1:b'], 'reference_geo');
    expect(behaviour.del).toHaveBeenCalledWith('himmi:v1:a', 'himmi:v1:b');
    expect(readMetrics('reference_geo').cache_invalidation).toBe(1);
  });

  it('is a no-op when the cache is disabled', async () => {
    await cacheInvalidate({}, ['himmi:v1:a'], 'reference_geo');
    expect(behaviour.del).not.toHaveBeenCalled();
  });
});

describe('observability', () => {
  it('never logs a payload, a credential or a token', async () => {
    const logged: string[] = [];
    (console.log as unknown as ReturnType<typeof vi.fn>).mockImplementation((line: string) => {
      logged.push(String(line));
    });

    behaviour.get.mockResolvedValue(GEO);
    await cacheGetOrSet(ENV, options(vi.fn().mockResolvedValue(GEO)));

    expect(logged.length).toBeGreaterThan(0);
    for (const line of logged) {
      expect(line).not.toContain(ENV.UPSTASH_REDIS_REST_TOKEN);
      expect(line).not.toContain(ENV.UPSTASH_REDIS_REST_URL);
      expect(line).not.toContain('Portugal');
    }
  });
});
