import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const zsets = new Map<string, Map<string, number>>();
const sets = new Map<string, Set<string>>();
const counters = new Map<string, number>();
let failNext = false;

const commands: Record<string, (...args: any[]) => unknown> = {
  zadd(key: string, entry: { score: number; member: string }) {
    const z = zsets.get(key) ?? new Map();
    z.set(entry.member, entry.score);
    zsets.set(key, z);
    return 1;
  },
  zremrangebyrank() { return 0; },
  expire(_key?: string, _seconds?: number, _mode?: string) { return 1; },
  zrange(key: string) { return Array.from(zsets.get(key)?.keys() ?? []); },
  zrem(key: string, ...members: string[]) {
    const z = zsets.get(key);
    let n = 0;
    for (const m of members) if (z?.delete(m)) n += 1;
    return n;
  },
  sadd(key: string, ...members: string[]) {
    const set = sets.get(key) ?? new Set();
    for (const m of members) set.add(m);
    sets.set(key, set);
    return members.length;
  },
  smismember(key: string, members: string[]) {
    const set = sets.get(key);
    return members.map((m) => (set?.has(m) ? 1 : 0));
  },
  incrby(key: string, delta: number) {
    const v = (counters.get(key) ?? 0) + delta;
    counters.set(key, v);
    return v;
  },
  zincrby(key: string, delta: number, member: string) {
    const z = zsets.get(key) ?? new Map();
    const next = (z.get(member) ?? 0) + delta;
    z.set(member, next);
    zsets.set(key, z);
    return next;
  },
  get(key: string) { return counters.get(key) ?? null; },
};

vi.mock('@upstash/redis/cloudflare', () => ({
  Redis: class {
    pipeline() {
      const queued: Array<() => unknown> = [];
      const self: any = {};
      for (const name of Object.keys(commands)) {
        self[name] = (...args: any[]) => { queued.push(() => commands[name](...args)); return self; };
      }
      self.exec = async () => {
        if (failNext) { failNext = false; throw new Error('boom'); }
        return queued.map((fn) => fn());
      };
      return self;
    }
    zadd = (...a: any[]) => commands.zadd(...a);
    zrem = (...a: any[]) => commands.zrem(...a);
    incrby = (...a: any[]) => commands.incrby(...a);
    zincrby = (...a: any[]) => commands.zincrby(...a);
    get = (...a: any[]) => commands.get(...a);
    sadd = (...a: any[]) => commands.sadd(...a);
    expire = (...a: any[]) => commands.expire(...a);
    zremrangebyrank = () => 0;
    zrange = (...a: any[]) => commands.zrange(...a);
    smismember = (...a: any[]) => commands.smismember(...a);
  },
}));

import { fanOutToFollowing, followingList } from '../cache/redisStructures';
import { resetCircuitBreaker, resetRedisClient } from '../cache/redis';
import { engageRedis } from './engage';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const ENV = { UPSTASH_REDIS_REST_URL: 'https://redis.test', UPSTASH_REDIS_REST_TOKEN: 'token' };

beforeEach(() => {
  zsets.clear(); sets.clear(); counters.clear(); failNext = false;
  resetRedisClient(); resetCircuitBreaker();
});
afterEach(() => vi.restoreAllMocks());

describe('engageRedis', () => {
  it('increments likes in Redis and can kill a low-dwell post from home', async () => {
    await fanOutToFollowing(ENV, [uuid(1)], uuid(9), 100);
    const liked = await engageRedis(ENV, { viewerId: uuid(1), postId: uuid(9), action: 'like', dwellTimeMs: 2000 });
    expect(liked.counter).toBe(1);
    expect(liked.killedFromHome).toBe(false);

    // Second delivery + tiny dwell → remove from home inbox
    await engageRedis(ENV, { viewerId: uuid(1), postId: uuid(9), action: 'view', dwellTimeMs: 100 });
    const killed = await engageRedis(ENV, { viewerId: uuid(1), postId: uuid(9), action: 'view', dwellTimeMs: 100 });
    expect(killed.killedFromHome).toBe(true);
    expect(await followingList(ENV, uuid(1))).toEqual([]);
  });
});
