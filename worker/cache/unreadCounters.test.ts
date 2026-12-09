import { describe, expect, it, vi } from 'vitest';
import { bumpUnreadCounter, readUnreadCounter, setUnreadCounter } from './unreadCounters';

const USER = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

function fakeKv() {
  const store = new Map<string, string>();
  return {
    store,
    CACHE_KV: {
      get: vi.fn(async (key: string) => store.get(key) ?? null),
      put: vi.fn(async (key: string, value: string) => { store.set(key, value); }),
      delete: vi.fn(async (key: string) => { store.delete(key); }),
    },
    REDIS_CACHE_ENABLED: 'false',
    KV_CACHE_ENABLED: 'true',
  };
}

describe('unreadCounters (KV fallback)', () => {
  it('bumps from zero and clamps below zero', async () => {
    const env = fakeKv();
    expect(await bumpUnreadCounter(env, 'messages', USER, 2)).toBe(2);
    expect(await bumpUnreadCounter(env, 'messages', USER, 1)).toBe(3);
    expect(await bumpUnreadCounter(env, 'messages', USER, -10)).toBe(0);
    expect(await readUnreadCounter(env, 'messages', USER)).toBe(0);
  });

  it('sets an absolute value', async () => {
    const env = fakeKv();
    expect(await setUnreadCounter(env, 'notifications', USER, 7)).toBe(7);
    expect(await readUnreadCounter(env, 'notifications', USER)).toBe(7);
    expect(await setUnreadCounter(env, 'notifications', USER, 0)).toBe(0);
  });
});
