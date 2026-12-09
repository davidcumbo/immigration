import { describe, expect, it, vi } from 'vitest';
import { createUnreadCountStore, EMPTY_UNREAD_COUNTS } from './unreadCountStore';

function env() {
  const timers = new Map<unknown, () => void>();
  let now = 1_000;
  let timerId = 0;
  return {
    now: () => now,
    advance(ms: number) { now += ms; },
    flush() {
      for (const cb of [...timers.values()]) cb();
      timers.clear();
    },
    env: {
      now: () => now,
      random: () => 0.5,
      setTimer: (callback: () => void) => {
        const id = ++timerId;
        timers.set(id, callback);
        return id;
      },
      clearTimer: (handle: unknown) => { timers.delete(handle); },
      isVisible: () => true,
      onVisible: () => () => {},
      onReconnect: () => () => {},
    },
  };
}

describe('createUnreadCountStore', () => {
  it('starts empty and commits fetched totals', async () => {
    const e = env();
    const fetchCounts = vi.fn(async () => ({ messages: 3, notifications: 1 }));
    const store = createUnreadCountStore(fetchCounts, e.env);
    expect(store.getState()).toEqual(EMPTY_UNREAD_COUNTS);
    store.start('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa');
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchCounts).toHaveBeenCalled();
    expect(store.getState()).toEqual({ messages: 3, notifications: 1 });
  });

  it('patch updates without a fetch', () => {
    const e = env();
    const store = createUnreadCountStore(async () => EMPTY_UNREAD_COUNTS, e.env);
    store.seed('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', { messages: 2, notifications: 0 });
    store.patch({ messages: 0 });
    expect(store.getState()).toEqual({ messages: 0, notifications: 0 });
  });
});
