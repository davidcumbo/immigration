import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const refreshFeedPools = vi.fn(async (_env: unknown, _fetch: unknown, only?: readonly string[]) => ({ refreshed: only ?? [], failed: [] }));
vi.mock('./leaves', () => ({
  FEED_POOLS: ['posts', 'stories', 'shorts_viral'],
  refreshFeedPools: (...args: [unknown, unknown, readonly string[] | undefined]) => refreshFeedPools(...args),
}));

import { FeedPoolRefresher, REFRESH_COALESCE_MS } from './refresher';

/** The slice of DurableObjectState the object uses: a key/value store and one alarm. */
function fakeState() {
  const store = new Map<string, unknown>();
  let alarm: number | null = null;
  const storage = {
    get: vi.fn(async (key: string) => store.get(key)),
    put: vi.fn(async (key: string, value: unknown) => { store.set(key, value); }),
    delete: vi.fn(async (key: string) => store.delete(key)),
    getAlarm: vi.fn(async () => alarm),
    setAlarm: vi.fn(async (at: number) => { alarm = at; }),
  };
  return { store, storage, alarmAt: () => alarm, state: { storage } as unknown as DurableObjectState };
}

const schedule = (object: FeedPoolRefresher, pool: string) => object.fetch(new Request(`https://feed-refresher.internal/schedule?pool=${pool}`, { method: 'POST' }));

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-10-07T12:00:00Z')); refreshFeedPools.mockClear(); vi.spyOn(console, 'log').mockImplementation(() => {}); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('FeedPoolRefresher', () => {
  it('folds a burst of schedule calls into one alarm, five seconds out', async () => {
    const { state, storage, alarmAt, store } = fakeState();
    const object = new FeedPoolRefresher(state, {} as never);
    const first = await schedule(object, 'posts');
    expect(await first.json()).toEqual({ scheduled: true, at: Date.now() + REFRESH_COALESCE_MS, pending: ['posts'] });
    vi.advanceTimersByTime(2_000);
    await schedule(object, 'posts');
    await schedule(object, 'stories');
    expect(storage.setAlarm).toHaveBeenCalledTimes(1); // the first call armed it; the rest joined
    expect(alarmAt()).toBe(Date.parse('2026-10-07T12:00:05Z'));
    expect(store.get('pending')).toEqual(['posts', 'stories']);
  });

  it('the alarm refreshes exactly the pending pools, once, and clears them', async () => {
    const { state, store } = fakeState();
    const object = new FeedPoolRefresher(state, { SUPABASE_URL: 'https://db.test' } as never);
    await schedule(object, 'stories');
    await object.alarm();
    expect(refreshFeedPools).toHaveBeenCalledTimes(1);
    expect(refreshFeedPools.mock.calls[0][2]).toEqual(['stories']);
    expect(store.has('pending')).toBe(false);
    // Nothing pending: nothing to do.
    await object.alarm();
    expect(refreshFeedPools).toHaveBeenCalledTimes(1);
  });

  it('hands its env to the refresh unchanged, so the edge transport switches reach the alarm as they reach the cron', async () => {
    const { state } = fakeState();
    const env = { SUPABASE_URL: 'https://db.test', EDGE_DB: 'on', EDGE_DB_PATHS: 'pools' };
    const object = new FeedPoolRefresher(state, env as never);
    refreshFeedPools.mockResolvedValueOnce({ refreshed: ['feed_pool_posts'], failed: [], transport: 'edge' } as never);
    const log = vi.spyOn(console, 'log').mockImplementation(() => {});
    await schedule(object, 'posts');
    await object.alarm();
    expect(refreshFeedPools).toHaveBeenCalledTimes(1);
    expect(refreshFeedPools.mock.calls[0][0]).toBe(env); // the same object: nothing added, nothing stripped
    expect(refreshFeedPools.mock.calls[0]).toHaveLength(3); // no transport argument: the switch decides
    expect(log).toHaveBeenCalledWith(JSON.stringify({ msg: 'feed_pools_refresh', trigger: 'db_event', refreshed: ['feed_pool_posts'], failed: [], transport: 'edge' }));
  });

  it('a failed refresh is logged, never rethrown (the cron is the retry)', async () => {
    const { state } = fakeState();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    refreshFeedPools.mockRejectedValueOnce(new TypeError('network'));
    const object = new FeedPoolRefresher(state, {} as never);
    await schedule(object, 'posts');
    await expect(object.alarm()).resolves.toBeUndefined();
    expect(error).toHaveBeenCalled();
  });

  it('refuses anything but a known pool on the one route it has', async () => {
    const { state, storage } = fakeState();
    const object = new FeedPoolRefresher(state, {} as never);
    expect((await schedule(object, 'profiles')).status).toBe(400);
    expect((await object.fetch(new Request('https://feed-refresher.internal/schedule?pool=posts'))).status).toBe(404); // GET
    expect((await object.fetch(new Request('https://feed-refresher.internal/other', { method: 'POST' }))).status).toBe(404);
    expect(storage.setAlarm).not.toHaveBeenCalled();
  });
});
