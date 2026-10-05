import { beforeEach, describe, expect, it, vi } from 'vitest';
import { cacheKeys } from './keys';
import { isPlaybackFact, loadPlaybackFacts, type PlaybackFact } from './playback';
import { resetCircuitBreaker, resetRedisClient } from './redis';
import { TTL } from './ttl';

/**
 * Playback facts: the cached, viewer-independent half of "may this video be played".
 * What matters here is that the database is asked ONCE for a video everybody watches, that
 * a failure can never become a "yes", and that nothing about a viewer is ever stored.
 */
const kvStore = new Map<string, string>();
const kv = {
  get: vi.fn(async (key: string) => {
    const raw = kvStore.get(key);
    return raw ? JSON.parse(raw) : null;
  }),
  put: vi.fn(async (key: string, value: string) => { kvStore.set(key, value); }),
  delete: vi.fn(async (key: string) => { kvStore.delete(key); }),
} as unknown as KVNamespace;
const ENV = { CACHE_KV: kv } as any;

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';
const AUTHOR = '99999999-9999-4999-8999-999999999999';

const source = (loadMissing: (ids: string[]) => Promise<Map<string, PlaybackFact>>) => ({
  resource: 'short_playback', keyFor: cacheKeys.shortPlayback, loadMissing,
});
const playable = (...ids: string[]) =>
  new Map<string, PlaybackFact>(ids.map((id) => [id, { playable: true, author: AUTHOR }]));

beforeEach(() => {
  kvStore.clear();
  vi.clearAllMocks();
  resetCircuitBreaker();
  resetRedisClient();
});

describe('loadPlaybackFacts', () => {
  it('asks the database once, then answers every later viewer from the cache', async () => {
    const load = vi.fn(async (ids: string[]) => playable(...ids));
    const first = await loadPlaybackFacts(ENV, [A, B], source(load));
    expect(first.get(A)).toEqual({ playable: true, author: AUTHOR });
    expect(load).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledWith([A, B]);

    // A second viewer, a third, a thousandth: no database round trip.
    for (let viewer = 0; viewer < 5; viewer++) {
      const again = await loadPlaybackFacts(ENV, [A, B], source(load));
      expect(again.get(B)).toEqual({ playable: true, author: AUTHOR });
    }
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('loads only the ids it does not already hold, in one round trip', async () => {
    const load = vi.fn(async (ids: string[]) => playable(...ids));
    await loadPlaybackFacts(ENV, [A], source(load));
    await loadPlaybackFacts(ENV, [A, B], source(load));
    expect(load).toHaveBeenCalledTimes(2);
    expect(load).toHaveBeenLastCalledWith([B]);
  });

  it('remembers "not publicly playable" too, so a dead id cannot be used to hammer the database', async () => {
    const load = vi.fn(async () => new Map<string, PlaybackFact>());
    const first = await loadPlaybackFacts(ENV, [A], source(load));
    expect(first.get(A)).toEqual({ playable: false, author: null });
    await loadPlaybackFacts(ENV, [A], source(load));
    await loadPlaybackFacts(ENV, [A], source(load));
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('holds a negative answer for less time than a positive one', () => {
    expect(TTL.PLAYBACK_FACT_NEGATIVE).toBeLessThan(TTL.PLAYBACK_FACT);
    // A takedown must stop new tokens quickly: this is the whole staleness budget.
    expect(TTL.PLAYBACK_FACT).toBeLessThanOrEqual(60);
  });

  it('propagates a loader failure instead of inventing an answer', async () => {
    const load = vi.fn(async () => { throw new Error('postgres down'); });
    await expect(loadPlaybackFacts(ENV, [A], source(load))).rejects.toThrow('postgres down');
    // And nothing was cached from the failure.
    expect(kvStore.size).toBe(0);
  });

  it('falls through to the database when the cache itself is unavailable', async () => {
    const load = vi.fn(async (ids: string[]) => playable(...ids));
    const noCache = {} as any;
    await loadPlaybackFacts(noCache, [A], source(load));
    await loadPlaybackFacts(noCache, [A], source(load));
    expect(load).toHaveBeenCalledTimes(2);
  });

  it('stores nothing about who asked: the key is the video and only the video', async () => {
    await loadPlaybackFacts(ENV, [A], source(async (ids) => playable(...ids)));
    const keys = Array.from(kvStore.keys());
    expect(keys).toEqual([cacheKeys.shortPlayback(A)]);
    expect(keys[0]).toContain(A);
    const stored = JSON.parse(kvStore.get(keys[0])!).value;
    expect(Object.keys(stored).sort()).toEqual(['author', 'playable']);
  });

  it('keeps Shorts and stories in separate namespaces', () => {
    expect(cacheKeys.shortPlayback(A)).not.toBe(cacheKeys.storyPlayback(A));
  });

  it('asks about each id once even when the batch repeats it', async () => {
    const load = vi.fn(async (ids: string[]) => playable(...ids));
    await loadPlaybackFacts(ENV, [A, A, A], source(load));
    expect(load).toHaveBeenCalledWith([A]);
  });
});

describe('isPlaybackFact — a poisoned entry is a miss, not an answer', () => {
  it('accepts the two real shapes', () => {
    expect(isPlaybackFact({ playable: true, author: AUTHOR })).toBe(true);
    expect(isPlaybackFact({ playable: false, author: null })).toBe(true);
  });

  it('refuses "playable" with no author, which could not be block-checked', () => {
    expect(isPlaybackFact({ playable: true, author: null })).toBe(false);
  });

  it('refuses anything else', () => {
    expect(isPlaybackFact(null)).toBe(false);
    expect(isPlaybackFact(true)).toBe(false);
    expect(isPlaybackFact({ playable: 'yes', author: AUTHOR })).toBe(false);
    expect(isPlaybackFact({ author: AUTHOR })).toBe(false);
  });
});
