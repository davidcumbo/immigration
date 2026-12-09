import { describe, expect, it, vi } from 'vitest';

vi.mock('../cache/redisStructures', () => ({
  sampleActiveViewers: vi.fn(async () => ['aaaaaaaa-1111-4111-8111-bbbbbbbbbbbb']),
  structureKeys: {
    story: (id: string) => `himmi:v2:feed:story:${id}`,
  },
}));

vi.mock('../cache/redis', () => ({
  redisCall: vi.fn(async (_env: unknown, op: (r: { zremrangebyscore: (...a: unknown[]) => Promise<number> }) => Promise<number>) => {
    const redis = {
      zremrangebyscore: async () => 2,
      zrem: async () => 1,
    };
    return { ok: true, value: await op(redis as never), latencyMs: 1 };
  }),
}));

import { pruneExpiredStories, removeStoriesFromTray } from './cleanupStories';

describe('cleanupStories', () => {
  it('prunes expired scores for active viewers', async () => {
    const outcome = await pruneExpiredStories({}, 1_700_000_000_000, 10);
    expect(outcome).toEqual({ viewers: 1, pruned: 2 });
  });

  it('refuses empty story id lists', async () => {
    expect(await removeStoriesFromTray({}, 'aaaaaaaa-1111-4111-8111-bbbbbbbbbbbb', [])).toBe(0);
  });
});
