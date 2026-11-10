import { beforeEach, describe, expect, it, vi } from 'vitest';
import { blockedAmongCached } from './blockedAmong';
import { resetCircuitBreaker, resetRedisClient } from './redis';

vi.mock('@upstash/redis/cloudflare', () => ({
  Redis: class {
    get = vi.fn(async () => null);
    set = vi.fn(async () => 'OK');
  },
}));

const VIEWER = 'aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeeeeeee';
const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

function fakeKv() {
  const store = new Map<string, string>();
  return {
    get: vi.fn(async (key: string, opts?: { type?: string }) => {
      const raw = store.get(key);
      if (raw == null) return null;
      return opts?.type === 'json' ? JSON.parse(raw) : raw;
    }),
    put: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    delete: vi.fn(async (key: string) => {
      store.delete(key);
    }),
  };
}

describe('blockedAmongCached', () => {
  beforeEach(() => {
    resetCircuitBreaker();
    resetRedisClient();
  });

  it('loads once then serves the same id-set from KV', async () => {
    const call = vi.fn(async () => ({ ok: true, data: [A] }));
    const env = {
      CACHE_KV: fakeKv() as unknown as KVNamespace,
      UPSTASH_REDIS_REST_URL: 'https://redis.test',
      UPSTASH_REDIS_REST_TOKEN: 'token',
    };
    const first = await blockedAmongCached(env, {
      userId: VIEWER,
      token: 'jwt',
      ids: [B, A, A],
      call: call as never,
    });
    const second = await blockedAmongCached(env, {
      userId: VIEWER,
      token: 'jwt',
      ids: [A, B],
      call: call as never,
    });
    expect(first).toEqual([A]);
    expect(second).toEqual([A]);
    expect(call).toHaveBeenCalledTimes(1);
  });

  it('fail-closes (null) when the RPC cannot answer', async () => {
    const env = {
      CACHE_KV: fakeKv() as unknown as KVNamespace,
      UPSTASH_REDIS_REST_URL: 'https://redis.test',
      UPSTASH_REDIS_REST_TOKEN: 'token',
    };
    const result = await blockedAmongCached(env, {
      userId: VIEWER,
      token: 'jwt',
      ids: [A],
      call: (async () => ({ ok: false, data: null })) as never,
    });
    expect(result).toBeNull();
  });

  it('reuses the viewer union so overlapping id windows only RPC the unknown remainder', async () => {
    const call = vi.fn(async (_n: string, body: { p_ids: string[] }) => ({
      ok: true,
      data: body.p_ids.includes(A) ? [A] : [],
    }));
    const env = {
      CACHE_KV: fakeKv() as unknown as KVNamespace,
      UPSTASH_REDIS_REST_URL: 'https://redis.test',
      UPSTASH_REDIS_REST_TOKEN: 'token',
    };
    const first = await blockedAmongCached(env, {
      userId: VIEWER,
      token: 'jwt',
      ids: [A, B],
      call: call as never,
    });
    const second = await blockedAmongCached(env, {
      userId: VIEWER,
      token: 'jwt',
      ids: [A],
      call: call as never,
    });
    expect(first).toEqual([A]);
    expect(second).toEqual([A]);
    // Second window is a new among-hash but every id was already checked → no second RPC.
    expect(call).toHaveBeenCalledTimes(1);
  });
});
