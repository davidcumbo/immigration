import { describe, expect, it, vi, beforeEach, afterEach } from 'vitest';

const lists = {
  home: [] as string[],
  fyp: [] as string[],
  story: [] as string[],
  shorts: [] as string[],
  ads: [] as string[],
  seen: new Set<string>(),
};

vi.mock('../cache/redisStructures', () => ({
  followingList: async () => lists.home,
  fypList: async () => lists.fyp,
  storyList: async () => lists.story,
  shortsList: async () => lists.shorts,
  adsList: async () => lists.ads,
  getPostData: async () => null,
  seenAmong: async (_e: unknown, _v: string, ids: readonly string[]) => new Set(ids.filter((id) => lists.seen.has(id))),
  parseFeedMember: (member: string) => {
    const m = /^(post|short):([0-9a-f-]{36})$/i.exec(member);
    return m ? { kind: m[1] as 'post' | 'short', id: m[2] } : null;
  },
  structureKeys: {
    adsSeenDay: (viewerId: string, adId: string, day: string) => `ads:${viewerId}:${adId}:${day}`,
  },
}));

vi.mock('../cache/redis', () => ({
  redisCall: async (_env: unknown, fn: (redis: { pipeline: () => any }) => Promise<unknown>) => {
    const pipeline = () => {
      const self: any = { get: () => self, exec: async () => lists.ads.map(() => null) };
      return self;
    };
    try {
      return { ok: true, value: await fn({ pipeline }) };
    } catch {
      return { ok: false };
    }
  },
}));

import { assembleBlendedFeed } from './assembleBlend';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ENV = { UPSTASH_REDIS_REST_URL: 'https://x', UPSTASH_REDIS_REST_TOKEN: 't' };

beforeEach(() => {
  lists.home = [id(1), id(2)];
  lists.fyp = [`post:${id(3)}`];
  lists.story = [id(9)];
  lists.shorts = [id(8)];
  lists.ads = [id(7)];
  lists.seen = new Set();
});
afterEach(() => vi.restoreAllMocks());

describe('assembleBlendedFeed', () => {
  it('returns a story tray then blended slots', async () => {
    const result = await assembleBlendedFeed({
      env: ENV,
      viewerId: id(100),
      rankedHomeIds: [id(1), id(2)],
      day: '2026-12-09',
      pageSize: 10,
    });
    expect(result.items[0]).toEqual({ kind: 'story_tray', storyIds: [id(9)] });
    expect(result.items.some((item) => item.kind === 'home')).toBe(true);
    expect(result.adIds).toEqual([id(7)]);
  });

  it('excludes seen shorts entirely', async () => {
    lists.seen = new Set([id(8)]);
    const result = await assembleBlendedFeed({
      env: ENV,
      viewerId: id(100),
      rankedHomeIds: [],
      day: '2026-12-09',
    });
    expect(result.shortIds).toEqual([]);
  });

  it('orders unseen following posts ahead of already-seen ones', async () => {
    lists.home = [id(1), id(2), id(3), id(4)];
    lists.seen = new Set([id(1), id(2)]);
    const result = await assembleBlendedFeed({
      env: ENV,
      viewerId: id(100),
      rankedHomeIds: [],
      day: '2026-12-09',
      pageSize: 10,
    });
    expect(result.homeIds.slice(0, 2)).toEqual([id(3), id(4)]);
    expect(result.homeIds.slice(2)).toEqual([id(1), id(2)]);
  });
});
