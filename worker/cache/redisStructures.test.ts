import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * The Redis structures behind the feed's "following" lists, seen sets and display counters.
 * The fake below implements the handful of commands they use with Redis semantics (sorted
 * sets ordered by score, negative ranks, SMISMEMBER answering in input order), so the tests
 * pin behaviour — caps, ordering, fail-open — not the SDK's call shapes.
 */

type ZSet = Map<string, number>;
const zsets = new Map<string, ZSet>();
const sets = new Map<string, Set<string>>();
const counters = new Map<string, number>();
const ttls = new Map<string, number>();
let failNext = false;

function sortedMembers(key: string, rev: boolean): string[] {
  const entries = Array.from(zsets.get(key)?.entries() ?? []);
  entries.sort((a, b) => a[1] - b[1] || (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  const ordered = entries.map(([member]) => member);
  return rev ? ordered.reverse() : ordered;
}

function normalizeRange(length: number, start: number, stop: number): [number, number] {
  let s = start < 0 ? length + start : start;
  let e = stop < 0 ? length + stop : stop;
  if (s < 0) s = 0;
  if (e >= length) e = length - 1;
  return [s, e];
}

const commands = {
  zadd(key: string, entry: { score: number; member: string }) {
    const z = zsets.get(key) ?? new Map<string, number>();
    const added = z.has(entry.member) ? 0 : 1;
    z.set(entry.member, entry.score);
    zsets.set(key, z);
    return added;
  },
  zremrangebyrank(key: string, start: number, stop: number) {
    const ordered = sortedMembers(key, false);
    const [s, e] = normalizeRange(ordered.length, start, stop);
    if (s > e) return 0;
    const z = zsets.get(key)!;
    const victims = ordered.slice(s, e + 1);
    for (const member of victims) z.delete(member);
    return victims.length;
  },
  expire(key: string, seconds: number, _mode?: string) { ttls.set(key, seconds); return 1; },
  zrange(key: string, start: number, stop: number, opts?: { rev?: boolean }) {
    const ordered = sortedMembers(key, Boolean(opts?.rev));
    const [s, e] = normalizeRange(ordered.length, start, stop);
    return s > e ? [] : ordered.slice(s, e + 1);
  },
  zrem(key: string, ...members: string[]) {
    const z = zsets.get(key);
    let removed = 0;
    for (const member of members) if (z?.delete(member)) removed += 1;
    return removed;
  },
  sadd(key: string, ...members: string[]) {
    const set = sets.get(key) ?? new Set<string>();
    let added = 0;
    for (const member of members) { if (!set.has(member)) { set.add(member); added += 1; } }
    sets.set(key, set);
    return added;
  },
  smismember(key: string, members: string[]) {
    const set = sets.get(key);
    return members.map((member) => (set?.has(member) ? 1 : 0));
  },
  incrby(key: string, delta: number) {
    const value = (counters.get(key) ?? 0) + delta;
    counters.set(key, value);
    return value;
  },
};

vi.mock('@upstash/redis/cloudflare', () => ({
  Redis: class {
    zadd = (...args: any[]) => run('zadd', args);
    zremrangebyrank = (...args: any[]) => run('zremrangebyrank', args);
    expire = (...args: any[]) => run('expire', args);
    zrange = (...args: any[]) => run('zrange', args);
    zrem = (...args: any[]) => run('zrem', args);
    sadd = (...args: any[]) => run('sadd', args);
    smismember = (...args: any[]) => run('smismember', args);
    incrby = (...args: any[]) => run('incrby', args);
    get = async () => null;
    set = async () => 'OK';
    del = async () => 1;
    pipeline() {
      const queued: Array<() => unknown> = [];
      const self: any = {};
      for (const name of Object.keys(commands)) {
        self[name] = (...args: any[]) => { queued.push(() => (commands as any)[name](...args)); return self; };
      }
      self.exec = async () => {
        if (failNext) { failNext = false; throw new Error('boom'); }
        return queued.map((fn) => fn());
      };
      return self;
    }
  },
}));

async function run(name: keyof typeof commands, args: any[]) {
  if (failNext) { failNext = false; throw new Error('boom'); }
  return (commands[name] as any)(...args);
}

import {
  FOLLOWING_LIST_CAP, bumpCounter, fanOutToFollowing, followingList, markSeen, removeFromFollowing, seenAmong, structureKeys,
} from './redisStructures';
import { resetCircuitBreaker, resetRedisClient } from './redis';

const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const VIEWER = uuid(1);
const OTHER = uuid(2);
const ENV = { UPSTASH_REDIS_REST_URL: 'https://redis.test', UPSTASH_REDIS_REST_TOKEN: 'token' };
const OFF = {};

beforeEach(() => {
  zsets.clear(); sets.clear(); counters.clear(); ttls.clear(); failNext = false;
  resetRedisClient(); resetCircuitBreaker();
});
afterEach(() => vi.restoreAllMocks());

describe('structureKeys', () => {
  it('build namespaced keys from opaque uuids only', () => {
    expect(structureKeys.following(VIEWER)).toBe(`himmi:v2:feed:following:${VIEWER}`);
    expect(structureKeys.seen(VIEWER)).toBe(`himmi:v2:feed:seen:${VIEWER}`);
    expect(structureKeys.counter('post_likes', uuid(9))).toBe(`himmi:v2:counter:post_likes:${uuid(9)}`);
  });
});

describe('following lists (fan-out on write)', () => {
  it('puts the post in every follower’s list, newest first on read, and returns how many lists it wrote', async () => {
    const written = await fanOutToFollowing(ENV, [VIEWER, OTHER, 'not-a-uuid'], uuid(100), 1_000);
    expect(written).toBe(2);
    await fanOutToFollowing(ENV, [VIEWER], uuid(101), 3_000);
    await fanOutToFollowing(ENV, [VIEWER], uuid(102), 2_000);
    expect(await followingList(ENV, VIEWER)).toEqual([uuid(101), uuid(102), uuid(100)]);
    expect(await followingList(ENV, OTHER)).toEqual([uuid(100)]);
    expect(await followingList(ENV, VIEWER, 2)).toEqual([uuid(101), uuid(102)]);
    expect(ttls.get(structureKeys.following(VIEWER))).toBe(7 * 24 * 3600);
  });

  it('keeps at most FOLLOWING_LIST_CAP entries, dropping the oldest', async () => {
    for (let i = 0; i < FOLLOWING_LIST_CAP + 5; i += 1) await fanOutToFollowing(ENV, [VIEWER], uuid(1000 + i), i);
    const list = await followingList(ENV, VIEWER, FOLLOWING_LIST_CAP);
    expect(list).toHaveLength(FOLLOWING_LIST_CAP);
    expect(list[0]).toBe(uuid(1000 + FOLLOWING_LIST_CAP + 4)); // newest
    expect(list).not.toContain(uuid(1000)); // the oldest five fell off
    expect(list).not.toContain(uuid(1004));
  });

  it('is a no-op for an unreadable post id or no valid followers', async () => {
    expect(await fanOutToFollowing(ENV, [VIEWER], 'nope', 1)).toBe(0);
    expect(await fanOutToFollowing(ENV, ['nope'], uuid(1), 1)).toBe(0);
    expect(zsets.size).toBe(0);
  });

  it('removes posts from a list (deleted post, unfollow)', async () => {
    await fanOutToFollowing(ENV, [VIEWER], uuid(100), 1);
    await fanOutToFollowing(ENV, [VIEWER], uuid(101), 2);
    expect(await removeFromFollowing(ENV, VIEWER, [uuid(100), 'junk'])).toBe(true);
    expect(await followingList(ENV, VIEWER)).toEqual([uuid(101)]);
  });

  it('is empty / zero when Redis is not configured or the call fails — never an error', async () => {
    expect(await fanOutToFollowing(OFF, [VIEWER], uuid(100), 1)).toBe(0);
    expect(await followingList(OFF, VIEWER)).toEqual([]);
    expect(await removeFromFollowing(OFF, VIEWER, [uuid(100)])).toBe(false);
    failNext = true;
    expect(await fanOutToFollowing(ENV, [VIEWER], uuid(100), 1)).toBe(0);
    failNext = true;
    expect(await followingList(ENV, VIEWER)).toEqual([]);
  });

  it('refuses a viewer id that is not a uuid (a key is never built from arbitrary input)', async () => {
    expect(await followingList(ENV, 'me')).toEqual([]);
    expect(await markSeen(ENV, 'me', [uuid(1)])).toBe(false);
    expect((await seenAmong(ENV, 'me', [uuid(1)])).size).toBe(0);
  });
});

describe('seen sets', () => {
  it('remembers what was shown and answers which of a list was seen', async () => {
    expect(await markSeen(ENV, VIEWER, [uuid(10), uuid(11), 'junk'])).toBe(true);
    const seen = await seenAmong(ENV, VIEWER, [uuid(12), uuid(11), uuid(10)]);
    expect(Array.from(seen).sort()).toEqual([uuid(10), uuid(11)]);
    expect(ttls.get(structureKeys.seen(VIEWER))).toBe(7 * 24 * 3600);
    expect((await seenAmong(ENV, OTHER, [uuid(10)])).size).toBe(0);
  });

  it('assumes unseen when Redis is off or fails', async () => {
    expect(await markSeen(OFF, VIEWER, [uuid(10)])).toBe(false);
    expect((await seenAmong(OFF, VIEWER, [uuid(10)])).size).toBe(0);
    await markSeen(ENV, VIEWER, [uuid(10)]);
    failNext = true;
    expect((await seenAmong(ENV, VIEWER, [uuid(10)])).size).toBe(0);
  });
});

describe('display counters', () => {
  it('adds a delta and returns the new value, with a TTL set once', async () => {
    expect(await bumpCounter(ENV, 'post_likes', uuid(5), 1)).toBe(1);
    expect(await bumpCounter(ENV, 'post_likes', uuid(5), 2)).toBe(3);
    expect(await bumpCounter(ENV, 'post_likes', uuid(5), -1)).toBe(2);
    expect(ttls.get(structureKeys.counter('post_likes', uuid(5)))).toBe(24 * 3600);
  });

  it('answers null when Redis is off, for a bad kind, a bad id or a fractional delta', async () => {
    expect(await bumpCounter(OFF, 'post_likes', uuid(5), 1)).toBeNull();
    expect(await bumpCounter(ENV, 'Post Likes', uuid(5), 1)).toBeNull();
    expect(await bumpCounter(ENV, 'post_likes', 'five', 1)).toBeNull();
    expect(await bumpCounter(ENV, 'post_likes', uuid(5), 1.5)).toBeNull();
  });
});
